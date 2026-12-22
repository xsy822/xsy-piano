import { clamp, keyDuration, type Notes } from './model'
import { BeatGrid } from './timing'

// Original JSON retains real time only. Estimate a pulse using onset spacing,
// allowing common subdivisions, including triplets, and small timing deviations.
export function estimateBeat(times: Float64Array) {
  const histogram = new Map<number, number>()
  let previous = times[0]
  for (let i = 1; i < times.length && i < 12000; i++) {
    const gap = times[i] - previous
    if (gap < 45) continue
    previous = times[i]
    if (gap > 1750) continue
    const bin = Math.round(gap / 2) * 2
    histogram.set(bin, (histogram.get(bin) ?? 0) + 1)
  }
  const top = [...histogram].sort((a, b) => b[1] - a[1]).slice(0, 30)
  let best = -Infinity,
    bpm = 120
  const ratios = [
    [0.125, 0.48],
    [1 / 6, 0.52],
    [0.25, 0.83],
    [1 / 3, 0.72],
    [0.5, 1],
    [2 / 3, 0.73],
    [0.75, 0.85],
    [1, 1.08],
    [1.5, 0.8],
    [2, 0.87],
    [3, 0.66],
    [4, 0.6],
  ]
  for (let candidate = 48; candidate <= 196; candidate++) {
    let total = 0
    for (const [delta, count] of top) {
      const interval = (delta * candidate) / 60000
      let value = 0
      for (const [ratio, weight] of ratios) {
        const error = Math.abs(interval - ratio) / (0.022 + ratio * 0.021)
        value = Math.max(value, weight / (1 + error * error))
      }
      total += value * count
    }
    const weight = total * (1 - 0.16 * ((candidate - 112) / 100) ** 2)
    if (weight > best) {
      best = weight
      bpm = candidate
    }
  }
  return best > 0 ? 60000 / bpm : 500
}

interface RhythmInput {
  bpm?: number
  beats?: number
  beatUnit?: number
  useMeter?: boolean
  forceEstimate?: boolean
}

export interface Rhythm {
  grid: BeatGrid
  beatMs: number
  source: 'score' | 'estimate' | 'reference' | 'manual'
  tempoSource: 'score' | 'estimate' | 'reference' | 'manual'
  confidence: number
}

type Pulse = { slot: number; weight: number; low: number; notes: number }
type Estimate = { beats: number; unit: number; offset: number; support: number; scale?: number }
const reference: Estimate = { beats: 4, unit: 4, offset: 0, support: 0 }

// Measure accents on an eighth-note lattice. Pool the voices of a chord;
// repeated drum attacks on MIDI channel 10 still carry metrical information.
// The lattice is used for grouping only. Onsets keep their recorded positions.
function accents(notes: Notes, grid: BeatGrid) {
  const { time, velocity, key } = notes
  const out: Pulse[] = []
  const first = grid.beat(time[0])
  const gaps: number[] = []
  let prev = -Infinity
  for (let i = 0; i < time.length && i < 48000 && out.length < 4608;) {
    const at = time[i],
      start = grid.beat(at),
      slot = (start - first) * 2
    if (slot > 2200) break
    let loud = 0,
      count = 0,
      lowest = 128,
      held = 0,
      drum = 0
    let j = i
    while (j < time.length && time[j] - at <= Math.min(33, grid.durationAt(at) * 0.09)) {
      const k = j++
      if (!velocity[k]) continue
      if (notes.timing?.parts?.[notes.track[k]]?.channel === 9) {
        drum = Math.max(drum, key[k] === 35 || key[k] === 36 ? 0.82 : 0.2)
        continue
      }
      count++
      lowest = Math.min(lowest, key[k])
      held = Math.max(held, keyDuration(notes, k))
      loud = Math.max(loud, velocity[k])
    }
    i = j
    if (!count && !drum) continue
    const weight =
      0.26 +
      loud / 105 +
      Math.min(3, count - 1) * 0.27 +
      Math.min(1.2, held / grid.durationAt(at)) * 0.44 +
      (lowest < 57 ? 0.57 : lowest < 64 ? 0.22 : 0) +
      drum
    out.push({ slot, weight, low: lowest, notes: count })
    const gap = slot - prev
    const aligned = Math.round(gap * 2) / 2
    if (aligned >= 0.5 && aligned <= 8 && Math.abs(gap / aligned - 1) < 0.026) gaps.push(gap / aligned)
    prev = slot
  }
  gaps.sort((a, b) => a - b)
  const correction = gaps.length > 18 ? gaps[Math.floor(gaps.length / 2)] : 1
  return { out, first, correction }
}

