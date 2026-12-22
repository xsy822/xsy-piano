import {
  ensemble,
  resolveMix,
  type Profile,
  type TrackMix,
  type ArrangementStyle,
  type ColorStyle,
} from '../data/profile'
import type { Settings } from '../data/profile'
import { transcribe } from './notation'
import { activeTuning, tuningFor } from './tuning'
import type { Score, TrackInfo } from './model'
import type { MidiPart } from './timing'

export const styles: Record<ArrangementStyle, string> = {
  original: '原谱音色',
  piano: '全钢琴',
  chamber: '室内乐',
  orchestra: '交响乐团',
  band: '流行乐队',
}
export const palettes: Record<ColorStyle, string> = {
  tracks: '分轨配色',
  aurora: '极光',
  sunset: '晚霞',
  hands: '左右手',
}
export function toneName(label: string) {
  return label.replace(/^[^\u3400-\u9fff]+/, '').split('（')[0] || label
}
const voices = {
  // Lead, low register, arpeggios/chords, long voices and other counterpoint.
  chamber: [[41], [43, 44], [47, 1, 7], [42, 72, 49], [74, 42, 69, 46]],
  orchestra: [[74], [44, 43, 71], [47, 46, 1], [49, 61, 70], [41, 69, 72, 57, 42]],
  band: [[28], [34, 33], [5, 26, 1], [50, 89], [27, 66, 6, 12, 25]],
}
export function instrumentation(
  info: TrackInfo[],
  lead: number,
  style: ArrangementStyle,
  parts?: Record<number, MidiPart>,
) {
  const result = new Map<number, number>()
  const count = [0, 0, 0, 0, 0]
  const sorted = info
    .filter((x) => parts?.[x.id]?.channel !== 9)
    .sort((a, b) => a.mean - b.mean || a.id - b.id)
  if (style === 'original') return result
  for (const r of sorted) {
    if (style === 'piano') {
      result.set(r.id, 1)
      continue
    }
    const role =
      r.id === lead
        ? 0
        : r.mean < 48 || (r === sorted[0] && r.mean < 57 && sorted.length > 1)
          ? 1
          : r.chordSize > 1.35 || r.duration < 150
            ? 2
            : r.duration > 430
              ? 3
              : 4
    const candidates = voices[style][role]
    result.set(r.id, candidates[count[role]++ % candidates.length])
  }
  return result
}
// Program changes are evaluated on the song clock, including after seek,
// tempo changes and loops. The source file stays immutable.
export function originalBank(p: MidiPart | undefined, time: number, def = 1) {
  if (p?.channel === 9) return 0
  if (!p?.programs.length) return def
  let lo = 0,
    hi = p.programs.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (p.programs[mid][0] <= time) lo = mid + 1
    else hi = mid
  }
  return lo ? p.programs[lo - 1][1] + 1 : 1
}
export function bankAt(part: MidiPart | undefined, time: number, mix: TrackMix, external = false) {
  const bank = mix.followInstrument ? originalBank(part, time, mix.instrument) : mix.instrument
  return bank <= 120 || external ? bank : 1
}

