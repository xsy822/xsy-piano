import type { Settings } from '../data/profile'
import { MAX_VOICES, type Notes } from './model'
import type { BeatGrid } from './timing'
import { rhythmFor } from './rhythm'

type Mode = Settings['numberMode']
export interface Projection {
  mode: Mode
  accompaniment?: boolean
  bpm: number
  labels: Record<number, number>
  fallback: number
}

// Accompaniment is a listening preference. A lesson always derives both
// the hands and the judgement from its explicit practice part.
export function withAccompaniment(s: Settings, training = false) {
  if (training) return false
  if (s.numberMode === 'voices') return s.voiceHands === 'both'
  return (
    s.numberMode === 'adaptive' &&
    (s.melodyHands === 'both' || (s.melodyHands === 'auto' && s.sheet === 'jianpu'))
  )
}

export function sourceFor(s: Settings, training = false) {
  if (training) {
    if (s.part === 'numbers' || (s.part === 'line' && s.numberMode === 'adaptive' && s.targetSheet))
      return 'numbers'
    return 'practice'
  }
  return s.numberMode === 'piano' ? 'hands' : 'numbers'
}

export const splitHands = (mode: Mode) => mode === 'separate' || mode === 'piano'

export function windowFor(time: Float64Array, i: number, grid: BeatGrid) {
  const local = grid.durationAt(time[i])
  const dense = i + 20 < time.length && time[i + 20] - time[i] < 350
  const span = dense
    ? Math.min(125, Math.max(24, local * 0.24))
    : Math.min(36, Math.max(24, local * 0.06))
  return { dense, stop: time[i] + span }
}

export function voiceIds(eligible: number[], melody: number, chosen?: number[]) {
  const allowed = new Set(eligible)
  const selected = chosen && [...new Set(chosen.filter((k) => allowed.has(k)))].slice(0, MAX_VOICES)
  if (selected?.length) return selected
  return [melody, ...eligible.filter((k) => k !== melody)]
    .filter((k) => eligible.includes(k))
    .slice(0, 2)
}

export function laneOf(mode: Mode, voices: number[] | undefined, track: number, hand: number) {
  if (voices) return voices.indexOf(track)
  return splitHands(mode) && hand === 1 ? 1 : 0
}

// Store a 1-based lane per selected event. Zero means background. No synthetic
// pitch, time or octave is introduced, even for a one-note desk.
export function projectNumbers(
  notes: Notes,
  option: Projection,
  lead: number,
  melody: Uint8Array,
  candidates: Set<number>,
  shift: (track: number) => number,
  chosen?: number[],
  hands?: Uint8Array,
) {
  const { time, velocity, key, track } = notes
  const labels = new Uint8Array(key.length)
  if (option.mode === 'adaptive') {
    for (let i = 0; i < key.length; i++) if (melody[i] && candidates.has(track[i])) labels[i] = 1
    return labels
  }
  const { grid } = rhythmFor(notes, { bpm: option.bpm })
  const voices =
    option.mode === 'voices'
      ? voiceIds(
          [...candidates].sort((a, b) => a - b),
          lead,
          chosen,
        )
      : undefined
  const lanes = voices && new Map(voices.map((id, lane) => [id, lane]))
  const count = voices?.length ?? (splitHands(option.mode) ? 2 : 1)
  const winners = new Int32Array(count),
    height = new Int16Array(count)
  for (let i = 0; i < time.length;) {
    const { stop } = windowFor(time, i, grid)
    winners.fill(-1)
    while (i < time.length && time[i] <= stop) {
      const j = i++,
        t = track[j]
      if (!velocity[j] || !candidates.has(t) || (option.mode === 'melody' && lead !== t)) continue
      const k = key[j] + shift(t)
      if (k < 21 || k > 108) continue
      const lane = lanes ? (lanes.get(t) ?? -1) : laneOf(option.mode, undefined, t, hands?.[j] ?? 2)
      if (lane < 0) continue
      const printed = key[j] + (option.labels[t] ?? option.fallback)
      if (
        winners[lane] < 0 ||
        (option.mode === 'lowest' ? printed < height[lane] : printed > height[lane])
      ) {
        height[lane] = printed
        winners[lane] = j
      }
    }
    for (let lane = 0; lane < count; lane++) if (winners[lane] >= 0) labels[winners[lane]] = lane + 1
  }
  return labels
}
