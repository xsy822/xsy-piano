import { keyDuration, type Hand, type Notes } from './model'
import type { Arrangement } from './fingering'

export interface Contact {
  index: number
  at: number
  key: number
}
interface Path {
  note: Contact
  score: number
  parent?: Path
}

// Adjacent keys can be struck by different fingers without moving the palm.
// Wider movements need advance notice. The limit is in semitones/ms.
export const reachIn = (ms: number) => 8.05 + ms * 0.044 + Math.min(3.9, Math.max(0, (ms - 72) * 0.076))

// Solve the melody before adding harmony. The cost of a filler is never
// allowed to push the next phrase out of reach. Only when two lead attacks
// are physically incompatible do duration, accents and continuity break ties.
export function reserveMelody(
  notes: Notes,
  primary: Uint8Array,
  options: Arrangement,
  locked?: Uint8Array,
) {
  const { time, track, key, velocity } = notes
  const sparse = options.reduction === 'sparse'
  const result: Contact[][] = [[], [], []]
  const candidates: Contact[] = []
  const beams: Path[][] = [[], [], []]
  let start = -Infinity,
    previous: Hand = 2,
    last = -Infinity
  for (let i = 0; i < time.length; i++) {
    if (time[i] - start > 24) start = time[i]
    if (!primary[i]) continue
    const id = track[i]
    const part = options.tracks?.[id] ?? options.fallback
    const pitch = key[i] + (part?.transpose ?? 0)
    if (part?.route === 'off' || pitch < 21 || pitch > 108 || !velocity[i]) continue
    // Use a small dead band around middle C to keep the same phrase
    // in one hand. An explicit part assignment always wins.
    const hand: Hand =
      locked?.[i] === 1
        ? 1
        : locked?.[i] === 2
          ? 2
          : part?.route === 'left'
            ? 1
            : part?.route === 'right'
              ? 2
              : start - last < 680 && pitch >= 55 && pitch <= 61
                ? previous
                : pitch < 59
                  ? 1
                  : 2
    previous = hand
    last = start
    const note: Contact = { index: i, at: start, key: pitch }
    candidates.push(note)
    const beam = beams[hand]
    let parent: Path | undefined,
      prior = 0
    for (const path of beam) {
      const dt = start - path.note.at
      if (dt < (sparse ? 145 : 62)) continue
      const d = Math.abs(pitch - path.note.key)
      if (d > reachIn(dt)) continue
      // Repeated jumps in one direction cannot use the full thumb-to-
      // little-finger span over and over. Leave room to move the wrist.
      if (
        path.parent &&
        Math.abs(path.parent.note.key - pitch) > 8 + (start - path.parent.note.at) * 0.075
      )
        continue
      const score = path.score - Math.max(0, d - 7) * 0.014 * Math.max(0, 1 - dt / 500)
      if (score > prior) {
        parent = path
        prior = score
      }
    }
    const score = prior + 1 + Math.min(1, keyDuration(notes, i) / 420) * 0.8 + velocity[i] / 188
    beam.push({ score, note, parent })
    beam.sort((a, b) => b.score - a.score)
    // Keep one older prefix as an escape from a cluster of short attacks.
    if (beam.length > 32) {
      const reachable = beam.find((p) => p.note.at <= start - 580)
      beam.length = 32
      if (reachable && !beam.includes(reachable)) beam.push(reachable)
    }
  }
  for (const hand of [1, 2]) {
    for (let path: Path | undefined = beams[hand][0]; path; path = path.parent)
      result[hand].push(path.note)
    result[hand].reverse()
  }
  if (sparse || locked || result[1].length + result[2].length === candidates.length) return result
  // In the middle register the other hand may already be over the
  // missed key. Hand off the attack only if it fits between both of
  // that hand's neighbours, and without reaching across the other hand.
  const filled: Contact[][] = [[], [], []],
    cursor = [0, 0, 0]
  const fits = (a: Contact, b: Contact) => {
    const gap = b.at - a.at
    return gap >= 68 && Math.abs(b.key - a.key) <= reachIn(gap)
  }
  for (const note of candidates) {
    const side = result[1][cursor[1]] === note ? 1 : result[2][cursor[2]] === note ? 2 : 0
    if (side) {
      filled[side].push(note)
      cursor[side]++
      continue
    }
    const { index, key, at } = note
    if (key < 48 || key > 72) continue
    const mode = (options.tracks?.[track[index]] ?? options.fallback)?.route
    if (mode && mode !== 'auto') continue
    for (const hand of key < 60 ? [1, 2] : [2, 1]) {
      const prev = filled[hand].at(-1),
        next = result[hand][cursor[hand]]
      if ((prev && !fits(prev, note)) || (next && !fits(note, next))) continue
      if (![prev, next].some((n) => n && Math.abs(n.at - at) < 800 && Math.abs(n.key - key) <= 8))
        continue
      const other = 3 - hand,
        sign = hand === 1 ? -1 : 1
      if (
        [filled[other].at(-1), result[other][cursor[other]]].some(
          (n) => n && Math.abs(n.at - at) < 190 && (key - n.key) * sign < 2,
        )
      )
        continue
      filled[hand].push(note)
      break
    }
  }
  return filled
}
