import type { Score } from '../music/model'
import type { Settings, TrackMix } from '../data/profile'
import type { Layout } from '../music/keyboard'
import type { FingerSelection } from '../music/practice'
import { handFragment, handVertex } from './hand-shader'
import { SoftGlass } from './soft-glass'
import { glassFragment } from './glass-hand'
import type { Keyboard } from './keys'
import { newShape, planHand, poseHand, type HandShape, type Plan } from './hand-motion'
import { resizeCanvas, sizeSurface } from './scene'

function init(gl: WebGL2RenderingContext, fragment = handFragment) {
  const program = gl.createProgram()!
  for (const [type, src] of [
    [gl.VERTEX_SHADER, handVertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? 'hand shader')
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) ?? 'hand program')
  gl.useProgram(program)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const loc = (name: string) => gl.getUniformLocation(program, name)
  return {
    gl,
    program,
    viewport: loc('viewport'),
    frame: loc('frame'),
    keyHeight: loc('keyHeight'),
    crystal: loc('crystal'),
    joints: loc('joints[0]'),
    tone: loc('tone'),
    press: loc('press[0]'),
    side: loc('side'),
    turn: loc('turn'),
  }
}

function fallback(ctx: CanvasRenderingContext2D, h: HandShape, color: string, opacity: number) {
  ctx.save()
  ctx.translate(h.cx, h.cy)
  ctx.scale(h.unit, h.depthUnit)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.globalAlpha = opacity
  // One fill path avoids stacked alpha on low-power devices.
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.save()
  ctx.rotate(h.angle)
  ctx.moveTo(-1.08, 5)
  ctx.bezierCurveTo(-0.72, 2, -1.78, 2.4, -1.49, 0.08)
  ctx.bezierCurveTo(-1.3, -0.54, 1.23, -0.67, 1.48, 0.32)
  ctx.bezierCurveTo(1.78, 2.24, 0.73, 2.32, 1.08, 5)
  ctx.closePath()
  ctx.restore()
  const j = h.joints
  for (let d = 0; d < 5; d++) {
    for (let i = 0; i < 3; i++) {
      const k = d * 16 + i * 4,
        x = j[k],
        y = j[k + 1],
        endX = j[k + 4],
        endY = j[k + 5]
      const a = Math.atan2(endY - y, endX - x)
      ctx.moveTo(x + Math.sin(a) * j[k + 3], y - Math.cos(a) * j[k + 3])
      ctx.arc(endX, endY, j[k + 7], a - Math.PI / 2, a + Math.PI / 2)
      ctx.arc(x, y, j[k + 3], a + Math.PI / 2, a + 1.5 * Math.PI)
      ctx.closePath()
    }
  }
  ctx.fill()
  ctx.restore()
}

