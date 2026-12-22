import type { Settings } from '../data/profile'
import { clamp } from '../music/model'
import { visibleRows } from './score-clock'

// A voice is one track. A system is one time interval containing every
// visible voice. Scrolling through voices must not advance the playhead.
export interface Lanes {
  first: number
  count: number
}

type Options = Pick<Settings, 'numberFlow' | 'sheet' | 'notationScale' | 'waterfall'>

export function laneCapacity(total: number, h: number, s: Options) {
  if (total <= 2 || s.sheet === 'staff') return total
  const fixed = s.sheet === 'jianpu' && s.numberFlow === 'fixed'
  const budget = h / Math.max(6.55, 7.8 * s.notationScale) - (s.sheet === 'both' ? 21.6 : 0) - 0.65
  // Prefer showing at least a trio together, even on a landscape phone.
  const minimum = fixed && h >= 108 ? 3 : 1
  return clamp(Math.floor(budget / 6.3), minimum, total)
}

export function fixedLayout(lines: number, w: number, h: number, s: Options) {
  const available = Math.max(1, h - 2)
  const spaces = lines * 6.22 + 0.65
  const minimum = lines <= 2 ? 4.8 : Math.max(5.75, 6 * s.notationScale)
  // Ordinarily both the active system and the following one are visible.
  // A score filling the stage gets larger type, not a third melody row.
  const rows = lines === 1 || available >= 2 * spaces * minimum ? 2 : 1
  const preferred = s.waterfall ? (w < 540 ? 9.65 : 11.65) : clamp(w / 73, 10.5, 19)
  const gap = Math.min(available / (rows * spaces), preferred * s.notationScale)
  return { rows, gap }
}

function smooth(x: number) {
  const a = clamp(x, 0, 1)
  return a * a * (3 - 2 * a)
}

// Only the retired slot may change. Fade through the background instead
// of drawing two strings of digits on top of each other. The live system
// and the next cue are always legible, including on a seek or a wait.
export function rowLayers(
  count: number,
  active: number,
  rows: number,
  elapsed: number,
  duration: number,
  speed: number,
  moving: boolean,
) {
  const live = visibleRows(count, active, rows)
  const span = Math.min(205 * speed, duration * 0.33)
  const retiring = moving && rows > 1 && active > 0 && elapsed >= 0 && elapsed < span
  const previous = retiring ? visibleRows(count, active - 1, rows) : []
  return live.map((item) => {
    const old = previous.find((p) => p.slot === item.slot && p.row !== item.row)
    if (!old || item.row === active) return { ...item, opacity: 1 }
    const ratio = elapsed / span
    return ratio < 0.42
      ? { ...old, opacity: 1 - smooth(ratio / 0.42) }
      : { ...item, opacity: smooth((ratio - 0.42) / 0.58) }
  })
}

export function cueStrength(remaining: number, speed: number) {
  return 0.8 * smooth(1 - remaining / (360 * speed))
}
