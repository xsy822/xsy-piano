import { triggerRef, type ShallowRef } from 'vue'
import type { Score, Song } from './model'
import { refitChord, type ChordKey } from './fingering'
import type { Profile, TrackMix } from '../data/profile'
import { download } from '../data/storage'

type Edits = Record<number, number>
type Mix = (song: string, track: number) => TrackMix
// Retain the worker's unmodified shape so that removing a pin also restores
// its neighbours. Only allocate this cache for songs with manual edits.
export function editableChords(music: Score, id: string, mix: Mix) {
  const start = new Uint32Array(music.time.length)
  const baseline = music.finger.slice(),
    side = music.hand.slice()
  for (let i = 0, first = 0; i < start.length; i++) {
    if (music.time[i] - music.time[first] > 24) first = i
    start[i] = first
  }
  function fit(index: number, edits: Edits, proposed?: number) {
    if (!music.playable[index]) return
    const chord: ChordKey[] = []
    for (let i = start[index]; i < start.length && start[i] === start[index]; i++) {
      if (!music.playable[i]) continue
      const track = music.track[i]
      const pitch = music.key[i] + mix(id, track).transpose
      chord.push({
        id: i,
        pitch,
        hand: side[i],
        finger: baseline[i],
        pin: i === index && proposed !== undefined ? proposed : (edits[i] ?? 0),
      })
    }
    const digits = refitChord(chord)
    if (!digits) return
    return () => {
      for (const n of chord) {
        const signed = digits.get(n.id)
        music.hand[n.id] = signed ? (signed < 0 ? 1 : 2) : n.hand
        music.finger[n.id] = signed ? Math.abs(signed) : n.finger
      }
    }
  }
  return { start, fit }
}
export function useAnnotations(
  user: Profile,
  song: ShallowRef<Song | undefined>,
  score: ShallowRef<Score | undefined>,
  invalidate: () => void,
  mix: Mix,
  notify: (message: string) => void,
  source: () => ArrayBuffer | undefined,
) {
  let groups: ReturnType<typeof editableChords> | undefined
  function applyAnnotations(target: Song, music: Score) {
    groups = undefined
    const edits = user.annotations[target.id]
    if (!edits || !Object.keys(edits).length) return
    groups = editableChords(music, target.id, mix)
    const seen = new Set<number>()
    let skipped = 0
    for (const key of Object.keys(edits)) {
      const i = Number(key)
      if (!music.playable[i] || seen.has(groups.start[i])) continue
      seen.add(groups.start[i])
      const update = groups.fit(i, edits)
      if (update) update()
      else skipped++
    }
    if (skipped) notify(skipped + ' 组手动指法与当前手距冲突，暂用自动示范')
  }
  function preview(i: number, signed: number) {
    if (!song.value || !score.value) return
    groups ??= editableChords(score.value, song.value.id, mix)
    return groups.fit(i, user.annotations[song.value.id] ?? {}, signed)
  }
  function canMark(i: number, signed: number) {
    return !!preview(i, signed)
  }
  function markFinger(i: number, signed: number) {
    if (!song.value || !score.value) return
    const apply = preview(i, signed)
    if (!apply) {
      notify('这组手指无法同时落键，请先调整同一和弦的其他指法')
      return
    }
    const edits = (user.annotations[song.value.id] ??= {})
    if (!signed) delete edits[i]
    else edits[i] = signed
    apply()
    triggerRef(score)
    invalidate()
  }
  function exportFingers() {
    if (!song.value || !score.value) return
    const s = score.value
    const buffer = source()
    const data = buffer ? new DataView(buffer) : undefined
    const rows = Array.from(s.time, (ms, i) => ({
      index: i,
      note: s.key[i],
      track: s.track[i],
      start_time: data?.getFloat64(8 + 16 * i, true) ?? Math.round(ms * 1000),
      duration: data?.getUint32(16 + 16 * i, true) ?? Math.round(s.length[i] * 1000),
      keyUp: s.keyMicros?.[i],
      melody: !!s.primary[i],
      velocity: s.velocity[i],
      hand: s.hand[i] === 1 ? 'left' : 'right',
      finger: s.finger[i] || null,
      selected: !!s.playable[i],
      manual: !!user.annotations[song.value!.id]?.[i],
    }))
    download(
      song.value.title + '-指法.json',
      JSON.stringify({ id: song.value.id, version: 2, timing: s.timing, notes: rows }),
    )
  }
  return { markFinger, canMark, applyAnnotations, exportFingers }
}