// Local pulse intervals still carry useful information in a rubato
// recording where a single tempo for the whole piece drifts off the beat.
// Require several complete bass/chord/chord cycles, not a lone triplet.
function bassPulse(notes: Notes) {
  type Hit = { t: number; low: number; high: number }
  const tracks = new Map<number, Hit[]>()
  const { time, key, velocity, track } = notes
  for (let i = 0; i < Math.min(time.length, 22000); i++) {
    const id = track[i]
    if (!velocity[i] || key[i] > 100 || notes.timing?.parts?.[id]?.channel === 9) continue
    let hits = tracks.get(id)
    if (!hits) tracks.set(id, (hits = []))
    if (hits.length > 1800) continue
    const h = hits.at(-1)
    if (!h || time[i] - h.t > 37) hits.push({ t: time[i], low: key[i], high: key[i] })
    else {
      h.low = Math.min(h.low, key[i])
      h.high = Math.max(h.high, key[i])
    }
  }
  let best: { period: number; at: number; cycles: number; support: number } | undefined
  for (const hits of tracks.values()) {
    const gaps: number[] = []
    let at = 0,
      previous = -1,
      streak = 0,
      longest = 0
    for (let i = 0; i + 3 < hits.length; i++) {
      const a = hits[i],
        b = hits[i + 1],
        c = hits[i + 2],
        d = hits[i + 3]
      // The offbeats may be the same dyad a semitone above the bass,
      // or two copies of a single note an octave higher. Require the
      // latter pattern to be low, clear and very nearly repeated.
      const low = Math.min(b.low, c.low)
      const repeated = a.high === a.low && b.low === c.low && b.high === c.high
      const pair = b.high - b.low >= 2 && c.high - c.low >= 2
      const bassOctave =
        a.low <= 52 && low - a.low >= 8 && d.low <= low - 5 && Math.abs(b.low - c.low) <= 2
      if (
        a.low > 60 ||
        Math.abs(b.low - c.low) > 4 ||
        (!pair && !bassOctave) ||
        low - a.low < (pair && repeated ? 1 : 4) ||
        d.low > low - (repeated ? 1 : 2)
      )
        continue
      const mean = (d.t - a.t) / 3
      if (
        mean < 165 ||
        mean > 970 ||
        Math.max(Math.abs(b.t - a.t - mean), Math.abs(c.t - b.t - mean), Math.abs(d.t - c.t - mean)) >
          mean * 0.23
      )
        continue
      if (!gaps.length) at = a.t
      gaps.push(mean)
      streak = i === previous + 3 ? streak + 1 : 1
      longest = Math.max(longest, streak)
      previous = i
    }
    const cycles = gaps.length
    if (cycles < 5 || longest < 3 || cycles * 3 < hits.length * 0.19 || (best && best.cycles >= cycles))
      continue
    gaps.sort((a, b) => a - b)
    best = {
      period: gaps[cycles >> 1],
      at,
      cycles,
      support: clamp((cycles * 3) / hits.length + 0.12, 0.33, 0.95),
    }
  }
  return best
}

