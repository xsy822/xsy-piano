import { parseMidi, type MidiEvent } from 'midi-file'
import { allocate, type Notes } from './model'
import { validateTiming, type Timing, type MidiPart } from './timing'

export const MAX_EVENTS = 1_500_000
const maxTime = 24 * 60 * 60 * 1000
const magic = 0x504e4f32 // PNO2
const timed = 0x504e4f33 // PNO3 appends a length-prefixed UTF-8 tempo and meter map
// PNO4 adds one little-endian uint32 per event AFTER the PNO3 payload.
// The pedal-inclusive playback time and the physical key release are independent.
const articulated = 0x504e4f34
export interface LegacyNote {
  keyUp?: number
  note: number
  start_time: number
  duration: number
  track?: number
  velocity?: number
}
function validInt(value: number, limit: number) {
  return Number.isInteger(value) && value >= 0 && value <= limit
}
function countGuard(count: number) {
  if (!count) throw Error('没有找到可用音符')
  if (count > MAX_EVENTS) throw Error('音符超过 150 万个，请分段导入')
}
export function readBinary(buffer: ArrayBuffer): Notes {
  const data = new DataView(buffer)
  const version = data.byteLength >= 8 ? data.getUint32(0) : 0
  if (version !== magic && version !== timed && version !== articulated) throw Error('无法识别乐谱版本')
  const n = data.getUint32(4, true)
  countGuard(n)
  const end = 8 + 16 * n
  const metaEnd = data.byteLength - (version === articulated ? 4 * n : 0)
  if (
    version === magic
      ? data.byteLength !== end
      : metaEnd < end + 4 || data.getUint32(end, true) !== metaEnd - end - 4
  )
    throw Error('乐谱长度不正确')
  const out = allocate(n)
  if (version === articulated) out.keyMicros = new Uint32Array(n)
  if (version !== magic) {
    const text = new TextDecoder().decode(new Uint8Array(buffer, end + 4, metaEnd - end - 4))
    out.timing = validateTiming(JSON.parse(text))
  }
  for (let i = 0, p = 8; i < n; i++, p += 16) {
    const time = data.getFloat64(p, true) / 1000
    const key = data.getUint8(p + 12)
    const velocity = data.getUint8(p + 13)
    if (
      !Number.isFinite(time) ||
      time < 0 ||
      time > maxTime ||
      (i > 0 && time < out.time[i - 1]) ||
      key > 127 ||
      velocity > 127
    )
      throw Error('乐谱音符数据异常')
    out.time[i] = time
    const duration = data.getUint32(p + 8, true)
    out.length[i] = duration / 1000
    if (out.keyMicros) {
      const physical = data.getUint32(metaEnd + i * 4, true)
      if (physical > duration) throw Error('实际按键时长超过延音时长')
      out.keyMicros[i] = physical
    }
    out.key[i] = key
    out.velocity[i] = velocity
    out.track[i] = data.getUint16(p + 14, true)
  }
  return out
}

// Retain IDs and linked playlists/annotations when reimporting a MIDI
// previously converted by v3. Backups hash the complete v4 payload as well.
export function identityPayload(data: ArrayBuffer) {
  if (data.byteLength < 8) return data
  const view = new DataView(data)
  const version = view.getUint32(0)
  if (version !== articulated && version !== timed) return data
  const n = view.getUint32(4, true)
  countGuard(n)
  const base = 8 + 16 * n,
    end = data.byteLength - (version === articulated ? 4 * n : 0)
  if (base + 4 > end || base + 4 + view.getUint32(base, true) !== end) throw Error('乐谱长度不正确')
  // Strip *only* the optional conductor annotations added after PNO3.
  // Imported scores keep the same favorites and corrections across upgrades.
  const meta = JSON.parse(
    new TextDecoder().decode(new Uint8Array(data, base + 4, end - base - 4)),
  ) as Timing
  if (meta.signatures || meta.implicitMeter || meta.implicitTempo) {
    delete meta.signatures
    delete meta.implicitMeter
    delete meta.implicitTempo
    const payload = new TextEncoder().encode(JSON.stringify(meta))
    const legacy = new Uint8Array(base + 4 + payload.length)
    legacy.set(new Uint8Array(data, 0, base))
    const old = new DataView(legacy.buffer)
    old.setUint32(0, timed)
    old.setUint32(base, payload.length, true)
    legacy.set(payload, base + 4)
    return legacy.buffer
  }
  if (version === timed) return data
  const legacy = data.slice(0, end)
  new DataView(legacy).setUint32(0, timed)
  return legacy
}

