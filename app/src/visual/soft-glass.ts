import type { Layout } from '../music/keyboard'
import type { HandShape } from './hand-motion'

// A small CPU height field for browsers without a working WebGL context.
// We shade the moving rig, not a pre-rendered pose. Rasterise each phalanx
// only in its own bounds. Each hand reuses the same tile and arrays.
const sat = (x: number) => Math.min(1, Math.max(0, x))
const light = (x: number) => 1 / (1 + x * x)
const merge = (a: number, b: number, k: number) => {
  const d = Math.max(0, k - Math.abs(a - b))
  return Math.max(a, b) + (0.25 * d * d) / k
}
export class SoftGlass {
  private tile = document.createElement('canvas')
  private brush = this.tile.getContext('2d', { willReadFrequently: true })!
  private image!: ImageData
  private edge!: Float32Array
  private top!: Float32Array
  private pressure!: Float32Array
  private scale = 0
  private size = 0
  private budget = 25
  private slow = 0
  private allocate(scale: number) {
    this.scale = scale
    const n = (this.size = 12 * scale)
    this.tile.width = this.tile.height = n
    this.image = this.brush.createImageData(n, n)
    this.edge = new Float32Array(n * n)
    this.top = new Float32Array(n * n)
    this.pressure = new Float32Array(n * n)
  }
  private bone(
    ax: number,
    ay: number,
    az: number,
    ar: number,
    bx: number,
    by: number,
    bz: number,
    br: number,
    soft: number,
    force = 0,
    depth = 1,
  ) {
    const { size: n, scale: s, top, edge, pressure } = this
    const r = Math.max(ar, br) + 0.14,
      vx = bx - ax,
      vy = by - ay
    const x0 = Math.max(0, Math.floor((6 + Math.min(ax, bx) - r) * s))
    const y0 = Math.max(0, Math.floor((6 + Math.min(ay, by) - r) * s))
    const x1 = Math.min(n, Math.ceil((6 + Math.max(ax, bx) + r) * s))
    const y1 = Math.min(n, Math.ceil((6 + Math.max(ay, by) + r) * s))
    const inv = 1 / Math.max(0.00001, vx * vx + vy * vy)
    for (let j = y0; j < y1; j++) {
      const py = (j + 0.5) / s - 6 - ay
      for (let i = x0, k = j * n + x0; i < x1; i++, k++) {
        const px = (i + 0.5) / s - 6 - ax
        const t = sat((px * vx + py * vy) * inv)
        const dx = px - t * vx,
          dy = py - t * vy
        const width = ar + t * (br - ar),
          d2 = dx * dx + dy * dy
        if (d2 > (width + 0.14) * (width + 0.14)) continue
        const d = width - Math.sqrt(d2)
        const dz = width * width - d2
        const z =
          az + t * (bz - az) + depth * (Math.sqrt(Math.max(0.004, dz)) + Math.min(0, dz - 0.004) * 4)
        edge[k] = merge(edge[k], d, soft)
        top[k] = merge(top[k], z, soft * 1.25)
        if (force > 0)
          pressure[k] = Math.max(
            pressure[k],
            force * sat(1 - ((px - vx) ** 2 + (py - vy) ** 2) / (2.6 * br * br)),
          )
      }
    }
  }
  private geometry(h: HandShape, sign: number, c: number, sn: number) {
    this.edge.fill(-2)
    this.top.fill(-3)
    this.pressure.fill(0)
    const wrist = 0.04 * sign * c - 2.24 * sn
    this.bone(
      wrist,
      2.24 * c,
      1.04,
      0.99,
      wrist + 0.3 * sign - 0.72 * sn,
      6.4,
      0.86,
      1.25,
      0.28,
      0,
      0.68,
    )
    this.bone(-sn * 0.88, c * 0.88, 1.05, 1.44, -1.53 * sn, c * 1.53, 1, 1.32, 0.28, 0, 0.47)
    this.bone(
      -0.77 * sign * c - sn * 1.15,
      1.15 * c - 0.77 * sign * sn,
      0.91,
      0.82,
      -0.46 * sign * c - 1.94 * sn,
      c * 1.94 - 0.46 * sign * sn,
      0.98,
      0.81,
      0.23,
      0,
      0.61,
    )
    const q = h.joints
    for (let d = 0; d < 5; d++) {
      const a = d * 16,
        heel = d ? 1.85 : 1.64
      this.bone(
        0.42 * q[a] * c - heel * sn,
        0.42 * q[a] * sn + heel * c,
        1.075,
        d ? 0.36 : 0.56,
        q[a],
        q[a + 1],
        q[a + 2] + 0.04,
        q[a + 3] * 1.08,
        d ? 0.22 : 0.32,
      )
      for (let k = a; k < a + 12; k += 4) {
        const tip = k === a + 8
        this.bone(
          q[k],
          q[k + 1],
          q[k + 2],
          q[k + 3],
          q[k + 4],
          q[k + 5],
          q[k + 6],
          q[k + 7] * (tip ? 0.94 : 1),
          k === a ? 0.19 : tip ? 0.082 : 0.105,
          tip ? h.force[d] : 0,
        )
      }
    }
  }
  // Use the actual key spacing and black-key gaps for the refracted
  // pattern. This avoids copying the entire keyboard back from the GPU.
  private shade(
    h: HandShape,
    layout: Layout,
    height: number,
    sign: number,
    c: number,
    sn: number,
    rgb: number,
    crystal: boolean,
  ) {
    const { size: n, scale: s, edge, top, pressure } = this
    const data = this.image.data
    data.fill(0)
    const red = rgb >> 16,
      green = (rgb >> 8) & 255,
      blue = rgb & 255
    const origin = h.cx / h.unit
    for (let j = 1; j < n - 1; j++) {
      const y = (j + 0.5) / s - 6
      const ky = (h.cy + y * h.depthUnit) / height
      if (ky < -0.08) continue
      const fade = sat((5.25 - y) * 0.43),
        below = sat((ky - 0.81) * 4)
      for (let i = 1, k = j * n + 1; i < n - 1; i++, k++) {
        const d = edge[k] * s
        if (d <= -0.72) continue
        const x = (i + 0.5) / s - 6
        const localX = x * c + y * sn,
          localY = y * c - x * sn
        const palm = sat(localY + 0.25) * sat((2.68 - localY) * 1.6)
        const dx = (top[k - 1] - top[k + 1]) * s * 0.5 + 0.066 * Math.sin(localX * 8.4) * palm
        const dy = (top[k - n] - top[k + n]) * s * 0.5 + 0.13 * (localY - 0.55) * palm
        const z = 1 / (1 + dx * dx + dy * dy),
          rx = 2 * dx * z,
          ry = 2 * dy * z,
          rz = 2 * z - 1
        const border = sat(1.38 - d),
          inside = sat(1.2 - Math.abs(d - 1.96))
        const column = origin + x - rx * (0.32 + 0.26 * top[k])
        const row = ky - (ry * h.depthUnit * 0.49) / height
        const key = layout.white[Math.floor(column)]
        const frac = column - Math.floor(column)
        const black =
          key && layout.byKey[key.key + (frac < 0.5 ? -1 : 1)]?.black
            ? sat((Math.abs(frac - 0.5) - 0.145) * 9) * sat((0.646 - row) * 22)
            : 0
        const seam = sat(1 - Math.min(frac, 1 - frac) * 13)
        const ivory = (0.91 - 0.09 * ry) * (1 - 0.44 * seam)
        const through = key
          ? 0.068 + (ivory * (1 - black) + black * 0.125 - 0.068) * sat((1.028 - row) * 17)
          : 0.068
        const rim = 1 - z,
          side = Math.abs(rx - 0.2 * ry)
        const soft = sat(-0.52 * rx - 0.66 * ry + 0.62 * rz)
        const sash = light((rx + 0.75 * sign + 0.24 * ry) * 13) * sat(0.54 + rz)
        const strip = light((ry + 0.78 - 0.18 * rx) * 14) * sat(0.48 + rz)
        const arch = light((0.73 * rx + 0.27 * ry - 0.54 * sign) * 13) * palm
        const gleam = soft ** 18 * 0.54 + sash * 0.39 + strip * 0.29 + arch * 0.32
        const wrist = light((localY - 2.6 - 0.28 * localX) * 2) * below
        const shine = pressure[k]
        const thickness = sat(top[k] * 0.64)
        const bright =
          through * (crystal ? 0.51 : 0.175) * (1 - 0.55 * inside) +
          0.094 * rim +
          0.063 * soft +
          0.14 * side
        const tint =
          (crystal
            ? 0.056 + 0.14 * below
            : 0.32 + 0.22 * thickness + 0.047 * below + 0.12 * side + 0.18 * through) *
            (1 - 0.34 * inside) +
          0.41 * shine +
          0.22 * wrist
        const white = (bright + gleam + 0.35 * shine + 0.08 * below + 0.045 * palm) * (1 - 0.26 * inside)
        const gloss = border * (crystal ? 0.88 : 0.76)
        const a = k * 4
        data[a] = (red * tint + 196 * white) * (1 - gloss) + 244 * gloss
        data[a + 1] = (green * tint + 226 * white) * (1 - gloss) + 250 * gloss
        data[a + 2] = (blue * tint + 255 * white + (crystal ? 22 : 3)) * (1 - gloss) + 255 * gloss
        data[a + 3] = Math.round(255 * sat(0.5 + d * 0.85) * fade * (crystal ? 0.84 : 0.91))
      }
    }
  }
  paint(
    ctx: CanvasRenderingContext2D,
    h: HandShape,
    layout: Layout,
    height: number,
    color: string,
    opacity: number,
    crystal: boolean,
    low: boolean,
  ) {
    const scale = low ? 13 : this.budget
    if (scale !== this.scale) this.allocate(scale)
    const start = performance.now()
    const sign = h.side === 1 ? -1 : 1,
      c = Math.cos(h.angle),
      sn = Math.sin(h.angle)
    this.geometry(h, sign, c, sn)
    this.shade(h, layout, height, sign, c, sn, parseInt(color.slice(1), 16), crystal)
    this.brush.putImageData(this.image, 0, 0)
    ctx.globalAlpha = opacity
    ctx.drawImage(this.tile, h.cx - 6 * h.unit, h.cy - 6 * h.depthUnit, 12 * h.unit, 12 * h.depthUnit)
    ctx.globalAlpha = 1
    if (!low && this.budget > 13) {
      this.slow = Math.max(0, this.slow + (performance.now() - start > 4 ? 2 : -1))
      if (this.slow > 14) {
        this.budget -= 4
        this.slow = 0
      }
    }
  }
}
