import { clamp, lowerBound, type Notes } from './model'
import { estimateBeat } from './rhythm'
import { melodicContour } from './contour'

export type Detail = 'balanced' | 'core' | 'rich'
export interface LineEdit {
  from: number
  to: number
  track: number
}
export type LinePins = Record<number, 1 | -1>
export interface LinePlan {
  pins?: LinePins
  detail: Detail
  edits?: LineEdit[]
  exclude?: number[]
  only?: boolean
}
interface Voice {
  track: number
  notes: number[]
  pitch: number
  force: number
  extras: number
  doubling: number
  rank: number
}
interface Slice {
  start: number
  voices: Map<number, Voice>
  best: number
}
interface Path {
  id: number
  value: number
  last: number
  prev?: Path
  voice?: Voice
}

// A silent beat is a valid continuation, not an invitation to fill every
// pause with the highest accompaniment note. The state keeps the owner
// of a phrase and pays a switching cost only for a real change of voice.
function trace(slices: Slice[], beat: number, detail: Detail) {
  const toll = detail === 'core' ? 9.6 : detail === 'rich' ? 4.7 : 8.2
  let states = new Map<number, Path>()
  let best: Path = { id: -1, value: 0, last: -Infinity }
  const chosen: Voice[] = []
  const finish = () => {
    const tail: Voice[] = []
    for (let p: Path | undefined = best; p; p = p.prev) if (p.voice) tail.push(p.voice)
    for (let i = tail.length - 1; i >= 0; i--) chosen.push(tail[i])
    best = { id: -1, value: 0, last: -Infinity }
    states = new Map()
  }
  for (let i = 0; i < slices.length; i++) {
    const frame = slices[i]
    if (i && frame.start - slices[i - 1].start > beat * 8) finish()
    // A local register reference suppresses soft fills immediately before
    // and after a line. Use a quantile so a single high grace note cannot win.
    const heights: number[] = []
    for (let j = Math.max(0, i - 4); j <= Math.min(i + 4, slices.length - 1); j++) {
      if (Math.abs(slices[j].start - frame.start) <= beat * 4.2) heights.push(slices[j].best)
    }
    heights.sort((a, b) => a - b)
    const reference = Math.max(frame.best, heights[Math.floor(heights.length * 0.66)] - 4)
    const oldBest = best
    for (const [id, state] of states)
      if (frame.start - state.last > beat * 7 && state !== best) states.delete(id)
    for (const voice of frame.voices.values()) {
      const id = voice.track
      const old = states.get(id)
      // An accompaniment already sounding below a phrase often continues
      // through its last breath. A true new entrance or a move up into the
      // foreground should be considerably easier than switching to that tail.
      let backing = 0
      if (oldBest.id !== -1 && oldBest.id !== id) {
        for (let j = Math.max(0, i - 6); j < i; j++) {
          const prior = slices[j].voices.get(id)
          if (prior && prior.rank < slices[j].best - 5) backing++
        }
      }
      const drop = Math.max(0, (oldBest.voice?.rank ?? voice.rank) - voice.rank - 5)
      const newEntry =
        oldBest.id !== id &&
        !slices[i - 1]?.voices.has(id) &&
        !frame.voices.has(oldBest.id) &&
        !slices[i + 1]?.voices.has(oldBest.id)
      const cost =
        oldBest.id !== -1 && oldBest.id !== id
          ? newEntry && !backing
            ? 1.6
            : toll + Math.min(4, drop * 0.21) + backing * 0.76
          : 0
      const prev = old && old.value >= oldBest.value - cost ? old : oldBest
      const weight =
        2.3 +
        clamp((voice.pitch - 65) * 0.022, -0.45, 0.4) +
        clamp((voice.force - 64) * 0.017, -0.4, 0.45) -
        (reference - voice.rank) * (detail === 'core' ? 0.237 : detail === 'rich' ? 0.135 : 0.196)
      if (weight <= 0) continue
      const candidate = {
        id,
        value: (prev === oldBest ? prev.value - cost : prev.value) + weight,
        last: frame.start,
        prev,
        voice,
      }
      states.set(id, candidate)
      if (candidate.value > best.value) best = candidate
    }
  }
  finish()
  return chosen
}