// Same localId means identical note events, timing and instrumentation.
// Metadata and physical key releases arrived in separate format revisions.
// Never use the byte length to decide which one survives a re-import.
export function mergeAnnotations(stored: ArrayBuffer, incoming: ArrayBuffer) {
  const fresh = new DataView(incoming),
    old = new DataView(stored)
  const version = fresh.getUint32(0)
  if (version === magic || old.getUint32(0) === magic) return incoming
  const count = fresh.getUint32(4, true)
  countGuard(count)
  const base = 8 + 16 * count
  function conductor(data: DataView) {
    const bytes = new Uint8Array(data.buffer, base + 4, data.getUint32(base, true))
    return validateTiming(JSON.parse(new TextDecoder().decode(bytes)))
  }
  const oldMeta = conductor(old),
    meta = conductor(fresh)
  let richer = false
  for (const tag of ['implicitMeter', 'implicitTempo'] as const)
    if (oldMeta[tag] && !meta[tag]) {
      meta[tag] = true
      richer = true
    }
  if (oldMeta.signatures?.length && !meta.signatures?.length) {
    meta.signatures = oldMeta.signatures
    richer = true
  }
  const releases =
    version === articulated ? incoming : old.getUint32(0) === articulated ? stored : undefined
  if (!richer && releases !== stored) return incoming
  const payload = new TextEncoder().encode(JSON.stringify(meta))
  const next = new Uint8Array(base + 4 + payload.length + (releases ? 4 * count : 0))
  next.set(new Uint8Array(incoming, 0, base))
  const view = new DataView(next.buffer)
  view.setUint32(0, releases ? articulated : timed)
  view.setUint32(base, payload.length, true)
  next.set(payload, base + 4)
  if (releases)
    next.set(new Uint8Array(releases, releases.byteLength - 4 * count), base + 4 + payload.length)
  return next.buffer
}

export function encodeLegacy(rows: LegacyNote[], timing?: Timing): ArrayBuffer {
  if (!Array.isArray(rows)) throw Error('需要旧版音符数组或含 notes 的 JSON 乐谱')
  countGuard(rows.length)
  const end = 8 + rows.length * 16
  const meta = timing ? new TextEncoder().encode(JSON.stringify(validateTiming(timing))) : undefined
  const metaEnd = end + (meta ? meta.byteLength + 4 : 0)
  const keyUps = !!meta && rows.some((n) => n.keyUp != null)
  const data = new DataView(new ArrayBuffer(metaEnd + (keyUps ? rows.length * 4 : 0)))
  data.setUint32(0, keyUps ? articulated : meta ? timed : magic)
  if (meta) {
    data.setUint32(end, meta.byteLength, true)
    new Uint8Array(data.buffer, end + 4).set(meta)
  }
  data.setUint32(4, rows.length, true)
  rows.sort((a, b) => a.start_time - b.start_time)
  rows.forEach((row, i) => {
    const { note, velocity = 80, track = 0, start_time, duration } = row
    if (
      !validInt(note, 127) ||
      !validInt(track, 65535) ||
      !validInt(velocity, 127) ||
      !Number.isFinite(start_time) ||
      start_time < 0 ||
      start_time > maxTime * 1000 ||
      !Number.isFinite(duration) ||
      duration < 0 ||
      duration > 0xffffffff
    )
      throw Error('第 ' + (i + 1) + ' 个音符数值异常，起始和时长单位应为微秒')
    const p = 8 + 16 * i
    data.setFloat64(p, Math.round(start_time), true)
    data.setUint32(p + 8, Math.round(duration), true)
    data.setUint8(p + 12, note)
    data.setUint8(p + 13, velocity)
    data.setUint16(p + 14, track, true)
    if (keyUps) {
      const physical = row.keyUp ?? Math.round(duration)
      if (!validInt(physical, Math.round(duration))) throw Error('实际按键时长不正确')
      data.setUint32(metaEnd + i * 4, physical, true)
    }
  })
  return data.buffer as ArrayBuffer
}

