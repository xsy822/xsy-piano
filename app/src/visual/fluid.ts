import { clamp } from '../music/model'
import { fieldVertex, fieldFragment, jetVertex, jetFragment } from './fluid-shaders'

type GL = WebGL2RenderingContext
type Surface = { texture: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }
type Pair = { read: Surface; write: Surface }
function swap(pair: Pair) {
  const prev = pair.read
  pair.read = pair.write
  pair.write = prev
}
function link(gl: GL, vertex: string, fragment: string) {
  const handle = gl.createProgram()!
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    gl.attachShader(handle, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(handle)
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
    const error = gl.getProgramInfoLog(handle)
    gl.deleteProgram(handle)
    throw Error(error || '流体着色器未编译')
  }
  return { handle, uniform: (name: string) => gl.getUniformLocation(handle, name) }
}
function simulation(gl: GL) {
  const pass = link(gl, fieldVertex, fieldFragment)
  const { handle, uniform } = pass
  gl.useProgram(handle)
  gl.uniform1i(uniform('a'), 0)
  gl.uniform1i(uniform('b'), 1)
  return {
    handle,
    pixel: uniform('pixel'),
    op: uniform('op'),
    intensity: uniform('intensity'),
    rotation: uniform('rotation'),
    dt: uniform('dt'),
  }
}
function emitter(gl: GL) {
  const { handle, uniform } = link(gl, jetVertex, jetFragment)
  return { handle, ink: uniform('ink'), strokes: uniform('strokes[0]'), scale: uniform('scale') }
}

