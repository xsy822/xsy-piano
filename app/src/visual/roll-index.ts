import type { TrackMix } from '../data/profile'
import { keyDuration, lowerBound, type Part, type Score } from '../music/model'
import { practiceMix, targets, type Practice, type FingerSelection } from '../music/practice'

interface Lane {
  key: number
  ids: number[]
  ends: number[]
  pressure: number[]
}
interface Options {
  horizon: number
  lightweight: boolean
  only?: Uint8Array
  training?: Part
  session?: Practice
}
type Visitor = (index: number, key: number, end: number, pressure: number) => void

// Groups belong to the score timeline, never to a camera frame. Seeking,
// scrolling and a change in GPU speed cannot reselect the notes on screen.
// A lane has no overlap, so a binary search finds *all* sounding keys even
// when a damper pedal is still holding thousands of earlier notes.
export class RollIndex {
  private lanes: Lane[] = []
  readonly count: number
  readonly focus?: FingerSelection
  constructor(
    readonly score: Score,
    mix: (id: number) => TrackMix,
    readonly options: Options,
  ) {
    const { time, track, length, velocity, playable } = score
    const { training, session, horizon, lightweight } = options
    const mixes: TrackMix[] = []
    for (const id of score.tracks) mixes[id] = mix(id)
    const lanes: Lane[] = Array.from({ length: 128 }, (_, key) => ({
      key,
      ids: [],
      ends: [],
      pressure: [],
    }))
    // Twelve fixed slices per horizon. Dense slices get a fixed number of
    // rows per pitch. A sparse slice keeps even short, individually timed notes.
    const span = horizon / 12
    const rows = lightweight ? 2 : 4
    const cap = rows * 88
    const pitches = new Uint8Array(time.length)
    const counts = new Uint32Array(1 + Math.floor(time[time.length - 1] / span))
    for (let i = 0; i < time.length; i++) {
      const m = mixes[track[i]]
      if (!m.show || (options.only && !options.only[i])) continue
      const key = score.key[i] + m.transpose
      if (key < 21 || key > 108) continue
      pitches[i] = key
      counts[Math.floor(time[i] / span)]++
    }
    if (session) this.focus = session
    else if (training === 'melody') {
      const preview = targets(
        score,
        { part: training, from: 0, to: score.end, window: 180, offset: 0, guide: 'wait', speed: 1 },
        mix,
      )
      this.focus = { selected: new Set(preview.map((n) => n.index)) }
    } else if (training)
      this.focus = { selected: { has: (i) => practiceMix(score, i, training, mixes[track[i]]) } }
    const target = (i: number) => this.focus?.selected.has(i)
    const weight = (i: number) =>
      (target(i) ? 2000 : 0) +
      (score.primary[i] ? 440 : 0) +
      (track[i] === score.melody ? 140 : 0) +
      (playable[i] ? 56 : 0) +
      velocity[i] +
      Math.min(length[i], 420) / 16
    const anchors = new Float64Array(128).fill(-Infinity)
    let count = 0
    for (let i = 0; i < time.length; i++) {
      const key = pitches[i]
      if (!key) continue
      const start = time[i],
        slice = Math.floor(start / span)
      const pressure = Math.min(1, Math.max(0, ((counts[slice] * 1000) / span - 90) / 490))
      const dense = counts[slice] > cap
      const lane = lanes[key],
        n = lane.ids.length - 1,
        previous = lane.ids[n]
      // The audio retains the full pedal release. In a massive controller
      // wash the roll shows attacks rather than an opaque wall of held keys.
      const held = Math.max(35, keyDuration(score, i))
      const duration =
        pressure > 0.65 && !target(i)
          ? Math.min(held, playable[i] || track[i] === score.melody ? 720 : 125 + velocity[i] * 1.1)
          : held
      const stop = start + duration
      const group =
        dense && Math.floor((start * rows) / span) === Math.floor((anchors[key] * rows) / span)
      if (n >= 0 && (group || start - anchors[key] < 9) && !(target(i) && target(previous))) {
        const coincident = start - time[previous] < 9
        // Never fuse two scored targets. Repeated notes share one colour
        // chosen by the player's part, melody, strength, then stable score order.
        if (weight(i) > weight(previous)) {
          lane.ids[n] = i
          lane.ends[n] = coincident ? Math.max(stop, lane.ends[n]) : stop
          lane.pressure[n] = pressure
        } else if (coincident) lane.ends[n] = Math.max(stop, lane.ends[n])
        continue
      }
      anchors[key] = start
      if (n >= 0) lane.ends[n] = Math.min(lane.ends[n], start)
      lane.ids.push(i)
      lane.ends.push(stop)
      lane.pressure.push(pressure)
      count++
    }
    this.count = count
    this.lanes = lanes.filter((l) => l.ids.length)
  }
  visit(now: number, horizon: number, visit: Visitor) {
    const time = this.score.time
    const first = lowerBound(time, now)
    const last = lowerBound(time, now + horizon)
    for (const { key, ids, ends, pressure } of this.lanes) {
      let k = lowerBound(ids, first)
      if (k && ends[k - 1] > now) k--
      for (; k < ids.length && ids[k] < last; k++) visit(ids[k], key, ends[k], pressure[k])
    }
  }
}
