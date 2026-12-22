import { Layout } from './keyboard'
import { reserveMelody, reachIn, type Contact } from './contacts'
import { isBlack, keyDuration, type Hand, type Notes } from './model'

type Chord = { indices: number[]; at: number; choices: Choice[] }
type Choice = { digits: number[]; cost: number; parent: number; center: number }

// Digits are ordered from low to high on the right. Mirror them for the left.
const combinations = Array.from({ length: 6 }, () => [] as number[][])
for (let m = 1; m < 32; m++) {
  const digits = [1, 2, 3, 4, 5].filter((d) => m & (1 << (d - 1)))
  combinations[digits.length].push(digits)
}
// Pins are signed digits. Refit the other notes of a hand around explicit
// choices. Pressing two keys with one finger or crossing digits is not a pose.
export interface ChordKey {
  id: number
  pitch: number
  hand: number
  finger: number
  pin: number
}
export function refitChord(notes: ChordKey[]) {
  const assignment = new Map<number, number>()
  for (const side of [1, 2] as const) {
    const sign = side === 1 ? -1 : 1
    const keys = notes
      .filter((n) => (n.pin ? n.pin * sign > 0 : n.hand === side && n.finger))
      .sort((a, b) => sign * (a.pitch - b.pitch))
    if (!keys.length) continue
    if (keys.length > 5 || Math.abs(keys[0].pitch - keys.at(-1)!.pitch) > 12) return
    let best = Infinity,
      winner: number[] | undefined
    for (const digits of combinations[keys.length]) {
      let cost = 0
      for (let i = 0; i < keys.length; i++) {
        const n = keys[i],
          digit = digits[i]
        if (n.pin && n.pin !== digit * sign) {
          cost = Infinity
          break
        }
        if (i && n.pitch === keys[i - 1].pitch) {
          cost = Infinity
          break
        }
        if (!n.pin) cost += Math.abs(n.finger - digit) * 2
        if (isBlack(n.pitch) && (digit === 1 || digit === 5)) cost += 0.12
        if (i) {
          const spreadDelta = spread[digit] - spread[digits[i - 1]]
          cost += 0.014 * (Math.abs(n.pitch - keys[i - 1].pitch) - spreadDelta) ** 2
        }
      }
      if (cost < best) {
        best = cost
        winner = digits
      }
    }
    if (!winner) return
    for (let i = 0; i < keys.length; i++) assignment.set(keys[i].id, winner[i] * sign)
  }
  return assignment
}
const spread = [0, 0, 3.4, 5.3, 7, 9]
const gapLimit = [0, 0, 7, 9, 11, 12]
function shapes(notes: Notes, indices: number[], side: Hand): Choice[] {
  const choices: Choice[] = []
  for (const order of combinations[indices.length]) {
    const digits = side === 1 ? [...order].reverse() : order
    let cost = 0,
      center = 0
    for (let j = 0; j < digits.length; j++) {
      const f = digits[j],
        key = notes.key[indices[j]]
      if (isBlack(key)) cost += f === 1 ? 1.55 : f === 5 ? 0.85 : 0
      center += key + (side === 1 ? 1 : -1) * (spread[f] - 5)
      if (j === 0) continue
      const prev = digits[j - 1]
      const gap = key - notes.key[indices[j - 1]]
      const natural = Math.abs(spread[f] - spread[prev])
      const max = Math.min(
        gapLimit[Math.abs(f - prev) + 1],
        natural + (Math.min(f, prev) === 1 ? 4 : 2.3),
      )
      cost += Math.pow((gap - natural) * 0.5, 2) + Math.max(0, gap - max) * 8
    }
    // Checking only adjacent gaps lets a thumb and middle finger span
    // an entire octave when one or two inner notes are also present.
    if (digits.length > 1) {
      const span =
        geometry.byKey[notes.key[indices.at(-1)!]].center - geometry.byKey[notes.key[indices[0]]].center
      const lo = Math.min(digits[0], digits.at(-1)!),
        hi = Math.max(digits[0], digits.at(-1)!)
      const comfortable = lo === 1 ? [0, 0, 4.1, 5.2, 6.25, 7.2][hi] : [0, 2.65, 3.85, 5.15][hi - lo]
      cost += Math.max(0, span - comfortable) ** 2 * 34
    }
    choices.push({ digits, cost, center: center / indices.length, parent: 0 })
  }
  return choices
}