// Compare bar-length repetition of loudness, bass, note count and long notes.
// Compare both adjacent bars and the bar against its own half. Thus a regular
// pulse alone is not evidence of triple meter, or of arbitrarily long bars.
function inferMeter(notes: Notes, grid: BeatGrid, calibrate: boolean) {
  const { out, first, correction } = accents(notes, grid)
  if (out.length < 8) return reference
  const scale = calibrate ? correction : 1
  const size = Math.ceil(out.at(-1)!.slot / scale) + 1
  if (size < 12) return reference
  const energy = new Float32Array(size)
  const lows = new Uint8Array(size).fill(128)
  const types = new Uint8Array(size)
  for (const a of out) {
    const center = a.slot / scale,
      k = Math.round(center)
    if (Math.abs(k - center) > 0.275) continue
    energy[k] = Math.max(energy[k], a.weight)
    lows[k] = Math.min(lows[k], a.low)
    types[k] = Math.max(types[k], Math.min(4, a.notes))
  }
  let sum = 0
  for (let i = 0; i < size; i++) sum += energy[i]
  if (!sum) return reference
  // Half-beat alternation is common to every simple meter. Subtract its
  // local mean before comparing the recurrence of longer accent patterns.
  const contrast = new Float32Array(size)
  for (let start = 0; start < size; start += 48) {
    const end = Math.min(size, start + 48)
    for (let side = 0; side < 2; side++) {
      let mean = 0,
        n = 0
      for (let k = start + side; k < end; k += 2) {
        mean += energy[k]
        n++
      }
      for (let k = start + side; k < end; k += 2) contrast[k] = energy[k] - mean / n
    }
  }
  const correlations = new Map<number, number>()
  function repetition(span: number) {
    if (correlations.has(span)) return correlations.get(span)!
    let power = 0,
      product = 0,
      like = 0,
      used = 0
    for (let j = span; j < size; j++) {
      const a = contrast[j],
        b = contrast[j - span]
      product += a * b
      power += a * a + b * b
      if (lows[j] === 128 && lows[j - span] === 128) continue
      used++
      if (lows[j] === 128 || lows[j - span] === 128) continue
      const distance = Math.abs(lows[j] - lows[j - span])
      like += Math.max(0, 1 - distance / 12) * 0.56 + Number(types[j] === types[j - span]) * 0.44
    }
    const result =
      power / (sum + 0.001) < 0.00055
        ? 0
        : ((2 * product) / Math.max(0.01, power)) * 0.8 + (like / Math.max(1, used) - 0.55) * 0.2
    correlations.set(span, result)
    return result
  }
  // Establish both the downbeat and whether the six subdivisions are
  // felt as three simple beats or two compound ones.
  function grouping(span: number) {
    const bins = new Float64Array(span)
    for (let j = 0; j < size; j++) bins[j % span] += energy[j]
    let offset = 0,
      best = -Infinity
    for (let j = 0; j < span; j++) {
      const n = bins[j] + (span === 8 ? bins[(j + 4) % span] * 0.16 : 0)
      if (n > best) {
        offset = j
        best = n
      }
    }
    const weight = (k: number) => bins[(offset + k) % span]
    const peak = weight(0)
    let on = 0,
      off = 0
    for (let j = 0; j < span; j++) {
      if (j % 3) off += weight(j)
      else on += weight(j)
    }
    const compound =
      span % 3 === 0 &&
      weight(3) > 0.46 * peak &&
      on * 2 > off * 1.16 &&
      weight(3) > (weight(2) + weight(4)) * 0.56
    const sameSide = Array.from(bins).filter((_, i) => i % 2 === offset % 2)
    const avg = sameSide.reduce((a, b) => a + b, 0) / sameSide.length
    return { offset, compound, accent: clamp((peak - avg) / Math.max(0.01, avg), 0, 1) }
  }
  const four = repetition(8),
    two = repetition(4),
    triple = repetition(6)
  const even = Math.max(four, two - 0.025)
  const group3 = grouping(6)
  const advantage = (n: number) => repetition(n) + 0.17 * grouping(n).accent
  let span = 8
  if (triple > 0.075 && advantage(6) > even + 0.09) span = 6
  else if (two > 0.16 && two >= four - 0.025 && grouping(4).accent > 0.075) span = 4
  else if (group3.compound && repetition(3) > 0.24 && repetition(3) > even + 0.15) span = 6
  // Irregular groupings require strong support over several bars.
  for (const n of [10, 14, 9, 12, 7, 5]) {
    if (size < n * 5 || repetition(n) < 0.42 || repetition(n) < repetition(span) + 0.24) continue
    if (n === 9 && !grouping(n).compound) continue
    if (n === 12 && (!grouping(n).compound || repetition(n) < triple + 0.23)) continue
    span = n
  }
  if (
    span === 6 &&
    size >= 36 &&
    repetition(9) > triple + 0.07 &&
    repetition(9) > 0.51 &&
    grouping(9).compound
  )
    span = 9
  if (
    span === 6 &&
    size >= 48 &&
    repetition(12) > triple + 0.095 &&
    repetition(12) > 0.54 &&
    grouping(12).compound
  )
    span = 12
  // When the pulse estimator has chosen the eighth note instead of the
  // quarter, a waltz repeats at 12 and 24 slots. Require both periods to
  // beat their duple counterparts, with a clear accent and plausible
  // tempo. Never halve an authored or manually chosen tempo.
  let half = false
  if (
    calibrate &&
    size >= 72 &&
    grid.durationAt(0) * scale <= 515 &&
    (span === 4 || span === 8) &&
    !grouping(12).compound &&
    grouping(12).accent > 0.1
  ) {
    const one = repetition(12),
      twoBars = repetition(24)
    const duple = Math.max(four, repetition(16))
    if (
      one > 0.21 &&
      twoBars > 0.19 &&
      one > Math.max(duple, two, triple) + 0.115 &&
      twoBars > duple + 0.09
    ) {
      span = 12
      half = true
    }
  }
  const { offset, compound, accent } = grouping(span)
  const support = clamp(repetition(span) * 0.8 + accent * 0.5, 0, 1)
  if (support < 0.095 || size < span * 2) return reference
  const eighths = span % 2 || (span % 3 === 0 && compound)
  const unit = eighths ? 8 : 4
  const beats = eighths ? span : span / 2
  let anchor = (first / scale + offset * 0.5) % (span * 0.5)
  if (anchor > span * 0.25) anchor -= span * 0.5
  if (Math.abs(anchor) < 0.09) anchor = 0
  if (half) return { beats: 3, unit: 4, offset: anchor / 2, support, scale: scale * 2 }
  return { beats, unit, offset: anchor, support, scale }
}

