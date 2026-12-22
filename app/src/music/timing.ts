import { lowerBound } from './model'

/** Milliseconds on the audio timeline, microseconds per MIDI quarter note. */
export interface MidiPart {
  channel: number
  name: string
  // Original zero-based GM program. Values outside the local sample bank
  // are still valid on an external MIDI device.
  programs: [ms: number, program: number][]
}
export interface Timing {
  parts?: Record<number, MidiPart>
  // An empty MIDI conductor track still has a time base. Mark synthetic
  // defaults so that the renderer can infer grouping without altering playback.
  implicitMeter?: true
  implicitTempo?: true
  signatures?: [ms: number, fifths: number, minor: number][]
  tempos: [ms: number, microseconds: number][]
  meters: [ms: number, numerator: number, denominator: number][]
}
export interface Meter {
  start: number
  beats: number
  unit: number
  length: number
}

export function validateTiming(value: unknown): Timing {
  const t = value as Timing
  if (
    !t ||
    !Array.isArray(t.tempos) ||
    !Array.isArray(t.meters) ||
    t.tempos[0]?.[0] !== 0 ||
    t.meters[0]?.[0] !== 0
  )
    throw Error('乐谱节拍信息不完整')
  for (const rows of [t.tempos, t.meters]) {
    let previous = -1
    for (const row of rows) {
      if (!Array.isArray(row) || !Number.isFinite(row[0]) || row[0] <= previous || row[0] > 90_000_000)
        throw Error('乐谱速度变化时间异常')
      previous = row[0]
      if (rows === t.tempos) {
        if (row.length !== 2 || !Number.isInteger(row[1]) || row[1] <= 0 || row[1] > 0xffffff)
          throw Error('乐谱拍速异常')
      } else if (
        row.length !== 3 ||
        !Number.isInteger(row[1]) ||
        row[1] < 1 ||
        row[1] > 255 ||
        ![1, 2, 4, 8, 16, 32, 64, 128].includes(row[2])
      )
        throw Error('乐谱拍号异常')
    }
  }
  if (
    (t.implicitMeter !== undefined && t.implicitMeter !== true) ||
    (t.implicitTempo !== undefined && t.implicitTempo !== true)
  )
    throw Error('乐谱节拍来源异常')
  if (t.signatures !== undefined) {
    if (!Array.isArray(t.signatures)) throw Error('调号标记异常')
    let previous = -1
    for (const row of t.signatures) {
      if (
        !Array.isArray(row) ||
        row.length !== 3 ||
        !Number.isFinite(row[0]) ||
        row[0] < 0 ||
        row[0] > 90_000_000 ||
        row[0] <= previous ||
        !Number.isInteger(row[1]) ||
        Math.abs(row[1]) > 7 ||
        ![0, 1].includes(row[2])
      )
        throw Error('调号标记异常')
      previous = row[0]
    }
  }
  if (t.parts !== undefined) {
    if (!t.parts || Array.isArray(t.parts) || typeof t.parts !== 'object')
      throw Error('MIDI 音轨信息无效')
    for (const [id, part] of Object.entries(t.parts)) {
      if (
        !/^(0|[1-9][0-9]{0,4})$/.test(id) ||
        Number(id) > 65535 ||
        !part ||
        !Number.isInteger(part.channel) ||
        part.channel < 0 ||
        part.channel > 15 ||
        typeof part.name !== 'string' ||
        part.name.length > 120 ||
        !Array.isArray(part.programs)
      )
        throw Error('MIDI 通道或音轨名称无效')
      let previous = -1
      for (const row of part.programs) {
        if (
          !Array.isArray(row) ||
          row.length !== 2 ||
          !Number.isFinite(row[0]) ||
          row[0] < 0 ||
          row[0] > 90_000_000 ||
          row[0] <= previous ||
          !Number.isInteger(row[1]) ||
          row[1] < 0 ||
          row[1] > 127
        )
          throw Error('MIDI 音色变化无效')
        previous = row[0]
      }
    }
  }
  return t
}

// Time is always absolute in the player. Layout alone needs the inverse
// piecewise-linear map from milliseconds to notated quarter notes.
export class BeatGrid {
  private times: number[] = []
  private quarters: number[] = []
  private msPerQuarter: number[] = []
  private meterStarts: number[] = []
  readonly meters: Meter[] = []
  constructor(
    fallbackMs: number,
    beats: number,
    unit: number,
    tempos?: Timing['tempos'],
    meters?: Timing['meters'],
    phase = 0,
  ) {
    for (const [time, us] of tempos ?? [[0, fallbackMs * 1000]]) {
      const at = this.times.length ? this.beat(time) : 0
      this.times.push(time)
      this.quarters.push(at)
      this.msPerQuarter.push(us / 1000)
    }
    for (const [time, n, d] of meters ?? [[0, beats, unit]]) {
      const start = this.beat(time) + (!meters ? phase : 0)
      this.meterStarts.push(start)
      this.meters.push({ start, beats: n, unit: d, length: (4 * n) / d })
    }
  }
  private index(starts: number[], value: number) {
    return Math.max(0, lowerBound(starts, value + 1e-7) - 1)
  }
  beat(ms: number) {
    const i = this.index(this.times, ms)
    return this.quarters[i] + (ms - this.times[i]) / this.msPerQuarter[i]
  }
  ms(quarter: number) {
    const i = this.index(this.quarters, quarter)
    return this.times[i] + (quarter - this.quarters[i]) * this.msPerQuarter[i]
  }
  durationAt(ms: number) {
    return this.msPerQuarter[this.index(this.times, ms)]
  }
  meter(quarter: number) {
    return this.meters[this.index(this.meterStarts, quarter)]
  }
  bar(quarter: number) {
    const m = this.meter(quarter)
    return m.start + Math.floor((quarter - m.start) / m.length + 1e-6) * m.length
  }
  // Eighth-note beams follow the real pulse in compound meters.
  group(quarter: number) {
    const m = this.meter(quarter)
    const bar = this.bar(quarter)
    const step = 4 / m.unit
    if (m.unit >= 8 && m.beats >= 5 && m.beats % 2 === 1 && m.beats % 3 !== 0) {
      // Without an explicit beaming convention group 5/8 as 2+3 and
      // 7/8 as 2+2+3. Avoid stranding the last eighth on its own.
      const last = bar + (m.beats - 3) * step
      if (quarter + 1e-6 >= last) return last
    }
    const span = (m.unit < 8 ? 1 : m.beats % 3 === 0 ? 3 : 2) * step
    return bar + Math.floor((quarter - bar + 1e-6) / span) * span
  }
  barlines(firstMs: number, lastMs: number, emit: (ms: number, changed: Meter | undefined) => void) {
    const from = this.beat(firstMs),
      to = this.beat(lastMs)
    let rendered = 0
    for (let i = this.index(this.meterStarts, from); i < this.meters.length && rendered < 280; i++) {
      const m = this.meters[i]
      const end = Math.min(to, this.meterStarts[i + 1] ?? Infinity)
      const start = m.start + Math.max(0, Math.ceil((from - m.start) / m.length - 1e-7)) * m.length
      // A new signature may start before the next complete bar.
      if (m.start > to) break
      if (start >= end) continue
      const stride = Math.max(1, Math.ceil((end - start) / m.length / 150))
      for (let q = start; q < end && rendered < 280; q += m.length * stride) {
        emit(this.ms(q), q === m.start && i > 0 ? m : undefined)
        rendered++
      }
    }
  }
}