function transition(notes: Notes, side: Hand, a: Chord, b: Chord, x: Choice, y: Choice) {
  const dt = b.at - a.at
  const movement = Math.abs(x.center - y.center)
  let cost = (movement * 0.54) / (1 + dt / 550)
  // In fast octave jumps an inverted fingering can double the travel
  // of the wrist. Start turning on the preceding attacks instead.
  const excess = Math.max(0, movement - 1.6 - dt * 0.05)
  cost += excess * excess * 0.16
  for (let p = 0; p < a.indices.length; p++)
    for (let q = 0; q < b.indices.length; q++) {
      const i = a.indices[p],
        j = b.indices[q]
      const before = x.digits[p],
        after = y.digits[q]
      const distance = (notes.key[j] - notes.key[i]) * (side === 1 ? -1 : 1)
      if (!distance) {
        if (before !== after) cost += 1.35
        continue
      }
      const overlap = keyDuration(notes, i) > dt + 70
      if (after === before) {
        cost += (overlap ? 8 : 2.8) / (1 + dt / 700)
        // An arpeggio split across a chord boundary may have much less
        // actual travel time than the two group timestamps suggest.
        const available = notes.time[j] - notes.time[i]
        const required =
          Math.abs(distance) * 11 + (isBlack(notes.key[i]) !== isBlack(notes.key[j]) ? 12 : 0)
        if (required > available) cost += 20 + required - available
      } else if (distance * (after - before) < 0) {
        const thumb = before === 1 || after === 1
        cost += (thumb ? 1.65 : 5.5) / (1 + dt / 700)
        if (overlap) cost += 2
      } else if (a.indices.length === 1 && b.indices.length === 1) {
        const step = Math.abs(distance)
        if (step <= 2 && Math.abs(after - before) !== 1) cost += 1.05
        if (step >= 12 && Math.abs(after - before) < 3) cost += 1.8
      }
    }
  return cost
}

// A bounded dynamic program chooses the least costly path through each phrase.
function solve(notes: Notes, side: Hand, phrase: Chord[], finger: Uint8Array) {
  if (!phrase.length) return
  for (let n = 1; n < phrase.length; n++) {
    const a = phrase[n - 1],
      b = phrase[n]
    for (const y of b.choices) {
      let best = Infinity
      for (let j = 0; j < a.choices.length; j++) {
        const x = a.choices[j]
        const value = x.cost + transition(notes, side, a, b, x, y)
        if (value < best) {
          best = value
          y.parent = j
        }
      }
      y.cost += best
    }
  }
  const last = phrase[phrase.length - 1].choices
  let choice = last.reduce((best, c, i) => (c.cost < last[best].cost ? i : best), 0)
  for (let n = phrase.length - 1; n >= 0; n--) {
    const { choices, indices } = phrase[n]
    const selected = choices[choice]
    for (let k = 0; k < indices.length; k++) finger[indices[k]] = selected.digits[k]
    choice = selected.parent
  }
  phrase.length = 0
}

function split(notes: Notes, indices: number[], preferred: Map<number, Hand>, centers: number[]) {
  let bestCost = Infinity,
    best = 0
  const key = (j: number) => notes.key[indices[j]]
  for (let pivot = 0; pivot <= indices.length; pivot++) {
    let cost = 0
    for (const side of [1, 2] as const) {
      const from = side === 1 ? 0 : pivot,
        to = side === 1 ? pivot : indices.length
      if (to === from) continue
      const span = key(to - 1) - key(from)
      cost += Math.max(0, span - 12) * 20 + Math.max(0, to - from - 5) * 70
      cost += Math.abs((key(from) + key(to - 1)) / 2 - centers[side]) * 0.15 + 1
      for (let j = from; j < to; j++) {
        const hint = preferred.get(notes.track[indices[j]])
        if (hint && hint !== side) cost += 6
        cost += Math.max(0, side === 1 ? key(j) - 65 : 55 - key(j)) * 0.32
      }
    }
    if (cost < bestCost) {
      best = pivot
      bestCost = cost
    }
  }
  return best
}

