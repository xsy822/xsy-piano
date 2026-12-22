import { sizeSurface, resizeCanvas } from './scene'
import { Fluid } from './fluid'
// All note bodies, glows and sparks share one instanced draw call.
// Positions in CSS pixels keep keyboard alignment independent of device pixel ratio.
const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 box;
layout(location=1) in vec4 rgba;
layout(location=2) in vec2 props;
uniform vec2 viewport;
out vec2 uv;
out vec2 size;
out vec4 color;
out vec2 style;
void main(){
  uv=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));
  size=box.zw;color=rgba;style=props;
  vec2 pos=(box.xy+size*uv)/viewport;
  gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
}`
const fragment = `#version 300 es
precision highp float;
in vec2 uv;
in vec2 size;
in vec4 color;
in vec2 style;
out vec4 frag;
void main(){
  vec2 p=abs(uv-.5)*2.;
  if(style.x>.5){
    float a=max(0.,1.-length(p));
    vec3 c=color.rgb;
    if(style.x>1.5){
      c=mix(c,vec3(1.),a*.95);
      a=smoothstep(0.,.65,a);
    }else a=pow(a,2.);
    frag=vec4(c,color.a*a);
  }else{
    float r=min(4.,min(size.x,size.y)*.38);
    vec2 q=(p-1.)*size*.5+r;
    float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r;
    float rim=smoothstep(-1.35,0.,d);
    vec3 c=color.rgb*(.75+.25*uv.y);
    c=mix(c,vec3(1.),.14*(1.-p.x)+.4*rim+.28*smoothstep(.9,1.,uv.y)+style.y*.22);
    frag=vec4(c,color.a*(1.-smoothstep(-.45,.45,d)));
  }
}`
interface Gpu {
  gl: WebGL2RenderingContext
  program: WebGLProgram
  vertices: WebGLBuffer
  viewport: WebGLUniformLocation | null
}
function gpu(gl: WebGL2RenderingContext, size: number): Gpu {
  const program = gl.createProgram()!
  for (const [type, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? 'Shader')
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Shader link failed')
  gl.useProgram(program)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const vertices = gl.createBuffer()
  if (!vertices) throw Error('瀑布顶点缓冲不可用')
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  gl.bufferData(gl.ARRAY_BUFFER, size, gl.DYNAMIC_DRAW)
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, i === 2 ? 2 : 4, gl.FLOAT, false, 40, i * 16)
    gl.vertexAttribDivisor(i, 1)
  }
  return { gl, program, vertices, viewport: gl.getUniformLocation(program, 'viewport') }
}

export class Batch {
  fluid?: Fluid
  private lifetime = new AbortController()
  private standby?: HTMLCanvasElement
  private unavailable = false
  private data = new Float32Array(10000 * 10)
  private graphics?: Gpu
  private ctx?: CanvasRenderingContext2D
  private size = 0
  private colors = new Map<string, number>()
  private sprites = new Map<string, HTMLCanvasElement>()
  constructor(
    private canvas: HTMLCanvasElement,
    private refresh: () => void,
  ) {
    let gl: WebGL2RenderingContext | null = null
    try {
      gl = canvas.getContext('webgl2', {
        alpha: true,
        depth: false,
        antialias: false,
        powerPreference: 'low-power',
      })
    } catch {
      /* Fall back to Canvas 2D below. */
    }
    if (!gl) {
      this.ctx = canvas.getContext('2d') ?? undefined
      if (!this.ctx) this.useStandby()
      return
    }
    this.configure(gl)
    const signal = this.lifetime.signal
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault()
        this.useStandby()
        this.refresh()
      },
      { signal },
    )
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        this.configure(gl)
        this.refresh()
      },
      { signal },
    )
  }
  private configure(gl: WebGL2RenderingContext) {
    try {
      this.graphics = gpu(gl, this.data.byteLength)
      this.ctx = undefined
      this.standby?.remove()
      this.standby = undefined
      this.unavailable = false
    } catch {
      this.useStandby()
    }
  }
  private useStandby() {
    this.graphics = undefined
    this.fluid = undefined
    if (!this.standby) {
      this.standby = document.createElement('canvas')
      this.standby.className = 'roll-standby'
      this.standby.setAttribute('aria-hidden', 'true')
      this.canvas.after(this.standby)
    }
    this.ctx = this.standby.getContext('2d')!
  }
  get engine() {
    return this.graphics ? 'WebGL 2' : 'Canvas 2D'
  }
  resize(w: number, h: number, dpr: number) {
    const target = this.standby ?? this.canvas
    if (this.graphics) {
      sizeSurface(target, w, h, dpr)
      const { gl, viewport } = this.graphics
      gl.useProgram(this.graphics.program)
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
      gl.uniform2f(viewport, w, h)
    } else this.ctx = resizeCanvas(target, w, h, dpr)
  }
  configureFluid(w: number, h: number, height: number, enabled: boolean) {
    const gl = this.graphics?.gl
    if (!gl || !enabled || h < 34 || this.unavailable || gl.isContextLost()) {
      this.fluid?.reset()
      this.canvas.dataset.fluid = enabled ? 'fallback' : 'off'
      return
    }
    try {
      if (!this.fluid) {
        if (!gl.getExtension('EXT_color_buffer_float')) throw Error('No half-float render targets')
        this.fluid = new Fluid(gl)
      }
      this.fluid.resize(w, h, height)
      this.canvas.dataset.fluid = 'active'
    } catch (e) {
      this.fluid?.dispose()
      this.fluid = undefined
      this.unavailable = true
      this.canvas.dataset.fluid = 'fallback'
      console.warn('流体不可用，改用轻量火花', e)
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.useProgram(this.graphics!.program)
    }
  }
  begin() {
    this.size = 0
    if (this.ctx) this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height)
  }
  private sprite(color: string, type: number) {
    const id = color + type
    let image = this.sprites.get(id)
    if (!image) {
      if (this.sprites.size > 256) this.sprites.clear()
      image = document.createElement('canvas')
      image.width = image.height = 64
      const ctx = image.getContext('2d')!
      const light = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
      light.addColorStop(0, type === 2 ? '#ffffff' : color)
      light.addColorStop(0.4, type === 2 ? color : color + '55')
      light.addColorStop(1, color + '00')
      ctx.fillStyle = light
      ctx.fillRect(0, 0, 64, 64)
      this.sprites.set(id, image)
    }
    return image
  }
  draw(x: number, y: number, w: number, h: number, color: string, alpha: number, type = 0, active = 0) {
    if (w <= 0 || h <= 0 || alpha <= 0) return
    const ctx = this.ctx
    if (ctx) {
      ctx.globalAlpha = alpha
      if (type) {
        ctx.drawImage(this.sprite(color, type), x, y, w, h)
        return
      }
      ctx.fillStyle = color
      if (this.size++ < 450) {
        ctx.beginPath()
        ctx.roundRect(x, y, w, h, Math.min(4, w * 0.36, h * 0.36))
        ctx.fill()
        ctx.strokeStyle = '#ffffff88'
        ctx.lineWidth = 0.9
        ctx.stroke()
        ctx.fillStyle = '#ffffff66'
        ctx.fillRect(x + w * 0.19, y + h - 2, w * 0.62, 1.5)
      } else ctx.fillRect(x, y, w, h)
      return
    }
    let n = this.size * 10
    if (n >= this.data.length) return
    this.size++
    const a = this.data
    let rgb = this.colors.get(color)
    if (rgb === undefined) {
      rgb = parseInt(color.slice(1), 16)
      this.colors.set(color, rgb)
    }
    a[n++] = x
    a[n++] = y
    a[n++] = w
    a[n++] = h
    a[n++] = (rgb >> 16) / 255
    a[n++] = ((rgb >> 8) & 255) / 255
    a[n++] = (rgb & 255) / 255
    a[n++] = alpha
    a[n++] = type
    a[n] = active
  }
  finish(time: number, low: boolean, strength: number, swirl: number, prism: boolean) {
    if (!this.graphics) return
    const { gl } = this.graphics
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (this.fluid?.alive) {
      this.fluid.paint(time, low, strength, swirl, prism)
      gl.useProgram(this.graphics.program)
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.size * 10)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.size)
  }
  dispose() {
    this.lifetime.abort()
    this.standby?.remove()
    this.fluid?.dispose()
    if (this.graphics) {
      this.graphics.gl.deleteBuffer(this.graphics.vertices)
      this.graphics.gl.deleteProgram(this.graphics.program)
    }
  }
}