// Decode one singable line. This uses pitch, articulation, relative dynamics,
// competing voices and both sides of a phrase. It never edits the recording.
export function followMelody(notes: Notes, plan: LinePlan, shift: (track: number) => number = () => 0) {
  const { track, key, velocity, time } = notes
  const beat = clamp(notes.timing ? 60000000 / notes.timing.tempos[0][1] : estimateBeat(time), 260, 780)
  const excluded = new Set(plan.exclude)
  const parts = notes.timing?.parts
  const pitch = (i: number) => key[i] + shift(track[i])
  const slices: Slice[] = []
  const hits = new Map<number, number>()
  const siblings = new Int32Array(time.length).fill(-1)
  const octave = new Uint8Array(128)
  const counts = new Map<number, { notes: number; hits: number }>()
  const edits = plan.edits ?? []
  const forced = new Uint8Array(time.length)
  const selected = new Uint8Array(time.length)
  let editAt = 0
  for (let i = 0; i < time.length;) {
    const t = time[i]
    while (editAt < edits.length && edits[editAt].to <= t) editAt++
    const pinned = edits[editAt]?.from <= t ? edits[editAt].track : undefined
    const dense = time[i + 20] - t < 350
    const width = dense
      ? Math.min(125, Math.max(24, beat * 0.24))
      : Math.min(36, Math.max(24, beat * 0.06))
    let slice = slices.at(-1)
    const start = Math.floor((t + width * 0.5) / beat) * beat
    if (!slice || slice.start !== start) {
      slice = { start, voices: new Map(), best: -Infinity }
      slices.push(slice)
    }
    hits.clear()
    do {
      const id = track[i]
      if (
        excluded.has(id) ||
        parts?.[id]?.channel === 9 ||
        !velocity[i] ||
        pitch(i) < 21 ||
        pitch(i) > 108
      )
        continue
      const prior = hits.get(id)
      let count = counts.get(id)
      if (!count) counts.set(id, (count = { notes: 0, hits: 0 }))
      count.notes++
      if (prior === undefined) {
        count.hits++
        hits.set(id, i)
      } else if (pitch(i) + velocity[i] * 0.09 > pitch(prior) + velocity[prior] * 0.09) {
        siblings[i] = prior
        hits.set(id, i)
      } else {
        siblings[i] = siblings[prior]
        siblings[prior] = i
      }
    } while (++i < time.length && time[i] - t <= width)
    // A quiet octave doubling above the tune should not win merely by
    // register. Compare synchronous attacks, not unrelated adjacent notes.
    octave.fill(0)
    for (const i of hits.values()) octave[pitch(i)] = Math.max(octave[pitch(i)], velocity[i])
    for (const [id, index] of hits) {
      if (pinned !== undefined) {
        forced[index] = 1
        if (id === pinned) selected[index] = 1
      }
      let voice = slice.voices.get(id)
      if (!voice) {
        voice = { track: id, notes: [], pitch: 0, force: 0, extras: 0, doubling: 0, rank: 0 }
        slice.voices.set(id, voice)
      }
      if (siblings[index] >= 0) voice.extras++
      for (const gap of [12, 24]) {
        const contrast = octave[pitch(index) - gap] - velocity[index]
        if (contrast > 10) voice.doubling += Math.min(gap * 0.8, (contrast - 10) * 0.38)
      }
      voice.notes.push(index)
      voice.pitch += pitch(index)
      voice.force += velocity[index]
    }
  }
  const active = slices.filter((s) => s.voices.size)
  for (const slice of active)
    for (const v of slice.voices.values()) {
      const n = v.notes.length
      v.pitch /= n
      v.force /= n
      v.rank = v.pitch + 0.28 * (v.force - 64) - Math.min(3, v.extras / n) - Math.min(20, v.doubling / n)
      slice.best = Math.max(slice.best, v.rank)
    }
  const chain = trace(active, beat, plan.detail)
  const line: number[] = []
  for (const voice of chain) for (const i of voice.notes) line.push(i)
  if (plan.detail === 'rich') {
    for (const i of line) if (!forced[i]) selected[i] = 1
  } else {
    const mixed = new Set([...counts].filter(([, n]) => n.notes > n.hits * 1.26).map(([id]) => id))
    const pulse = clamp(estimateBeat(time), 275, 760)
    melodicContour(notes, line, siblings, mixed, pitch, pulse, plan.detail === 'core', selected, forced)
  }
  if (plan.pins) applyPins(notes, selected, plan.pins, pitch, excluded)
  return selected
}

// A correction identifies the event, not its transposed pitch or the
// current display column. Keep alternatives in the source recording.
function applyPins(
  notes: Notes,
  selected: Uint8Array,
  pins: LinePins,
  pitch: (i: number) => number,
  excluded: Set<number>,
) {
  const { time, track, velocity } = notes
  let last = -Infinity
  for (const [index, value] of Object.entries(pins)) {
    const i = Number(index)
    if (!Number.isInteger(i) || i < 0 || i >= time.length) continue
    if (value < 0) {
      selected[i] = 0
      continue
    }
    if (
      excluded.has(track[i]) ||
      notes.timing?.parts?.[track[i]]?.channel === 9 ||
      !velocity[i] ||
      pitch(i) < 21 ||
      pitch(i) > 108 ||
      time[i] <= last + 24
    )
      continue
    last = time[i]
    selected.fill(0, lowerBound(time, last - 24), lowerBound(time, last + 24.0001))
    selected[i] = 1
  }
}
export function changeLinePin(notes: Notes, pins: LinePins, index: number, next: 1 | -1 | 0) {
  const updated = { ...pins }
  if (next === 0) delete updated[index]
  else {
    if (next === 1)
      for (const idx of Object.keys(updated)) {
        const i = +idx
        if (updated[i] === 1 && Math.abs(notes.time[i] - notes.time[index]) <= 24) delete updated[i]
      }
    updated[index] = next
  }
  return updated
}

export function lineSections(notes: Notes, mask: Uint8Array) {
  const sections: { track: number; from: number; to: number; count: number }[] = []
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const prior = sections.at(-1),
      track = notes.track[i],
      from = notes.time[i]
    const to = from + notes.length[i]
    if (prior && prior.track === track) {
      prior.to = Math.max(prior.to, to)
      prior.count++
    } else sections.push({ track, from, to, count: 1 })
  }
  return sections
}

// Insert a correction into a sorted set of non-overlapping half-open intervals.
// Replacing the middle of an edit must preserve both unaffected sides.
export function setLineEdit(edits: LineEdit[], edit: LineEdit) {
  const { from, to } = edit
  const next: LineEdit[] = []
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from) return edits
  for (const prior of edits) {
    if (prior.to <= from || prior.from >= to) next.push(prior)
    else {
      if (prior.from < from) next.push({ ...prior, to: from })
      if (prior.to > to) next.push({ ...prior, from: to })
    }
  }
  if (edit.track >= -1) next.push(edit)
  return next.sort((a, b) => a.from - b.from)
}
