import { clamp, isBlack } from '../music/model'
import { step, type WrittenNote } from '../music/notation'

type Ctx = CanvasRenderingContext2D
export function line(
  ctx: Ctx,
  x: number,
  y: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x2, y2)
  ctx.lineWidth = width
  ctx.strokeStyle = color
  ctx.stroke()
}
export function dot(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, 2 * Math.PI)
  ctx.fill()
}
function glyph(ctx: Ctx, char: string, x: number, y: number, space: number, color: string) {
  ctx.font = 4 * space + 'px Bravura'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = color
  ctx.fillText(char, x, y)
}
export function stave(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  g: number,
  clef: 'G' | 'F',
  beats: number,
  unit: number,
) {
  for (let lineIndex = 0; lineIndex < 5; lineIndex++)
    line(ctx, x, y + lineIndex * g, w, y + lineIndex * g, 0.85, '#8994b6b8')
  const ink = '#dae0f6'
  glyph(ctx, clef === 'G' ? '\ue050' : '\ue062', x + g * 0.57, y + (clef === 'G' ? 3 : 1) * g, g, ink)
  for (const [n, at] of [
    [beats, 1],
    [unit, 3],
  ]) {
    const signs = String(n)
      .split('')
      .map((d) => String.fromCharCode(0xe080 + Number(d)))
      .join('')
    glyph(ctx, signs, x + g * (signs.length > 1 ? 3.93 : 4.45), y + g * at, g, ink)
  }
}

export type ChordMark = {
  x: number
  hi: number
  lo: number
  notes: WrittenNote[]
  color: string
  beat: number
  flags: number
  top: number
  octave: number
}
const octaveName = (oct: number) =>
  `${7 * Math.abs(oct) + 1}${Math.abs(oct) === 1 ? 'v' : 'm'}${oct > 0 ? 'a' : 'b'}`

