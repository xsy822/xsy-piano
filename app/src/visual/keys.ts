import { pitchName } from '../music/model'
import { shortcut, type Layout, type KeyShape } from '../music/keyboard'
import type { Settings } from '../data/profile'
import { resizeCanvas } from './scene'

export class Keyboard {
  private ctx: CanvasRenderingContext2D
  private static = document.createElement('canvas')
  version = 0
  private valid = false
  private last = new Map<number, string>()
  private h = 0
  private w = 0
  constructor(
    readonly canvas: HTMLCanvasElement,
    onRestore: () => void,
  ) {
    this.static.addEventListener('contextrestored', onRestore)
    this.ctx = canvas.getContext('2d')!
  }
  resize(w: number, h: number, dpr: number, layout: Layout, s: Settings) {
    this.valid = false
    this.w = w
    this.h = h
    this.ctx = resizeCanvas(this.canvas, w, h, dpr)
    const ctx = resizeCanvas(this.static, w, h, dpr)
    ctx.fillStyle = '#080912'
    ctx.fillRect(0, 0, w, h)
    for (const key of layout.white) this.drawKey(ctx, key, s)
    for (const key of layout.black) this.drawKey(ctx, key, s)
  }
  private drawKey(ctx: CanvasRenderingContext2D, k: KeyShape, s: Settings, color?: string) {
    const gap = Math.min(1.35, k.width * 0.075)
    const x = k.left + gap / 2,
      w = k.width - gap,
      h = this.h * (k.black ? 0.62 : 1)
    const fill = ctx.createLinearGradient(0, 0, 0, h)
    const stops = k.black
      ? ['#131422', '#242636', '#10111b', '#3a3b4b', '#12121a']
      : ['#aeb3c9', '#e4e7f3', '#fafbff', '#fff', '#abb0c3']
    if (color) {
      stops[0] = color
      stops[1] = color
      stops[2] = color + (k.black ? 'dd' : 'ab')
      stops[3] = color
    }
    stops.forEach((c, i) => fill.addColorStop([0, 0.115, 0.86, 0.94, 1][i], c))
    ctx.fillStyle = fill
    if (k.black) {
      ctx.fillStyle = '#0b0d18aa'
      ctx.fillRect(x - 1, 0, w + 2, h + 2)
      ctx.fillStyle = fill
    }
    ctx.beginPath()
    ctx.roundRect(x, 0, w, h, [0, 0, Math.min(w * 0.19, 4), Math.min(w * 0.19, 4)])
    ctx.fill()
    if (k.black && w >= 6) {
      ctx.fillStyle = '#ffffff2b'
      ctx.fillRect(x + 1, 2, 1, h * 0.82)
      ctx.fillRect(x + 1, h * 0.89, w - 2, 1)
    }
    const text =
      s.labels === 'keys'
        ? shortcut(k.key, s.octave, s.keyMap)
        : s.labels === 'names'
          ? pitchName(k.key)
          : s.labels === 'octave' && k.key % 12 === 0
            ? pitchName(k.key)
            : ''
    if (text && w >= 8) {
      ctx.textAlign = 'center'
      ctx.font = '600 ' + Math.round(Math.min(13, w / (text.length * 0.62 + 0.25))) + 'px system-ui'
      ctx.fillStyle = k.black ? '#eef1ff' : color ? '#151933' : k.key === 60 ? '#5751a5' : '#767c94'
      ctx.fillText(text, k.center, h * 0.87, w - 1)
    }
  }
  draw(layout: Layout, s: Settings, active: Map<number, string>) {
    if (this.valid && active.size === this.last.size) {
      let changed = false
      for (const [key, color] of active)
        if (this.last.get(key) !== color) {
          changed = true
          break
        }
      if (!changed) return
    }
    this.valid = true
    this.last.clear()
    for (const [key, color] of active) this.last.set(key, color)
    this.version++
    const ctx = this.ctx
    ctx.drawImage(this.static, 0, 0, this.w, this.h)
    for (const k of layout.white) {
      const color = active.get(k.key)
      if (color) this.drawKey(ctx, k, s, color)
    }
    for (const k of layout.black) {
      const color = active.get(k.key)
      if (color || active.has(k.key - 1) || active.has(k.key + 1)) this.drawKey(ctx, k, s, color)
    }
    ctx.fillStyle = '#15183299'
    ctx.fillRect(0, 0, this.w, 2)
  }
}