// midi-file exposes the original text bytes as a Latin-1 string. Imported
// Chinese files commonly use either UTF-8 or GBK.
function partName(name: string) {
  const raw = Uint8Array.from(name.slice(0, 480), (c) => c.charCodeAt(0))
  for (const encoding of ['utf-8', 'gb18030', 'windows-1252']) {
    try {
      return new TextDecoder(encoding, { fatal: true })
        .decode(raw)
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .trim()
        .slice(0, 120)
    } catch {
      /* try next encoding */
    }
  }
  return ''
}
// Merge tempo events on one absolute tick axis, preserving distinct MIDI channels.
export function convertMidi(bytes: Uint8Array) {
  const { header, tracks } = parseMidi(bytes)
  if (header.format === 2) throw Error('MIDI 格式 2 含多条独立时间线，请先转为格式 0 或 1')
  if (!header.ticksPerBeat && !(header.framesPerSecond && header.ticksPerFrame))
    throw Error('MIDI 时基无效')
  const events: { tick: number; event: MidiEvent; track: number }[] = []
  const parts: Record<number, MidiPart> = {}
  let splitId = tracks.length
  let lastTick = 0
  tracks.forEach((eventsInTrack, index) => {
    let tick = 0
    const ids = new Map<number, number>()
    const title =
      eventsInTrack.find((e) => e.type === 'trackName') ??
      eventsInTrack.find((e) => e.type === 'instrumentName')
    const name = title ? partName(title.text) : ''
    for (const event of eventsInTrack) {
      if (event.type !== 'noteOn' || !event.velocity || ids.has(event.channel)) continue
      // Format 0 interleaves channels. A format 1 file can ALSO put several
      // channels in one track. Keep the source ID for its first voiced channel.
      const id = tracks.length === 1 ? event.channel + 1 : ids.size === 0 ? index : splitId++
      if (id > 65535) throw Error('MIDI 音轨数量超出上限')
      ids.set(event.channel, id)
      parts[id] = { channel: event.channel, name, programs: [] }
    }
    for (const event of eventsInTrack) {
      tick += event.deltaTime
      if (
        event.type === 'noteOn' ||
        event.type === 'noteOff' ||
        event.type === 'programChange' ||
        event.type === 'setTempo' ||
        event.type === 'timeSignature' ||
        event.type === 'keySignature' ||
        (event.type === 'controller' && event.controllerType === 64)
      )
        events.push({
          tick,
          event,
          track: 'channel' in event ? (ids.get(event.channel) ?? -1) : index,
        })
    }
    lastTick = Math.max(tick, lastTick)
  })
  events.sort((a, b) => a.tick - b.tick)
  const rows: LegacyNote[] = []
  const down = new Map<number, LegacyNote[]>()
  const held = Array.from({ length: 16 }, () => [] as LegacyNote[])
  const pedal = new Uint8Array(16)
  let us = 0,
    tick = 0,
    tempo = 500000
  const timing: Timing = { tempos: [[0, tempo]], meters: [[0, 4, 4]], parts }
  let hasMeter = false,
    hasTempo = false
  const globalPrograms = Array.from({ length: 16 }, () => [] as MidiPart['programs'])
  function program(rows: MidiPart['programs'], number: number) {
    const ms = Math.round(us) / 1000
    if (rows.at(-1)?.[0] === ms) rows.pop()
    if (rows.at(-1)?.[1] !== number) rows.push([ms, number])
  }
  function advance(next: number) {
    const unit = header.ticksPerBeat
      ? tempo / header.ticksPerBeat
      : 1e6 / ((header.framesPerSecond === 29 ? 29.97 : header.framesPerSecond!) * header.ticksPerFrame!)
    us += (next - tick) * unit
    tick = next
  }
  function release(note: LegacyNote) {
    note.duration = Math.max(0, Math.round(us - note.start_time))
  }
  for (const { tick: at, event: e, track } of events) {
    advance(at)
    if (e.type === 'setTempo') {
      hasTempo = true
      tempo = e.microsecondsPerBeat
      if (tempo <= 0) throw Error('MIDI 拍速无效')
      if (timing.tempos.at(-1)![0] === Math.round(us) / 1000) timing.tempos.pop()
      timing.tempos.push([Math.round(us) / 1000, tempo])
      continue
    }
    if (e.type === 'keySignature') {
      if (Math.abs(e.key) <= 7 && (e.scale === 0 || e.scale === 1)) {
        const ms = Math.round(us) / 1000
        const changes = (timing.signatures ??= [])
        if (changes.at(-1)?.[0] === ms) changes.pop()
        changes.push([ms, e.key, e.scale])
      }
      continue
    }
    if (e.type === 'timeSignature') {
      hasMeter = true
      if (timing.meters.at(-1)![0] === Math.round(us) / 1000) timing.meters.pop()
      timing.meters.push([Math.round(us) / 1000, e.numerator, e.denominator])
      continue
    }
    if (e.type === 'programChange') {
      if (track >= 0) program(parts[track].programs, e.programNumber)
      else program(globalPrograms[e.channel], e.programNumber)
      continue
    }
    if (e.type === 'controller') {
      pedal[e.channel] = Number(e.value >= 64)
      if (!pedal[e.channel]) {
        held[e.channel].forEach(release)
        held[e.channel].length = 0
      }
      continue
    }
    if (e.type !== 'noteOn' && e.type !== 'noteOff') continue
    if (track < 0) continue
    const id = (track * 16 + e.channel) * 128 + e.noteNumber
    if (e.type === 'noteOn' && e.velocity > 0) {
      const note = {
        note: e.noteNumber,
        start_time: Math.round(us),
        duration: 0,
        velocity: e.velocity,
        track,
      }
      rows.push(note)
      if (rows.length > MAX_EVENTS) countGuard(rows.length)
      const queue = down.get(id)
      if (queue) queue.push(note)
      else down.set(id, [note])
    } else {
      const note = down.get(id)?.shift()
      if (!note) continue
      if (pedal[e.channel]) {
        note.keyUp = Math.max(0, Math.round(us - note.start_time))
        held[e.channel].push(note)
      } else release(note)
    }
  }
  advance(lastTick)
  for (const queue of down.values()) queue.forEach(release)
  held.forEach((queue) => queue.forEach(release))
  for (const part of Object.values(parts)) {
    const shared = globalPrograms[part.channel]
    if (!shared.length) continue
    const merged = new Map([...shared, ...part.programs])
    part.programs = [...merged].sort((a, b) => a[0] - b[0])
  }
  if (!hasTempo) timing.implicitTempo = true
  if (!hasMeter) timing.implicitMeter = true
  return encodeLegacy(rows, timing)
}
export function importFile(
  buffer: ArrayBuffer,
  format: string,
  readHints?: (digits: Int8Array) => void,
) {
  switch (format.toLowerCase()) {
    case 'pno':
      return buffer
    case 'midi':
    case 'mid':
      return convertMidi(new Uint8Array(buffer))
    case 'json': {
      const content = JSON.parse(new TextDecoder().decode(buffer))
      const rows = content?.notes ?? content
      const data = encodeLegacy(rows, content?.timing)
      // encodeLegacy sorts rows in the same stable order used by the PNO.
      if (readHints && rows.some((n: { finger?: number }) => n.finger)) {
        const hints = Int8Array.from(rows, (r: { finger?: number; hand?: string; manual?: boolean }) => {
          const finger = r.finger
          if (r.manual === false || !finger || !Number.isInteger(finger) || finger < 1 || finger > 5)
            return 0
          return r.hand === 'left' ? -finger : r.hand === 'right' ? finger : 0
        })
        if (hints.some(Boolean)) readHints(hints)
      }
      return data
    }
    default:
      throw Error('支持 .mid、.midi、.json 和 .pno')
  }
}
