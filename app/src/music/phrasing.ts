import { keyDuration, type Notes } from './model'

// Signals that need a longer view than one attack. They only affect the
// extracted line. Keep the source, the rich transcription and playback intact.
export function phraseEvidence(
  notes: Notes,
  heads: number[],
  siblings: Int32Array,
  mixed: Set<number>,
  pitch: (i: number) => number,
  pulse: number,
  core: boolean,
) {
  const { time, track, velocity } = notes
  const rests = new Uint8Array(heads.length)
  const turns = new Float32Array(heads.length)
  const chord = new Uint16Array(heads.length)
  for (let j = 0; j < heads.length; j++) {
    const h = heads[j]
    if (!mixed.has(track[h])) continue
    // Pitch classes of the upper chord, ignoring bass octaves and doubles.
    const top = pitch(h)
    let classes = 0,
      count = 0
    for (let i = h; i >= 0; i = siblings[i]) {
      const k = pitch(i),
        bit = 1 << (k % 12)
      if (k < top - 12 || classes & bit) continue
      count++
      classes |= bit
    }
    if (count >= 3) chord[j] = classes
  }
  for (let start = 0; start < heads.length;) {
    if (!chord[start]) {
      start++
      continue
    }
    const first = heads[start],
      id = track[first]
    let end = start + 1,
      lo = pitch(first),
      hi = lo,
      repeats = 0,
      steady = 0
    for (; end < heads.length; end++) {
      const h = heads[end],
        previous = heads[end - 1],
        k = pitch(h)
      if (
        !chord[end] ||
        track[h] !== id ||
        time[h] - time[previous] > pulse * 3.5 ||
        Math.max(hi, k) - Math.min(lo, k) > 6
      )
        break
      lo = Math.min(lo, k)
      hi = Math.max(hi, k)
      if (chord[end] === chord[end - 1]) repeats++
      if (end >= start + 2) {
        const gap = time[h] - time[previous],
          prior = time[previous] - time[heads[end - 2]]
        if (Math.abs(gap - prior) < Math.min(85, gap * 0.21)) steady++
      }
    }
    const count = end - start
    // Distinguish a repeating backing pattern after a register drop
    // from a tune that simply begins with repeated notes.
    if (count >= (core ? 3 : 4) && repeats >= count * 0.46 && steady >= count * 0.38) {
      let above = 0
      for (let j = start - 1; j >= 0 && time[first] - time[heads[j]] <= pulse * 12; j--) {
        const h = heads[j]
        if (track[h] !== id) break
        if (pitch(h) >= hi + (core ? 7 : 9) && velocity[h] + 16 >= velocity[first]) above++
      }
      if (above >= 3) rests.fill(1, start, end)
    }
    start = end
  }
  // A short broken chord that climbs by thirds or more and falls straight
  // back is often a flourish. Keep the grounded first attack. Sustained
  // pitches, stepwise scales, and accented arrivals are independent evidence.
  for (let start = 0; start + 3 < heads.length; start++) {
    const first = heads[start],
      id = track[first]
    if (!mixed.has(id)) continue
    let end = start,
      wide = 0
    while (end + 1 < heads.length && end < start + 5) {
      const a = heads[end],
        b = heads[end + 1]
      const gap = time[b] - time[a],
        step = pitch(b) - pitch(a)
      if (track[b] !== id || gap < 45 || gap > Math.min(280, pulse * 0.74) || step < 2 || step > 10)
        break
      if (step >= 4) wide++
      end++
    }
    if (wide < 2 || pitch(heads[end]) - pitch(first) < 9) continue
    const peak = heads[end],
      after = heads[end + 1]
    if (
      !after ||
      track[after] !== id ||
      pitch(after) > pitch(peak) - 7 ||
      time[after] - time[peak] > pulse * 2.9
    )
      continue
    for (let j = start + 1; j <= end; j++) {
      const h = heads[j]
      if (velocity[h] > velocity[first] + 8) continue
      const held = keyDuration(notes, h),
        gap = time[h] - time[heads[j - 1]]
      if (held > gap * 1.36) continue
      turns[j] = Math.max(turns[j], core ? 3.45 : held < Math.max(75, gap * 0.54) ? 1.98 : 0.35)
    }
    start = end
  }
  return { rests, turns }
}
