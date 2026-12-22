import type { TrackMix } from '../data/profile'
import { bankAt } from '../music/ensemble'
import { lowerBound, type Score } from '../music/model'
import type { Practice } from '../music/practice'

// Window boundaries are on the score, not the (sometimes irregular) main
// thread tick. No onset is quantised: the chosen notes keep their real time.
const windowMs = 24
export function scheduleUntil(limit: number, rate: number) {
  const span = windowMs * rate
  return Math.floor(limit / span) * span
}

export interface Attack {
  i: number
  key: number
  track: number
  mix: TrackMix
  bank: number
  out: boolean
  local: boolean
  priority: number
}
type Options = {
  local: boolean
  output: boolean
  session?: Practice
  only?: Uint8Array
}

// At overload, favour the tune and distinct, audible attacks. A loud mass
// of notes on one track cannot crowd out quieter accompanying instruments.
function balance(candidates: Attack[], budget: number) {
  if (candidates.length <= budget) return candidates
  const byTrack = new Map<number, Attack>()
  let bass: Attack | undefined
  for (const a of candidates) {
    const best = byTrack.get(a.track)
    if (!best || best.priority < a.priority) byTrack.set(a.track, a)
    if (a.key >= 21 && a.key <= 51 && (!bass || a.priority - a.key > bass.priority - bass.key)) bass = a
  }
  for (const a of byTrack.values()) a.priority += 48
  if (bass) bass.priority += 56
  candidates.sort((a, b) => b.priority - a.priority || a.i - b.i)
  return candidates.slice(0, budget)
}

export class AttackPlanner {
  private onsets = new Map<number, number>()
  private timbres = new Map<number, number>()
  clear() {
    this.onsets.clear()
    this.timbres.clear()
  }
  play(
    score: Score,
    from: number,
    until: number,
    rate: number,
    mix: (track: number) => TrackMix,
    options: Options,
    emit: (a: Attack) => void,
  ) {
    if (!options.local && !options.output) return
    const time = score.time,
      parts = score.timing?.parts
    const step = rate * windowMs
    const cache = new Map<number, TrackMix>()
    const keys = new Map<number, Attack>()
    const normal: Attack[] = []
    for (let start = from; start < until;) {
      const at = time[start],
        edge = (Math.floor(at / step) + 1) * step
      let end = start + 1
      if (end < until && time[end] < edge) end = Math.min(until, lowerBound(time, edge))
      // A high global peak need not change a quiet passage, or the sound
      // of two instruments playing in unison outside the overload.
      const nearby =
        score.peak >= 72 ? lowerBound(time, at + 120 * rate) - lowerBound(time, at - 96 * rate) : 0
      const crowded = nearby >= 72
      const budget = nearby > 144 ? 12 : 16
      keys.clear()
      normal.length = 0
      // Guard against pathological files containing millions of events
      // on a single tick without slowing seeks or producing a catch-up burst.
      const stride = Math.max(1, Math.ceil((end - start) / 4096))
      // Read one byte for skipped events so a quiet lead on a crowded tick
      // is still considered even if its ordinal falls between sampled rows.
      for (let i = start; i < end; i++) {
        if (options.only ? !options.only[i] : stride > 1 && (i - start) % stride && !score.primary[i])
          continue
        const track = score.track[i]
        let m = cache.get(track)
        if (!m) cache.set(track, (m = mix(track)))
        const written = score.key[i] + m.transpose
        const key = written + (m.soundShift ?? 0)
        const local = options.local && m.audio,
          out = options.output && m.midi
        if (
          key < 0 ||
          key > 127 ||
          (!local && !out) ||
          !m.volume ||
          !score.velocity[i] ||
          options.session?.mutes(written, time[i])
        )
          continue
        const part = parts?.[track]
        const bank = bankAt(part, time[i], m, !local)
        const voice = track * 128 + key
        if (time[i] - (this.onsets.get(voice) ?? -Infinity) < (crowded ? 24 : 9) * rate) continue
        const a: Attack = { i, key, track, mix: m, bank, out, local, priority: 0 }
        if (!crowded) {
          normal.push(a)
          continue
        }
        const id = bank * 128 + key
        if (time[i] - (this.timbres.get(id) ?? -Infinity) < 22 * rate) continue
        a.priority =
          score.velocity[i] * Math.min(1.35, m.volume) +
          (score.primary[i] ? 340 : 0) +
          (track === score.melody ? 95 : 0) +
          (score.playable[i] ? 42 : 0) +
          Math.min(18, score.length[i] * 0.08) -
          (key < 21 || key > 108 ? 45 : 0)
        const previous = keys.get(id)
        if (!previous || a.priority > previous.priority) keys.set(id, a)
      }
      const chosen = crowded
        ? balance(Array.from(keys.values()), budget).sort((a, b) => a.i - b.i)
        : normal
      for (const a of chosen) {
        const id = a.track * 128 + a.key,
          t = time[a.i]
        if (t - (this.onsets.get(id) ?? -Infinity) < 9 * rate) continue
        if (this.onsets.size > 32768) this.onsets.clear()
        this.onsets.set(id, t)
        this.timbres.set(a.bank * 128 + a.key, t)
        emit(a)
      }
      start = end
    }
  }
}