const cache = new WeakMap<Notes, { key: string; rhythm: Rhythm }>()
export function rhythmFor(notes: Notes, settings: RhythmInput = {}): Rhythm {
  const { bpm = 0, beats = 4, beatUnit = 4, useMeter = true, forceEstimate = false } = settings
  const key = [bpm, beats, beatUnit, useMeter, forceEstimate].join('/')
  const saved = cache.get(notes)
  if (saved?.key === key) return saved.rhythm
  const timing = notes.timing
  const tempos = bpm ? undefined : timing?.tempos
  let ms = bpm ? 60000 / bpm : tempos ? tempos[0][1] / 1000 : estimateBeat(notes.time)
  const original = timing && !timing.implicitMeter && !forceEstimate
  const meters = useMeter && original ? timing!.meters : undefined
  // Keep the same inferred tempo when only the meter is overridden.
  // Correct small rounding errors of the pulse estimate before drawing
  // bars across a long score. Never rescale a conductor time map.
  const inferTempo = !bpm && !timing
  let estimate: Estimate | undefined
  if ((useMeter && !meters) || inferTempo) {
    const pattern = inferMeter(notes, new BeatGrid(ms, 4, 4, tempos), inferTempo)
    if (inferTempo) ms *= pattern.scale ?? 1
    if (useMeter) estimate = pattern
    const bass = bassPulse(notes)
    if (bass) {
      if (inferTempo) ms = bass.period < 240 ? bass.period * 2 : bass.period
      const beatGrid = new BeatGrid(ms, 4, 4, tempos)
      const unit = bass.period / beatGrid.durationAt(bass.at) < 0.69 ? 8 : 4
      const length = 12 / unit
      const phase = beatGrid.beat(bass.at) % length
      if (useMeter)
        estimate = {
          beats: 3,
          unit,
          offset: Math.min(phase, length - phase) < 0.12 ? 0 : phase,
          support: bass.support,
        }
    }
  }
  const grid = new BeatGrid(
    ms,
    estimate?.beats ?? beats,
    estimate?.unit ?? beatUnit,
    tempos,
    meters,
    estimate?.offset,
  )
  const rhythm: Rhythm = {
    grid,
    beatMs: ms,
    confidence: estimate?.support ?? 1,
    source: meters ? 'score' : !useMeter ? 'manual' : estimate?.support ? 'estimate' : 'reference',
    tempoSource: bpm ? 'manual' : !timing ? 'estimate' : timing.implicitTempo ? 'reference' : 'score',
  }
  cache.set(notes, { key, rhythm })
  return rhythm
}
