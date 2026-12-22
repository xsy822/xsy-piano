import { lowerBound, keyDuration, type Score } from './model'
import type { Column } from './notation'
import type { BeatGrid } from './timing'
import { pitchClass } from './tuning'

export type KeyPolicy = 'single' | 'stable' | 'clear'
export interface KeyEdit {
  from: number
  to: number
  root: number
}
export interface KeySection extends KeyEdit {
  manual: boolean
  total: number
  before: number
  after: number
  gap: number
}
export interface KeyPlan {
  sections: KeySection[]
  starts: Float64Array
  before: number
  after: number
  total: number
  base: number
}

const names = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
export const doName = (root: number, shift = 0) => names[pitchClass(root + shift)]
export const alteration = (pitch: number, root: number) =>
  Number(!!(0x54a & (1 << pitchClass(pitch - root))))
export const keyAt = (plan: KeyPlan, time: number) =>
  Math.max(0, lowerBound(plan.starts, time + 0.0001) - 1)

// Manual ranges are stored in the original register. A global transposition
// can be changed, cleared or shared without modifying any saved boundaries.
export function setKeyEdit(prior: KeyEdit[], edit: KeyEdit) {
  const { from, to, root } = edit
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    from < 0 ||
    to <= from ||
    to > 95_000_000 ||
    !Number.isInteger(root) ||
    root < -1 ||
    root > 11
  )
    return prior
  const result: KeyEdit[] = []
  for (const e of prior) {
    if (e.to <= from || e.from >= to) result.push(e)
    else {
      if (e.from < from) result.push({ ...e, to: from })
      if (e.to > to) result.push({ ...e, from: to })
    }
  }
  if (root >= 0) result.push({ from, to, root })
  return result.sort((a, b) => a.from - b.from)
}

interface Phrase {
  from: number
  stop: number
  bar: number
  count: number
  // Weighted accidentals matter more in quick passages. Retain plain counts
  // for the final comparison, so no chromatic note is ever silently suppressed.
  weight: Float64Array
  countByPitch: Uint32Array
  prior?: number
  boundary: number
  cost: Float64Array
}
interface Pick {
  root: number
  first: number
  last: number
  count: number
}

function phrase(from: number, bar: number, boundary: number, prior?: number): Phrase {
  return {
    from,
    stop: from,
    bar,
    count: 0,
    weight: new Float64Array(12),
    countByPitch: new Uint32Array(12),
    prior,
    boundary,
    cost: new Float64Array(12),
  }
}
function scorePhrase(group: Phrase) {
  const { weight, count } = group
  for (let key = 0; key < 12; key++) {
    let cost = 0
    for (let k = 0; k < 12; k++) cost += alteration(k, key) * weight[k]
    // Use tonic/dominant support and any MIDI signature to break near-ties.
    // A passing chromatic inflection alone must not move the key of a phrase.
    cost -= Math.min(
      0.082,
      weight[key] * 0.015 + weight[(key + 7) % 12] * 0.009 + weight[(key + 9) % 12] * 0.008,
    )
    if (group.prior === key) cost -= Math.min(0.48, count * 0.047)
    group.cost[key] = cost
  }
}

// Viterbi over the twelve possible values of numbered 1. Only measure
// boundaries, explicit signatures and breaks in the phrase can start a key.
// Resolve short outliers as a whole, never by changing just the accidental.
function choose(groups: Phrase[], policy: KeyPolicy, initial: number) {
  const stable = policy === 'stable'
  const penalty = stable ? 6.15 : 2.55
  const parent = new Uint8Array(groups.length * 12)
  let prev = new Float64Array(12),
    next = new Float64Array(12)
  for (let j = 0; j < groups.length; j++) {
    const g = groups[j]
    scorePhrase(g)
    let winner = 0
    for (let k = 1; k < 12; k++) if (prev[k] < prev[winner]) winner = k
    for (let k = 0; k < 12; k++) {
      const change = prev[winner] + penalty * g.boundary
      const take = j > 0 && change < prev[k]
      parent[12 * j + k] = take ? winner : k
      next[k] = g.cost[k] + (take ? change : prev[k]) + (j === 0 && k !== initial ? 0.095 : 0)
    }
    const swap = prev
    prev = next
    next = swap
  }
  let root = 0
  for (let k = 1; k < 12; k++) if (prev[k] < prev[root]) root = k
  const picks: Pick[] = []
  for (let j = groups.length - 1; j >= 0; j--) {
    const last = picks.at(-1)
    if (last && last.root === root) {
      last.first = j
      last.count += groups[j].count
    } else picks.push({ first: j, last: j, count: groups[j].count, root })
    root = parent[12 * j + root]
  }
  picks.reverse()
  // A second pass favours a nearby key over a switch that would be too
  // short to prepare for. Explicit MIDI changes can be briefer.
  for (let j = 0; j < picks.length && picks.length > 1; j++) {
    const p = picks[j],
      first = groups[p.first],
      end = groups[p.last]
    const span = end.stop - first.from
    if (
      (p.count >= (stable ? 10 : 6) && span >= (stable ? 4600 : 2350)) ||
      (first.prior === p.root && p.count >= 4 && span >= 1550)
    )
      continue
    let best = Infinity,
      replacement = p.root
    for (const k of [picks[j - 1]?.root, picks[j + 1]?.root]) {
      if (k === undefined) continue
      let cost = 0
      for (let i = p.first; i <= p.last; i++) cost += groups[i].cost[k]
      if (cost < best) {
        best = cost
        replacement = k
      }
    }
    p.root = replacement
  }
  const result: Pick[] = []
  for (const p of picks) {
    const last = result.at(-1)
    if (last && last.root === p.root) {
      last.last = p.last
      last.count += p.count
    } else result.push({ ...p })
  }
  return result
}

