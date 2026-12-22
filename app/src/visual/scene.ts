import type { Scene } from '../data/profile'

const skies = {
  aurora: [
    '#090e21',
    '#171e42',
    '#314573',
    '#9385bb',
    '#5a5b99',
    '#213052',
    '#121e35',
    '#0a142a',
    '#b8b5ff',
    '#8fdfff',
  ],
  dusk: [
    '#180f29',
    '#452248',
    '#a3466a',
    '#ffbc8a',
    '#a85367',
    '#63284a',
    '#331d3b',
    '#190f27',
    '#ffd39f',
    '#ff94a4',
  ],
  ink: [
    '#06141e',
    '#0b2b38',
    '#285962',
    '#adbfb3',
    '#426669',
    '#214247',
    '#112b36',
    '#071b26',
    '#d3ecdd',
    '#74ebcc',
  ],
}
export function randomSeed(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}
// Writing either canvas dimension, even with its current value, clears
// the image and forces the browser to allocate a new drawing buffer.
export function sizeSurface(canvas: HTMLCanvasElement, w: number, h: number, dpr: number) {
  const width = Math.max(1, Math.round(w * dpr))
  const height = Math.max(1, Math.round(h * dpr))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  if (canvas.style.width !== w + 'px') canvas.style.width = w + 'px'
  if (canvas.style.height !== h + 'px') canvas.style.height = h + 'px'
}
export function resizeCanvas(canvas: HTMLCanvasElement, w: number, h: number, dpr: number) {
  sizeSurface(canvas, w, h, dpr)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return ctx
}
export function halo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(rx, ry)
  const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  light.addColorStop(0, color)
  light.addColorStop(1, color.slice(0, 7) + '00')
  ctx.fillStyle = light
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

