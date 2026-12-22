import type { Guide, TrackMix, Settings } from '../data/profile'
import { clamp, lowerBound, type Part, type Score, type Judgment } from './model'

export const partNames: Record<Part, string> = {
  both: '双手',
  right: '右手',
  left: '左手',
  line: '自动跟旋律',
  numbers: '按当前简谱',
  melody: '固定轨高音',
  tracks: '自选音轨',
}
export const reductionNames: Record<Settings['reduction'], string> = {
  balanced: '自动精简',
  outline: '旋律＋低音',
  sparse: '保留骨干音',
  full: '全音符计分',
}

export function melodyCoverage(score: Score) {
  let found = 0,
    assigned = 0
  const melody = score.projection && score.line ? score.line : score.primary
  for (let i = 0; i < melody.length; i++) {
    if (!melody[i]) continue
    found++
    if (score.finger[i]) assigned++
  }
  return { found, assigned }
}

export interface FingerSelection {
  selected: { has(index: number): boolean }
}
export interface Target {
  index: number
  time: number
  key: number
  hit?: Judgment
}
export interface Drill {
  part: Part
  guide: Guide
  speed: number
  window: number
  from: number
  to: number
  offset: number
}
export function targets(
  score: Score,
  drill: Drill,
  mix: (track: number) => TrackMix,
  firstGroup = false,
) {
  const notes: Target[] = []
  const { from, to, part } = drill
  let melodyGroup = -Infinity
  const lastKey = new Float64Array(128).fill(-Infinity)
  for (let i = lowerBound(score.time, from); i < score.time.length && score.time[i] < to; i++) {
    // When scrubbing, stop as soon as the first chord is settled. A
    // fixed-track pickup may still move to a higher note in its 110 ms group.
    if (
      firstGroup &&
      notes.length &&
      score.time[i] > notes[0].time + 24 &&
      (part !== 'melody' || score.time[i] - melodyGroup >= 110)
    )
      break
    if (!score.playable[i]) continue
    const track = score.track[i]
    if (
      (part === 'left' && score.hand[i] !== 1) ||
      (part === 'right' && score.hand[i] !== 2) ||
      (part === 'tracks' && !mix(track).practice) ||
      (part === 'line' && !score.line?.[i]) ||
      (part === 'numbers' && !score.projection?.[i]) ||
      (part === 'melody' && track !== score.melody)
    )
      continue
    const key = score.key[i] + mix(track).transpose
    if (key < 21 || key > 108 || !score.velocity[i]) continue
    const time = score.time[i]
    if (time - lastKey[key] <= 24) continue
    lastKey[key] = time
    const previous = notes.at(-1)
    if (part === 'melody' && previous && time - melodyGroup < 110) {
      if (key > previous.key) {
        previous.index = i
        previous.key = key
        previous.time = time
      }
    } else {
      melodyGroup = time
      notes.push({ index: i, time, key })
    }
  }
  if (firstGroup && notes.length) return notes.filter((n) => n.time <= notes[0].time + 24)
  return notes
}
// Preview, printed numbers and pitch simplification must use the same
// subset as a graded session. Avoid constructing a score table on each hit.
export function printedTargets(
  score: Score,
  settings: Settings,
  mix: (id: number) => TrackMix,
  training: boolean,
  session?: Practice,
) {
  if (!training || !settings.targetSheet) return
  if (session) return session.selected
  const { part, guide, speed, window } = settings
  return new Set(
    targets(score, { from: 0, to: score.end, part, guide, speed, window, offset: 0 }, mix).map(
      (n) => n.index,
    ),
  )
}
export function practiceMix(score: Score, i: number, part: Part, track: TrackMix) {
  if (!score.playable[i]) return false
  switch (part) {
    case 'left':
      return score.hand[i] === 1
    case 'right':
      return score.hand[i] === 2
    case 'tracks':
      return track.practice
    case 'numbers':
      return !!score.projection?.[i]
    case 'line':
      return !!score.line?.[i]
    case 'melody':
      return score.track[i] === score.melody
    case 'both':
      return true
  }
}
export const judgments: Record<Judgment, string> = {
  perfect: '完美',
  good: '准确',
  late: '跟上了',
  miss: '漏音',
  wrong: '错音',
}
export class Practice {
  cursor = 0
  combo = 0
  best = 0
  waitingSince: number | null = null
  counts = { perfect: 0, good: 0, late: 0, miss: 0, wrong: 0 }
  last?: { type: Judgment; error: number; at: number }
  errors = new Map<number, number>()
  readonly selected: Map<number, Target>
  private muted: number[][] = Array.from({ length: 128 }, () => [])
  constructor(
    public notes: Target[],
    public drill: Drill,
  ) {
    this.selected = new Map()
    for (const n of notes) {
      this.selected.set(n.index, n)
      this.muted[n.key].push(n.time)
    }
  }
  // Suppress near-unison doubles from other tracks while the player supplies
  // the attack. The accompanying notes at other pitches remain audible.
  mutes(key: number, ms: number) {
    const times = this.muted[key]
    return !!times && times[lowerBound(times, ms - 24)] <= ms + 24
  }
  get done() {
    return this.cursor >= this.notes.length
  }
  get next() {
    return this.notes[this.cursor]
  }
  get waiting() {
    return this.waitingSince !== null
  }
  get hits() {
    return this.counts.perfect + this.counts.good + this.counts.late
  }
  get accuracy() {
    return Math.round((100 * this.hits) / Math.max(1, this.hits + this.counts.miss + this.counts.wrong))
  }
  get points() {
    const { perfect, good, late, wrong } = this.counts
    return Math.round(
      (100 * (perfect + 0.82 * good + 0.52 * late)) / Math.max(1, this.notes.length + wrong * 0.5),
    )
  }
  get stars() {
    return this.points >= 95 ? 3 : this.points >= 80 ? 2 : this.points >= 60 ? 1 : 0
  }
  get targets() {
    const current = this.next
    const result: Target[] = []
    if (current)
      for (let i = this.cursor; i < this.notes.length && this.notes[i].time <= current.time + 24; i++) {
        if (!this.notes[i].hit) result.push(this.notes[i])
      }
    return result
  }
  private mark(type: Judgment, error: number, wall: number, target?: Target) {
    this.last = { type, error, at: wall }
    this.counts[type]++
    if (type === 'wrong' || type === 'miss') {
      this.combo = 0
      const at = (target ?? this.next)?.time
      if (at !== undefined) this.errors.set(at, (this.errors.get(at) ?? 0) + 1)
    } else {
      this.combo++
      this.best = Math.max(this.combo, this.best)
    }
    if (target) {
      target.hit = type
      while (this.next?.hit) this.cursor++
      if (this.done || this.next.time > target.time + 24) this.waitingSince = null
    }
  }
  advance(position: number, wall: number) {
    if (this.done) return position
    if (this.drill.guide === 'wait') {
      if (position >= this.next.time) {
        if (!this.waiting) this.waitingSince = wall - (position - this.next.time) / this.drill.speed
        return this.next.time
      }
    } else {
      while (
        !this.done &&
        (position - this.next.time) / this.drill.speed - this.drill.offset > this.drill.window
      ) {
        this.mark('miss', 0, wall, this.next)
      }
    }
    return position
  }
  press(key: number, position: number, wall: number) {
    if (this.done) return
    const { guide, window, speed, offset } = this.drill
    // A waiting clock is frozen at the onset. Count real elapsed waiting
    // time once, so even a large latency calibration cannot lock a chord.
    const waited = this.waitingSince === null ? 0 : Math.max(0, wall - this.waitingSince)
    const adjusted = position + (waited - offset) * speed
    let candidate: Target | undefined
    let best = Infinity
    for (let i = this.cursor; i < this.notes.length; i++) {
      const note = this.notes[i]
      if (guide === 'wait' && note.time > this.next.time + 24) break
      const error = (adjusted - note.time) / speed
      if (error < -window && !this.waiting) break
      if (
        !note.hit &&
        note.key === key &&
        Math.abs(error) < Math.abs(best) &&
        (guide === 'wait' || error <= window)
      ) {
        candidate = note
        best = error
      }
    }
    if (!candidate) {
      this.mark('wrong', 0, wall)
      return
    }
    const abs = Math.abs(best)
    this.mark(
      abs <= window * 0.32 ? 'perfect' : abs <= window * 0.72 ? 'good' : 'late',
      Math.round(best),
      wall,
      candidate,
    )
    return candidate
  }
  hardest() {
    let best = -1,
      max = 0
    const buckets = new Map<number, number>()
    for (const [at, count] of this.errors) {
      const b = Math.floor(at / 4000)
      const value = (buckets.get(b) ?? 0) + count
      buckets.set(b, value)
      if (value > max) {
        max = value
        best = b
      }
    }
    return best < 0
      ? null
      : {
          from: clamp(best * 4000 - 1000, this.drill.from, this.drill.to),
          to: Math.min(this.drill.to, best * 4000 + 5000),
        }
  }
}
