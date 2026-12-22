import { clamp } from '../music/model'

export type Impact = {
  key: number
  x: number
  color: string
  velocity: number
  priority: number
  pressure: number
}

// Physical key lights stay independent. Jets share space, colour history and
// a wall-clock emission budget so a chord never creates a wall of dye.
export class Impulses {
  private pending = new Map<number, Impact>()
  private colors: string[] = []
  private landed = new Float64Array(128).fill(-Infinity)
  private nearby: { at: number; x: number }[] = []
  private credits = 6
  private last = 0
  private traffic = 0
  reset() {
    this.pending.clear()
    this.nearby.length = 0
    this.landed.fill(-Infinity)
    this.traffic = this.last = 0
    this.credits = 6
  }
  tint(key: number, color: string, now: number) {
    return this.recent(key, now) ? this.colors[key] : color
  }
  recent(key: number, now: number) {
    return now - this.landed[key] < 260
  }
  add(hit: Impact) {
    const previous = this.pending.get(hit.key)
    if (!previous || previous.priority < hit.priority) this.pending.set(hit.key, hit)
  }
  get load() {
    return clamp((this.traffic - 3) / 11, 0, 1)
  }
  flush(now: number, unit: number, emit: (hit: Impact, scale: number) => void) {
    const elapsed = Math.max(0, now - this.last)
    this.last = now
    this.traffic *= Math.exp(-elapsed / 250)
    this.credits = Math.min(6, this.credits + elapsed * 0.018)
    if (!this.pending.size) return
    const chord = [...this.pending.values()].sort((a, b) => b.priority - a.priority || a.key - b.key)
    this.pending.clear()
    this.traffic += Math.min(16, chord.length)
    const pressure = this.load
    this.nearby = this.nearby.filter((n) => now - n.at < 135)
    const radius = clamp(unit * (1.35 + pressure * 0.65), 13, 48)
    for (const hit of chord) {
      const k = hit.key
      const gap = now - this.landed[k]
      if (gap < 92 + pressure * 60) continue
      if (this.credits < 1) break
      if (this.nearby.some((n) => Math.abs(n.x - hit.x) < radius && now - n.at < 80 + pressure * 55))
        continue
      hit.color = this.tint(k, hit.color, now)
      this.colors[k] = hit.color
      this.landed[k] = now
      this.nearby.push({ at: now, x: hit.x })
      this.credits--
      const density = Math.max(pressure, hit.pressure)
      const scale = (1 - density * 0.68) * (gap < 205 ? 0.64 : 1)
      emit(hit, scale)
    }
  }
}
