import { useAnnotations } from './music/annotations'
import {
  computed,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  triggerRef,
  watch,
  type InjectionKey,
} from 'vue'
import { useProfile } from './data/useProfile'
import { useLibrary, nextSong } from './data/library'
import {
  resolveMix,
  type Attempt,
  type TrackMix,
  type Ensemble,
  type SettingPage,
  type Tuning,
  tuning,
} from './data/profile'
import { activeTuning, tuningFor } from './music/tuning'
import { mixForSong, tuned, ensembleFor } from './music/ensemble'
import { useSongs } from './data/songs'
import { useShortcuts } from './shortcuts'
import { clamp, type Mode, type Score, type Song, type SampleBank } from './music/model'
import { printedTargets, type Practice } from './music/practice'
import { transcribe } from './music/notation'
import { Transport } from './audio/transport'
import type { Stage } from './visual/stage'

export type Panel = SettingPage | 'folders' | 'result' | 'help' | 'source' | 'about'
const context: InjectionKey<ReturnType<typeof createStudio>> = Symbol('piano')
export function provideStudio() {
  const studio = createStudio()
  provide(context, studio)
  return studio
}
export function useStudio() {
  return inject(context)!
}

function createStudio() {
  const toast = ref(''),
    error = ref(''),
    loading = ref(false)
  let toastTimer: ReturnType<typeof setTimeout>
  function notify(message: string) {
    toast.value = message
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (toast.value = ''), message.length > 25 ? 3600 : 2000)
  }
  const persistence = useProfile(notify)
  const { user } = persistence
  const library = useLibrary(user, notify)
  const settings = computed(() => user.settings)
  const panel = ref<Panel>()
  function openSettings(id: SettingPage) {
    // Direct tool buttons always start at their overview. The settings
    // button, in contrast, returns to the last control the user adjusted.
    settings.value.panelScroll[id] = 0
    panel.value = id
  }
  const sourceOrigin = ref<SettingPage>()
  const editMelody = ref(false)
  function openOriginal(edit = false) {
    if (!score.value || !song.value || loading.value) return notify('请等曲谱加载完成')
    sourceOrigin.value = panel.value === 'notation' ? 'notation' : undefined
    editMelody.value = edit
    if (edit && transport.playing) transport.pause()
    panel.value = 'source'
  }
  // An already acknowledged panel message should not appear again over
  // the first staff or line of numbers when returning to the instrument.
  watch(
    panel,
    (next, last) => {
      if (!next || !last) {
        clearTimeout(toastTimer)
        toast.value = ''
      }
    },
    { flush: 'sync' },
  )
  const mobile = ref(window.innerWidth < 850)
  const opened = ref(false)
  const sidebar = computed(() => (mobile.value ? opened.value : user.sidebar))
  const focus = ref(false)
  const fullscreen = ref(false)
  const song = shallowRef<Song>(),
    folderSong = shallowRef<Song>(),
    banks = shallowRef<SampleBank[]>([])
  const score = shallowRef<Score>()
  // A quick selection can cancel the initial decoder. Readiness belongs
  // to the winning score, not the promise for the first request.
  const ready = computed(() => !!score.value)
  const view = shallowRef({
    position: 0,
    playing: false,
    buffering: false,
    mode: 'listen' as Mode,
    a: undefined as number | undefined,
    b: undefined as number | undefined,
    wall: 0,
  })
  const practice = shallowRef<Practice>()
  const result = shallowRef<Practice>()
  const stage = shallowRef<Stage>()
  const keyBounds = shallowRef({ low: 21, high: 108 })
  const queue = shallowRef<Song[]>([])
  const solo = shallowRef<ReadonlySet<number>>(new Set())
  function isolate(ids: number[]) {
    solo.value = new Set(ids)
  }
  watch(song, () => isolate([]), { flush: 'sync' })
  const group = computed(() => ensembleFor(user, song.value?.id ?? '', score.value))
  function setGroup(change: Partial<Ensemble>) {
    if (song.value) user.ensembles[song.value.id] = { ...group.value, ...change }
  }
  const pitch = computed(() => activeTuning(user, song.value?.id ?? ''))
  const keyInfo = computed(() => tuningFor(user, song.value?.id ?? '', score.value))
  function setPitch(changes: Partial<Tuning>) {
    const next = tuning({ ...pitch.value, ...changes })
    if (user.settings.keepTuning) user.settings.commonTuning = next
    else setGroup(next)
  }
  function keepPitch(keep: boolean) {
    if (keep === user.settings.keepTuning) return
    if (keep) user.settings.commonTuning = tuning(pitch.value)
    user.settings.keepTuning = keep
  }
  function base(id: number) {
    return resolveMix(user, song.value?.id ?? '', id)
  }
  const tracks = computed(() =>
    score.value && song.value
      ? mixForSong(user, song.value.id, score.value, solo.value)
      : new Map<number, TrackMix>(),
  )
  // The score engraver should not recompute a million notes when a fader,
  // color or listening filter moves.
  const notationTracks = computed<Map<number, TrackMix>>((previous) => {
    const next = tracks.value
    if (
      previous?.size === next.size &&
      [...next].every(([id, t]) => {
        const p = previous.get(id)
        return (
          p &&
          t.transpose === p.transpose &&
          t.labelShift === p.labelShift &&
          t.practice === p.practice &&
          t.route === p.route
        )
      })
    )
      return previous
    return next
  })
  function notationMix(id: number) {
    return notationTracks.value.get(id) ?? user.settings.master
  }
  // Keep a single score layout for the stage and conductor menu. A seek
  // can narrow the scored range but must not change the key of the song.
  const training = computed(() => view.value.mode === 'practice')
  const activePractice = computed(() => practice.value)
  const keyEdits = computed(() => user.keyEdits[song.value?.id ?? ''] ?? [])
  const completeSheet = computed(() => {
    const s = score.value,
      c = settings.value
    if (!s) return
    return transcribe(
      s,
      c,
      notationMix,
      printedTargets(s, c, notationMix, training.value),
      keyEdits.value,
    )
  })
  const sheet = computed(() => {
    const s = score.value,
      c = settings.value,
      p = activePractice.value
    if (!s || !p || !training.value || !c.targetSheet || (!p.drill.from && p.drill.to === s.end))
      return completeSheet.value
    return transcribe(
      s,
      c,
      notationMix,
      { has: (i) => p.selected.has(i), to: p.drill.to },
      completeSheet.value?.keyPlan ?? keyEdits.value,
    )
  })
  function mix(id: number) {
    return tracks.value.get(id) ?? user.settings.master
  }
  const transport = new Transport(() => user.settings, mix, {
    changed: () => {
      refresh()
      stage.value?.invalidate()
    },
    ended: finished,
    warn: notify,
    strike: (key, side, velocity) => stage.value?.strike(key, side, velocity),
  })
  // This is a temporary audition, not a persistent mute on every song.
  const audition = ref(false)
  // A multi-source watcher containing the shallow song ref fires on
  // every view refresh. Observe the two identities independently.
  watch(song, () => (audition.value = false), { flush: 'sync' })
  watch(
    () => view.value.mode,
    () => (audition.value = false),
    { flush: 'sync' },
  )
  watch(
    audition,
    (on) => {
      transport.audition = on
      if (!loading.value) transport.remix()
      stage.value?.resetRoll()
      stage.value?.invalidate()
    },
    { flush: 'sync' },
  )
  const { markFinger, canMark, applyAnnotations, exportFingers } = useAnnotations(
    user,
    song,
    score,
    () => stage.value?.resetPlans(),
    (id, track) => tuned(user, id, track),
    notify,
    () => originalBytes(),
  )
  function refresh() {
    view.value = {
      position: transport.now,
      playing: transport.playing,
      buffering: transport.buffering,
      mode: transport.mode,
      a: transport.loopA,
      b: transport.loopB,
      wall: performance.now(),
    }
    if (practice.value !== transport.practice) practice.value = transport.practice
    else if (practice.value) triggerRef(practice)
  }
  function toggleSidebar() {
    if (mobile.value) opened.value = !opened.value
    else user.sidebar = !user.sidebar
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      focus.value = !focus.value
      notify('浏览器未开放全屏，已切换专注布局')
    }
  }
  function collection(target: Song) {
    folderSong.value = target
    panel.value = 'folders'
  }
  function setTrackColor(id: number, color: string) {
    if (color && group.value.palette !== 'tracks') setGroup({ palette: 'tracks' })
    editTrack(id, { color })
  }
  function trackSwatch(id: number) {
    const t = mix(id)
    if (t.color) return t.color
    const left =
      t.route === 'left' ||
      (t.route !== 'right' && (score.value?.info.find((r) => r.id === id)?.mean ?? 60) < 60)
    return left ? settings.value.left : settings.value.right
  }
  function editTrack(id: number, change: Partial<TrackMix>) {
    if (!song.value) return
    user.mixes[song.value.id] ??= {}
    const scope = user.mixes[song.value.id]
    const prior = scope[id] ?? user.mixes.default?.[id]
    const original = base(id)
    const defaults: Partial<TrackMix> = prior ? {} : { followInstrument: true, color: '' }
    const next = { ...original, ...defaults, ...change }
    if (next.route === 'off') {
      if (change.practice && change.route !== 'off') next.route = 'auto'
      else next.practice = false
    }
    scope[id] = next
    if (
      (original.practice || change.route === 'off') &&
      !next.practice &&
      user.settings.part === 'tracks' &&
      !score.value?.tracks.some((t) => base(t).practice && base(t).route !== 'off')
    )
      user.settings.part = 'both'
  }
  const practiceMode = computed(() => view.value.mode === 'practice')
  function snapshot() {
    if (song.value && transport.mode === 'listen' && !loading.value)
      user.position = Math.max(0, Math.round(transport.now))
  }
  function mode(value: Mode, guide?: 'wait' | 'rhythm') {
    if (guide && guide !== user.settings.guide) {
      if (transport.mode === 'practice') transport.restart()
      user.settings.guide = guide
    }
    if (value === transport.mode) return
    if (
      value === 'practice' &&
      score.value?.peak &&
      score.value.peak > 180 &&
      user.settings.part === 'both'
    )
      notify('高密度曲谱可试试「旋律＋低音」或「自动跟旋律」')
    snapshot()
    transport.setMode(value)
    if (value === 'listen') transport.seek(user.position)
    panel.value = undefined
    opened.value = false
  }
  function setLoop() {
    const player = transport
    const at = clamp(player.now, 0, player.end)
    if (player.loop) {
      player.loopA = player.loopB = undefined
      notify('已关闭区间循环')
    } else if (player.loopA === undefined) {
      if (player.end - at < 500) {
        notify('请把起点向前移动')
        return
      }
      player.loopA = at
      notify('已设置起点 A，移到终点后再点一次')
    } else {
      if (at <= player.loopA + 400) {
        notify('终点 B 至少要在起点后 0.4 秒')
        return
      }
      player.loopB = at
      player.seek(player.loopA)
      notify('已开启 A–B 区间')
    }
    refresh()
  }
  function clearLoop() {
    transport.loopA = transport.loopB = undefined
    transport.reconfigure()
    refresh()
  }
  function replay(hard = false) {
    if (hard) {
      const excerpt = result.value?.hardest()
      if (excerpt) {
        transport.loopA = excerpt.from
        transport.loopB = excerpt.to
      }
    }
    panel.value = undefined
    transport.restart()
    if (!hard && result.value) transport.seek(result.value.drill.from)
    void transport.start()
  }
  function finished(session?: Practice) {
    if (session) {
      result.value = session
      const attempt: Attempt = {
        song: song.value!.id,
        date: Date.now(),
        score: session.points,
        accuracy: session.accuracy,
        combo: session.best,
        part: session.drill.part,
        guide: session.drill.guide,
        from: session.drill.from,
        to: session.drill.to,
        speed: session.drill.speed,
        hits: session.hits,
        total: session.notes.length,
        mistakes: session.counts.wrong + session.counts.miss,
      }
      user.attempts.unshift(attempt)
      user.attempts.length = Math.min(200, user.attempts.length)
      panel.value = 'result'
    } else {
      user.position = 0
      const order = user.settings.order
      if (order === 'single') void transport.start()
      else if (order !== 'once') next(1, true)
    }
    refresh()
  }
  const { choose, importSong, removeLocal, restore, exportSong, originalBytes } = useSongs({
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
  })
  function select(target: Song) {
    void choose(target, true, library.songs.value, 0, library.queueOrigin())
  }
  function next(direction = 1, auto = false, shuffle = user.settings.order === 'shuffle') {
    const list = library.playlist(queue.value)
    if (!list.length) {
      if (!auto) notify('当前播放列表已空，请重新选曲')
      return
    }
    const target = nextSong(list, song.value?.id ?? '', direction, shuffle)
    if (target && (!auto || target.id !== song.value?.id || shuffle || user.settings.order === 'list'))
      void choose(target, true, list)
  }
  function playList(shuffle = false) {
    const list = library.songs.value
    if (!list.length) return
    user.settings.order = shuffle ? 'shuffle' : 'list'
    void choose(
      shuffle ? list[Math.floor(Math.random() * list.length)] : list[0],
      true,
      list,
      0,
      library.queueOrigin(),
    )
  }
  async function play() {
    if (loading.value) return
    if (song.value && !transport.playing && !transport.buffering) library.visit(song.value.id)
    await transport.toggle()
  }
  useShortcuts({ panel, opened, focus, ready, user, transport, stage, play, notify })
  function resize() {
    mobile.value = window.innerWidth < 850
    if (!mobile.value) opened.value = false
  }
  function full() {
    fullscreen.value = !!document.fullscreenElement
  }
  function flush() {
    snapshot()
    void persistence.persist(true)
  }
  function hidden() {
    if (document.hidden) {
      if (transport.mode === 'practice') transport.pause()
      flush()
    }
  }
  // Construct the browser audio graph while idle. Audio is only resumed on
  // an actual play gesture. No keep-alive tone or microphone access.
  let idleAudio: number | undefined
  function primeDevice() {
    if (document.hidden || !ready.value || !window.AudioContext) return
    try {
      transport.synth.prepare()
    } catch {
      /* gesture-only browser, retry on play */
    }
  }
  let ticker: ReturnType<typeof setInterval>, checkpoint: ReturnType<typeof setInterval>
  watch(
    ready,
    (ok) => {
      if (!ok) return
      transport.warmKeyboard()
      if ('requestIdleCallback' in window)
        idleAudio = window.requestIdleCallback(primeDevice, { timeout: 1000 })
    },
    { once: true },
  )
  async function init() {
    error.value = ''
    try {
      const [imports, , res] = await Promise.all([
        persistence.open(),
        library.load(),
        fetch('./sounds/banks.json'),
      ])
      library.imports.value = imports
      library.search.value = user.query
      banks.value = await res.json()
      for (const b of banks.value) transport.synth.banks[b.id] = b
      transport.synth.setVolume(user.settings.volume)
      const target = library.byId.value.get(user.last) ?? library.builtin.value[0]
      await choose(
        target,
        false,
        library.playlist(target.local ? imports : library.builtin.value),
        user.position,
      )
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载失败，请刷新重试'
    }
  }
  watch(
    () => (view.value.playing ? undefined : view.value.position),
    () => {
      if (ready.value) snapshot()
    },
  )
  watch(
    () => user.settings.volume,
    (v) => transport.synth.setVolume(v),
  )
  watch(
    () => user.settings.songAudio,
    (on) => {
      if (!on) transport.synth.stop()
    },
  )
  watch(
    () => user.settings.keyAudio,
    (on) => {
      if (!on) transport.synth.stopLive()
    },
  )
  watch(
    () => user.settings.sustain,
    (v) => {
      if (!v) transport.flushSustain()
    },
  )
  watch(
    () => [
      user.settings.speed,
      user.settings.latency,
      user.settings.part,
      user.settings.guide,
      user.settings.window,
      user.settings.inputOffset,
    ],
    () => {
      if (ready.value) transport.reconfigure(true)
    },
  )
  watch(tracks, (next, prev) => {
    if (!score.value || score.value !== transport.score) return
    let hand = false,
      roll = false,
      patch = false
    for (const [id, m] of next) {
      const p = prev?.get(id)
      if (!p || m.transpose !== p.transpose || m.route !== p.route) hand = true
      if (!p || m.show !== p.show || m.practice !== p.practice) roll = true
      if (
        !p ||
        m.audio !== p.audio ||
        m.midi !== p.midi ||
        m.instrument !== p.instrument ||
        m.followInstrument !== p.followInstrument ||
        m.soundShift !== p.soundShift ||
        m.transpose !== p.transpose
      )
        patch = true
      if (m.volume !== p?.volume) transport.synth.level(id, m.volume)
    }
    if (hand) stage.value?.resetPlans()
    else if (roll) stage.value?.resetRoll()
    else stage.value?.invalidate()
    if (patch && !loading.value) transport.remix()
  })
  watch(
    () => [user.settings.master.instrument, user.settings.keyAudio],
    () => transport.warmKeyboard(),
  )
  onMounted(() => {
    window.addEventListener('resize', resize)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hidden)
    document.addEventListener('fullscreenchange', full)
    ticker = setInterval(() => {
      if (transport.playing) refresh()
    }, 60)
    checkpoint = setInterval(() => {
      if (transport.playing) snapshot()
    }, 5000)
    void init()
  })
  onBeforeUnmount(() => {
    window.removeEventListener('resize', resize)
    window.removeEventListener('pagehide', flush)
    document.removeEventListener('visibilitychange', hidden)
    document.removeEventListener('fullscreenchange', full)
    clearInterval(ticker)
    clearInterval(checkpoint)
    clearTimeout(toastTimer)
    if (idleAudio !== undefined) window.cancelIdleCallback(idleAudio)
    transport.dispose()
  })
  return {
    persistence,
    user,
    settings,
    library,
    view,
    score,
    song,
    practice,
    result,
    queue,
    stage,
    transport,
    tracks,
    notationMix,
    keyBounds,
    completeSheet,
    sheet,
    keyEdits,
    audition,
    group,
    setGroup,
    pitch,
    keyInfo,
    setPitch,
    keepPitch,
    solo,
    isolate,
    base,
    banks,
    mix,
    panel,
    folderSong,
    mobile,
    sidebar,
    opened,
    focus,
    fullscreen,
    toast,
    loading,
    ready,
    error,
    notify,
    init,
    toggleSidebar,
    toggleFullscreen,
    mode,
    setLoop,
    clearLoop,
    replay,
    play,
    select,
    next,
    playList,
    collection,
    editTrack,
    setTrackColor,
    trackSwatch,
    openSettings,
    markFinger,
    canMark,
    importSong,
    removeLocal,
    restore,
    exportSong,
    originalBytes,
    openOriginal,
    sourceOrigin,
    editMelody,
    exportFingers,
  }
}
