import type { Transport } from '../audio/transport'
import type { Settings, TrackMix } from '../data/profile'
import { Layout, keyboardBounds } from '../music/keyboard'
import { clamp, lowerBound, type Score } from '../music/model'
import { RollIndex } from './roll-index'
import { Impulses } from './impulses'
import { landscape, resizeCanvas } from './scene'
import { Batch } from './batch'
import { ScoreClock } from './score-clock'
import { Hands } from './hands'
import { Keyboard } from './keys'

type Spark = {
  x: number
  y: number
  dx: number
  dy: number
  age: number
  life: number
  r: number
  color: string
}
type Trail = { key: number; begin: number; end: number; color: string }
export interface Surfaces {
  background: HTMLCanvasElement
  notes: HTMLCanvasElement
  labels: HTMLCanvasElement
  keys: HTMLCanvasElement
  hands: HTMLCanvasElement
  tips: HTMLCanvasElement
}
export class Stage {
  readonly clock = new ScoreClock()
  readonly batch: Batch
  private hands: Hands
  private totalHeight = 0
  private keyboard: Keyboard
  private labels!: CanvasRenderingContext2D
  private layout!: Layout
  private w = 0
  private h = 0
  private keyHeight = 0
  private active = new Map<number, string>()
  private sparks: Spark[] = []
  private trails: Trail[] = []
  private following = false
  private currentLow = 21
  private lastFrame = 0
  private wasPlaying = false
  private lastTime = -Infinity
  private dirty = true
  private frame = 0
  private low = false
  private slow = 0
  private drewLabels = false
  private digitBoxes: { x: number; y: number; radius: number }[] = []
  private lastScore?: Score
  private litUntil = new Float64Array(128)
  private lightEnd = 0
  private simmer = 0
  private impulses = new Impulses()
  private rollIndex?: RollIndex
  readonly stats = { drawn: 0, particles: 0, frames: 0, quality: 'high', ms: 0 }
  constructor(
    private surfaces: Surfaces,
    private transport: Transport,
    private settings: () => Settings,
    private mix: (id: number) => TrackMix,
    private resized?: (low: number, high: number) => void,
  ) {
    this.batch = new Batch(surfaces.notes, () => this.resize(this.w, this.totalHeight))
    this.keyboard = new Keyboard(surfaces.keys, () => this.resize(this.w, this.totalHeight))
    this.hands = new Hands(surfaces.hands, surfaces.tips, () => this.resize(this.w, this.totalHeight))
    this.frame = requestAnimationFrame(this.draw)
  }
  resize(w: number, height: number, followLow?: number) {
    if (!w || !height) return
    const s = this.settings()
    const dpr = Math.min(devicePixelRatio, s.quality === 'low' ? 1 : 2)
    const { low, high, reading, following } = keyboardBounds(
      s,
      w,
      this.transport.mode,
      this.transport.score,
      (id) => this.mix(id).transpose,
      followLow,
    )
    this.following = following
    this.currentLow = low
    this.layout = new Layout(w, low, high)
    this.resized?.(this.layout.low, this.layout.high)
    this.w = w
    this.totalHeight = height
    const hands = s.showHands && this.transport.mode !== 'free'
    const lip = Math.min(12, Math.round(height * 0.055))
    this.keyHeight = reading
      ? Math.max(
          1,
          Math.round(
            Math.min((height - lip) * (hands ? 0.705 : 0.96), Math.max(72, this.layout.unit * 7.1)),
          ),
        )
      : Math.max(
          1,
          Math.round(Math.min(height * (hands ? 0.47 : 0.3), clamp(this.layout.unit * 6.25, 83, 196))),
        )
    const tail = reading
      ? height - this.keyHeight - lip
      : hands
        ? Math.min(Math.round(this.keyHeight * 0.41), 80)
        : 0
    this.h = Math.max(1, height - this.keyHeight - tail)
    this.surfaces.keys.style.bottom = tail + 'px'
    this.hands.resize(w, this.keyHeight + tail, dpr)
    const h = this.h
    const back = resizeCanvas(this.surfaces.background, w, h, dpr)
    back.clearRect(0, 0, w, h)
    if (!reading) landscape(back, w, h, s.scene)
    for (const k of this.layout.white) {
      const octave = k.key % 12 === 0
      back.fillStyle = octave ? '#dbe3ff15' : '#dbe3ff06'
      back.fillRect(k.left, 0, octave ? 1 : 0.7, h)
    }
    const border = back.createLinearGradient(0, h - 30, 0, h)
    border.addColorStop(0, '#838bff00')
    border.addColorStop(0.94, '#838bff32')
    border.addColorStop(1, '#cabaffcf')
    back.fillStyle = border
    back.fillRect(0, h - 30, w, 30)
    this.batch.resize(w, h, dpr)
    this.styleEffect()
    this.labels = resizeCanvas(this.surfaces.labels, w, h, dpr)
    this.labels.clearRect(0, 0, w, h)
    this.keyboard.resize(w, this.keyHeight, dpr, this.layout, s)
    this.sparks.length = 0
    this.invalidate()
    // ResizeObserver fires after animation callbacks, before compositing.
    // Paint the new surfaces now so the browser never presents a clear.
    if (followLow === undefined) this.paint(performance.now())
  }
  styleEffect() {
    const s = this.settings()
    const fluid = s.effect === 'hybrid' || s.effect === 'fluid'
    if (!this.w) return
    this.batch.configureFluid(this.w, this.h, s.effectHeight, fluid && !!s.particles)
    this.batch.fluid?.reset()
    this.impulses.reset()
    this.sparks.length = 0
    this.invalidate()
  }
  invalidate() {
    this.dirty = true
  }
  resetRoll() {
    this.rollIndex = undefined
    this.impulses.reset()
    this.invalidate()
  }
  resetPlans() {
    this.rollIndex = undefined
    this.hands.reset()
    this.invalidate()
  }
  hit(x: number, y: number) {
    return this.layout?.hit(x, y, this.keyHeight)
  }
  glide(x0: number, y0: number, x1: number, y1: number) {
    return this.layout.glide(x0, y0, x1, y1, this.keyHeight)
  }
  private burst(key: number, color: string, velocity: number, strength: number) {
    const shape = this.layout?.byKey[key]
    const s = this.settings(),
      amount = s.effect === 'none' ? 0 : s.particles
    if (!shape || !amount || this.h < 20) return
    const fluid = (s.effect === 'fluid' || s.effect === 'hybrid') && this.batch.fluid && this.h >= 34
    if (fluid) {
      const force = clamp(0.39 + velocity * 0.0054, 0.4, 1.14) * strength
      this.batch.fluid!.strike(shape.center, shape.width, color, force, Math.random() * 2 - 1)
      if (s.effect === 'fluid') return
    }
    const count = (this.low ? 6 : fluid ? 12 : 18) * amount * (0.38 + velocity / 140) * strength
    const limit = this.low ? 95 : 220
    const band = this.h * s.effectHeight
    const rise = Math.min(band * 1.55, 245) * (0.54 + 0.46 * strength)
    for (let i = 0; i < count && this.sparks.length < limit; i++) {
      this.sparks.push({
        x: shape.center + (Math.random() - 0.5) * shape.width,
        y: this.h,
        dx: (Math.random() - 0.5) * Math.min(102, rise * 0.66),
        dy: -rise * (0.26 + Math.random() * 0.68),
        r: 0.5 + Math.random() ** 2 * (fluid ? 1.42 : 1.95),
        age: 0,
        life: 0.24 + Math.random() * 0.44,
        color,
      })
    }
  }
  strike(key: number, side: number, velocity: number) {
    const s = this.settings(),
      color = side === 1 ? s.left : s.right
    const shape = this.layout?.byKey[key]
    if (shape && s.particles && s.effect !== 'none')
      this.impulses.add({
        key,
        x: shape.center,
        color,
        velocity,
        priority: 1000 + velocity,
        pressure: 0,
      })
    const now = performance.now()
    this.litUntil[key] = this.lightEnd = now + 60
    if (this.transport.mode === 'free')
      this.trails.push({ key, color, begin: performance.now(), end: Infinity })
    this.invalidate()
  }
  private particles(dt: number) {
    let count = 0
    const band = this.h * this.settings().effectHeight
    for (const p of this.sparks) {
      p.age += dt
      if (p.age >= p.life || p.y > this.h + 3) continue
      p.x += p.dx * dt
      p.y += p.dy * dt
      p.dy += 195 * dt
      const remain = 1 - p.age / p.life
      const fade = clamp((p.y - this.h + band) / (band * 0.32), 0, 1)
      if (!fade) continue
      const r = p.r * Math.sqrt(remain)
      const h = 4 * r + Math.min(7, Math.abs(p.dy) * 0.018)
      this.batch.draw(p.x - r * 2, p.y - h / 2, 4 * r, h, p.color, remain * fade, 2)
      this.sparks[count++] = p
    }
    this.sparks.length = count
    this.stats.particles = count
  }
  private note(
    key: number,
    top: number,
    bottom: number,
    color: string,
    alpha: number,
    glow: number,
    text = '',
    target = false,
    light = true,
  ) {
    const shape = this.layout.byKey[key]
    if (!shape) return
    const w = Math.max(2, shape.width * (shape.black ? 0.84 : 0.74)),
      x = shape.center - w / 2
    const y = Math.max(-10, top)
    const h = Math.max(4, Math.min(this.h + 5, bottom) - y - 1.6)
    const hit = bottom >= this.h
    if (hit && light) this.active.set(key, color)
    if (glow && h > 5 && this.stats.drawn < 180) {
      this.batch.draw(x - w * 1.3, y - 16, w * 3.6, h + 32, color, alpha * glow * 0.56, 1)
    }
    this.batch.draw(x, y, w, h, color, alpha, 0, +(hit && light))
    if (text && w >= 7 && this.stats.drawn < 200 && bottom > 9) {
      const ctx = this.labels
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 ' + Math.min(15, Math.max(10, w * 0.9)) + 'px system-ui'
      ctx.fillStyle = '#0d192a'
      const cy = Math.min(this.h - 12, bottom - Math.min(h * 0.5 + 1, 13))
      const radius = Math.min(9, w * 0.62 + 1)
      if (
        this.digitBoxes.some(
          (box) => (box.x - shape.center) ** 2 + (box.y - cy) ** 2 < (radius + box.radius + 2) ** 2,
        )
      ) {
        this.stats.drawn++
        return
      }
      this.digitBoxes.push({ x: shape.center, y: cy, radius })
      if (target || h < 15) {
        ctx.beginPath()
        ctx.arc(shape.center, cy, radius, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.fill()
        ctx.lineWidth = 1.4
        ctx.strokeStyle = '#15162a'
        ctx.stroke()
        ctx.fillStyle = '#110e28'
      }
      ctx.fillText(text, shape.center, cy, w + 3)
      this.drewLabels = true
    }
    this.stats.drawn++
  }
  private roll(score: Score, pos: number, s: Settings, wall: number) {
    const player = this.transport
    const training = player.mode === 'practice' ? s.part : undefined
    const horizon = s.horizon * 1000
    const lightweight = s.quality === 'low' || this.batch.engine !== 'WebGL 2'
    const old = this.rollIndex?.options
    if (
      !this.rollIndex ||
      this.rollIndex.score !== score ||
      old?.horizon !== horizon ||
      old.lightweight !== lightweight ||
      old.training !== training ||
      old.only !== player.auditionMask ||
      old.session !== player.practice
    ) {
      this.rollIndex = new RollIndex(score, this.mix, {
        horizon,
        lightweight,
        training,
        session: player.practice,
        only: player.auditionMask,
      })
    }
    const emitting =
      player.playing && pos !== this.lastTime && this.h >= 20 && s.particles && s.effect !== 'none'
    const after = Math.max(this.lastTime, pos - 100)
    const scale = this.h / horizon
    const focus = this.rollIndex.focus
    this.rollIndex.visit(pos, s.waterfall ? horizon : 1, (i, key, end, pressure) => {
      const shape = this.layout.byKey[key]
      if (!shape) return
      const track = this.mix(score.track[i])
      const action = player.practice?.selected.get(i)
      const target = !!focus?.selected.has(i)
      const light = training
        ? target
        : !score.projection || !!score.projection[i] || (!!score.accompaniment && !!score.finger[i])
      const color = action?.hit
        ? action.hit === 'miss'
          ? '#fa748c'
          : '#60ebb6'
        : track.color || (score.hand[i] === 1 ? s.left : s.right)
      const at = score.time[i]
      const hit = at <= pos
      if (light && hit && emitting && at > after && !action) {
        const velocity = score.velocity[i]
        this.impulses.add({
          key,
          x: shape.center,
          color,
          velocity,
          pressure,
          priority:
            velocity +
            (score.primary[i] ? 365 : 0) +
            (score.track[i] === score.melody ? 145 : 0) +
            (score.playable[i] ? 52 : 0),
        })
      }
      const tint = hit && !action ? this.impulses.tint(key, color, wall) : color
      if (!s.waterfall) {
        if (light && hit) this.active.set(key, tint)
        return
      }
      const alpha = (shape.black ? track.black : track.white) * s.opacity * (!light ? 0.32 : 1)
      const bottom = this.h - (at - pos) * scale
      const top = bottom - Math.max(6, (end - at) * scale)
      const label =
        target && at - pos <= Math.min(2300, horizon * 0.72) && s.showFingers && score.finger[i]
          ? String(score.finger[i])
          : ''
      this.note(
        key,
        top,
        bottom,
        tint,
        alpha,
        light ? s.glow * Math.max(0, 1 - pressure * 3) : 0,
        label,
        target,
        light,
      )
    })
  }
  private free(now: number, s: Settings) {
    const speed = this.h / (s.horizon * 620)
    let n = 0
    for (const t of this.trails) {
      if (!this.transport.held[t.key] && !Number.isFinite(t.end)) t.end = now
      const bottom = this.h - Math.max(0, now - t.end) * speed
      if (bottom < 0) continue
      this.note(t.key, this.h - (now - t.begin) * speed, bottom, t.color, s.opacity, s.glow)
      this.trails[n++] = t
    }
    this.trails.length = n
  }
  private followTarget() {
    const session = this.transport.practice
    const score = this.transport.score
    if (!this.following || !score || session?.done) return
    const index = lowerBound(score.time, Math.max(0, this.transport.now))
    const next =
      session?.next?.key ??
      (index < score.key.length ? score.key[index] + this.mix(score.track[index]).transpose : undefined)
    if (next === undefined || this.layout.byKey[next] || this.transport.held.some((k) => !!k)) return
    const span = this.settings().keyRange === 'manual' ? this.settings().keySpan * 12 : 36
    const low = clamp(Math.round((next - span / 2) / 12) * 12, 21, 108 - span)
    if (low !== this.currentLow) this.resize(this.w, this.totalHeight, low)
  }
  private draw = (time: number) => {
    this.frame = requestAnimationFrame(this.draw)
    this.paint(time)
  }
  private paint(time: number) {
    const player = this.transport
    if (
      !this.layout ||
      (!player.playing &&
        !this.dirty &&
        !this.sparks.length &&
        !this.trails.length &&
        !this.lightEnd &&
        !this.batch.fluid?.alive)
    )
      return
    this.followTarget()
    const start = performance.now(),
      s = this.settings()
    const elapsed = time - this.lastFrame
    this.slow = clamp(this.slow + (elapsed > 25 ? 3 : -1), 0, 80)
    this.low = s.quality === 'low' || (s.quality === 'auto' && this.slow > 32)
    this.stats.quality = this.low ? 'low' : 'high'
    this.lastFrame = time
    this.dirty = false
    this.stats.drawn = 0
    this.batch.begin()
    this.digitBoxes.length = 0
    if (this.drewLabels) {
      this.labels.clearRect(0, 0, this.w, this.h)
      this.drewLabels = false
    }
    this.active.clear()
    const pos = this.clock.sample(player, time, s.speed)
    if (this.lastScore !== player.score || pos < this.lastTime || pos - this.lastTime > 500) {
      this.impulses.reset()
      this.sparks.length = 0
      this.batch.fluid?.reset()
      this.lastTime = pos - 1
      this.lastScore = player.score
    }
    if (!this.wasPlaying && player.playing && pos < 100) this.lastTime = Math.min(this.lastTime, -1)
    this.wasPlaying = player.playing
    if (player.mode === 'free') this.free(time, s)
    else {
      this.trails.length = 0
      if (player.score) this.roll(player.score, pos, s, time)
    }
    this.lastTime = pos
    for (let key = 21; key <= 108; key++)
      if (player.held[key] || this.litUntil[key] > time)
        this.active.set(key, key < 60 ? s.left : s.right)
    if (time >= this.lightEnd) this.lightEnd = 0
    this.impulses.flush(time, this.layout.unit, (hit, strength) =>
      this.burst(hit.key, hit.color, hit.velocity, strength),
    )
    const crowd = Math.max(this.impulses.load, clamp((this.active.size - 4) / 10, 0, 1))
    const simmer =
      this.h >= 34 &&
      s.particles > 0 &&
      (s.effect === 'hybrid' || s.effect === 'fluid') &&
      this.active.size <= 5 &&
      crowd < 0.23 &&
      time > this.simmer &&
      ((player.playing && !player.practice?.waiting) || player.held.some(Boolean))
    if (simmer) this.simmer = time + (this.low ? 224 : 176)
    for (const [key, color] of this.active) {
      const k = this.layout.byKey[key]
      if (!k) continue
      const w = Math.max(k.width, 12)
      if (simmer && !this.impulses.recent(key, time))
        this.batch.fluid?.strike(k.center, k.width * 0.74, color, 0.075, Math.sin(time * 0.01 + key))
      if (s.glow) {
        const glow = s.glow * (1 - 0.78 * crowd)
        const width = w * (3.3 - 1.95 * crowd)
        const height = 68 - 34 * crowd
        this.batch.draw(k.center - width, this.h - height, width * 2, height * 2, color, glow, 1)
        this.batch.draw(k.center - w * 1.6, this.h - 9, w * 3.2, 18, '#ffffff', glow, 1)
      }
    }
    if (!s.particles) this.sparks.length = 0
    this.particles(Math.min(0.035, elapsed / 1000))
    this.batch.finish(
      time,
      this.low,
      s.particles * (this.low ? 0.94 : 1.22) * (1 - this.impulses.load * 0.58),
      s.swirl,
      s.prism,
    )
    this.keyboard.draw(this.layout, s, this.active)
    this.hands.draw(
      player.mode === 'free' ? undefined : player.score,
      player.mode === 'practice' ? this.rollIndex?.focus : undefined,
      this.layout,
      pos,
      this.keyHeight,
      s,
      this.mix,
      player.mode === 'practice',
      this.keyboard,
    )
    this.stats.frames++
    this.stats.ms = performance.now() - start
  }
  dispose() {
    this.w = 0
    cancelAnimationFrame(this.frame)
    this.batch.dispose()
    this.hands.dispose()
  }
}
