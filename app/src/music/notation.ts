import { clamp, lowerBound, keyDuration, type Score } from './model'
import { applyKeys, planKeys, type KeyPlan, type KeyEdit } from './key-plan'
import { laneOf, voiceIds, windowFor, splitHands } from './projection'
import type { BeatGrid } from './timing'
import { rhythmFor, type Rhythm } from './rhythm'
import type { Settings, TrackMix } from '../data/profile'

export interface WrittenNote {
  index: number
  pitch: number
  numberPitch: number
  hand: number
  value: number
}
export interface Column {
  time: number
  pos: number
  beat: number
  treble: WrittenNote[]
  bass: WrittenNote[]
  numbers: (WrittenNote | undefined)[]
  rest?: boolean
  root?: number
  modulation?: boolean
}
export interface Notation {
  columns: Column[]
  times: Float64Array
  positions: Float64Array
  beatMs: number
  grid: BeatGrid
  rhythm?: Rhythm
  keyPlan?: KeyPlan
  lines: number
  voiceTracks?: number[]
  // Printed pitches may have a common offset without changing playback.
  // A legacy profile may specify different offsets on individual tracks.
  numberOffset?: number | null
}

export { estimateBeat } from './rhythm'
export function duration(beats: number) {
  const values = [0.125, 0.1875, 0.25, 0.375, 0.5, 0.75, 1, 1.5, 2, 3, 4]
  return values.reduce((v, b) => (Math.abs(beats - b) < Math.abs(beats - v) ? b : v))
}
function staffNotes(group: WrittenNote[]) {
  const unique = new Map<number, WrittenNote>()
  for (const n of group) unique.set(n.pitch, n)
  const sorted = [...unique.values()].sort((a, b) => a.pitch - b.pitch)
  return sorted.length > 5 ? [sorted[0], ...sorted.slice(-4)] : sorted
}
export function splitTracks(score: Score, mix: (id: number) => TrackMix) {
  if (score.projection && score.voiceTracks) return score.voiceTracks
  const eligible = score.tracks.filter((id) => mix(id).route !== 'off')
  return voiceIds(eligible, score.melody, score.voiceTracks)
}

// Explicit rests separate phrases, including pauses where the accompaniment
// continues on the conventional staff. Reuse its columns where possible.
function markBreaths(columns: Column[], grid: BeatGrid, score: Score, end: number) {
  const inserted: Column[] = []
  let prev = -1
  for (let i = 0; i <= columns.length; i++) {
    const note = columns[i]?.numbers[0]
    if (i < columns.length && !note) continue
    if (prev >= 0) {
      const prior = columns[prev].numbers[0]!
      const stop = Math.max(
        grid.beat(score.time[prior.index] + keyDuration(score, prior.index)),
        columns[prev].beat + prior.value,
      )
      const next = columns[i]?.beat ?? grid.beat(end)
      const count = Math.floor(next - stop + 0.09)
      let start = prev + 1
      for (let n = 0; n < count; n += Math.max(1, Math.ceil(count / 8))) {
        const beat = stop + n
        while (start < i && columns[start].beat < beat - 0.16) start++
        if (start < i && Math.abs(columns[start].beat - beat) < 0.22) {
          columns[start].rest = true
        } else if (beat - columns[prev].beat > 0.28) {
          inserted.push({
            time: grid.ms(beat),
            beat,
            pos: 0,
            treble: [],
            bass: [],
            numbers: [undefined],
            rest: true,
          })
        }
      }
    }
    prev = i
  }
  if (!inserted.length) return
  for (const item of inserted) columns.push(item)
  columns.sort((a, b) => a.time - b.time)
  for (let i = 1; i < columns.length; i++)
    columns[i].pos = columns[i - 1].pos + clamp((columns[i].beat - columns[i - 1].beat) * 8.8, 4.85, 34)
}

