import { clamp, keyDuration, type Notes } from './model'
import { phraseEvidence } from './phrasing'

interface Step {
  i: number
  value: number
  previous?: Step
}

// Second pass after finding the active part. Each time group offers several
// pitches *and silence*. A short, bright ornament does not have to replace a
// sustained inner voice. A small beam keeps alternatives across later beats.
export function melodicContour(
  notes: Notes,
  heads: number[],
  siblings: Int32Array,
  mixed: Set<number>,
  pitch: (i: number) => number,
  pulse: number,
  core: boolean,
  selected: Uint8Array,
  forced: Uint8Array,
) {
  const { time, track, velocity } = notes
  const { rests, turns } = phraseEvidence(notes, heads, siblings, mixed, pitch, pulse, core)
  const register = heads.map((h) => {
    let lead = h
    for (let i = siblings[h]; i >= 0; i = siblings[i]) {
      const delta = pitch(h) - pitch(i)
      if (delta < 0 || delta > 14 || keyDuration(notes, i) < pulse * 0.175) continue
      if (
        keyDuration(notes, h) < pulse * 0.105 &&
        keyDuration(notes, i) > 2 * keyDuration(notes, h) &&
        (lead === h || pitch(i) > pitch(lead))
      )
        lead = i
    }
    return pitch(lead)
  })
  let paths: Step[] = []
  let previous = -1
  const finish = () => {
    for (let p: Step | undefined = paths[0]; p; p = p.previous) selected[p.i] = 1
    paths = []
  }
  for (let j = 0; j < heads.length; j++) {
    const h = heads[j],
      id = track[h],
      at = time[h]
    if (
      forced[h] ||
      rests[j] ||
      (previous >= 0 && (id !== track[previous] || at - time[previous] > pulse * 5))
    )
      finish()
    previous = h
    if (forced[h] || rests[j]) continue
    const multi = mixed.has(id)
    const pitches: number[] = [],
      levels: number[] = [],
      intervals: number[] = [],
      holds: number[] = []
    const left = Math.max(j - 9, 0),
      right = Math.min(heads.length - 1, j + 9)
    for (let p = left; p <= right; p++) {
      const k = heads[p]
      if (track[k] !== id || Math.abs(time[k] - at) > pulse * 5.5) continue
      pitches.push(register[p])
      levels.push(velocity[k])
      holds.push(keyDuration(notes, k))
      const gap = time[k] - time[heads[p - 1]]
      if (gap >= 65 && gap < pulse * 1.5) intervals.push(gap)
    }
    pitches.sort((a, b) => a - b)
    levels.sort((a, b) => a - b)
    holds.sort((a, b) => a - b)
    const normalHold = holds[Math.floor(holds.length * 0.58)]
    intervals.sort((a, b) => a - b)
    // In a mixed piano track a held upper line may only attack once
    // against several pulses of the ostinato underneath it. Use its
    // neighbours as evidence even when the immediately adjacent hits are bass.
    const center = pitches[Math.floor(pitches.length * (multi ? 0.73 : 0.56))]
    const loud = levels[Math.floor(levels.length * 0.82)]
    const step = intervals[Math.floor(intervals.length * 0.4)] ?? pulse / 2
    // Local metrical support matters when a MIDI is recorded against a
    // nominal tempo that is different from the actual phrase pulse.
    let support = 0
    for (let p = left; p <= right; p++) {
      const k = heads[p]
      if (k === h || track[k] !== id) continue
      const position = (time[k] - at) / (2 * step)
      if (Math.abs(position - Math.round(position)) < 0.1) support++
    }
    const future = heads[j + 1],
      past = heads[j - 1]
    const turn = track[past] === id && track[future] === id && time[future] - time[past] < pulse * 1.24
    const additions: Step[] = []
    let seen = 0
    for (let i = h; i >= 0 && seen < 8; i = siblings[i]) {
      const k = pitch(i)
      if (pitch(h) - k > 14 || pitch(h) - k < -14) continue
      seen++
      const duration = keyDuration(notes, i)
      const relative = velocity[i] / Math.max(loud, 1)
      let strength = 1.87 + clamp((relative - 1) * 4.9, -3.55, 0.62)
      // Short releases, unmetered echoes, and a leap down into the
      // continuing accompaniment all carry less evidence than a lyric note.
      strength += clamp((duration / pulse - 0.4) * 1.15, -0.45, 0.56)
      if (duration < pulse * 0.17) strength -= 1.14
      if (duration < pulse * 0.095) strength -= 0.58
      if (multi && duration < Math.min(90, normalHold * 0.42, pulse * 0.24) && relative < 1.08)
        strength -= 1.06
      strength += Math.min(5, support) * 0.082
      strength -= Math.max(0, center - k - (multi ? 3 : 7)) * (multi ? 0.246 : 0.105)
      strength -= Math.max(0, register[j] - k) * 0.12
      if (multi && register[j] < k) strength -= 1.2
      // A quieter pattern carrying on underneath a long, higher note
      // is evidence for a second voice, even within a single MIDI track.
      if (multi)
        for (let p = j - 1; p >= left; p--) {
          const held = heads[p],
            age = at - time[held]
          if (age > pulse * 2.3) break
          if (
            id === track[held] &&
            pitch(held) >= k + 9 &&
            age + 55 < keyDuration(notes, held) &&
            velocity[held] + 13 >= velocity[i] &&
            keyDuration(notes, held) > 0.72 * pulse
          ) {
            strength -= 1.48
            break
          }
        }
      let supported = false
      if (multi && duration > pulse * 0.32 && i === h) {
        let close = 0
        for (let p = left; p <= right; p++) {
          const k2 = heads[p]
          if (
            p !== j &&
            id === track[k2] &&
            Math.abs(time[k2] - at) < pulse * 4.8 &&
            Math.abs(pitch(k2) - k) <= 5 &&
            keyDuration(notes, k2) >= pulse * 0.22
          )
            close++
        }
        supported = close >= 2 || (duration > pulse * 0.85 && siblings[h] >= 0)
        if (supported && k >= center - 4) strength += 0.48 + Math.min(0.73, (duration / pulse) * 0.44)
        if (siblings[h] >= 0 && k >= center + 2) strength += 0.52
      }
      if (turn && !(register[j] === k && pitch(h) > k)) {
        const a = register[j - 1],
          b = register[j + 1]
        const excursion = Math.min(Math.abs(a - k), Math.abs(b - k))
        if (Math.abs(a - b) < 5 && excursion >= 6 && !supported) strength -= multi ? 1.6 : 0.8
        if (core && !supported && Math.abs(a - b) <= 2 && k !== a && k !== b) strength -= 0.7
      }
      strength -= turns[j]
      if (core) strength -= 0.46
      if (strength <= 0) continue
      let value = paths.length ? -Infinity : strength,
        prev: Step | undefined
      for (const path of paths) {
        const prevKey = pitch(path.i)
        const distance = Math.abs(prevKey - k)
        const dt = at - time[path.i]
        if (dt < 45) continue
        const move = clamp(1.55 - dt / (pulse * 1.5), 0.18, 1)
        let cost = Math.max(0, distance - 3) * (multi ? 0.155 : 0.092) * move
        if (multi && supported && k > prevKey + 6 && k >= center - 2) cost *= 0.61
        if (multi && dt + 55 < Math.min(pulse * 2, keyDuration(notes, path.i)) && k < prevKey - 4)
          cost += 0.98 + Math.min(1.5, (prevKey - k - 4) * 0.16)
        const min = core
          ? Math.min(pulse * 0.84, Math.max(205, step * 1.53))
          : Math.min(178, Math.max(112, step * 0.77))
        cost += Math.max(0, 1 - dt / min) * (core ? 6.15 : 4.15)
        const next = path.value + strength - cost
        if (next > value) {
          value = next
          prev = path
        }
      }
      if (Number.isFinite(value)) additions.push({ i, value, previous: prev })
    }
    // A path is allowed to breathe by simply keeping its previous end.
    paths.push(...additions)
    paths.sort((a, b) => b.value - a.value)
    if (paths.length > 9) paths.length = 9
  }
  finish()
}
