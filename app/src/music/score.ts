import { assignHands, type Arrangement } from './fingering'
import { projectNumbers, voiceIds, splitHands } from './projection'
import { followMelody } from './melody'
import { lowerBound, type Notes, type Score } from './model'

const BLOCK = 128
type TrackStats = {
  lo: number
  hi: number
  first: number
  sum: number
  n: number
  inside: number
  velocity: number
  duration: number
  groups: number
  last: number
  windows: number
}

// Do not mistake a high, fast decorative track for the tune. Prefer a sustained,
// audible upper-register line with a useful number of distinct onsets.
function melodyScore(part: TrackStats, end: number) {
  const mean = part.sum / part.n
  const rate = (1000 * part.groups) / end
  const polyphony = part.n / Math.max(1, part.groups)
  return (
    Math.min(1, rate / 1.6) * 6 -
    Math.max(0, rate - 6) * 0.8 -
    Math.max(0, polyphony - 1.5) * 1.2 +
    Math.min(part.duration / part.n, 390) / 82 +
    part.velocity / part.n / 12 -
    Math.abs(mean - 74) * 0.29 -
    Math.max(0, 59 - mean) * 0.42 +
    (11 * part.inside) / part.n +
    (11 * part.windows) / Math.max(1, Math.ceil(end / 2000))
  )
}
export function prepare(notes: Notes, options: Arrangement = {}): Score {
  const { time, key, track, length } = notes
  // The notes on MIDI channel 10 address drum samples, not pitches. Leave
  // them in the recording and out of a pitched demonstration by default.
  const parts = notes.timing?.parts
  if (parts) {
    const melodic = Object.values(parts).some((p) => p.channel !== 9)
    options = { ...options, tracks: { ...options.tracks } }
    for (const [id, part] of Object.entries(parts)) {
      if (part.channel !== 9) continue
      const route = (options.tracks![+id] ?? options.fallback)?.route ?? 'auto'
      options.tracks![+id] = { transpose: 0, route: melodic && route === 'auto' ? 'off' : route }
    }
  }
  const stats = new Map<number, TrackStats>()
  const blocks = new Float64Array(Math.ceil(time.length / BLOCK))
  let end = 0,
    peak = 0,
    left = 0
  for (let i = 0; i < time.length; i++) {
    length[i] = Math.max(length[i], 35)
    const stop = time[i] + length[i]
    end = Math.max(end, stop)
    const block = Math.floor(i / BLOCK)
    blocks[block] = Math.max(blocks[block], stop)
    const tr = track[i]
    let info = stats.get(tr)
    if (!info) {
      info = {
        lo: 127,
        hi: 0,
        first: time[i],
        sum: 0,
        n: 0,
        inside: 0,
        velocity: 0,
        duration: 0,
        groups: 0,
        last: -Infinity,
        windows: 0,
      }
      stats.set(tr, info)
    }
    info.n++
    info.lo = Math.min(info.lo, key[i])
    info.hi = Math.max(info.hi, key[i])
    const pitch = key[i] + ((options.tracks?.[tr] ?? options.fallback)?.transpose ?? 0)
    info.sum += pitch
    info.velocity += notes.velocity[i]
    info.duration += Math.min(1000, length[i])
    if (pitch >= 21 && pitch <= 108 && notes.velocity[i]) info.inside++
    if (Math.floor(time[i] / 2000) !== Math.floor(info.last / 2000)) info.windows++
    if (time[i] - info.last > 24) {
      info.groups++
      info.last = time[i]
    }
    while (Math.round(time[left] * 1000) <= Math.round(time[i] * 1000) - 1_000_000) left++
    peak = Math.max(peak, i - left + 1)
  }
  const means = new Map([...stats].map(([id, st]) => [id, st.sum / st.n]))
  const tracks = [...stats.keys()].sort((a, b) => a - b)
  const eligible = tracks.filter(
    (id) => (options.tracks?.[id] ?? options.fallback)?.route !== 'off' && stats.get(id)!.inside,
  )
  const lead =
    tracks
      .filter((id) => parts?.[id]?.channel !== 9)
      .sort((a, b) => melodyScore(stats.get(b)!, end) - melodyScore(stats.get(a)!, end))[0] ?? tracks[0]
  const melody =
    options.melodyTrack != null && eligible.includes(options.melodyTrack)
      ? options.melodyTrack
      : (eligible.sort((a, b) => melodyScore(stats.get(b)!, end) - melodyScore(stats.get(a)!, end))[0] ??
        tracks[0])
  const density = new Uint32Array(200)
  for (let i = 0; i < time.length; i++) density[Math.floor((time[i] / end) * density.length)]++
  const max = Math.max(...density)
  const histogram = Uint8Array.from(density, (d) => Math.round(Math.sqrt(d / max) * 100))
  const shift = (id: number) => (options.tracks?.[id] ?? options.fallback)?.transpose ?? 0
  const plan = options.line ?? { detail: 'balanced' as const }
  // Use one inclusion decision for extraction, both scores and both
  // hands. In particular an excluded melody must let another voice win.
  const allowed = new Set(eligible)
  const excluded = new Set(plan.exclude)
  for (const id of tracks) if (!allowed.has(id)) excluded.add(id)
  const line = followMelody(notes, { ...plan, exclude: [...excluded] }, shift)
  const restrict =
    options.melodyOnly || (options.melodyTrack != null && allowed.has(options.melodyTrack))
  const omit = new Set(tracks.filter((id) => !allowed.has(id) || (restrict && id !== melody)))
  let primary =
    plan.only ||
    (options.projection && !splitHands(options.projection.mode)) ||
    tracks.every(
      (id) => parts?.[id]?.channel === 9 || !stats.get(id)!.inside || excluded.has(id) === omit.has(id),
    )
      ? line
      : followMelody(notes, { ...plan, exclude: [...omit] }, shift)
  let locked: Uint8Array | undefined
  let voices = options.voiceTracks
  let projection: Uint8Array | undefined
  let accompaniment = false
  if (options.projection) {
    const candidates = new Set(tracks.filter((id) => allowed.has(id) && !excluded.has(id)))
    if (options.projection.mode === 'voices')
      voices = voiceIds([...candidates], melody, options.voiceTracks)
    // A split staff already defines the hand. Keep this choice when
    // reducing the music to a single note per numbered row.
    locked = splitHands(options.projection.mode)
      ? assignHands(notes, means, peak, options, melody, primary).hand
      : undefined
    projection = projectNumbers(
      notes,
      options.projection,
      melody,
      line,
      candidates,
      shift,
      voices,
      locked,
    )
    primary = new Uint8Array(projection.length)
    for (let i = 0; i < projection.length; i++) if (projection[i]) primary[i] = 1
    // Keep the engraving immutable. The same lead notes still get first
    // choice of a finger when the other hand fills in playable harmony.
    accompaniment =
      !!options.projection.accompaniment &&
      !plan.only &&
      (options.projection.mode === 'adaptive' || options.projection.mode === 'voices')
    options = { ...options, line: { ...plan, only: !accompaniment } }
  }
  return {
    ...notes,
    line,
    primary,
    projection,
    accompaniment,
    followHands: options.followHands,
    voiceTracks: voices,
    tracks,
    info: tracks.map((id) => {
      const s = stats.get(id)!
      return {
        id,
        count: s.n,
        lo: s.lo,
        hi: s.hi,
        mean: s.sum / s.n,
        duration: s.duration / s.n,
        chordSize: s.n / Math.max(1, s.groups),
        first: s.first,
      }
    }),
    melody,
    lead,
    blocks,
    peak,
    end,
    histogram,
    ...assignHands(notes, means, peak, options, melody, primary, locked),
  }
}

// Read a bounded sample of the view. Block end-times also retain long notes after a seek.
export function visible(
  score: Score,
  now: number,
  horizon: number,
  budget: number,
  visit: (i: number) => void,
) {
  const { time, blocks, length } = score
  const first = lowerBound(time, now)
  const last = lowerBound(time, now + horizon)
  const step = Math.max(1, Math.ceil((last - first) / budget))
  // Reserve space for approaching notes even when thousands of earlier notes overlap.
  let remaining = budget
  const reserved = Math.min(last - first, Math.floor(budget * 0.65))
  for (let b = (first - 1) >> 7; b >= 0 && remaining > reserved; b--) {
    if (blocks[b] < now) continue
    for (let i = Math.min(first, (b + 1) * BLOCK) - 1; i >= b * BLOCK && remaining > reserved; i--) {
      if (time[i] + length[i] >= now) {
        visit(i)
        remaining--
      }
    }
  }
  const stride = Math.max(step, Math.ceil((last - first) / Math.max(1, remaining)))
  for (let i = first; i < last && remaining > 0; i += stride, remaining--) visit(i)
}
