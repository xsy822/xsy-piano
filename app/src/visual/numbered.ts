import { cueStrength, fixedLayout, rowLayers, type Lanes } from './score-layout'
import { keyAt, doName } from '../music/key-plan'
import { digit, degreeTitle, type Notation, type WrittenNote } from '../music/notation'
import { clamp, lowerBound } from '../music/model'
import type { Settings } from '../data/profile'
import { line, dot } from './staff'

type Ctx = CanvasRenderingContext2D
export function numberGlyph(
  ctx: Ctx,
  n: WrittenNote,
  x: number,
  y: number,
  g: number,
  color: string,
  tonic: number,
  space: number,
  root?: number,
) {
  const text = root == null ? digit(n.numberPitch, tonic) : digit(n.pitch, root)
  ctx.font = '600 ' + g * 2.05 + 'px "Segoe UI",system-ui'
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(text.digit), x, y)
  if (text.sharp) {
    ctx.font = 'bold ' + g * 1.38 + 'px "Segoe UI"'
    ctx.fillText('♯', x - g * 1.06, y - g * 0.54)
  }
  const bars = n.value < 0.25 ? 3 : n.value < 0.5 ? 2 : n.value < 1 ? 1 : 0
  for (let i = 0; i < bars; i++)
    line(
      ctx,
      x - 0.82 * g,
      y + g * (1.02 + i * 0.38),
      x + 0.82 * g,
      y + g * (1.02 + i * 0.38),
      g * 0.14,
      color,
    )
  for (let i = 0; i < Math.min(4, Math.abs(text.octave)); i++) {
    const dy = text.octave > 0 ? -(1.27 + i * 0.44) : 1.35 + i * 0.44 + bars * 0.36
    dot(ctx, x, y + dy * g, 0.16 * g, color)
  }
  if ([0.1875, 0.375, 0.75, 1.5].includes(n.value)) dot(ctx, x + g * 1.12, y + g * 0.15, g * 0.17, color)
  for (let j = 1; j < Math.floor(n.value); j++) {
    const at = j * 2.45
    if (at + 1.9 > space) break
    line(ctx, x + (at - 0.6) * g, y, x + (at + 0.6) * g, y, g * 0.17, color)
  }
}

// Use the existing left margin for the active do and the next cue. Reading
// ahead never requires a second toolbar or a change to the recording.
export function keyLabel(
  ctx: Ctx,
  sheet: Notation,
  x: number,
  y: number,
  g: number,
  ms: number,
  s: Settings,
  shift: number,
  active: boolean,
) {
  const plan = sheet.keyPlan
  const at = plan ? keyAt(plan, ms) : 0
  const next = plan?.sections[at + 1]
  const meter = sheet.grid.meter(sheet.grid.beat(ms))
  const time = next ? Math.ceil((next.from - ms) / 1000 / s.speed) : Infinity
  const ahead = !!next && active && time > 0 && time <= 8
  const meterLabel =
    (sheet.rhythm?.source === 'reference' || sheet.rhythm?.source === 'estimate' ? '≈' : '') +
    meter.beats +
    '/' +
    meter.unit
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = active ? '#e0dcff' : '#aeb9da'
  ctx.font = '650 ' + clamp(g * 1.36, 10, 16) + 'px system-ui'
  ctx.fillText(
    plan ? '1=' + doName(plan.sections[at].root, shift) : degreeTitle(sheet, s.tonic + shift),
    x,
    y - (ahead ? 1.62 : 0.65) * g,
    4.75 * g,
  )
  ctx.fillStyle = '#9baacb'
  ctx.font = '550 ' + clamp(g * 1.15, Math.min(9, g * 1.4), 13) + 'px system-ui'
  ctx.fillText(meterLabel, x, y + (ahead ? 0.12 : 1.06) * g, 4.45 * g)
  if (ahead) {
    ctx.fillStyle = '#ffce89'
    ctx.fillText('→' + doName(next!.root, shift) + ' ' + time + 's', x, y + 1.78 * g, 5 * g)
  }
  ctx.restore()
}
export function changeLabel(ctx: Ctx, x: number, y: number, g: number, root: number, shift: number) {
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x - g * 2.42, y - g * 1.12, g * 4.84, g * 2.24, g * 0.55)
  ctx.fillStyle = '#24243e'
  ctx.fill()
  ctx.strokeStyle = '#c9bfff66'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '650 ' + clamp(g * 1.32, 10, 17) + 'px system-ui'
  ctx.fillStyle = '#e0d7ff'
  ctx.fillText('1=' + doName(root, shift), x, y, g * 4.35)
  ctx.restore()
}