// Infer the written rhythm from the *next attack of this voice*. A quick
// key release on every beat is usually articulation, not a string of 32nds.
// Long rests, isolated grace notes and genuine fast subdivisions survive.
function regularize(columns: Column[], linked: boolean) {
  const lanes: { at: number; notes: WrittenNote[] }[][] = [[], []]
  for (const col of columns) {
    if (!linked && col.treble.length) lanes[0].push({ at: col.beat, notes: col.treble })
    if (!linked && col.bass.length) lanes[1].push({ at: col.beat, notes: col.bass })
    for (let k = 0; k < col.numbers.length; k++) {
      const n = col.numbers[k]
      if (n) (lanes[2 + k] ??= []).push({ at: col.beat, notes: [n] })
    }
  }
  for (const lane of lanes) {
    if (!lane) continue
    for (let i = 0; i < lane.length; i++) {
      const { at, notes } = lane[i]
      const prev = at - lane[i - 1]?.at
      const next = lane[i + 1]?.at - at
      const later = lane[i + 2]?.at - lane[i + 1]?.at
      const last = !Number.isFinite(next)
      const span = last ? prev : next
      const matches = (g: number) => Math.abs(g - span) < Math.max(0.044, span * 0.11)
      const repeats = last ? matches(lane[i - 1]?.at - lane[i - 2]?.at) : matches(prev) || matches(later)
      const snapped = duration(span)
      if (!(span >= 0.215 && span <= 1.58) || Math.abs(snapped - span) > Math.max(0.062, span * 0.19))
        continue
      for (const note of notes) {
        if (
          note.value < snapped &&
          (note.value >= span * 0.48 ||
            (repeats && span <= 1.06) ||
            (span <= 0.55 && note.value <= 0.25))
        )
          note.value = snapped
      }
    }
  }
}