// The landscape is rendered once on resize or scene change, never on a playback frame.
export function landscape(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: Scene,
  seed = 12,
  thumbnail = false,
) {
  if (scene === 'plain') {
    ctx.fillStyle = '#101522'
    ctx.fillRect(0, 0, w, h)
    return
  }
  const rnd = randomSeed(seed)
  const p = skies[scene]
  const horizon = h * 0.735
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  for (const [i, c] of [0, 0.29, 0.55, 0.74, 0.77, 1].entries()) sky.addColorStop(c, p[i])
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  const mx = w * (thumbnail ? 0.28 + rnd() * 0.46 : 0.765)
  const my = h * (thumbnail ? 0.3 + rnd() * 0.14 : 0.286)
  const radius = Math.min(h, w) * (thumbnail ? 0.135 : 0.047)
  halo(ctx, mx, horizon, w * 0.62, h * 0.53, p[8] + '66')
  halo(ctx, w * 0.04, h * 0.5, w * 0.5, h * 0.5, p[9] + '25')
  // A soft, curved band of light with many faint vertical rays.
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  const phase = rnd() * 7
  if (!thumbnail) {
    for (let i = 0; i < w; i += 1.5) {
      const t = i / w,
        y = h * (0.37 + 0.109 * Math.sin(t * 6 + phase) + 0.036 * Math.cos(t * 15 + phase))
      const span = h * (0.21 + 0.2 * rnd())
      const gradient = ctx.createLinearGradient(i, y - span, i, y + span * 0.3)
      gradient.addColorStop(0, p[9] + '00')
      gradient.addColorStop(0.65, p[9] + '18')
      gradient.addColorStop(0.78, p[8] + '2c')
      gradient.addColorStop(1, p[8] + '00')
      ctx.globalAlpha = 0.14 + 0.25 * rnd() + 0.1 * Math.sin(i * 0.06)
      ctx.fillStyle = gradient
      ctx.fillRect(i, y - span, 1.7, span * 1.3)
    }
    ctx.globalAlpha = 1
  }
  const stars = thumbnail ? 20 : Math.round((w * h) / 790)
  for (let i = 0; i < stars; i++) {
    const x = rnd() * w,
      y = rnd() * h * 0.68,
      size = thumbnail ? rnd() * 0.65 : rnd() ** 4 * 1 + 0.32
    ctx.globalAlpha = 0.18 + rnd() * 0.74
    ctx.fillStyle = i % 7 ? '#d9e6ff' : p[8]
    ctx.beginPath()
    ctx.arc(x, y, size, 0, Math.PI * 2)
    ctx.fill()
    if (!thumbnail && i % 34 === 0) {
      halo(ctx, x, y, 6, 6, p[8] + '80')
      ctx.fillRect(x - 0.35, y - 2.5, 0.7, 5)
      ctx.fillRect(x - 2.5, y - 0.35, 5, 0.7)
    }
  }
  ctx.globalAlpha = 1
  halo(ctx, mx, my, radius * 4.5, radius * 4.5, p[8] + '77')
  halo(ctx, mx, my, radius * 1.65, radius * 1.65, p[8] + 'bb')
  const moon = ctx.createLinearGradient(mx, my - radius, mx, my + radius)
  moon.addColorStop(0, '#fffffa')
  moon.addColorStop(1, p[8] + 'c5')
  ctx.fillStyle = moon
  ctx.beginPath()
  ctx.arc(mx, my, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  // Ridgelines with a different fractal profile for each depth plane.
  const peaks = thumbnail ? 3 : 5
  const planes: number[][] = []
  for (let layer = 0; layer < peaks; layer++) {
    const y: number[] = []
    const offset = rnd() * 6.28
    for (let x = 0; x <= w + 1; x++) {
      const t = x / w
      let noise = 0
      for (let f = 1; f <= 128; f *= 2)
        noise += Math.sin(t * 14 * f + offset * f + Math.sin(t * f * 8 + layer) * 2) / Math.pow(f, 0.87)
      const edge = Math.pow(Math.abs(t * 2 - 1), 1.6)
      const base = 0.587 + layer * 0.047 - edge * (0.09 + layer * 0.027)
      y.push(h * (base + 0.038 * noise + 0.015 * (rnd() - 0.5)))
    }
    planes.push(y)
  }
  function mountain(layer: number, water = false) {
    const y = planes[layer]
    ctx.beginPath()
    ctx.moveTo(0, horizon)
    for (let x = 0; x < y.length; x++) {
      const at = Math.min(y[x], horizon)
      ctx.lineTo(x, water ? horizon + (horizon - at) * 0.64 : at)
    }
    ctx.lineTo(w, horizon)
    ctx.closePath()
    const shade = ctx.createLinearGradient(0, h * 0.33, 0, horizon)
    shade.addColorStop(0, p[Math.min(7, 4 + layer)])
    shade.addColorStop(1, p[Math.min(7, 4 + layer)] + (layer < 2 ? '88' : 'ff'))
    ctx.fillStyle = shade
    ctx.fill()
  }
  for (let i = 0; i < peaks; i++) mountain(i)
  const water = ctx.createLinearGradient(0, horizon, 0, h)
  water.addColorStop(0, p[4])
  water.addColorStop(1, p[7])
  ctx.fillStyle = water
  ctx.fillRect(0, horizon, w, h - horizon)
  ctx.save()
  ctx.globalAlpha = 0.57
  for (let i = 0; i < peaks; i++) mountain(i, true)
  ctx.restore()
  for (let i = 0; i < (thumbnail ? 28 : w * 1.3); i++) {
    const t = rnd(),
      x = i % 4 ? rnd() * w : mx + (rnd() - 0.5) * w * (0.05 + 0.32 * t)
    const bright = Math.abs(x - mx) < w * (0.02 + t * 0.1)
    ctx.globalAlpha = rnd() * (bright ? 0.34 : 0.12) * (1 - t * 0.7)
    ctx.fillStyle = bright ? p[8] : p[9]
    ctx.fillRect(x, horizon + (h - horizon) * t, rnd() * w * (0.012 + 0.03 * t), 0.4 + rnd() * 0.9)
  }
  ctx.globalAlpha = 1
  for (const side of [0, 1]) {
    ctx.save()
    if (side) {
      ctx.translate(w, 0)
      ctx.scale(-1, 1)
    }
    const extent = w * (0.24 + rnd() * 0.15)
    ctx.fillStyle = p[7]
    ctx.beginPath()
    ctx.moveTo(0, h)
    ctx.lineTo(0, h * 0.54)
    for (let x = 0; x < extent; x++) {
      const ratio = x / extent
      const y = h * (0.54 + 0.3 * Math.sqrt(ratio) + 0.015 * Math.sin(ratio * 12) + rnd() * 0.01)
      ctx.lineTo(x, y)
    }
    for (let x = extent; x >= 0; x -= 1) {
      const taper = 1 - x / extent
      ctx.lineTo(x, h * (0.835 + taper * 0.085 + Math.sin(x * 0.043) * 0.012 * taper + rnd() * 0.014))
    }
    ctx.fill()
    if (!thumbnail)
      for (let i = 0; i < extent * 0.76; i++) {
        const x = rnd() * extent * 0.93,
          ratio = x / extent
        const y = h * (0.56 + 0.3 * Math.sqrt(ratio) + 0.015 * Math.sin(ratio * 12))
        const height = (1 - ratio) * h * (0.045 + rnd() * 0.12)
        ctx.beginPath()
        ctx.moveTo(x, y - height)
        for (let j = 1; j <= 8; j++)
          ctx.lineTo(x + (j % 2 ? -1 : 1) * j * 0.019 * height, y - height + (j * height) / 8)
        ctx.lineTo(x - height * 0.14, y)
        ctx.fill()
      }
    ctx.restore()
  }
  if (!thumbnail) {
    const veil = ctx.createLinearGradient(0, 0, 0, h)
    veil.addColorStop(0, '#080d1d99')
    veil.addColorStop(0.38, '#070c1a10')
    veil.addColorStop(0.75, '#080d1d39')
    veil.addColorStop(1, '#0609159c')
    ctx.fillStyle = veil
    ctx.fillRect(0, 0, w, h)
  }
}