// Keep the shape of a chord intact. Folding its members one at a time
// can put an upper octave exactly on top of the lower one. A chord that
// is wider than the available stave uses individual labels instead.
export function staffOctave(notes: WrittenNote[], bass: boolean) {
  const reference = step(bass ? 57 : 77)
  let min = Infinity,
    max = -Infinity
  for (const n of notes) {
    const distance = reference - step(n.pitch)
    min = Math.min(min, distance)
    max = Math.max(max, distance)
  }
  const from = Math.ceil((-5 - min) / 7),
    to = Math.floor((13 - max) / 7)
  return from <= to ? clamp(0, from, to) : undefined
}
export function heads(
  ctx: Ctx,
  notes: WrittenNote[],
  x: number,
  top: number,
  g: number,
  bass: boolean,
  ink: string,
  beat: number,
  accidental: Map<number, boolean>,
  noteColor?: (note: WrittenNote) => string,
  placed?: (note: WrittenNote, x: number, y: number) => void,
): ChordMark {
  const reference = step(bass ? 57 : 77)
  const octave = staffOctave(notes, bass)
  let hi = Infinity,
    lo = -Infinity,
    last = -Infinity,
    accColumn = 0,
    lastAcc = -Infinity,
    span = Infinity
  for (const n of notes) {
    const color = noteColor?.(n) ?? ink
    const noteStep = step(n.pitch)
    const oct = octave ?? staffOctave([n], bass) ?? 0
    const distance = reference - noteStep + oct * 7
    const y = top + (distance * g) / 2
    hi = Math.min(y, hi)
    lo = Math.max(y, lo)
    const dx = Math.abs(y - last) < g * 0.77 ? g * 1.02 : 0
    last = dx ? -Infinity : y
    placed?.(n, x + dx, y)
    for (let j = -2; j >= distance; j -= 2)
      line(ctx, x + dx - g, top + (j * g) / 2, x + dx + g, top + (j * g) / 2, 0.86, color)
    for (let j = 10; j <= distance; j += 2)
      line(ctx, x + dx - g, top + (j * g) / 2, x + dx + g, top + (j * g) / 2, 0.86, color)
    const sharp = isBlack(n.pitch)
    if (sharp !== (accidental.get(noteStep) ?? false)) {
      accColumn = Math.abs(y - lastAcc) < 2.9 * g ? (accColumn + 1) % 2 : 0
      lastAcc = y
      glyph(ctx, sharp ? '\ue262' : '\ue261', x - (1.87 + accColumn * 0.99) * g, y, g * 0.81, color)
    }
    accidental.set(noteStep, sharp)
    const value = n.value
    span = Math.min(value, span)
    ctx.beginPath()
    ctx.ellipse(x + dx, y, g * (value >= 4 ? 0.79 : 0.68), g * 0.455, -0.33, 0, Math.PI * 2)
    if (value >= 2) {
      ctx.strokeStyle = color
      ctx.lineWidth = 0.22 * g
      ctx.stroke()
    } else {
      ctx.fillStyle = color
      ctx.fill()
    }
    if ([0.1875, 0.375, 0.75, 1.5, 3].includes(value))
      dot(ctx, x + dx + g, y - (distance % 2 ? 0 : g * 0.36), g * 0.14, color)
    if (oct && octave == null) {
      ctx.font = 'italic ' + g * 0.88 + 'px Georgia'
      ctx.fillStyle = color
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(octaveName(oct), x + dx + g * 1.08, y, g * 1.68)
    }
  }
  return {
    x,
    hi,
    lo,
    notes,
    color: ink,
    beat,
    top,
    octave: octave ?? 0,
    flags: span < 0.25 ? 3 : span < 0.5 ? 2 : span < 1 ? 1 : span < 4 ? 0 : -1,
  }
}
function octaveLines(ctx: Ctx, marks: ChordMark[], g: number, left: number) {
  for (let i = 0; i < marks.length;) {
    const first = marks[i++],
      octave = first.octave
    if (!octave) continue
    let last = first
    while (i < marks.length && marks[i].octave === octave && marks[i].beat - last.beat <= 2)
      last = marks[i++]
    if (last.x < left) continue
    const x = Math.max(first.x, left + 1.33 * g)
    const y = first.top + (octave > 0 ? -3.37 : 7.37) * g
    ctx.save()
    ctx.font = 'italic ' + g * 1.03 + 'px Georgia'
    ctx.fillStyle = first.color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(octaveName(octave), x, y, g * 2.65)
    if (last.x > x + g * 1.3) {
      ctx.setLineDash([g * 0.4, g * 0.3])
      line(ctx, x + g * 1.53, y, last.x + g * 0.72, y, Math.max(0.7, g * 0.093), first.color)
      ctx.setLineDash([])
      line(
        ctx,
        last.x + g * 0.72,
        y,
        last.x + g * 0.72,
        y + Math.sign(octave) * g * 0.55,
        1,
        first.color,
      )
    }
    ctx.restore()
  }
}
export function stems(
  ctx: Ctx,
  marks: ChordMark[],
  g: number,
  left = 0,
  grid?: import('../music/timing').BeatGrid,
) {
  const groupAt = (beat: number) => (grid ? grid.group(beat + 0.035) : Math.floor(beat + 0.035))
  octaveLines(ctx, marks, g, left)
  for (let i = 0; i < marks.length;) {
    const first = marks[i]
    if (first.flags < 0) {
      i++
      continue
    }
    let end = i + 1
    while (
      first.flags > 0 &&
      end < marks.length &&
      end < i + 5 &&
      marks[end].flags > 0 &&
      marks[end].octave === first.octave &&
      Math.abs(marks[end].hi + marks[end].lo - (first.hi + first.lo)) < 6.8 * g &&
      groupAt(marks[end].beat) === groupAt(first.beat) &&
      marks[end].beat - marks[end - 1].beat <= 0.67
    )
      end++
    const group = marks.slice(i, end)
    const last = group[group.length - 1]
    const high = Math.min(...group.map((m) => m.hi)),
      low = Math.max(...group.map((m) => m.lo))
    const up = (high + low) / 2 > first.top + 2 * g
    const sign = up ? -1 : 1
    const offset = -sign * 0.57 * g
    const far = up ? high : low
    const slope = clamp((last.hi + last.lo - (first.hi + first.lo)) * 0.28, -g * 0.75, g * 0.75)
    const clearance = Math.abs(slope) / 2 + g * 0.22
    const base = clamp(
      far + sign * 3.08 * g - slope / 2,
      first.top - (first.octave > 0 ? 2.62 : 3.85) * g + clearance,
      first.top + (first.octave < 0 ? 6.62 : 7.75) * g - clearance,
    )
    const beam = (x: number) => base + (slope * (x - first.x)) / Math.max(g, last.x - first.x)
    for (let k = 0; k < group.length; k++) {
      const m = group[k],
        x = m.x + offset,
        to = beam(m.x)
      line(ctx, x, up ? m.lo : m.hi, x, to, g * 0.135, m.color)
      if (!m.flags) continue
      if (group.length === 1) {
        glyph(
          ctx,
          String.fromCharCode(0xe240 + (m.flags - 1) * 2 + (up ? 0 : 1)),
          x,
          to,
          g * 0.92,
          m.color,
        )
        continue
      }
      for (let flag = 0; flag < m.flags; flag++) {
        const next = group[k + 1],
          prev = group[k - 1]
        const y = -sign * (flag * 0.79 + 0.2) * g
        if (next?.flags > flag) {
          line(ctx, x, to + y, next.x + offset, beam(next.x) + y, 0.46 * g, m.color)
        } else if (!prev || prev.flags <= flag) {
          const tip = m.x + (next ? 1 : -1) * g * 1.13
          line(ctx, x, to + y, tip + offset, beam(tip) + y, 0.45 * g, m.color)
        }
      }
    }
    i = end
  }
}
export function rest(ctx: Ctx, x: number, y: number, g: number) {
  glyph(ctx, '\ue4e5', x - g * 0.45, y + 2 * g, g * 0.95, '#b8c1d7')
}
