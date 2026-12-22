import type { Transport } from '../audio/transport'
import { clamp, lowerBound } from '../music/model'
import { positionAt, type Notation } from '../music/notation'

// A browser audio clock often advances in 10 ms chunks. Interpolate between
// these samples at display refresh rate. Waiting, pauses and seeks are exact.
export class ScoreClock {
  private time = NaN
  private wall = 0
  private revision = -1
  private sampled = NaN
  private display = 0
  // Both renderers get exactly the same interpolated time for one animation
  // frame, including on high refresh displays. Judging and audio retain the
  // unsmoothed transport clock.
  sample(
    player: Pick<Transport, 'revision' | 'now' | 'moving' | 'practice'>,
    now: number,
    speed: number,
  ) {
    if (now === this.sampled && player.revision === this.revision) return this.display
    this.sampled = now
    const practice = player.practice
    const continuous = player.moving && this.revision === player.revision
    this.revision = player.revision
    const t = this.sync(player.now, now, speed, continuous)
    this.display =
      practice?.drill.guide === 'wait' && !practice.done ? Math.min(t, practice.next.time) : t
    return this.display
  }
  sync(audioMs: number, now: number, speed: number, continuous: boolean) {
    const dt = now - this.wall
    this.wall = now
    const expected = this.time + dt * speed
    if (
      !continuous ||
      !Number.isFinite(expected) ||
      dt > 120 ||
      dt <= 0 ||
      Math.abs(expected - audioMs) > 64 * speed
    ) {
      this.time = audioMs
    } else {
      const corrected = expected + (audioMs - expected) * (1 - Math.exp(-dt / 90))
      this.time = Math.max(this.time, Math.min(corrected, audioMs + 14 * speed))
    }
    return this.time
  }
}

// Integral of the piecewise linear engraving position. The camera follows
// an exact symmetric moving average in O(log n), independent of frame rate.
export class Ribbon {
  private area: Float64Array
  constructor(private sheet: Notation) {
    const { times, positions } = sheet
    this.area = new Float64Array(times.length)
    for (let j = 1; j < times.length; j++) {
      this.area[j] =
        this.area[j - 1] + (positions[j] + positions[j - 1]) * 0.5 * (times[j] - times[j - 1])
    }
  }
  private integral(t: number) {
    const { times, positions } = this.sheet
    const i = Math.max(0, lowerBound(times, t) - 1)
    return this.area[i] + (t - times[i]) * 0.5 * (positions[i] + positionAt(this.sheet, t))
  }
  at(time: number, visibleWidth: number, speed: number) {
    const actual = positionAt(this.sheet, time)
    if (!this.area.length) return actual
    const half = clamp(610 * speed, 290, 1000)
    const average = (this.integral(time + half) - this.integral(time - half)) / (half * 2)
    // The playhead stays inside the viewport even in an extreme tempo change.
    return clamp(average, actual - visibleWidth * 0.32, actual + visibleWidth * 0.18)
  }
}

// Keep rows of numbers stationary. At a line break only the oldest row is
// recycled as upcoming content. The line about to be played never jumps.
export function visibleRows(count: number, active: number, rows: number) {
  if (count <= 0) return []
  rows = Math.max(1, Math.min(count, rows))
  const first = clamp(active - (rows >= 3 ? 1 : 0), 0, count - rows)
  return Array.from({ length: rows }, (_, i) => ({ row: first + i, slot: (first + i) % rows }))
}
