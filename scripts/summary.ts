import type { Notes } from '../app/src/music/model'

/** Sounding intervals are half-open. Releases precede the next attack at a shared timestamp. */
export function catalogRow(notes: Notes, id: string, title: string, category: string) {
  const count = notes.key.length
  if (!count) throw new Error('演示乐谱为空')
  const ends = Array.from(notes.time, (start, i) => start + notes.length[i]).sort((a, b) => a - b)
  let peak = 0
  let ended = 0
  for (let i = 0; i < count; i++) {
    while (ended < count && ends[ended] <= notes.time[i]) ended++
    peak = Math.max(peak, i + 1 - ended)
  }
  return [
    id,
    title,
    '小世炎',
    category,
    Math.ceil(ends[count - 1]),
    count,
    new Set(notes.track).size,
    peak,
  ] as const
}
