import { clamp, keyDuration, isBlack, lowerBound, type Hand, type Score } from '../music/model'
import type { TrackMix } from '../data/profile'
import { Layout } from '../music/keyboard'
import type { FingerSelection } from '../music/practice'

const standard = new Layout(52)
const natural = [-2.54, -1.12, -0.17, 0.8, 1.72]
// The thumb rotates out of the side of the palm and has two phalanges.
// At rest it ends below the index, well short of the other four fingertips.
const fingerY = [1.64, -0.35, -0.72, -0.32, 0.45]
const knuckleX = [-1.12, -1.11, -0.35, 0.41, 1.18]
// Projected reach from the base of each digit in white-key widths. The
// long axis is foreshortened by curl, not uniformly scaled to hit the key.
const reach = [2.25, 2.67, 2.93, 2.72, 2.26]
const minReach = [-3.72, -3.08, -2.63, -1.54, -0.41]
const maxReach = [0.35, 1.15, 1.96, 2.68, 3.42]
const knuckleY = [1.16, 0.14, -0.02, 0.13, 0.39]
const tipRadius = [0.375, 0.312, 0.322, 0.303, 0.265]
const smooth = (x: number) => {
  x = clamp(x, 0, 1)
  return x * x * (3 - 2 * x)
}
const blend = (a: number, b: number, f: number) => a + (b - a) * f
type Keyframe = {
  time: number
  end: number
  x: number
  key: number
  index: number
  arrival: number
  departure: number
}
type Pose = {
  time: number
  x: number
  lift: number
  min: number
  max: number
  thumb?: number
  blackThumb: boolean
  ideal: number
  slope: number
  angle: number
  cross: number
  digit: number
  key: number
}
const travelTime = (a: Pose, b: Pose) => Math.min(b.time - a.time, 202 + Math.abs(a.x - b.x) * 35)
function palmPosition(a: Pose, b: Pose, t: number) {
  const dt = travelTime(a, b)
  if (dt <= 0) return a.x
  const u = clamp(1 + (t - b.time) / dt, 0, 1)
  // Monotone cubic, with zero tangent through rests and reversals. A fast
  // scale can carry the wrist through successive contacts without braking.
  return blend(a.x, b.x, smooth(u)) + dt * u * (1 - u) * ((1 - u) * a.slope - u * b.slope)
}
export type Plan = {
  side: Hand
  fingers: Keyframe[][]
  times: number[][]
  palms: Pose[]
  beats: number[]
}
// Coordinates use a white key as the horizontal unit. All motion is evaluated
// against absolute score time, so a seek or tempo change needs no simulation.
export function planHand(
  score: Score,
  side: Hand,
  mix: (id: number) => TrackMix,
  session?: FingerSelection,
): Plan {
  const fingers: Keyframe[][] = [[], [], [], [], []],
    times: number[][] = [[], [], [], [], []]
  const palms: Pose[] = [],
    beats: number[] = []
  const sign = side === 1 ? -1 : 1
  const palmAt = (t: number) => {
    const idx = lowerBound(beats, t + 0.01)
    const a = palms[Math.max(0, idx - 1)],
      b = palms[Math.min(idx, palms.length - 1)]
    return palmPosition(a, b, t)
  }
  let i = 0
  while (i < score.key.length) {
    const at = score.time[i]
    let j = i,
      sum = 0,
      thumb: number | undefined,
      blackThumb = false,
      firstDigit = -1,
      firstKey = -1,
      start = -Infinity,
      end = Infinity,
      low = Infinity,
      high = -Infinity,
      count = 0,
      depth = 0,
      mask = 0
    for (; j < score.key.length && score.time[j] - at <= 24; j++) {
      if (
        score.hand[j] !== side ||
        !score.finger[j] ||
        !score.playable[j] ||
        (session && !session.selected.has(j))
      )
        continue
      const digit = score.finger[j] - 1
      const track = mix(score.track[j])
      const key = score.key[j] + track.transpose
      if (track.route === 'off' || !standard.byKey[key] || mask & (1 << digit)) continue
      mask |= 1 << digit
      const x = standard.byKey[key].center
      if (!count) {
        firstDigit = digit
        firstKey = key
      }
      if (digit === 0) {
        thumb = x
        blackThumb = isBlack(key)
      }
      start = Math.max(start, x - (sign > 0 ? maxReach[digit] : -minReach[digit]))
      end = Math.min(end, x - (sign > 0 ? minReach[digit] : -maxReach[digit]))
      const prev = fingers[digit].at(-1)
      if (prev) {
        const travel = 98 + Math.abs(prev.x - x) * 21
        prev.end = Math.max(prev.time, Math.min(prev.end, score.time[j] - travel))
      }
      fingers[digit].push({
        time: score.time[j],
        end: score.time[j] + Math.max(48, keyDuration(score, j)),
        x,
        key,
        index: j,
        arrival: 0,
        departure: 0,
      })
      times[digit].push(score.time[j])
      sum += x - natural[digit] * sign
      low = Math.min(low, x)
      high = Math.max(high, x)
      depth += (isBlack(key) ? -1.16 : 0) - fingerY[digit] * 0.28
      count++
    }
    if (count) {
      const previous = palms.at(-1)
      const center = sum / count
      const weight = previous && at - previous.time < 480 ? 0.23 : 0
      // Limit the hand to a reachable interval. If a user-pinned chord needs
      // extra reach, fall back to its middle, not to one extreme finger.
      if (start > end) start = end = (start + end) * 0.5
      const min = clamp(start, high - 4.06, low + 4.06),
        max = clamp(end, high - 4.06, low + 4.06)
      const x = clamp(blend(center, previous?.x ?? center, weight), min, max)
      palms.push({
        time: at,
        x,
        lift: depth / count,
        min,
        max,
        thumb,
        blackThumb,
        ideal: center,
        slope: 0,
        angle: 0,
        cross: 0,
        digit: count === 1 ? firstDigit : -1,
        key: firstKey,
      })
      beats.push(at)
    }
    i = j
  }
  // In a thumb-under or finger-over move the forearm begins turning on
  // the preceding key. Bring the thumb under the index, then move the
  // whole palm across. Mirror the same motion for the left hand.
  for (let n = 1; n < palms.length; n++) {
    const a = palms[n - 1],
      b = palms[n]
    const delta = (b.key - a.key) * sign
    if (
      a.digit < 0 ||
      b.digit < 0 ||
      Math.min(a.digit, b.digit) !== 0 ||
      (b.digit - a.digit) * delta >= 0 ||
      b.time - a.time > 720 ||
      Math.abs(delta) > 6
    )
      continue
    const thumb = a.digit === 0 ? a : b
    const over = thumb === a ? b : a
    thumb.x = clamp(thumb.x - 1.06 * sign, thumb.min, thumb.max)
    over.x = clamp(over.x + 0.64 * sign, over.min, over.max)
    thumb.cross = 1
    over.cross = Math.max(over.cross, 0.71)
    thumb.lift -= 0.4
    over.lift -= 0.22
  }
  // Fit a wrist path to the reachable interval of each chord in both
  // directions. A leap can start early without displacing the contacting finger.
  for (let pass = 0; pass < 3; pass++) {
    for (let i = palms.length - 2; i >= 0; i--) {
      const p = palms[i],
        next = palms[i + 1]
      const gap = next.time - p.time
      if (gap > 470) continue
      const drift = gap * 0.026
      const center = blend(p.x, next.x, pass === 0 ? 0.3 : 0.08)
      const fit = clamp(center, p.min, p.max)
      p.x = clamp(fit, next.x - drift, next.x + drift)
      p.x = clamp(p.x, p.min - 0.48, p.max + 0.48)
      if (!pass) p.lift = blend(p.lift, next.lift, 0.37)
    }
    for (let i = 1; i < palms.length; i++) {
      const p = palms[i],
        prev = palms[i - 1],
        drift = (p.time - prev.time) * 0.027
      p.x = clamp(clamp(p.x, prev.x - drift, prev.x + drift), p.min - 0.48, p.max + 0.48)
    }
  }
  for (let i = 0; i < palms.length; i++) {
    const p = palms[i]
    if (p.thumb === undefined) continue
    const span = (p.x - p.thumb) * sign
    const reach = p.blackThumb ? 2.85 : 3.43
    if (span > reach) {
      const inward = sign * Math.min(0.85, (span - reach) * 0.85)
      p.x = clamp(p.x - inward, p.min - 0.48, p.max + 0.48)
    }
  }
  for (let i = 0; i < palms.length; i++) {
    const p = palms[i]
    const past = palms[i - 1] ?? p,
      future = palms[i + 1] ?? p
    if (i && i + 1 < palms.length && future.time - p.time <= travelTime(p, future)) {
      const v0 = (p.x - past.x) / travelTime(past, p),
        v1 = (future.x - p.x) / travelTime(p, future)
      if (v0 * v1 > 0) p.slope = (2 * v0 * v1) / (v0 + v1)
    }
    const lead = clamp(((future.x - past.x) * 90) / Math.max(200, future.time - past.time), -1, 1)
    const reachAngle = clamp((p.ideal - p.x) * 0.27, -0.42, 0.42)
    p.angle = clamp(
      reachAngle * (1 - p.cross * 0.77) + lead * 0.14 - sign * (0.036 + p.cross * 0.35),
      -0.51,
      0.51,
    )
    // Lean into a lateral stretch rather than letting a finger grow longer.
    p.lift -= Math.min(0.48, Math.abs(p.ideal - p.x) * 0.24)
    if (p.thumb !== undefined && p.cross === 0) {
      // Reaching a black key with a thumb requires the whole palm to
      // advance. Rotate the thumb side forward when a chord opens out.
      const open = smooth(((p.x - p.thumb) * sign - 2.38) / 1.12)
      if (p.blackThumb) p.lift = Math.min(p.lift, -1.48 - 0.26 * open)
      p.angle = blend(
        p.angle,
        sign * (0.14 + 0.16 * open),
        Math.max(open * 0.82, p.blackThumb ? 0.69 : 0),
      )
    }
    if (i && p.time - past.time < 230) p.angle = blend(p.angle, past.angle, 0.32)
  }
  for (let n = palms.length - 2; n >= 0; n--) {
    const p = palms[n],
      next = palms[n + 1]
    if (next.time - p.time < 230) {
      p.angle = blend(p.angle, next.angle, 0.21)
      p.lift = Math.min(p.lift, blend(p.lift, next.lift, 0.28))
    }
  }
  // A sustain pedal may sound a note long after a hand has moved away.
  // Release it before the wrist would have to drag a finger across the piano.
  for (let d = 0; d < 5; d++) {
    let start = 0
    for (const note of fingers[d]) {
      while (start < palms.length && palms[start].time <= note.time) start++
      for (let j = start; j < palms.length; j++) {
        if (palms[j].time - travelTime(palms[j - 1] ?? palms[j], palms[j]) >= note.end) break
        const dx = (note.x - palms[j].x) * sign
        if (
          dx < minReach[d] + 0.22 ||
          dx > maxReach[d] - 0.22 ||
          Math.abs(dx - natural[d]) > 2.05 ||
          (palms[j].cross && Math.abs(dx - natural[d]) > 0.88)
        ) {
          const incoming = palms[j],
            last = palms[j - 1] ?? incoming
          const travel = travelTime(last, incoming)
          note.end = Math.max(note.time, Math.min(note.end, incoming.time - travel))
          break
        }
      }
      note.arrival = note.x - palmAt(note.time)
      note.departure = note.x - palmAt(note.end)
    }
  }
  return { side, fingers, times, palms, beats }
}