export interface Arrangement {
  melodyTrack?: number
  melodyOnly?: boolean
  projection?: import('./projection').Projection
  followHands?: boolean
  line?: import('./melody').LinePlan
  voiceTracks?: number[]
  fallback?: { route: 'auto' | 'left' | 'right' | 'off'; transpose: number }
  reduction?: 'balanced' | 'outline' | 'sparse' | 'full'
  tracks?: Record<number, { route: 'auto' | 'left' | 'right' | 'off'; transpose: number }>
}

// The raw score stays intact. These indices alone drive the demonstration and
// the default scoring targets. Dense passages keep the melody and bass outline.
function playableChord(
  notes: Notes,
  ids: number[],
  side: Hand,
  previous: number,
  elapsed: number,
  sparse: boolean,
  at: number,
  reserved: Contact | undefined,
  next: Contact | undefined,
) {
  if (!reserved && elapsed < (sparse ? 145 : 68)) return []
  const key = notes.key
  const ordered = side === 1 ? ids : ids.slice().reverse()
  const limit = Math.min(32, 2 + elapsed * 0.053)
  const gap = next ? next.at - at : Infinity
  const ready = (center: number) =>
    !next ||
    (gap >= (sparse ? 145 : 68) &&
      Math.abs(next.key - center) <= Math.min(reachIn(gap), 2 + gap * 0.051))
  const anchor =
    reserved?.index ??
    ordered.find((i) => (Math.abs(key[i] - previous) <= limit || elapsed >= 590) && ready(key[i]))
  if (anchor === undefined) return []
  if (sparse) return [anchor]
  const result = [anchor]
  let lo = key[anchor],
    hi = lo
  for (const i of ordered) {
    if (i === anchor || result.length === 5) continue
    // In the upper part a grace note above the chosen line should not
    // quietly become the apparent tune again when filling the chord.
    if (reserved && side === 2 && key[i] > key[anchor]) continue
    const low = Math.min(lo, key[i]),
      high = Math.max(hi, key[i])
    if (high - low > 12) continue
    if (Math.abs(key[i] - previous) > limit + 3 && elapsed < 590) continue
    if (!ready((low + high) / 2)) continue
    if (ordered.length > 5 && result.some((j) => Math.abs(key[j] - key[i]) < 3)) continue
    result.push(i)
    lo = low
    hi = high
  }
  return result.sort((a, b) => key[a] - key[b])
}

