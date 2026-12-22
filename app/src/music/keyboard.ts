import type { Settings } from '../data/profile'
import { clamp, isBlack, type Score, type Mode } from './model'

// Classic keeps A as middle C and Z/X for transposition. Split mirrors
// two staggered rows of a physical QWERTY keyboard, with accidentals.
export type KeyMap = 'classic' | 'split'
export const mappings = {
  classic: ['1234567890-=', "AWSEDFTGYHUJKOLP;'"],
  split: ['ZSXDCVGBHNJM', 'Q2W3ER5T6Y7UI9O0P[=]'],
} as const
const punctuation: Record<string, string> = {
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
}
export function keyboardPitch(code: string, octave: number, map: KeyMap = 'classic') {
  const letter = /^(?:Key[A-Z]|Digit[0-9])$/.test(code) ? code.at(-1)! : punctuation[code]
  if (!letter) return null
  const [below, above] = mappings[map]
  const i = below.indexOf(letter)
  const j = above.indexOf(letter)
  const key = (octave + 1) * 12 + (i >= 0 ? i - 12 : j)
  return (i < 0 && j < 0) || key < 21 || key > 108 ? null : key
}
export function shortcut(key: number, octave: number, map: KeyMap = 'classic') {
  const i = key - (octave + 1) * 12
  return (i < 0 ? mappings[map][0][i + 12] : mappings[map][1][i]) ?? ''
}
// Keep the camera steady for the entire performance. Include both hands and a
// margin around outer fingertips, even with transposed tracks.
export function fittedRange(
  score: Score,
  transpose: (id: number) => number,
  includeAccompaniment = false,
) {
  let first = 108,
    last = 21
  const shifts = new Map(score.tracks.map((i) => [i, transpose(i)]))
  for (let i = 0; i < score.time.length; i++) {
    if (includeAccompaniment ? !score.velocity[i] : !score.finger[i]) continue
    const key = score.key[i] + shifts.get(score.track[i])!
    if (key < 21 || key > 108) continue
    first = Math.min(first, key)
    last = Math.max(last, key)
  }
  if (first > last) return [21, 108]
  const span = clamp(last - first + 6, 36, 87)
  const low = clamp(Math.round((first + last - span) / 2), 21, 108 - span)
  return [low, low + span]
}

export function manualStart(value: number, span: number) {
  const key = clamp(Math.round(value), 21, 108 - 12 * span)
  return isBlack(key) ? key - 1 : key
}

// Explicit user ranges always win over phone, sheet and typing presets.
// The piano still sounds in full. Only its viewport is changed.
export function keyboardBounds(
  s: Settings,
  width: number,
  mode: Mode,
  score?: Score,
  transpose: (id: number) => number = () => 0,
  followLow?: number,
) {
  const reading = !s.waterfall && s.sheet !== 'off' && mode !== 'free'
  const auto = s.keyRange === 'auto'
  const small = width < 625
  const following = mode === 'practice' && s.follow && (auto ? small : s.keyRange === 'manual')
  let low = 21,
    high = 108
  const mapped = mode === 'free' && s.labels === 'keys' && width < 900
  const free = mode === 'free' && small && s.labels !== 'keys'
  if (s.keyRange === 'manual' || (auto && (following || free || mapped))) {
    const span = auto ? (free ? 24 : 36) : s.keySpan * 12
    const initial = auto ? (s.octave + Number(free)) * 12 : s.keyStart
    low = manualStart(followLow ?? initial, span / 12)
    high = low + span
  } else if (auto && score && (reading || (small && mode === 'listen'))) {
    ;[low, high] = fittedRange(score, transpose, !reading)
    if (s.labels === 'keys') {
      low = Math.min(low, clamp(s.octave * 12, 21, 108))
      high = Math.max(high, clamp((s.octave + 1) * 12 + (s.keyMap === 'split' ? 19 : 17), 21, 108))
    }
  }
  return { low, high, reading, following }
}

export type KeyShape = { key: number; black: boolean; left: number; width: number; center: number }

export class Layout {
  white: KeyShape[] = []
  black: KeyShape[] = []
  byKey: KeyShape[] = []
  unit: number
  constructor(
    width: number,
    public low = 21,
    public high = 108,
  ) {
    if (isBlack(low)) low--
    if (isBlack(high)) high++
    this.low = low
    this.high = high
    let count = 0
    for (let i = low; i <= high; i++) if (!isBlack(i)) count++
    this.unit = width / count
    let index = 0
    for (let key = low; key <= high; key++) {
      const black = isBlack(key)
      const w = this.unit * (black ? 0.61 : 1)
      const center = (index + (black ? 0 : 0.5)) * this.unit
      const shape = { key, black, left: center - w / 2, width: w, center }
      this.byKey[key] = shape
      if (black) this.black.push(shape)
      else {
        this.white.push(shape)
        index++
      }
    }
  }
  hit(x: number, y: number, height: number) {
    if (y < 0 || y > height || x < 0) return
    if (y < height * 0.62) {
      const found = this.black.find((k) => x >= k.left && x < k.left + k.width)
      if (found) return found.key
    }
    return this.white[Math.floor(x / this.unit)]?.key
  }

  // One pointer event can cross a whole octave on a touch screen. Intersect
  // real key boundaries, independent of pixel density and input frequency.
  glide(x0: number, y0: number, x1: number, y1: number, height: number) {
    const dx = x1 - x0,
      dy = y1 - y0
    const times: number[] = [0, 1]
    function cut(t: number) {
      if (t > 0 && t < 1) times.push(t)
    }
    if (dy) for (const y of [0, height * 0.62, height]) cut((y - y0) / dy)
    if (dx) {
      const start = Math.max(0, Math.ceil(Math.min(x0, x1) / this.unit))
      const end = Math.min(this.white.length, Math.floor(Math.max(x0, x1) / this.unit))
      for (let i = start; i <= end; i++) cut((i * this.unit - x0) / dx)
      if (Math.min(y0, y1) < height * 0.62)
        for (const b of this.black) {
          cut((b.left - x0) / dx)
          cut((b.left + b.width - x0) / dx)
        }
    }
    times.sort((a, b) => a - b)
    let last = this.hit(x0, y0, height)
    const visits: (number | undefined)[] = []
    const sample = (t: number) => {
      const current = this.hit(x0 + dx * t, y0 + dy * t, height)
      if (last !== current) {
        visits.push(current)
        last = current
      }
    }
    for (let i = 1; i < times.length; i++)
      if (times[i] - times[i - 1] > 1e-9) sample((times[i - 1] + times[i]) / 2)
    sample(1)
    return visits
  }
}
