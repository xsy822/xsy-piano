import { numberRest, changeLabel, keyLabel } from './numbered'
import { positionAt, timeAt, type Notation, type WrittenNote } from '../music/notation'
import { clamp, lowerBound } from '../music/model'
import type { Settings } from '../data/profile'
import type { Practice } from '../music/practice'
import { line, stave, rest, heads, stems, type ChordMark } from './staff'
import { resizeCanvas } from './scene'

import { Ribbon } from './score-clock'
import type { Lanes } from './score-layout'
import { numberGlyph, NumberPage } from './numbered'

type Ctx = CanvasRenderingContext2D
export class SheetPainter {
  private ctx!: Ctx
  private w = 0
  private h = 0
  private gap = 9
  private cursor = 0
  private scroll = 0
  private page = new NumberPage()
  private camera?: Ribbon
  private source?: Notation
  private wrapped = false
  constructor(private canvas: HTMLCanvasElement) {}
  resize(w: number, h: number) {
    this.w = w
    this.h = h
    this.ctx = resizeCanvas(this.canvas, w, h, Math.min(devicePixelRatio, 2))
  }
  seekAt(sheet: Notation, x: number, y: number) {
    if (this.wrapped) return this.page.seekAt(sheet, x, y)
    const at = this.scroll + (x - this.cursor) / this.gap
    const index = lowerBound(sheet.positions, at)
    let nearest = index
    if (
      index &&
      (index >= sheet.columns.length || at - sheet.positions[index - 1] < sheet.positions[index] - at)
    )
      nearest--
    if (nearest >= 0 && nearest < sheet.columns.length && Math.abs(sheet.positions[nearest] - at) < 2)
      return sheet.times[nearest]
    return timeAt(sheet, at)
  }
  paint(
    sheet: Notation,
    t: number,
    s: Settings,
    practice?: Practice,
    soundShift = 0,
    trackColor?: (index: number) => string | undefined,
    lanes: Lanes = { first: 0, count: sheet.lines },
    moving = false,
    laneColor?: (id: number) => string | undefined,
  ) {
    const { w, h, ctx } = this
    if (!ctx || !w || !h) return
    ctx.clearRect(0, 0, w, h)
    const active = lowerBound(sheet.times, t + 0.05) - 1
    const colorFor = (n: WrittenNote, i: number) => {
      const action = practice?.selected.get(n.index)
      if (action?.hit) return action.hit === 'miss' ? '#ff7e97' : '#6df0bc'
      if (i === active) return trackColor?.(n.index) || (n.hand === 1 ? s.left : s.right)
      if (practice && !action) return '#8991ac'
      return i < active ? '#a1a9c2' : '#f3f3ff'
    }
    this.wrapped = s.numberFlow === 'fixed' && s.sheet === 'jianpu' && sheet.columns.length > 0
    if (this.wrapped) {
      this.page.paint(ctx, sheet, t, s, w, h, colorFor, soundShift, lanes, moving, laneColor)
      return
    }
    const staff = s.sheet === 'staff' || s.sheet === 'both',
      numbers = s.sheet === 'jianpu' || s.sheet === 'both'
    const staffHeight = staff ? 21.6 : 0
    const numHeight = numbers ? 6.3 * lanes.count + 0.65 : 0
    const limitBySpace = h / (staffHeight + numHeight)
    const preferred = (staff ? 15 : 13) * s.notationScale
    const g = (this.gap = Math.min(limitBySpace, preferred))
    const pad = Math.max(0, (h - g * (staffHeight + numHeight)) / 2)
    const top = pad + 4.05 * g,
      low = top + 9.5 * g,
      numTop = pad + staffHeight * g
    const grid = sheet.grid
    const meter = grid.meter(grid.beat(t))
    const digits = String(Math.max(meter.beats, meter.unit)).length
    const left = Math.max(12, Math.round(g * 1.8)),
      limit =
        left +
        g * (6.85 + (digits - 1) * 1.7 + (numbers && (sheet.voiceTracks || sheet.lines === 2) ? 2.8 : 0))
    const stop = w - left
    if (this.source !== sheet) {
      this.source = sheet
      this.camera = new Ribbon(sheet)
    }
    const origin = (this.cursor = limit + (stop - limit) * (w < 650 ? 0.3 : 0.34))
    const scroll = (this.scroll = this.camera!.at(t, (stop - limit) / g, s.speed))
    const xAt = (pos: number) => origin + (pos - scroll) * g
    const xTime = (ms: number) => xAt(positionAt(sheet, ms))
    const cursor = xTime(t)
    const leftPos = scroll + (limit - origin) / g,
      rightPos = scroll + (stop - origin) / g
    const begin = Math.max(0, lowerBound(sheet.positions, leftPos) - 5)
    const end = Math.min(sheet.columns.length, lowerBound(sheet.positions, rightPos) + 5)
    if (staff) {
      stave(ctx, left, top, stop, g, 'G', meter.beats, meter.unit)
      stave(ctx, left, low, stop, g, 'F', meter.beats, meter.unit)
      line(ctx, left, top, left, low + 4 * g, 1.2, '#b1bcdc')
      ctx.fillStyle = '#c5cbe6'
      ctx.font = 13.5 * g + 'px Bravura'
      ctx.textAlign = 'left'
      ctx.fillText('\ue000', left - 1.6 * g, low + 4 * g)
      if (sheet.rhythm?.source === 'reference' || sheet.rhythm?.source === 'estimate') {
        ctx.save()
        ctx.font = '550 ' + clamp(g * 1.12, 9, 13) + 'px system-ui'
        ctx.fillStyle = '#a5b1ce'
        ctx.textAlign = 'center'
        ctx.fillText(
          sheet.rhythm.source === 'reference' ? '参考' : '估算',
          left + 4.45 * g,
          top - 1.2 * g,
          4.6 * g,
        )
        ctx.restore()
      }
    }
    if (numbers) {
      if (staff) line(ctx, left, numTop, stop, numTop, 1, '#ffffff1d')
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#a6b1cf'
      ctx.font = '600 ' + clamp(g * 1.4, 10, 17) + 'px system-ui'
      keyLabel(ctx, sheet, left + 2.6 * g, numTop + 3.05 * lanes.count * g, g, t, s, soundShift, true)
      const prefix = left + 5.7 * g
      if (sheet.voiceTracks?.length) {
        for (let k = 0; k < lanes.count; k++) {
          const id = sheet.voiceTracks[lanes.first + k]
          ctx.fillStyle = laneColor?.(id) || (lanes.first + k ? s.left : s.right)
          ctx.fillText(id + '轨', prefix, numTop + g * (2.95 + 6.3 * k), 2.75 * g)
        }
      } else if (sheet.lines === 2) {
        ctx.fillText('右', prefix, numTop + g * 2.95)
        ctx.fillText('左', prefix, numTop + g * 9.25)
      }
    }
    if (!sheet.columns.length) {
      ctx.font = '13px system-ui'
      ctx.fillStyle = '#afbad4'
      ctx.textAlign = 'center'
      ctx.fillText('未选中可显示的音轨', w / 2, h / 2)
      return
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(limit, 0, Math.max(0, stop - limit), h)
    ctx.clip()
    const firstMs = timeAt(sheet, leftPos),
      lastMs = timeAt(sheet, rightPos)
    const glow = ctx.createLinearGradient(cursor - g * 1.55, 0, cursor + g * 1.55, 0)
    glow.addColorStop(0, '#efc29800')
    glow.addColorStop(0.5, '#efc29824')
    glow.addColorStop(1, '#efc29800')
    ctx.fillStyle = glow
    ctx.fillRect(cursor - g * 1.55, 0, g * 3.1, h)
    // A gap can span minutes. Limit the number of barlines in the same few pixels.
    let lastBar = -Infinity
    grid.barlines(
      firstMs,
      Math.min(lastMs, sheet.times.at(-1)! + meter.length * sheet.beatMs),
      (ms, change) => {
        const x = xTime(ms) - g * 2.38
        if (x - lastBar < g * 4) return
        if (staff) line(ctx, x, top, x, low + 4 * g, 1, '#8995b59c')
        if (numbers) line(ctx, x, numTop + g, x, numTop + g * (numHeight - 1), 1, '#8995b57d')
        if (change && staff) {
          ctx.fillStyle = '#c2c9e8'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'alphabetic'
          ctx.font = '600 ' + g * 1.3 + 'px system-ui'
          ctx.fillText(change.beats + '/' + change.unit, x, top - 1.6 * g)
        }
        lastBar = x
      },
    )
    const marks: ChordMark[][] = [[], []],
      acc = [new Map<number, boolean>(), new Map<number, boolean>()]
    let measure = -1
    for (let i = begin; i < end; i++) {
      const col = sheet.columns[i],
        x = xAt(col.pos)
      const barNumber = grid.bar(col.beat + 0.003)
      if (measure !== barNumber) {
        acc[0].clear()
        acc[1].clear()
        measure = barNumber
      }
      if (staff) {
        for (let k = 0; k < 2; k++) {
          const notes = k === 0 ? col.treble : col.bass
          if (!notes.length) continue
          const ink = colorFor(notes[0], i)
          const mark = heads(ctx, notes, x, k === 0 ? top : low, g, !!k, ink, col.beat, acc[k], (n) =>
            colorFor(n, i),
          )
          marks[k].push(mark)
        }
      }
      if (numbers) {
        if (col.modulation)
          changeLabel(ctx, x - g * 5.15, numTop + 3.05 * lanes.count * g, g, col.root!, soundShift)
        if (col.rest) numberRest(ctx, x, numTop + 2.94 * g, g, i === active)
        for (let k = 0; k < lanes.count; k++) {
          const n = col.numbers[k + lanes.first]
          if (!n) continue
          numberGlyph(
            ctx,
            n,
            x,
            numTop + (2.94 + 6.3 * k) * g,
            g,
            colorFor(n, i),
            s.tonic,
            (sheet.positions[i + 1] ?? col.pos + 11) -
              col.pos -
              (sheet.columns[i + 1]?.modulation ? 5.35 : 0),
            col.root,
          )
        }
      }
    }
    if (staff) for (const row of marks) stems(ctx, row, g, limit, grid)
    // Show whole silent beats in inter-phrase gaps. Don't insert rests through a sustained chord.
    let lastRest = -Infinity
    for (let i = begin; i < end; i++) {
      const c = sheet.columns[i],
        following = sheet.columns[i + 1]
      if (!following || following.beat - c.beat < 1.5) continue
      let duration = 0
      for (const n of [...c.treble, ...c.bass, ...c.numbers])
        if (n) duration = Math.max(n.value, duration)
      const skip = Math.max(1, Math.ceil((following.beat - c.beat) / 24))
      for (let b = Math.ceil(c.beat + duration - 0.06); b < following.beat - 0.7; b += skip) {
        const x = xTime(grid.ms(b))
        if (x - lastRest < g * 4 || x - xAt(c.pos) < g * 3.6 || xAt(following.pos) - x < g * 3.6)
          continue
        if (staff) {
          rest(ctx, x, top, g)
          rest(ctx, x, low, g)
        }
        if (numbers) {
          ctx.fillStyle = '#868eab'
          ctx.font = g * 1.8 + 'px system-ui'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText('0', x, numTop + 2.94 * g)
        }
        lastRest = x
      }
    }
    line(ctx, cursor, 5, cursor, h - 5, 1.4, '#ffcb85cc')
    ctx.fillStyle = '#ffe5ab'
    ctx.beginPath()
    ctx.moveTo(cursor - 4, 3)
    ctx.lineTo(cursor + 4, 3)
    ctx.lineTo(cursor, 9)
    ctx.fill()
    ctx.restore()
  }
}