const geometry = new Layout(52)
export function assignHands(
  raw: Notes,
  means: Map<number, number>,
  peak: number,
  config: Arrangement = {},
  melody?: number,
  primary = new Uint8Array(raw.key.length) as Uint8Array,
  locked?: Uint8Array,
) {
  const hand = new Uint8Array(raw.key.length)
  const finger = new Uint8Array(raw.key.length)
  const playable = new Uint8Array(raw.key.length)
  const route = config.tracks ?? {}
  const reservations = reserveMelody(raw, primary, config, locked)
  const reserved = new Uint8Array(raw.key.length)
  const cursor = [0, 0, 0]
  for (const side of [1, 2]) for (const item of reservations[side]) reserved[item.index] = side
  const line = config.line?.only ? primary : undefined
  // A doubled note may straddle two chord windows. Reserve its actual
  // key before partitioning either window so the accompaniment cannot
  // trigger it with the opposite hand just before the lead does.
  const keys = new Uint8Array(raw.key.length)
  const imminent = new Float64Array(128).fill(Infinity)
  for (let j = raw.key.length - 1; j >= 0; j--) {
    const key = raw.key[j] + ((route[raw.track[j]] ?? config.fallback)?.transpose ?? 0)
    if (key < 21 || key > 108) continue
    if (imminent[key] - raw.time[j] <= 24) continue
    if (reserved[j]) imminent[key] = raw.time[j]
    keys[j] = key
  }
  const notes = { ...raw, key: keys }
  const preferred = new Map<number, Hand>()
  const parts = [...means]
    .filter(
      ([id]) => (route[id] ?? config.fallback)?.route !== 'off' && (!config.melodyOnly || id === melody),
    )
    .sort((a, b) => a[1] - b[1])
  if (parts.length === 2 && parts[1][1] - parts[0][1] >= 4) {
    preferred.set(parts[0][0], 1)
    preferred.set(parts[1][0], 2)
  }
  const centers = [0, 49, 69]
  const previous = [0, 49, 69]
  const last = [0, -Infinity, -Infinity]
  const phrases: Chord[][] = [[], [], []]
  let selected = 0
  const sparse = config.reduction === 'sparse'
  const outline = config.reduction === 'outline' && reservations[1].length + reservations[2].length > 0
  const byKey = new Int32Array(128).fill(-1)
  const lastAttack = new Float64Array(128).fill(-Infinity)
  for (let i = 0; i < notes.time.length;) {
    const at = notes.time[i]
    const unique: number[] = []
    let end = i
    while (end < hand.length && notes.time[end] - at <= 24) {
      const t = notes.track[end]
      const option = route[t] ?? config.fallback
      const key = keys[end]
      const side =
        option?.route === 'left'
          ? 1
          : option?.route === 'right'
            ? 2
            : (preferred.get(t) ?? ((key || raw.key[end]) < 60 ? 1 : 2))
      hand[end] = locked?.[end] || side
      if (
        key >= 21 &&
        key <= 108 &&
        raw.velocity[end] &&
        notes.time[end] - lastAttack[key] > 24 &&
        option?.route !== 'off' &&
        (!line || line[end]) &&
        (!config.melodyOnly || t === melody)
      ) {
        const other = byKey[key]
        if (other < i) unique.push(key)
        // Some legacy scores contain two copies of the melody offset by
        // only a few milliseconds. Keep the selected track in this case.
        const preferredCopy = reserved[end] ? 2 : Number(t === melody)
        const otherPreferred =
          other >= i && reserved[other] ? 2 : Number(other >= i && notes.track[other] === melody)
        if (
          other < i ||
          preferredCopy > otherPreferred ||
          (preferredCopy === otherPreferred && notes.velocity[end] > notes.velocity[other])
        )
          byKey[key] = end
      }
      end++
    }
    if (!unique.length) {
      i = end
      continue
    }
    const group = unique.sort((a, b) => a - b).map((k) => byKey[k])
    // Bound split search by the physical number of fingers, even for a giant chord.
    const dense =
      !config.melodyOnly &&
      !line &&
      (group.length > 10 ||
        (peak > 40 &&
          ((end >= 20 && at - notes.time[end - 20] < 240) ||
            (i + 20 < hand.length && notes.time[i + 20] - at < 240))))
    let pivot =
      group.length > 10
        ? group.filter((j) => keys[j] < 60).length
        : split(notes, group, preferred, centers)
    for (let n = 0; n < group.length; n++) {
      const j = group[n]
      const mode = (route[notes.track[j]] ?? config.fallback)?.route
      if (mode === 'left' || mode === 'right') continue
      if (reserved[j] === 2) pivot = Math.min(n, pivot)
      if (reserved[j] === 1) pivot = Math.max(n + 1, pivot)
    }
    const sides: number[][] = [[], [], []]
    for (let n = 0; n < group.length; n++) {
      const index = group[n],
        mode = (route[notes.track[index]] ?? config.fallback)?.route
      const side =
        locked?.[index] ||
        reserved[index] ||
        (mode === 'left' ? 1 : mode === 'right' ? 2 : n < pivot ? 1 : 2)
      hand[index] = side
      sides[side].push(index)
      if (config.reduction === 'full') {
        playable[index] = 1
        lastAttack[keys[index]] = notes.time[index]
      }
    }
    for (const side of [1, 2] as const) {
      const candidates = sides[side]
      const plan = reservations[side]
      while (cursor[side] < plan.length && plan[cursor[side]].at < at) cursor[side]++
      const lead = plan[cursor[side]]?.at === at ? plan[cursor[side]++] : undefined
      const next = plan[cursor[side]]
      if (!candidates.length) continue
      const dt = at - last[side]
      if (!lead && outline) {
        // One lower voice below the tune. Do not invent notes in a
        // single melodic part during a pause or play the omitted turns.
        if (side === 2 || dt < 180 || line) continue
        const right = reservations[2]
        const upcoming = right[cursor[2]],
          recent = right[cursor[2] - 1]
        const active =
          upcoming && upcoming.at - at < 800
            ? upcoming
            : recent && at - recent.at < 1400
              ? recent
              : undefined
        if (!active) continue
        const bass = candidates.find((j) => keys[j] <= Math.min(60, active.key - 7) && !primary[j])
        if (bass === undefined) continue
        candidates.length = 1
        candidates[0] = bass
      }
      if (!lead && dense && dt < 126) continue
      if (dense && candidates.length > 1) {
        // In ornamental clusters favor the main line, clear attacks and
        // longer notes near the previous position over the most extreme key.
        const rank = (j: number) => {
          const pitch = keys[j]
          return (
            (notes.track[j] === melody ? 9 : 0) +
            notes.velocity[j] / 11 +
            Math.min(notes.length[j], 400) / 55 -
            Math.abs(pitch - (side === 1 ? 45 : 75)) * 0.17 -
            Math.abs(pitch - previous[side]) * 0.22
          )
        }
        const sign = side === 1 ? 1 : -1
        candidates.sort((a, b) => sign * (rank(b) - rank(a)))
      }
      const indices = playableChord(
        notes,
        candidates,
        side,
        previous[side],
        dt,
        sparse || dense || outline,
        at,
        lead,
        next,
      )
      if (!indices.length) continue
      const lo = keys[indices[0]],
        hi = keys[indices[indices.length - 1]]
      const phrase = phrases[side]
      if (phrase.length && (dt > 1400 || phrase.length >= 96)) solve(notes, side, phrase, finger)
      centers[side] = 0.75 * centers[side] + (0.25 * (lo + hi)) / 2
      previous[side] = (lo + hi) / 2
      last[side] = at
      for (const j of indices) {
        playable[j] = 1
        lastAttack[keys[j]] = notes.time[j]
      }
      selected += indices.length
      phrase.push({ indices, at, choices: shapes(notes, indices, side) })
    }
    i = end
  }
  solve(notes, 1, phrases[1], finger)
  solve(notes, 2, phrases[2], finger)
  // A dense pair of five-note chords can leave no feasible fingering.
  // Keep the accompaniment, but never teleport the same finger to the next key.
  const lastDigit = new Int32Array(10).fill(-1)
  for (let i = 0; i < finger.length; i++) {
    if (!finger[i]) continue
    const d = (hand[i] - 1) * 5 + finger[i] - 1,
      prev = lastDigit[d]
    if (prev >= 0 && notes.time[i] - notes.time[prev] < 175) {
      const a = geometry.byKey[keys[prev]],
        b = geometry.byKey[keys[i]]
      const required = Math.hypot(a.center - b.center, a.black === b.black ? 0 : 2.15) * 17.5
      if (notes.time[i] - notes.time[prev] < required) {
        const drop = reserved[i] && !reserved[prev] ? prev : i
        finger[drop] = 0
        if (config.reduction !== 'full') playable[drop] = 0
        selected--
        if (drop === i) continue
      }
    }
    lastDigit[d] = i
  }
  return { hand, finger, playable, overflow: raw.time.length - selected }
}