// Prefer full measures, but split an exceptionally long measure rather than
// compressing digits into an unreadable column. All positions use staff spaces.
export function numberRest(ctx: Ctx, x: number, y: number, g: number, active: boolean) {
  ctx.font = '500 ' + g * 1.7 + 'px system-ui'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = active ? '#ffce90' : '#8899b6'
  ctx.fillText('0', x, y)
}
export function wrapNumbers(sheet: Notation, width: number) {
  const starts: number[] = []
  const { positions, columns, grid } = sheet
  for (let first = 0; first < columns.length;) {
    starts.push(first)
    let end = Math.max(first + 1, lowerBound(positions, positions[first] + width))
    if (end >= columns.length) break
    for (let j = end; j > first; j--) {
      if (positions[j] - positions[first] < width * 0.6) break
      if (grid.bar(columns[j].beat + 0.005) !== grid.bar(columns[j - 1].beat + 0.005)) {
        end = j
        break
      }
    }
    first = end
  }
  return starts
}
type HitRow = { top: number; bottom: number; x: number[]; first: number }
type Ink = (n: WrittenNote, i: number) => string
export class NumberPage {
  private source?: Notation
  private width = 0
  private starts: number[] = []
  private hits: HitRow[] = []
  seekAt(sheet: Notation, x: number, y: number) {
    const row = this.hits.find((r) => r.top <= y && y <= r.bottom)
    if (!row || sheet !== this.source) return
    let i = lowerBound(row.x, x)
    if (i && (i === row.x.length || x - row.x[i - 1] < row.x[i] - x)) i--
    return sheet.times[row.first + i]
  }
  paint(
    ctx: Ctx,
    sheet: Notation,
    t: number,
    settings: Settings,
    w: number,
    h: number,
    ink: Ink,
    soundShift = 0,
    lanes: Lanes = { first: 0, count: sheet.lines },
    moving = false,
    laneColor?: (id: number) => string | undefined,
  ) {
    const { columns, positions, grid } = sheet
    const lines = lanes.count
    const edge = clamp(w * 0.019, 8, 22)
    const { rows: capacity, gap: g } = fixedLayout(lines, w, h, settings)
    const available = Math.max(1, h - 2)
    const labelWidth = sheet.keyPlan ? 5.15 : 4.35
    const gutter = (labelWidth + (sheet.voiceTracks ? 2.9 : lines === 2 ? 1.7 : 0)) * g
    const left = edge + gutter + 1.7 * g
    const width = Math.max(1, (w - left - edge - 1.7 * g) / g)
    if (sheet !== this.source || width !== this.width) {
      this.width = width
      this.source = sheet
      this.starts = wrapNumbers(sheet, width)
    }
    const rows = Math.min(this.starts.length, capacity)
    const active = lowerBound(sheet.times, t + 0.05) - 1
    const row = Math.max(0, lowerBound(this.starts, active + 1) - 1)
    const rowHeight = available / rows
    this.hits = []
    const start = sheet.times[this.starts[row]]
    const next = sheet.times[this.starts[row + 1]] ?? Infinity
    const layers = rowLayers(
      this.starts.length,
      row,
      rows,
      t - start,
      next - start,
      settings.speed,
      moving,
    )
    for (const { row: r, slot, opacity } of layers) {
      ctx.save()
      ctx.globalAlpha = opacity
      const y = 1 + slot * rowHeight
      const begin = this.starts[r],
        end = this.starts[r + 1] ?? columns.length
      const center = y + rowHeight * 0.48
      const base = center - (lines - 1) * 3.11 * g
      const used = positions[end - 1] - positions[begin]
      const stretch = used > 0 && r + 1 < this.starts.length ? clamp(width / used, 1, 1.29) : 1
      const xAt = (i: number) => left + (positions[i] - positions[begin]) * g * stretch
      const hit = { top: y, bottom: y + rowHeight, x: [] as number[], first: begin }
      if (opacity > 0.22) this.hits.push(hit)
      if (slot) line(ctx, edge, y, w - edge, y, 1, '#bbc9f31c')
      if (r === row) {
        const gradient = ctx.createLinearGradient(0, y, 0, y + rowHeight)
        gradient.addColorStop(0, '#7796ff11')
        gradient.addColorStop(0.94, '#7796ff03')
        ctx.fillStyle = gradient
        ctx.fillRect(0, y, w, rowHeight)
      }
      const half = Math.min(rowHeight * 0.405, (lines * 3.25 - 0.52) * g)
      ctx.font = '550 ' + clamp(g * 1.25, 10, 13) + 'px system-ui'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const prefix = edge + labelWidth * g
      if (sheet.keyPlan || r === row || r === 0 || lines > 1 || sheet.voiceTracks)
        keyLabel(
          ctx,
          sheet,
          edge + labelWidth * 0.5 * g,
          center,
          g,
          r === row ? t : sheet.times[begin],
          settings,
          soundShift,
          r === row,
        )
      if (sheet.voiceTracks?.length) {
        for (let k = 0; k < lines; k++) {
          const id = sheet.voiceTracks[lanes.first + k]
          ctx.fillStyle = laneColor?.(id) || (lanes.first + k ? settings.left : settings.right)
          ctx.fillText(id + '轨', prefix, base + k * 6.22 * g, 2.7 * g)
        }
      } else if (lines === 2) {
        ctx.fillStyle = settings.right
        ctx.fillText('右', prefix, base)
        ctx.fillStyle = settings.left
        ctx.fillText('左', prefix, base + 6.22 * g)
      } else if (!sheet.keyPlan && r !== row && r !== 0) {
        ctx.fillStyle = '#838eab'
        ctx.textAlign = 'center'
        ctx.fillText(String(r + 1).padStart(2, '0'), edge + gutter / 2, base, gutter)
      }
      // Lead the eye to the next system without moving or recolouring
      // any unplayed digit. The timing highlight still uses the onset.
      if (r === row + 1 && t < next && moving && next - t < 360 * settings.speed) {
        ctx.save()
        ctx.globalAlpha *= cueStrength(next - t, settings.speed)
        ctx.beginPath()
        ctx.roundRect(xAt(begin) - g * 1.55, center - half, 3.1 * g, 2 * half, 6)
        ctx.strokeStyle = '#ffd89d'
        ctx.lineWidth = 1.35
        ctx.stroke()
        ctx.restore()
      }
      // Only a narrow underline moves between events. The current numeral
      // changes colour at the original onset, even if several notes are close.
      if (r === row && active >= begin) {
        const following = active + 1
        const progress =
          following < columns.length
            ? clamp(
                (t - sheet.times[active]) /
                  Math.max(0.001, sheet.times[following] - sheet.times[active]),
                0,
                1,
              )
            : 0
        const x = xAt(active)
        const destination = following < end ? xAt(following) : Math.min(x + 3 * g, w - edge)
        const playhead = x + (destination - x) * progress
        ctx.fillStyle = '#ffce8f17'
        ctx.beginPath()
        ctx.roundRect(x - 1.55 * g, center - half, g * 3.1, 2 * half, 6)
        ctx.fill()
        const y0 = y + rowHeight - 2
        line(ctx, edge + gutter, y0, playhead, y0, 1.25, '#ffd39480')
        dot(ctx, playhead, y0, Math.max(2, g * 0.24), '#ffd89d')
      }
      let measure = grid.bar(columns[begin].beat + 0.005)
      for (let i = begin; i < end; i++) {
        const x = xAt(i),
          col = columns[i]
        hit.x.push(x)
        const right = i + 1 < end ? xAt(i + 1) : w - edge
        const current = grid.bar(col.beat + 0.005)
        if (measure !== current) {
          const bar = (x + xAt(i - 1) - (col.modulation ? 5.35 * g : 0)) / 2
          line(ctx, bar, center - half, bar, center + half, 1, '#aeb9e178')
          measure = current
        }
        if (col.modulation && i !== begin)
          changeLabel(ctx, x - g * 5.15, center, g, col.root!, soundShift)
        if (col.rest) numberRest(ctx, x, base, g, i === active)
        for (let k = 0; k < lines; k++) {
          const n = col.numbers[k + lanes.first]
          if (!n) continue
          const endsBar = i + 1 < end && grid.bar(columns[i + 1].beat + 0.005) !== current
          const free = (right - x) / g - (i + 1 < end && columns[i + 1]?.modulation ? 5.35 : 0)
          numberGlyph(
            ctx,
            n,
            x,
            base + k * 6.22 * g,
            g,
            ink(n, i),
            settings.tonic,
            endsBar ? free * 0.5 + 1 : free,
            col.root,
          )
        }
      }
      ctx.restore()
    }
  }
}
