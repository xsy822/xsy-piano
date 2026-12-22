import type { Profile, Tuning } from '../data/profile'
import type { Score } from './model'

export function activeTuning(user: Profile, song: string): Tuning {
  return user.settings.keepTuning ? user.settings.commonTuning : (user.ensembles[song] ?? {})
}
export const pitchClass = (n: number) => ((n % 12) + 12) % 12
export const closest = (n: number) => pitchClass(n + 5) - 5

// Estimate the major-scale *do* used by numbered music (also the relative
// major in a minor song). It is an optional reading aid, never metadata.
const estimates = new WeakMap<Score, number | null>()
export function estimateDo(score: Score) {
  if (estimates.has(score)) return estimates.get(score)!
  const bins = new Float64Array(12)
  let total = 0
  const { key, track, velocity, length, playable, melody } = score
  for (let i = 0; i < key.length; i++) {
    if (!velocity[i] || score.timing?.parts?.[track[i]]?.channel === 9) continue
    // Cap extended pedal notes and avoid letting decorative black MIDI
    // clusters drown out the chosen melody and the playable reduction.
    const weight =
      (0.4 + velocity[i] / 127) *
      Math.min(1, Math.max(70, length[i]) / 280) *
      (track[i] === melody ? 2 : 1) *
      (playable[i] ? 1 : score.peak > 160 ? 0.045 : 0.6)
    bins[key[i] % 12] += weight
    total += weight
  }
  let best = 0,
    value = -Infinity,
    inside = 0
  for (let root = 0; root < 12; root++) {
    let hit = 0
    for (const d of [0, 2, 4, 5, 7, 9, 11]) hit += bins[(root + d) % 12]
    const score = hit + 0.14 * bins[root] + 0.07 * bins[(root + 7) % 12] + 0.065 * bins[(root + 9) % 12]
    if (score > value) {
      value = score
      best = root
      inside = hit
    }
  }
  const guess =
    total && inside > 0.74 * total && bins.filter((x) => x > total * 0.01).length >= 3 ? best : null
  estimates.set(score, guess)
  return guess
}

export function tuningFor(user: Profile, song: string, score?: Score) {
  const preset = activeTuning(user, song)
  const { master, tonic } = user.settings
  const base = preset.transpose ?? master.transpose
  const offset =
    preset.numberOffset ?? (preset.transpose != null ? 0 : master.labelShift - master.transpose)
  const written = pitchClass(tonic - offset)
  const mode = preset.mode ?? 'linked'
  const concert = preset.concert ?? 0
  const guess = mode === 'fixed' && preset.automatic && score ? estimateDo(score) : null
  const source = guess == null ? written : pitchClass(guess + base)
  const reading = closest(written - source)
  const shift =
    mode === 'fixed'
      ? closest(concert - source) + 12 * (preset.register ?? 0)
      : mode === 'sound'
        ? (preset.offset ?? 0)
        : 0
  return {
    mode,
    base,
    offset,
    concert,
    source,
    reading,
    shift,
    sounding: pitchClass(source + shift),
    guess,
  }
}