export function planKeys(
  columns: Column[],
  score: Score,
  grid: BeatGrid,
  policy: KeyPolicy,
  tonic: number,
  edits: KeyEdit[] = [],
): KeyPlan | undefined {
  if (policy === 'single') return
  const groups: Phrase[] = []
  const signatures = score.timing?.signatures
  let sig = 0,
    previous = -Infinity,
    lastStop = 0,
    prior: number | undefined
  let base = 0,
    initial = 0,
    total = 0,
    before = 0
  for (const c of columns) {
    let entered = false
    for (const n of c.numbers) {
      if (!n || score.timing?.parts?.[score.track[n.index]]?.channel === 9) continue
      if (!total) {
        base = n.pitch - score.key[n.index]
        initial = pitchClass(tonic + n.pitch - n.numberPitch)
      }
      if (!entered) {
        let explicit = false
        while (signatures && sig < signatures.length && signatures[sig][0] <= c.time + 25) {
          const change = signatures[sig++]
          prior = pitchClass(change[1] * 7 + base)
          explicit = true
        }
        const bar = grid.bar(c.beat + 0.04),
          last = groups.at(-1),
          silence = c.time - lastStop
        const breath = silence >= Math.max(460, grid.durationAt(c.time) * 1.12)
        if (!last || explicit || last.bar !== bar || breath) {
          const boundary = explicit ? 0.28 : breath ? 0.52 : silence > 245 ? 0.77 : 1
          groups.push(phrase(c.time, bar, boundary, prior))
        }
        entered = true
      }
      const current = groups.at(-1)!
      const k = pitchClass(n.pitch)
      current.count++
      current.countByPitch[k]++
      current.weight[k] += 1 + (c.time - previous < 230 ? 0.38 : 0) + Math.min(n.value, 1) * 0.13
      current.stop = Math.max(
        current.stop,
        c.time + Math.max(45, Math.min(1200, keyDuration(score, n.index))),
      )
      lastStop = current.stop
      before += alteration(n.numberPitch, tonic)
      total++
    }
    if (entered) previous = c.time
  }
  if (!groups.length) return
  // Compare actual counts after smoothing short sections. The policy with
  // fewer switches can occasionally win on both measures, e.g. when a
  // fleeting chromatic passage would otherwise split a long phrase.
  const costs = new Float64Array(12)
  for (const g of groups)
    for (let k = 0; k < 12; k++) {
      const n = g.countByPitch[k]
      if (n) for (let key = 0; key < 12; key++) costs[key] += n * alteration(k, key)
    }
  let best = initial
  for (let k = 0; k < 12; k++) if (costs[k] < costs[best]) best = k
  const single = [{ first: 0, last: groups.length - 1, count: total, root: best }]
  function evaluate(choice: KeyPolicy) {
    const path = choose(groups, choice, initial)
    let cost = 0
    for (const p of path)
      for (let j = p.first; j <= p.last; j++) {
        const g = groups[j]
        for (let k = 0; k < 12; k++) cost += g.countByPitch[k] * alteration(k, p.root)
      }
    if (
      cost > costs[best] ||
      (path.length > 1 && cost === costs[best]) ||
      (before === 0 && !signatures?.length)
    )
      return { path: single, cost: costs[best] }
    return { path, cost }
  }
  const stable = evaluate('stable')
  let picks = stable.path
  if (policy === 'clear' && stable.cost > 0) {
    const clear = evaluate('clear')
    if (
      clear.cost < stable.cost ||
      (clear.cost === stable.cost && clear.path.length < stable.path.length)
    )
      picks = clear.path
  }
  const sections: KeySection[] = []
  let edit = 0,
    cursor = 0,
    after = 0,
    release = 0
  for (const col of columns) {
    while (cursor + 1 < picks.length && groups[picks[cursor + 1].first].from <= col.time) cursor++
    while (edit < edits.length && edits[edit].to <= col.time) edit++
    const manual = !!edits[edit] && edits[edit].from <= col.time
    const root = manual ? pitchClass(edits[edit].root + base) : picks[cursor].root
    for (const n of col.numbers) {
      if (!n || score.timing?.parts?.[score.track[n.index]]?.channel === 9) continue
      let section = sections.at(-1)
      if (!section || section.root !== root) {
        if (section) section.to = col.time
        sections.push(
          (section = {
            from: col.time,
            to: score.end,
            root,
            manual,
            total: 0,
            before: 0,
            after: 0,
            gap: Math.max(0, col.time - release),
          }),
        )
      }
      if (manual) section.manual = true
      release = Math.max(release, score.time[n.index] + keyDuration(score, n.index))
      section.total++
      section.before += alteration(n.numberPitch, tonic)
      const extra = alteration(n.pitch, root)
      section.after += extra
      after += extra
    }
  }
  return { before, after, total, sections, base, starts: Float64Array.from(sections, (s) => s.from) }
}

// The same map can be applied to an A–B range without changing keys on seek.
export function applyKeys(columns: Column[], plan: KeyPlan) {
  let j = columns.length ? keyAt(plan, columns[0].time) : 0,
    extra = 0
  for (const c of columns) {
    const prev = plan.sections[j].root
    while (j + 1 < plan.sections.length && c.time + 0.0001 >= plan.starts[j + 1]) j++
    const root = plan.sections[j].root
    c.root = root
    if (root !== prev) {
      c.modulation = true
      extra += 5.35
    }
    c.pos += extra
  }
}
