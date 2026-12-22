export type Song = {
  id: string
  title: string
  author: string
  category: string
  duration: number
  count: number
  tracks: number
  peak: number
  local?: boolean
}

export interface SampleBank {
  id: number
  label: string
  keys: number[]
}
export type Hand = 1 | 2
export type Part = 'both' | 'left' | 'right' | 'melody' | 'line' | 'numbers' | 'tracks'
export type Mode = 'listen' | 'practice' | 'free'
export type Judgment = 'perfect' | 'good' | 'late' | 'wrong' | 'miss'

export interface Notes {
  timing?: import('./timing').Timing
  time: Float64Array
  length: Float32Array
  // Physical key-down time in microseconds, before CC64 extension.
  keyMicros?: Uint32Array
  key: Uint8Array
  track: Uint16Array
  velocity: Uint8Array
}
export type TrackInfo = {
  id: number
  count: number
  lo: number
  hi: number
  mean: number
  duration: number
  chordSize: number
  first: number
}
// Zero means outside the score. Positive projection bytes are 1-based staff indices.
export const MAX_VOICES = 0xff
export interface Score extends Notes {
  accompaniment?: boolean
  line?: Uint8Array
  primary: Uint8Array
  projection?: Uint8Array
  followHands?: boolean
  voiceTracks?: number[]
  info: TrackInfo[]
  playable: Uint8Array
  hand: Uint8Array
  finger: Uint8Array
  end: number
  tracks: number[]
  melody: number
  lead: number
  peak: number
  overflow: number
  blocks: Float64Array
  histogram: Uint8Array
}
export const keyDuration = (n: Notes, i: number) => (n.keyMicros ? n.keyMicros[i] / 1000 : n.length[i])
export const allocate = (n: number): Notes => ({
  time: new Float64Array(n),
  length: new Float32Array(n),
  key: new Uint8Array(n),
  track: new Uint16Array(n),
  velocity: new Uint8Array(n),
})
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export function lowerBound(times: ArrayLike<number>, target: number) {
  let lo = 0,
    hi = times.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (times[mid] < target) lo = mid + 1
    else hi = mid
  }
  return lo
}
const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const digits = ['1', '♯1', '2', '♯2', '3', '4', '♯4', '5', '♯5', '6', '♯6', '7']
export const isBlack = (key: number) => !!(0x54a & (1 << (key % 12)))
export const pitchName = (key: number) => names[key % 12] + (Math.floor(key / 12) - 1)
export function numbered(key: number) {
  const oct = Math.floor(key / 12) - 5
  return (digits[((key % 12) + 12) % 12] || '') + (oct > 0 ? '̇' : '̣').repeat(Math.abs(oct))
}
export function clock(ms: number) {
  const s = Math.floor(Math.max(0, ms) / 1000)
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}
export function fromCatalog(
  rows: [string, string, string, string, number, number, number, number][],
): Song[] {
  return rows.map(([id, title, author, category, duration, count, tracks, peak]) => ({
    id,
    title,
    author,
    category,
    duration,
    count,
    tracks,
    peak,
  }))
}
export function level(song: Song) {
  const rate = (song.count * 1000) / Math.max(1, song.duration)
  return song.peak >= 45 || rate > 14
    ? '密集'
    : rate > 8 || song.peak >= 22
      ? '进阶'
      : rate > 4 || song.peak >= 11
        ? '中级'
        : '入门'
}
export const palette = { left: '#49dafa', right: '#ffaa73' } as const