const swatches = [
  '#58d5fa',
  '#ffa36f',
  '#a99bff',
  '#65e3af',
  '#ff80b1',
  '#f8d96d',
  '#73a4ff',
  '#e185fa',
  '#99e876',
  '#fd8081',
]
function rgb(hue: number, s: number, l: number) {
  const h = hue / 30,
    a = s * Math.min(l, 1 - l)
  return (
    '#' +
    [0, 8, 4]
      .map((n) => {
        const k = (n + h) % 12
        return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}
export function trackColor(style: ColorStyle, order: number, tracks: number) {
  if (style === 'hands' || (style === 'tracks' && tracks === 1)) return ''
  if (style === 'tracks' && order < swatches.length) return swatches[order]
  const u = (order * 0.61803398875) % 1
  const hue = style === 'aurora' ? 150 + u * 145 : style === 'sunset' ? (304 + u * 124) % 360 : 360 * u
  return rgb(hue, 0.8 + 0.06 * (order % 3), 0.64 + 0.095 * (order % 2))
}

export function shiftFor(user: Profile, song: string, source: TrackMix) {
  return activeTuning(user, song).transpose ?? source.transpose
}
export function tuned(user: Profile, song: string, id: number, part?: MidiPart) {
  const source = resolveMix(user, song, id)
  const options = activeTuning(user, song)
  const drum = part?.channel === 9
  const transpose = drum ? 0 : shiftFor(user, song, source)
  const labelShift = drum
    ? 0
    : options?.numberOffset != null
      ? transpose + options.numberOffset
      : options?.transpose != null
        ? transpose
        : source.labelShift
  return { ...source, transpose, labelShift }
}
// A single piano starts with hand colours. In an ensemble each part
// starts with its own swatch. Presets never delete saved custom colours.
export function ensembleFor(user: Profile, song: string, score?: Score) {
  const active = user.ensembles[song]
  if (active) return active
  const tracks = score?.tracks ?? []
  return ensemble({
    palette: tracks.length === 1 && !resolveMix(user, song, tracks[0]).color ? 'hands' : 'tracks',
  })
}
export function mixForSong(
  user: Profile,
  song: string,
  score: Score,
  solo: ReadonlySet<number> = new Set(),
) {
  const opt = ensembleFor(user, song, score)
  const { reading, shift } = tuningFor(user, song, score)
  const parts = score.timing?.parts
  const preferred = user.melodies[song]
  const lead =
    score.tracks.includes(preferred) && resolveMix(user, song, preferred).route !== 'off'
      ? preferred
      : score.lead
  const chosen = instrumentation(score.info, lead, opt.arrangement, parts)
  const cache = new Map<number, TrackMix>()
  const count = score.tracks.length
  const ranks = new Map(
    score.info
      .slice()
      .sort((a, b) => a.mean - b.mean || a.id - b.id)
      .map((r, i) => [r.id, i]),
  )
  const isolated = solo.size > 0 && score.tracks.some((id) => solo.has(id))
  for (const row of score.info) {
    const id = row.id,
      part = parts?.[id]
    const m = tuned(user, song, id, part)
    if (part?.channel !== 9) {
      m.labelShift += reading
      m.soundShift = shift
    }
    const manual = user.mixes[song]?.[id] ?? user.mixes.default?.[id]
    if (!manual || m.followInstrument) {
      m.followInstrument = !chosen.has(id)
      const raw = chosen.get(id) ?? originalBank(part, row.first, user.settings.master.instrument)
      m.instrument = raw > 120 ? 1 : raw
    }
    if (m.muted || (isolated && !solo.has(id))) m.audio = m.midi = false
    if (opt.palette !== 'tracks' || !m.color)
      m.color = trackColor(opt.palette, ranks.get(id)!, Math.max(2, count))
    if (part?.channel === 9 && count > 1 && m.route === 'auto') {
      m.route = 'off'
      m.practice = false
    }
    cache.set(id, m)
  }
  return cache
}

// Reuse the engraver's actual numbered lanes. A dozen simultaneous bass
// notes must not outweigh the melody in highest-note mode.
export function easiestShift(
  score: Score,
  mix: (id: number) => TrackMix,
  settings: Settings,
  selection?: { has: (i: number) => boolean },
  soundBase?: number,
) {
  const counts = new Float64Array(12)
  const { tonic } = settings
  const sheet = transcribe(score, { ...settings, sheet: 'jianpu', keyPolicy: 'single' }, mix, selection)
  let before = 0,
    total = 0
  for (const col of sheet.columns)
    for (const n of col.numbers) {
      if (!n || score.timing?.parts?.[score.track[n.index]]?.channel === 9) continue
      const pitch = soundBase === undefined ? n.pitch : score.key[n.index] + soundBase
      counts[(((pitch - tonic) % 12) + 12) % 12]++
      if (0x54a & (1 << ((((n.numberPitch - tonic) % 12) + 12) % 12))) before++
      total++
    }
  const penalty = (step: number) =>
    counts.reduce((p, n, k) => p + (0x54a & (1 << ((k + step + 12) % 12)) ? n : 0), 0)
  let best = 0
  // Look in both directions even near the limits of the transposition slider.
  for (let d = 1; d < 12; d++)
    for (const step of [-d, d]) {
      if (soundBase != null && Math.abs(soundBase + step) > 24) continue
      if (penalty(step) < penalty(best)) best = step
    }
  return { step: best, before, after: penalty(best), total }
}
