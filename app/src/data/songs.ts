import { watch, onBeforeUnmount, type Ref, type ShallowRef } from 'vue'
import type { Arrangement } from '../music/fingering'
import { resolveMix, type TrackMix } from './profile'
import { shiftFor } from '../music/ensemble'
import { mergeAnnotations } from '../music/codec'
import { Decoder } from '../music/loader'
import type { Score, Song } from '../music/model'
import type { Transport } from '../audio/transport'
import { sourceFor, withAccompaniment } from '../music/projection'
import { activeTuning } from '../music/tuning'
import { download, localId } from './storage'
import type { useProfile } from './useProfile'
import type { useLibrary } from './library'

interface PreparedImport {
  data: ArrayBuffer
  plan: string
  music: Score
}
interface SongSession {
  practiceMode: Ref<boolean>
  persistence: ReturnType<typeof useProfile>
  library: ReturnType<typeof useLibrary>
  score: ShallowRef<Score | undefined>
  song: ShallowRef<Song | undefined>
  queue: ShallowRef<Song[]>
  transport: Transport
  opened: Ref<boolean>
  loading: Ref<boolean>
  error: Ref<string>
  notify: (message: string) => void
  applyAnnotations: (song: Song, score: Score) => void
}

export function useSongs({
  persistence,
  library,
  song,
  score,
  queue,
  transport,
  opened,
  loading,
  error,
  notify,
  applyAnnotations,
  practiceMode,
}: SongSession) {
  const { user, repo } = persistence
  const decoder = new Decoder()
  const updater = new Decoder()
  let source: ArrayBuffer | undefined
  let activeSpec = ''
  watch(
    () => [
      user.settings.bpm,
      user.settings.beats,
      user.settings.tonic,
      user.settings.useMeter,
      user.settings.beatUnit,
      user.settings.forceEstimate,
    ],
    () => {
      if (!song.value || loading.value) return
      const { bpm, beats, tonic, useMeter, beatUnit, forceEstimate } = user.settings
      if (!bpm && beats === 4 && !tonic && useMeter && beatUnit === 4 && !forceEstimate)
        delete user.meters[song.value.id]
      else
        user.meters[song.value.id] = {
          bpm,
          beats,
          tonic,
          useMeter,
          beatUnit,
          ...(forceEstimate ? { forceEstimate: true } : {}),
        }
    },
  )
  function spec(id: string) {
    const custom = practiceMode.value && user.settings.part === 'tracks'
    const take = (t: TrackMix) => ({
      route: custom && !t.practice ? ('off' as const) : t.route,
      transpose: shiftFor(user, id, t),
    })
    const tracks = { ...user.mixes.default, ...user.mixes[id] }
    const onlyLine = practiceMode.value && user.settings.part === 'line'
    const s = user.settings
    const from = sourceFor(s, practiceMode.value)
    const label = (t: TrackMix) => {
      const tuning = activeTuning(user, id)
      return tuning.numberOffset != null || tuning.transpose != null
        ? shiftFor(user, id, t)
        : t.labelShift
    }
    const plan: Arrangement = {
      followHands: from === 'hands' || undefined,
      projection:
        from === 'numbers'
          ? {
              mode: s.numberMode,
              accompaniment: withAccompaniment(s, practiceMode.value) || undefined,
              bpm:
                s.numberMode === 'adaptive'
                  ? 0
                  : song.value?.id === id
                    ? s.bpm
                    : (user.meters[id]?.bpm ?? 0),
              labels: Object.fromEntries(Object.entries(tracks).map(([track, t]) => [track, label(t)])),
              fallback: label(s.master),
            }
          : undefined,
      line: {
        detail: user.settings.lineDetail,
        edits: user.lineEdits[id],
        pins: user.linePins[id],
        only: onlyLine,
      },
      voiceTracks: user.voiceTracks[id],
      melodyTrack: user.melodies[id],
      melodyOnly: practiceMode.value && user.settings.part === 'melody',
      reduction: user.settings.reduction,
      fallback: take(user.settings.master),
      tracks: Object.fromEntries(
        Object.entries(tracks)
          .map(([id, t]) => [id, t] as const)
          .filter(
            ([, t]) =>
              take(t).route !== take(user.settings.master).route ||
              take(t).transpose !== take(user.settings.master).transpose,
          )
          .map(([id, t]) => [id, take(t)]),
      ),
    }
    return JSON.stringify(plan)
  }
  watch(
    () => song.value && spec(song.value.id),
    (value, _, cleanup) => {
      if (!value || !song.value || !source || value === activeSpec) return
      const current = song.value
      const timer = setTimeout(async () => {
        if (current !== song.value || loading.value || !source) return
        try {
          const { score: updated } = await updater.read(source.slice(0), 'pno', false, JSON.parse(value))
          if (current !== song.value || loading.value || spec(current.id) !== value) return
          const prior: Arrangement = JSON.parse(activeSpec)
          if (prior.projection?.mode !== 'voices') prior.voiceTracks = updated.voiceTracks
          const changesPart = JSON.stringify(prior) !== value
          activeSpec = value
          applyAnnotations(current, updated)
          score.value = updated
          transport.score = updated
          // A normal voice selection leaves the full ensemble untouched.
          // An isolated rehearsal must drop already scheduled background notes.
          if (transport.audition) transport.remix()
          if (changesPart && transport.mode === 'practice') transport.reconfigure(true)
        } catch (error) {
          if ((error as Error).name !== 'AbortError') notify('重新安排谱面与双手失败，请重试')
        }
      }, 85)
      cleanup(() => {
        clearTimeout(timer)
        updater.dispose()
      })
    },
  )
  let request = 0,
    controller: AbortController | undefined
  async function bytes(target: Song, signal?: AbortSignal) {
    if (target.local) return repo.read(target.id)
    const response = await fetch('./library/' + target.id + '.pno', { signal })
    if (!response.ok) throw Error('没有找到这份乐谱，请重新加载曲库')
    return response.arrayBuffer()
  }
  async function choose(
    target: Song,
    autoplay = true,
    list?: Song[],
    at = 0,
    queueFolder?: string,
    prepared?: PreparedImport,
  ) {
    const token = ++request
    controller?.abort()
    controller = new AbortController()
    decoder.dispose()
    transport.pause()
    if (autoplay) void transport.synth.unlock().catch(() => {})
    opened.value = false
    loading.value = true
    try {
      const data = prepared?.data ?? (await bytes(target, controller.signal))
      if (token !== request) return
      let plan = spec(target.id)
      let music =
        prepared?.plan === plan
          ? prepared.music
          : (await decoder.read(data.slice(0), 'pno', false, JSON.parse(plan))).score
      if (token !== request) return
      if (
        user.settings.part === 'tracks' &&
        !music.tracks.some((id) => {
          const t = resolveMix(user, target.id, id)
          return t.practice && t.route !== 'off'
        })
      ) {
        user.settings.part = 'both'
        notify('此曲未选练习轨，已切到双手练习')
      }
      // A panel can change the requested hand or transposition during load.
      while (spec(target.id) !== plan) {
        plan = spec(target.id)
        music = (await decoder.read(data.slice(0), 'pno', false, JSON.parse(plan))).score
        if (token !== request) return
      }
      activeSpec = plan
      source = data
      applyAnnotations(target, music)
      if (transport.mode === 'free') transport.setMode('listen')
      const meter = user.meters[target.id]
      Object.assign(
        user.settings,
        { bpm: 0, beats: 4, tonic: 0, useMeter: true, beatUnit: 4, forceEstimate: false },
        meter,
      )
      // In older releases non-default values on an untimed score could
      // only have been set by hand, even with useMeter still enabled.
      if (meter && !music.timing && !meter.forceEstimate && (meter.beats !== 4 || meter.beatUnit !== 4))
        user.settings.useMeter = false
      score.value = music
      song.value = target
      if (list?.length) queue.value = [...list]
      if (queueFolder !== undefined) user.queueFolder = queueFolder
      if (!queue.value.length) queue.value = library.builtin.value
      transport.setScore(music)
      if (at > 0 && at < music.end - 250) transport.seek(at)
      user.last = target.id
      user.position = transport.now
      if (autoplay) library.visit(target.id)
      loading.value = false
      if (autoplay) await transport.start()
    } catch (e) {
      if (token === request) {
        const text = e instanceof Error ? e.message : '曲谱加载失败'
        if (song.value) notify(text)
        else error.value = text
      }
    } finally {
      if (token === request) loading.value = false
    }
  }
  async function importSong(file: File) {
    if (loading.value) return
    if (file.size > 96 * 1024 * 1024) {
      notify('文件超过 96 MB，请先分段')
      return
    }
    loading.value = true
    transport.pause()
    try {
      const format = file.name.split('.').pop()!.toLowerCase()
      const defaultPlan = spec('')
      const {
        score: s,
        data,
        hints,
      } = await decoder.read(await file.arrayBuffer(), format, true, JSON.parse(defaultPlan))
      const id = await localId(data!)
      const target = library.byId.value.get(id) ?? {
        id,
        local: true,
        category: '我的导入',
        title: file.name.replace(/\.[^.]+$/, '') || '本地乐曲',
        author: '本地导入',
        duration: s.end,
        count: s.time.length,
        tracks: s.tracks.length,
        peak: s.peak,
      }
      // PNO3 and PNO4 intentionally share their song ID. Opening an old
      // copy should not erase the extra physical releases of a newer one.
      let buffer = data!
      let prepared: PreparedImport | undefined = { data: buffer, plan: defaultPlan, music: s }
      if (library.byId.value.has(id)) {
        const stored = await repo.read(id).catch(() => undefined)
        if (stored && (await localId(stored)) === id) {
          buffer = mergeAnnotations(stored, buffer)
          if (buffer !== data) prepared = undefined
        }
      }
      await repo.add(target, buffer)
      if (hints) {
        const edits = { ...user.annotations[id] }
        for (let i = 0; i < hints.length; i++) if (hints[i] && !edits[i]) edits[i] = hints[i]
        user.annotations[id] = edits
      }
      library.imports.value = [target, ...library.imports.value.filter((x) => x.id !== id)]
      library.show('imports')
      await choose(target, false, library.imports.value, 0, '', prepared)
      notify('已保存到「我的导入」')
    } catch (e) {
      notify(e instanceof Error ? e.message : '文件导入失败')
    } finally {
      loading.value = false
    }
  }
  async function removeLocal(target: Song) {
    if (!target.local || !confirm('移除本地曲谱「' + target.title + '」及其收藏关联？')) return
    try {
      await repo.remove(target.id)
      library.imports.value = library.imports.value.filter((s) => s.id !== target.id)
      user.folders.forEach((f) => (f.ids = f.ids.filter((id) => id !== target.id)))
      user.recent = user.recent.filter((id) => id !== target.id)
      if (song.value?.id === target.id)
        await choose(library.builtin.value[0], false, library.builtin.value, 0, '')
    } catch {
      notify('移除失败，请检查浏览器存储')
    }
  }
  async function restore(file: File) {
    transport.pause()
    const imported = await persistence.restore(file)
    if (!imported) return
    const ids = new Set(imported.map((s) => s.id))
    library.imports.value = [...imported, ...library.imports.value.filter((s) => !ids.has(s.id))]
    library.search.value = user.query
    const target = library.byId.value.get(user.last) ?? library.builtin.value[0]
    await choose(
      target,
      false,
      library.playlist(target.local ? library.imports.value : library.builtin.value),
      user.position,
    )
    notify('已恢复备份')
  }
  async function exportSong() {
    if (!song.value) return
    try {
      download(song.value.title + '.pno', await bytes(song.value))
    } catch {
      notify('导出失败')
    }
  }
  onBeforeUnmount(() => {
    request++
    updater.dispose()
    decoder.dispose()
    controller?.abort()
  })
  return { choose, importSong, removeLocal, restore, exportSong, originalBytes: () => source }
}
