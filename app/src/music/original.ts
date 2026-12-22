import { clamp, lowerBound, type Score } from './model'
import { duration, type WrittenNote } from './notation'
import { rhythmFor } from './rhythm'
import { BeatGrid } from './timing'
import { originalBank } from './ensemble'

export interface SourceRow {
  id: number
  count: number
  slots: WrittenNote[][]
}
export interface SourcePage {
  times: number[]
  continued: boolean[]
  rows: SourceRow[]
  first: number
  last: number
}

// The source view uses the validated PNO bytes, including zero-duration
// events. Playback minimums, pedal rendering, practice and user transposition
// must never alter a stored value or remove a member of a chord.
export class Original {
  private data: DataView
  readonly grid: BeatGrid
  readonly ordinals: Uint32Array
  readonly starts: Uint32Array
  readonly tracks: number[]
  constructor(
    readonly score: Score,
    readonly bytes: ArrayBuffer,
    filter: readonly number[] = [],
  ) {
    this.data = new DataView(bytes)
    const { time, track } = score
    this.grid = rhythmFor(score).grid
    const include = new Set(filter)
    this.tracks = score.tracks.filter((t) => !filter.length || include.has(t))
    const ordinals = new Uint32Array(time.length),
      starts = new Uint32Array(time.length)
    const heights = new Uint8Array((score.tracks.at(-1) ?? 0) + 1)
    let first = 0,
      count = 0,
      columns = 0
    for (let i = 0; i < time.length; i++) {
      const id = track[i]
      if (include.size && !include.has(id)) continue
      // Equal onsets alone share a column. Very high stacks continue in
      // another column with the same timestamp, never a truncated chord.
      if (!count || time[ordinals[first]] !== time[i] || heights[id] === 6) {
        for (let j = first; j < count; j++) heights[track[ordinals[j]]] = 0
        first = count
        starts[columns++] = first
      }
      heights[id]++
      ordinals[count++] = i
    }
    this.ordinals = ordinals.subarray(0, count)
    this.starts = starts.subarray(0, columns)
  }
  atTime(ms: number) {
    const at = lowerBound(this.score.time, ms + 0.0001)
    return Math.max(0, lowerBound(this.ordinals, at) - 1)
  }
  column(ordinal: number) {
    return Math.max(0, lowerBound(this.starts, ordinal + 1) - 1)
  }
  time(ordinal: number) {
    return this.score.time[this.ordinals[ordinal]]
  }
  event(ordinal: number) {
    const i = this.ordinals[ordinal],
      p = 8 + 16 * i
    const track = this.data.getUint16(p + 14, true)
    const start = this.data.getFloat64(p, true)
    const part = this.score.timing?.parts?.[track]
    return {
      index: i,
      track,
      start,
      held: this.score.keyMicros?.[i],
      duration: this.data.getUint32(p + 8, true),
      key: this.data.getUint8(p + 12),
      velocity: this.data.getUint8(p + 13),
      channel: part ? part.channel + 1 : undefined,
      bank: part ? originalBank(part, start / 1000) : undefined,
    }
  }
  page(firstColumn: number, amount: number): SourcePage {
    const times: number[] = [],
      continued: boolean[] = []
    const rows = new Map<number, SourceRow>()
    const lastColumn = Math.min(this.starts.length, firstColumn + amount)
    const first = this.starts[firstColumn] ?? 0
    const last = this.starts[lastColumn] ?? this.ordinals.length
    for (let j = firstColumn; j < lastColumn; j++) {
      const t = this.time(this.starts[j])
      times.push(t)
      continued.push(j > 0 && this.time(this.starts[j - 1]) === t)
    }
    for (let j = firstColumn; j < lastColumn; j++) {
      const t = times[j - firstColumn]
      const beat = this.grid.beat(t)
      const stop = this.starts[j + 1] ?? this.ordinals.length
      for (let k = this.starts[j]; k < stop; k++) {
        const ev = this.event(k)
        let row = rows.get(ev.track)
        if (!row) rows.set(ev.track, (row = { id: ev.track, count: 0, slots: times.map(() => []) }))
        row.count++
        row.slots[j - firstColumn].push({
          index: ev.index,
          pitch: ev.key,
          numberPitch: ev.key,
          hand: ev.key < 60 ? 1 : 2,
          value: duration(this.grid.beat(t + (ev.held ?? ev.duration) / 1000) - beat),
        })
      }
    }
    for (const row of rows.values())
      for (const slot of row.slots) slot.sort((a, b) => a.pitch - b.pitch || a.index - b.index)
    return { times, continued, first, last, rows: [...rows.values()].sort((a, b) => a.id - b.id) }
  }
  // Copy records and physical releases verbatim. Selected parts keep
  // their original IDs, timebase and program changes. A missing melodic
  // part must not turn an exported drum-only score into accompaniment.
  extract() {
    if (!this.ordinals.length) throw Error('请选择有音符的音轨')
    if (this.ordinals.length === this.score.key.length) return this.bytes
    const end = 8 + 16 * this.ordinals.length
    const physical = this.score.keyMicros
    const timing = this.score.timing
    const selected = new Set(this.tracks)
    const payload = timing
      ? new TextEncoder().encode(
          JSON.stringify({
            ...timing,
            parts: timing.parts
              ? Object.fromEntries(Object.entries(timing.parts).filter(([id]) => selected.has(+id)))
              : undefined,
          }),
        )
      : undefined
    const targetEnd = end + (payload ? payload.byteLength + 4 : 0)
    const out = new Uint8Array(targetEnd + (physical ? 4 * this.ordinals.length : 0)),
      input = new Uint8Array(this.bytes)
    out.set(input.subarray(0, 4))
    new DataView(out.buffer).setUint32(4, this.ordinals.length, true)
    this.ordinals.forEach((i, k) => out.set(input.subarray(8 + i * 16, 24 + i * 16), 8 + k * 16))
    if (payload) {
      new DataView(out.buffer).setUint32(end, payload.byteLength, true)
      out.set(payload, end + 4)
    }
    if (physical) {
      const view = new DataView(out.buffer)
      this.ordinals.forEach((i, k) => view.setUint32(targetEnd + k * 4, physical[i], true))
    }
    return out.buffer
  }
  async csv() {
    const chunks: BlobPart[] = [
      '\uFEFF序号,音轨,MIDI 通道,起始微秒,发声微秒,按键微秒,MIDI 音高,力度,音色编号\r\n',
    ]
    for (let i = 0; i < this.ordinals.length;) {
      const end = Math.min(i + 6000, this.ordinals.length)
      const rows: string[] = []
      for (; i < end; i++) {
        const n = this.event(i)
        rows.push(
          [n.index + 1, n.track, n.channel, n.start, n.duration, n.held, n.key, n.velocity, n.bank].join(
            ',',
          ),
        )
      }
      chunks.push(new TextEncoder().encode(rows.join('\r\n') + '\r\n'))
      if (this.ordinals.length > 30000) await new Promise((r) => setTimeout(r, 0))
    }
    return new Blob(chunks, { type: 'text/csv;charset=utf-8' })
  }
}

export function sourceTime(ms: number) {
  const b = Math.max(0, Math.round(ms))
  return (
    Math.floor(b / 60000) +
    ':' +
    String(Math.floor(b / 1000) % 60).padStart(2, '0') +
    '.' +
    String(b % 1000).padStart(3, '0')
  )
}
export const pageSize = (width: number) => clamp(Math.floor((width - 90) / 66), 3, 32)