// A single simulation for the whole keyboard. It shares the roll's GL
// context, but never reads its pixels. Stop advancing when the dye fades.
export class Fluid {
  private readonly field: ReturnType<typeof simulation>
  private readonly splat: ReturnType<typeof emitter>
  private readonly empty: WebGLVertexArrayObject
  private buffers: Surface[] = []
  private velocity!: Pair
  private dye!: Pair
  private pressure!: Pair
  private curl!: Surface
  private strokes = new Float32Array(8 * 96)
  private count = 0
  private last = 0
  private end = 0
  private clearNext = true
  private pixelHeight = 0
  private width = 0
  private band = 0
  private simWidth = 0
  private simHeight = 0
  constructor(private gl: GL) {
    this.empty = gl.createVertexArray()!
    this.field = simulation(gl)
    this.splat = emitter(gl)
  }
  get alive() {
    return this.end > 0 || this.count > 0
  }
  private surface(w: number, h: number, rgba = false) {
    const g = this.gl
    const texture = g.createTexture()!,
      fbo = g.createFramebuffer()!
    const item = { texture, fbo, w, h }
    this.buffers.push(item)
    g.bindTexture(g.TEXTURE_2D, texture)
    g.texStorage2D(g.TEXTURE_2D, 1, rgba ? g.RGBA16F : g.RG16F, w, h)
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR)
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR)
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE)
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE)
    g.bindFramebuffer(g.FRAMEBUFFER, fbo)
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, texture, 0)
    if (g.checkFramebufferStatus(g.FRAMEBUFFER) !== g.FRAMEBUFFER_COMPLETE)
      throw Error('无法分配流体缓冲')
    return item
  }
  private drop() {
    for (const b of this.buffers) {
      this.gl.deleteFramebuffer(b.fbo)
      this.gl.deleteTexture(b.texture)
    }
    this.buffers.length = 0
  }
  resize(w: number, h: number, ratio: number) {
    this.width = w
    this.band = h * ratio
    this.pixelHeight = Math.round(this.gl.drawingBufferHeight * ratio)
    const sw = clamp(Math.round(w * 0.43), 144, 680)
    const sh = clamp(Math.round((sw * this.band) / w), 24, 104)
    if (sw === this.simWidth && sh === this.simHeight) return
    this.drop()
    this.simWidth = sw
    this.simHeight = sh
    this.velocity = { read: this.surface(sw, sh), write: this.surface(sw, sh) }
    this.pressure = { read: this.surface(sw, sh), write: this.surface(sw, sh) }
    this.curl = this.surface(sw, sh)
    this.dye = { read: this.surface(sw * 2, sh * 2, true), write: this.surface(sw * 2, sh * 2, true) }
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
    this.reset()
  }
  reset() {
    this.clearNext = true
    this.count = this.last = this.end = 0
  }
  strike(x: number, keyWidth: number, color: string, power: number, drift: number) {
    if (this.count >= 96 || !this.width || this.band < 9) return
    let k = this.count++ * 8
    const radius = clamp(keyWidth * 1.28, 14, 38) * (0.82 + 0.22 * power)
    this.strokes[k++] = x / this.width
    this.strokes[k++] = radius / this.width
    this.strokes[k++] = clamp(radius / this.band, 0.1, 0.32)
    this.strokes[k++] = power * (0.84 + 0.37 * Math.abs(drift))
    const rgb = parseInt(color.slice(1), 16)
    this.strokes[k++] = (rgb >> 16) / 255
    this.strokes[k++] = ((rgb >> 8) & 255) / 255
    this.strokes[k++] = (rgb & 255) / 255
    this.strokes[k++] = drift
  }
  private target(s: Surface) {
    const g = this.gl
    g.bindFramebuffer(g.FRAMEBUFFER, s.fbo)
    g.viewport(0, 0, s.w, s.h)
  }
  private bits(a: Surface, b: Surface = a) {
    const g = this.gl
    g.activeTexture(g.TEXTURE1)
    g.bindTexture(g.TEXTURE_2D, b.texture)
    g.activeTexture(g.TEXTURE0)
    g.bindTexture(g.TEXTURE_2D, a.texture)
  }
  private run(op: number, out: Surface, a: Surface, b?: Surface) {
    const g = this.gl
    this.target(out)
    this.bits(a, b)
    g.uniform1i(this.field.op, op)
    g.drawArrays(g.TRIANGLES, 0, 3)
  }
  private inject() {
    const g = this.gl,
      j = this.splat
    g.enable(g.BLEND)
    g.blendFunc(g.ONE, g.ONE)
    g.useProgram(j.handle)
    g.uniform4fv(j.strokes, this.strokes, 0, this.count * 8)
    g.uniform1f(j.scale, Math.min(190, this.simHeight * 2.95) * (this.count > 16 ? 0.66 : 1))
    for (let i = 0; i < 2; i++) {
      this.target(i ? this.dye.read : this.velocity.read)
      g.uniform1i(j.ink, i)
      g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, this.count)
    }
    this.count = 0
  }
  private step(dt: number, low: boolean, rotation: number) {
    const g = this.gl,
      f = this.field,
      v = this.velocity,
      d = this.dye,
      p = this.pressure
    g.disable(g.BLEND)
    g.useProgram(f.handle)
    g.uniform2f(f.pixel, 1 / this.simWidth, 1 / this.simHeight)
    g.uniform1f(f.dt, dt)
    g.uniform1f(f.rotation, rotation)
    this.run(0, v.write, v.read)
    swap(v)
    this.run(1, this.curl, v.read)
    this.run(2, v.write, this.curl, v.read)
    swap(v)
    this.run(3, p.write, v.read, p.read)
    swap(p)
    for (let pass = 0; pass < (low ? 3 : 7); pass++) {
      this.run(4, p.write, p.read)
      swap(p)
    }
    this.run(5, v.write, p.read, v.read)
    swap(v)
    this.run(6, d.write, d.read, v.read)
    swap(d)
  }
  paint(now: number, low: boolean, amount: number, swirl: number, prism: boolean) {
    if (!this.alive) return
    if (this.count) this.end = now + 2100
    if (now >= this.end) {
      this.reset()
      return
    }
    const g = this.gl,
      f = this.field
    g.bindVertexArray(this.empty)
    if (this.clearNext) {
      for (const s of [this.dye.read, this.velocity.read, this.pressure.read]) {
        this.target(s)
        g.clear(g.COLOR_BUFFER_BIT)
      }
      this.clearNext = false
    }
    const elapsed = this.last ? now - this.last : 16
    if (elapsed >= (low ? 29 : 14) || this.count >= 24) {
      if (this.count) this.inject()
      this.step(clamp(elapsed * 0.001, 0.005, 0.036), low, 12 + swirl * 26)
      this.last = now
    }
    g.bindFramebuffer(g.FRAMEBUFFER, null)
    g.viewport(0, 0, g.drawingBufferWidth, this.pixelHeight)
    g.enable(g.BLEND)
    g.blendFuncSeparate(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA, g.ONE, g.ONE_MINUS_SRC_ALPHA)
    g.useProgram(f.handle)
    this.bits(this.dye.read)
    g.uniform1i(f.op, 7)
    g.uniform1f(f.rotation, prism ? 1 : 0)
    g.uniform2f(f.pixel, 1 / this.dye.read.w, 1 / this.dye.read.h)
    g.uniform1f(f.intensity, amount * clamp((this.end - now) / 420, 0, 1))
    g.drawArrays(g.TRIANGLES, 0, 3)
    g.bindVertexArray(null)
    g.viewport(0, 0, g.drawingBufferWidth, g.drawingBufferHeight)
  }
  dispose() {
    this.drop()
    this.gl.deleteVertexArray(this.empty)
    this.gl.deleteProgram(this.splat.handle)
    this.gl.deleteProgram(this.field.handle)
  }
}