export function transcribe(
  score: Score,
  settings: Settings,
  mix: (id: number) => TrackMix,
  selection?: { has: (index: number) => boolean; to?: number },
  keys?: KeyEdit[] | KeyPlan,
): Notation {
  const rhythm = rhythmFor(score, settings)
  const { beatMs, grid } = rhythm
  const columns: Column[] = []
  const cache = new Map(score.tracks.map((id) => [id, mix(id)]))
  const hasNumbers = settings.sheet === 'jianpu' || settings.sheet === 'both'
  // A linked melody uses one rhythmic voice even when it crosses the
  // two staves or the numbered row is temporarily hidden.
  const linkedNotes = !!score.projection
  const hasStaff = settings.sheet === 'staff' || settings.sheet === 'both'
  const follow = settings.numberMode === 'adaptive'
  const voiceTracks = settings.numberMode === 'voices' ? splitTracks(score, mix) : undefined
  const lines = splitHands(settings.numberMode) ? 2 : Math.max(1, voiceTracks?.length ?? 0)
  const lowest = settings.numberMode === 'lowest',
    melody = settings.numberMode === 'melody'
  function write(index: number): WrittenNote {
    const track = cache.get(score.track[index])!
    return {
      index,
      pitch: score.key[index] + track.transpose,
      hand: score.hand[index],
      numberPitch: score.key[index] + track.labelShift,
      value: duration(
        grid.beat(score.time[index] + keyDuration(score, index)) - grid.beat(score.time[index]),
      ),
    }
  }
  let numberOffset: number | null | undefined
  let previous = -Infinity
  const picked = new Int32Array(lines),
    pitches = new Int16Array(lines)
  for (let i = 0; i < score.time.length;) {
    let time = score.time[i]
    let j = i
    const { dense, stop } = windowFor(score.time, i, grid)
    // Keep at most one candidate per numbered lane and avoid allocating
    // WrittenNote objects for the thousands of discarded ornamental attacks.
    const notes: WrittenNote[] = []
    picked.fill(-1)
    let first = -1
    while (j < score.time.length && score.time[j] <= stop) {
      const index = j++
      const linked = score.projection?.[index]
      if ((score.projection && !linked) || (score.followHands && !score.finger[index])) continue
      if (
        linked &&
        first >= 0 &&
        (picked[linked - 1] >= 0 || score.time[index] - score.time[first] > 24)
      ) {
        j--
        break
      }
      const staff =
        hasStaff && (!!linked || !dense || !!score.finger[index] || (!!selection && notes.length < 16))
      if (!staff && !hasNumbers) continue
      const track = cache.get(score.track[index])!
      if (track.route === 'off' || !score.velocity[index] || (selection && !selection.has(index)))
        continue
      const pitch = score.key[index] + track.transpose
      if (pitch < 21 || pitch > 108) continue
      if (staff) {
        if (first < 0) first = index
        notes.push(write(index))
      }
      if ((!hasNumbers && !linkedNotes) || (melody && score.track[index] !== score.melody)) continue
      if (follow && !score.line?.[index]) continue
      const lane = linked
        ? linked - 1
        : laneOf(settings.numberMode, voiceTracks, score.track[index], score.hand[index])
      if (lane < 0 || lane >= lines) continue
      const num = score.key[index] + track.labelShift
      if (picked[lane] < 0 || (lowest ? num < pitches[lane] : num > pitches[lane])) {
        picked[lane] = index
        pitches[lane] = num
      }
      if (first < 0) first = index
    }
    i = j
    if (first < 0) continue
    time = score.time[first]
    const numbers = Array.from({ length: lines }, (_, lane) =>
      picked[lane] < 0
        ? undefined
        : ((linkedNotes ? notes.find((n) => n.index === picked[lane]) : undefined) ??
          write(picked[lane])),
    )
    for (const n of numbers)
      if (n) {
        const shift = n.numberPitch - n.pitch
        if (numberOffset === undefined) numberOffset = shift
        else if (numberOffset !== shift) numberOffset = null
      }
    // Hand assignment is authoritative even for a crossing or an all-left
    // arrangement. staffOctave handles the ledger lines on that same staff.
    const treble = staffNotes(notes.filter((n) => n.hand === 2))
    const bass = staffNotes(notes.filter((n) => n.hand === 1))
    const quarter = grid.beat(time)
    const beats = quarter - previous
    const minGap = hasNumbers ? 4.85 : 4.6
    const advance = clamp(beats * 8.8, minGap, 34)
    const pos = columns.length ? columns[columns.length - 1].pos + advance : 0
    columns.push({ time, pos, beat: quarter, treble, bass, numbers })
    previous = quarter
  }
  if (settings.rhythmStyle !== 'played') regularize(columns, linkedNotes)
  if (!hasNumbers && linkedNotes) for (const c of columns) c.numbers.fill(undefined)
  if (follow && hasNumbers && score.line) markBreaths(columns, grid, score, selection?.to ?? score.end)
  const keyPlan = hasNumbers
    ? keys && !Array.isArray(keys)
      ? keys
      : planKeys(columns, score, grid, settings.keyPolicy, settings.tonic, keys)
    : undefined
  if (keyPlan) applyKeys(columns, keyPlan)
  return {
    keyPlan,
    columns,
    voiceTracks,
    times: Float64Array.from(columns, (c) => c.time),
    positions: Float64Array.from(columns, (c) => c.pos),
    beatMs,
    grid,
    rhythm,
    lines,
    numberOffset,
  }
}
function interpolate(values: ArrayLike<number>, output: ArrayLike<number>, v: number, factor: number) {
  const i = lowerBound(values, v)
  if (!i) return output[0] + (v - values[0]) * factor
  if (i >= values.length) return output[i - 1] + (v - values[i - 1]) * factor
  return (
    output[i - 1] + ((output[i] - output[i - 1]) * (v - values[i - 1])) / (values[i] - values[i - 1])
  )
}
export function positionAt(sheet: Notation, ms: number) {
  return sheet.columns.length ? interpolate(sheet.times, sheet.positions, ms, 8.8 / sheet.beatMs) : 0
}
export function timeAt(sheet: Notation, pos: number) {
  return sheet.columns.length
    ? Math.max(0, interpolate(sheet.positions, sheet.times, pos, sheet.beatMs / 8.8))
    : 0
}
export const letters = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export function degreeTitle(sheet: Notation, tonic: number) {
  if (sheet.numberOffset === null) return '分轨'
  const pitch = tonic - (sheet.numberOffset ?? 0)
  return '1=' + letters[((pitch % 12) + 12) % 12]
}
const stepOf = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]
export const step = (pitch: number) => Math.floor(pitch / 12) * 7 + stepOf[((pitch % 12) + 12) % 12]
export function digit(pitch: number, tonic: number) {
  const key = pitch - tonic
  const chromatic = ((key % 12) + 12) % 12
  return {
    digit: stepOf[chromatic] + 1,
    sharp: letters[chromatic].length > 1,
    octave: Math.floor(key / 12) - 5,
  }
}