export class Hands {
  private lifetime = new AbortController()
  private software?: SoftGlass
  private gpu?: ReturnType<typeof init>
  private glass?: ReturnType<typeof init>
  private keyboardTexture?: WebGLTexture
  private lastTexture = -1
  private texWidth = 0
  private texHeight = 0
  private textureTime = -Infinity
  private ctx?: CanvasRenderingContext2D
  private labels!: CanvasRenderingContext2D
  private w = 0
  private h = 0
  private score?: Score
  private practice?: FingerSelection
  private plans: Plan[] = []
  readonly shapes = [newShape(1), newShape(2)]
  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLCanvasElement,
    private redraw: () => void,
  ) {
    let gl: WebGL2RenderingContext | null = null
    try {
      gl = canvas.getContext('webgl2', {
        depth: false,
        alpha: true,
        antialias: false,
        powerPreference: 'low-power',
      })
    } catch {
      /* Use the overlay if a context provider throws. */
    }
    if (!gl) {
      this.ctx = canvas.getContext('2d') ?? undefined
      return
    }
    this.configure(gl)
    const signal = this.lifetime.signal
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault()
        this.gpu = undefined
        this.glass = undefined
        this.keyboardTexture = undefined
        this.redraw()
      },
      { signal },
    )
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        this.configure(gl)
        this.redraw()
      },
      { signal },
    )
  }
  get accelerated() {
    return !!this.glass
  }
  private configure(gl: WebGL2RenderingContext) {
    this.lastTexture = -1
    this.textureTime = -Infinity
    try {
      this.gpu = init(gl)
      const material = init(gl, glassFragment)
      const texture = gl.createTexture()
      if (!texture) throw Error('键盘纹理不可用')
      this.keyboardTexture = texture
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      this.glass = material
    } catch (e) {
      this.glass = undefined
      console.warn('使用兼容玻璃材质', e)
    }
  }
  private updateKeys(keys: Keyboard, highDensity: boolean) {
    if (!this.glass || this.lastTexture === keys.version) return
    const now = performance.now()
    if (this.lastTexture >= 0 && highDensity && now - this.textureTime < 28) return
    const gl = this.glass.gl
    gl.bindTexture(gl.TEXTURE_2D, this.keyboardTexture!)
    if (
      this.lastTexture < 0 ||
      this.texWidth !== keys.canvas.width ||
      this.texHeight !== keys.canvas.height
    ) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, keys.canvas)
      this.texWidth = keys.canvas.width
      this.texHeight = keys.canvas.height
    } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, keys.canvas)
    this.lastTexture = keys.version
    this.textureTime = now
  }
  resize(w: number, h: number, dpr: number) {
    this.w = w
    this.h = h
    this.labels = resizeCanvas(this.overlay, w, h, dpr)
    if (this.gpu) {
      const { gl } = this.gpu
      sizeSurface(this.canvas, w, h, Math.min(dpr, 1.5))
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
      for (const g of [this.gpu, this.glass])
        if (g) {
          gl.useProgram(g.program)
          gl.uniform2f(g.viewport, w, h)
        }
    } else if (this.ctx) this.ctx = resizeCanvas(this.canvas, w, h, dpr)
  }
  reset() {
    this.score = undefined
  }
  draw(
    score: Score | undefined,
    session: FingerSelection | undefined,
    layout: Layout,
    position: number,
    height: number,
    s: Settings,
    mix: (id: number) => TrackMix,
    training: boolean,
    keys: Keyboard,
  ) {
    const ctx = this.labels
    ctx.clearRect(0, 0, this.w, this.h)
    if (this.gpu) this.gpu.gl.clear(this.gpu.gl.COLOR_BUFFER_BIT)
    if (this.ctx) this.ctx.clearRect(0, 0, this.w, this.h)
    if (!s.showHands || !score) {
      if (this.canvas.dataset.material !== 'off') this.canvas.dataset.material = 'off'
      return
    }
    const glass = s.handStyle !== 'minimal'
    const renderer = glass ? this.glass : this.gpu
    const engine = renderer ? 'webgl2' : 'canvas'
    if (this.canvas.dataset.renderer !== engine) this.canvas.dataset.renderer = engine
    if (this.canvas.dataset.material !== s.handStyle) this.canvas.dataset.material = s.handStyle
    if (renderer) {
      renderer.gl.useProgram(renderer.program)
      if (glass) {
        renderer.gl.uniform1f(renderer.keyHeight, height)
        renderer.gl.uniform1i(renderer.crystal, s.handStyle === 'crystal' ? 1 : 0)
        this.updateKeys(keys, score.peak > 180)
      }
    }
    if (score !== this.score || session !== this.practice) {
      this.plans = [planHand(score, 1, mix, session), planHand(score, 2, mix, session)]
      this.score = score
      this.practice = session
    }
    for (let i = 0; i < 2; i++) poseHand(this.plans[i], position, layout, height, this.shapes[i])
    for (const shape of this.shapes) {
      const { cx, cy, unit, depthUnit, side, alpha } = shape
      if (
        !alpha ||
        (training && ((s.part === 'left' && side === 2) || (s.part === 'right' && side === 1)))
      )
        continue
      const color = side === 1 ? s.left : s.right,
        opacity = s.handsOpacity * alpha
      if (renderer) {
        const g = renderer,
          gl = g.gl,
          rgb = parseInt(color.slice(1), 16)
        gl.uniform4f(g.frame, cx, cy, unit, depthUnit)
        gl.uniform2f(g.turn, Math.cos(shape.angle), Math.sin(shape.angle))
        gl.uniform4fv(g.joints, shape.joints)
        gl.uniform1fv(g.press, shape.force)
        gl.uniform1f(g.side, side === 1 ? -1 : 1)
        gl.uniform4f(g.tone, (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, opacity)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      } else if (glass) {
        // A WebGL canvas cannot be switched to 2D after context loss.
        // The separate tip overlay remains available in that case.
        this.software ??= new SoftGlass()
        this.software.paint(
          this.ctx ?? ctx,
          shape,
          layout,
          height,
          color,
          opacity,
          s.handStyle === 'crystal',
          s.quality === 'low',
        )
      } else fallback(this.ctx ?? ctx, shape, color, opacity)
      for (let d = 0; d < 5; d++) {
        const pressure = shape.force[d]
        if (pressure < 0.05) continue
        const x = cx + shape.target[d * 2] * unit,
          y = cy + shape.target[d * 2 + 1] * depthUnit
        const label = s.showFingers && training && unit >= 10
        if (glass && !label) continue
        const radius = label
          ? Math.max(5, Math.min(12, unit * 0.385))
          : Math.min(6, Math.max(1.6, unit * 0.16))
        ctx.globalAlpha = pressure
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, Math.PI * 2)
        ctx.fillStyle = '#fcfdff'
        ctx.fill()
        if (label) {
          ctx.fillStyle = '#11172e'
          ctx.font = '650 ' + Math.round(Math.max(9, Math.min(15, unit * 0.56))) + 'px system-ui'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(String(d + 1), x, y)
        }
        ctx.globalAlpha = 1
      }
    }
  }
  dispose() {
    this.lifetime.abort()
    if (this.glass) this.glass.gl.deleteProgram(this.glass.program)
    if (this.keyboardTexture) this.gpu?.gl.deleteTexture(this.keyboardTexture)
    if (this.gpu) this.gpu.gl.deleteProgram(this.gpu.program)
  }
}