export type HandShape = {
  side: Hand
  cx: number
  cy: number
  angle: number
  unit: number
  depthUnit: number
  alpha: number
  joints: Float32Array
  force: Float32Array
  target: Float32Array
}
export function newShape(side: Hand): HandShape {
  return {
    side,
    cx: 0,
    cy: 0,
    angle: 0,
    unit: 0,
    depthUnit: 0,
    alpha: 0,
    joints: new Float32Array(80),
    force: new Float32Array(5),
    target: new Float32Array(10),
  }
}

export function poseHand(plan: Plan, t: number, layout: Layout, height: number, shape: HandShape) {
  const { palms, beats, side, fingers, times } = plan
  shape.alpha = 0
  if (!palms.length) return
  const idx = lowerBound(beats, t + 0.01)
  const before = palms[Math.max(0, idx - 1)],
    after = palms[Math.min(idx, palms.length - 1)]
  const sign = side === 1 ? -1 : 1
  const travel = travelTime(before, after)
  const f = travel > 0 ? smooth((t - after.time + travel) / travel) : 0
  const center = palmPosition(before, after, t)
  const lift = blend(before.lift, after.lift, f)
  const swing = Math.sin(f * Math.PI)
  const cross = blend(before.cross, after.cross, f)
  const angle = (shape.angle = blend(before.angle, after.angle, f))
  const c = Math.cos(angle),
    sn = Math.sin(angle)
  const keyWidth = layout.unit
  const origin = standard.byKey[layout.white[0].key].left
  const unit = keyWidth,
    depthUnit = Math.min(keyWidth * 1.5, Math.max(height / 6.6, Math.min(keyWidth, height / 4.05)))
  const distance = Math.min(Math.abs(before.time - t), Math.abs(after.time - t))
  const hovering = clamp((distance - 650) / 650, 0, 1)
  const cx = (center - origin) * keyWidth
  if (cx < -unit * 4 || cx > layout.white.length * keyWidth + 4 * unit) return
  const cy = height * 0.685 + (1.76 + lift + hovering * 0.35 - 0.13 * swing) * depthUnit
  shape.cx = cx
  shape.cy = cy
  shape.unit = unit
  shape.depthUnit = depthUnit
  shape.alpha = 1 - 0.12 * hovering
  const { joints, force, target } = shape
  const active = [0, 0, 0, 0, 0]
  for (let d = 0; d < 5; d++) {
    const seq = fingers[d],
      offset = lowerBound(times[d], t + 0.01)
    const prev = seq[offset - 1],
      next = seq[offset]
    const gap = prev && next ? Math.max(0.1, next.time - prev.end) : Infinity
    // On a leap, interpolate between both contacts for the entire move.
    // Otherwise the fingertip also inherits the full speed of the wrist.
    const direct = !!(prev && next && gap <= Math.min(590, 245 + Math.abs(prev.x - next.x) * 22))
    const span = direct ? gap : Math.min(208, gap * 0.5)
    // Two continuous weights give an exact key contact at the onset. Picking
    // a single "nearest" event causes a several-key jump on repeated fingers.
    const returning = (ms: number) => {
      const u = clamp(ms / span, 0, 1)
      return 1 - smooth(u)
    }
    const a = prev ? returning(t - prev.end) : 0
    const b = next ? returning(next.time - t) : 0
    const nx = natural[d] * sign + (d === 0 ? sign * cross * 0.74 : 0)
    const ny = -1.92 + fingerY[d] + 0.14 * swing + (d === 0 ? cross * 0.2 : 0)
    const restX = nx * c - ny * sn
    const restY = nx * sn + ny * c
    const kx = (knuckleX[d] + (d === 0 ? 0.25 * cross : 0)) * sign
    const ky = knuckleY[d]
    const rootX = kx * c - ky * sn,
      rootY = kx * sn + ky * c
    const hitY = (key: number, x: number) => {
      const black = isBlack(key)
      const aim = black ? (d === 0 ? 0.542 : 0.485) : d === 0 ? 0.85 : 0.72
      // Slide towards the nearer end of a key at full extension. Bound
      // each contact separately, then interpolate their trajectories.
      const dx = x - rootX
      const ideal = (aim * height - cy) / depthUnit + (d === 0 ? 0 : fingerY[d] * 0.4)
      const across = clamp(Math.abs(dx) / reach[d], 0, 1)
      const limit = rootY - reach[d] * (1 - 0.71 * across ** 2)
      return clamp(
        Math.max(ideal, limit),
        ((black ? 0.3 : 0.65) * height - cy) / depthUnit,
        ((black ? 0.57 : 0.918) * height - cy) / depthUnit,
      )
    }
    // A released finger is carried by the palm. The old key is not a spring
    // pulling it backwards through a leap. At very short re-attacks, trace
    // the shortest direct path between contacts instead.
    const local = direct ? smooth((gap - 150) / 105) : 1
    const x0 = prev ? blend(prev.x - center, prev.departure, t <= prev.end ? 0 : local) : 0
    const x1 = next ? blend(next.x - center, next.arrival, local) : 0
    const y0 = a ? hitY(prev.key, x0) : 0,
      y1 = b ? hitY(next.key, x1) : 0
    const weight = clamp(a + b, 0, 1)
    active[d] = weight
    const pressure = prev ? 1 - smooth((t - prev.end) / Math.min(94, span)) : 0
    const anticipatory = next ? smooth(1 - (next.time - t) / Math.min(60, span)) : 0
    force[d] = Math.max(pressure, anticipatory)
    target[2 * d] = clamp(a * x0 + b * x1 + (1 - weight) * restX, -5.2, 5.2)
    target[2 * d + 1] = a * y0 + b * y1 + (1 - weight) * restY - 0.21 * (1 - force[d]) * weight
  }
  // The free fingers follow adjacent stretched fingers. Pressed ones remain
  // anchored to the exact key center even through a thumb crossing.
  for (let pass = 0; pass < 3; pass++)
    for (let d = 0; d < 4; d++) {
      const a = d * 2,
        b = a + 2
      const clearance = (target[b] - target[a]) * sign
      if (clearance > 0.77) continue
      const gap = Math.min(1.14, 0.77 - clearance) * (d === 0 ? 0.54 * (1 - cross) : 1)
      const left = 1 - active[d],
        right = 1 - active[d + 1]
      if (left + right < 0.02) continue
      target[a] -= ((sign * gap * left) / (left + right)) * Math.max(left, right)
      target[b] += ((sign * gap * right) / (left + right)) * Math.max(left, right)
    }
  // A wide chord opens the transverse arch of the hand. First find the
  // residual strain in each digit after forearm rotation, then let the
  // wrist move as a unit. Resting fingers travel with it, contacts stay put.
  let dx = 0,
    dy = 0,
    load = 0
  for (let d = 0; d < 5; d++) {
    const open = d === 0 ? smooth((-target[0] * sign - 2.18) / 1.32) : 0
    const raised = d === 0 ? smooth((-target[1] - 0.38) / 1.02) : 0
    // Thumb opposition also changes the orientation of its metacarpal.
    // Its MCP joint moves along the curved thenar edge, within the palm.
    const kx = (knuckleX[d] + (d === 0 ? 0.25 * cross - 0.34 * open : 0)) * sign
    const ky = knuckleY[d] - 0.27 * open - 0.46 * raised
    const k = d * 16
    const x0 = (joints[k] = kx * c - ky * sn),
      y0 = (joints[k + 1] = kx * sn + ky * c)
    if (!active[d]) continue
    const x = target[2 * d] - x0,
      y = target[2 * d + 1] - y0
    const dist = Math.sqrt(x * x + y * y)
    const extension = dist - reach[d] - 0.16
    if (extension <= 0) continue
    const demand = active[d] * smooth(extension / 0.58)
    const pull = (demand * Math.min(0.57, 0.63 * extension)) / dist
    dx += x * pull
    dy += y * pull
    load += demand
  }
  if (load) {
    dx /= Math.max(1, load)
    dy /= Math.max(1, load)
    shape.cx += dx * unit
    shape.cy += dy * depthUnit
  }
  for (let d = 0; d < 5; d++) {
    let x0 = joints[d * 16],
      y0 = joints[d * 16 + 1]
    const tx = (target[2 * d] -= active[d] * dx),
      ty = (target[2 * d + 1] -= active[d] * dy)
    const x = tx - x0,
      y = ty - y0
    const distance = Math.sqrt(x * x + y * y)
    // Limited splay of the MCP joints. The little finger side of the palm
    // is more mobile than the two central metacarpals.
    if (distance > reach[d]) {
      const opening = smooth((distance - reach[d]) / 0.66)
      const slide = (opening * (d === 0 ? 0.205 : d >= 3 ? 0.23 : 0.135)) / distance
      x0 += x * slide
      y0 += y * slide
    }
    const kx = x0 * c + y0 * sn
    const r = tipRadius[d]
    const bend = clamp((3.3 - Math.hypot(tx - x0, ty - y0)) * 0.28, 0.02, 0.56)
    const pressure = force[d]
    for (let j = 0; j < 4; j++) {
      const a = [0, 0.45, 0.76, 1][j],
        u = Math.sin(a * Math.PI),
        k = d * 16 + j * 4
      // Thumb abduction keeps the first joint against the palm. A bent
      // index or little finger follows a shallow arc into the target.
      joints[k] = blend(x0, tx, a) + (d === 0 ? -0.07 : 0.035 * (d - 2)) * u * sign
      joints[k + 1] = blend(y0, ty, a) + u * (d === 0 ? 0.115 : -(bend * 0.22 + 0.028))
      // Key surface is z=0. Add the height of a black key and the pad
      // radius at contact. A relaxed finger curls up, and the metacarpal
      // arch rolls slightly as the wrist turns.
      const black = smooth((0.657 - (shape.cy + ty * depthUnit) / height) / 0.1)
      const mcp = (d === 0 ? 0.79 : 1.08) + swing * 0.13 + angle * kx * 0.14
      const fingertip = r + 0.22 * black + (0.36 + 0.19 * swing) * (1 - pressure)
      joints[k + 2] = blend(mcp, fingertip, a) + u * (d === 0 ? 0.15 : bend + 0.065)
      joints[k + 3] = r * (d === 0 ? [1.66, 1.18, 1.01, 1] : [1.27, 1.1, 1.03, 1])[j]
    }
  }
}
