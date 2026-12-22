import { clamp, palette, MAX_VOICES, type Part } from '../music/model'
import type { Detail, LineEdit, LinePins } from '../music/melody'

export type HandRoute = 'auto' | 'left' | 'right' | 'off'
export type Reduction = 'balanced' | 'outline' | 'sparse' | 'full'
export type Sheet = 'staff' | 'jianpu' | 'both' | 'off'
export type ArrangementStyle = 'original' | 'piano' | 'chamber' | 'band' | 'orchestra'
export type ColorStyle = 'tracks' | 'hands' | 'aurora' | 'sunset'
export type Tuning = {
  mode?: 'linked' | 'sound' | 'fixed'
  offset?: number
  concert?: number
  automatic?: boolean
  register?: number
  // Absent until edited, so an old mix still plays with its saved offsets.
  transpose?: number
  numberOffset?: number
}
export type Ensemble = Tuning & { arrangement: ArrangementStyle; palette: ColorStyle }
export interface TrackMix {
  // Derived during playback only. It must never rewrite the imported pitches.
  soundShift?: number
  muted: boolean
  followInstrument: boolean
  route: HandRoute
  instrument: number
  volume: number
  sustain: number
  transpose: number
  labelShift: number
  color: string
  white: number
  black: number
  show: boolean
  audio: boolean
  midi: boolean
  practice: boolean
}
export type Scene = 'aurora' | 'dusk' | 'ink' | 'plain'
export type Order = 'list' | 'shuffle' | 'single' | 'once'
export type Labels = 'octave' | 'names' | 'keys' | 'none'
export type Guide = 'wait' | 'rhythm'
export const settingPages = [
  'scene',
  'notation',
  'tune',
  'tracks',
  'practice',
  'devices',
  'data',
] as const
export type SettingPage = (typeof settingPages)[number]
export interface Settings {
  keepTuning: boolean
  commonTuning: Tuning
  lastPanel: SettingPage
  trackEditor?: { song: string; id: number; defaults: boolean }
  panelScroll: Partial<Record<SettingPage, number>>
  expandedGroups: Record<string, boolean>
  speed: number
  volume: number
  latency: number
  inputOffset: number
  order: Order
  keyAudio: boolean
  songAudio: boolean
  scene: Scene
  left: string
  right: string
  effect: 'hybrid' | 'fluid' | 'sparks' | 'none'
  effectHeight: number
  swirl: number
  prism: boolean
  particles: number
  glow: number
  horizon: number
  opacity: number
  originalFormat: 'numbers' | 'staff' | 'both' | 'events'
  sheet: Sheet
  numberFlow: 'fixed' | 'scroll'
  melodyHands: 'auto' | 'score' | 'both'
  voiceHands: 'score' | 'both'
  numberMode: 'piano' | 'highest' | 'separate' | 'melody' | 'lowest' | 'adaptive' | 'voices'
  lineDetail: Detail
  reduction: Reduction
  handsOpacity: number
  waterfall: boolean
  notationScale: number
  bpm: number
  beats: number
  tonic: number
  useMeter: boolean
  beatUnit: number
  forceEstimate: boolean
  rhythmStyle: 'readable' | 'played'
  keyPolicy: import('../music/key-plan').KeyPolicy
  targetSheet: boolean
  labels: Labels
  keyMap: import('../music/keyboard').KeyMap
  showFingers: boolean
  handStyle: 'glass' | 'crystal' | 'minimal'
  showHands: boolean
  keyRange: 'auto' | 'full' | 'manual'
  keySpan: number
  keyStart: number
  follow: boolean
  guide: Guide
  part: Part
  window: number
  octave: number
  sustain: boolean
  quality: 'auto' | 'high' | 'low'
  master: TrackMix
}
export interface Folder {
  id: string
  name: string
  ids: string[]
}
export interface Attempt {
  song: string
  date: number
  score: number
  accuracy: number
  combo: number
  part: Part
  guide: Guide
  from: number
  to: number
  speed: number
  hits: number
  total: number
  mistakes: number
}
export interface Profile {
  version: 2
  settings: Settings
  folders: Folder[]
  recent: string[]
  attempts: Attempt[]
  last: string
  position: number
  query: string
  sidebar: boolean
  queueFolder: string
  keyEdits: Record<string, import('../music/key-plan').KeyEdit[]>
  lineEdits: Record<string, LineEdit[]>
  linePins: Record<string, LinePins>
  voiceTracks: Record<string, number[]>
  melodies: Record<string, number>
  meters: Record<
    string,
    Pick<Settings, 'bpm' | 'beats' | 'tonic' | 'useMeter' | 'beatUnit'> & { forceEstimate?: true }
  >
  mixes: Record<string, Record<number, TrackMix>>
  ensembles: Record<string, Ensemble>
  // Signed digit encodes both the hand (negative = left) and finger.
  annotations: Record<string, Record<number, number>>
}
type Dict = Record<string, unknown>
function obj(v: unknown): Dict {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Dict) : {}
}
function list(v: unknown) {
  return Array.isArray(v) ? v : []
}
function num(v: unknown, fallback: number, min: number, max: number) {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback
}
function bool(v: unknown, fallback = false) {
  return typeof v === 'boolean' ? v : fallback
}
function str(v: unknown, fallback = '', limit = 100) {
  return typeof v === 'string' ? v.trim().slice(0, limit) : fallback
}
function color(v: unknown, def: string) {
  return typeof v === 'string' && /^#[a-f\d]{6}$/i.test(v) ? v : def
}
function one<T extends string>(v: unknown, options: T[]): T {
  return options.includes(v as T) ? (v as T) : options[0]
}
export function validId(id: unknown): id is string {
  return typeof id === 'string' && /^(jp|x|local)-[0-9a-f]{1,64}$/.test(id)
}
function songIds(v: unknown) {
  return [...new Set<string>(list(v).filter(validId))]
}
function recordKey(key: string) {
  return /^\d{1,7}$/.test(key)
}

export function tuning(value: unknown = {}): Tuning {
  const e = obj(value)
  const out: Tuning = {}
  if (e.mode != null) out.mode = one<NonNullable<Tuning['mode']>>(e.mode, ['linked', 'sound', 'fixed'])
  if (typeof e.automatic === 'boolean') out.automatic = e.automatic
  if (typeof e.concert === 'number') out.concert = Math.round(num(e.concert, 0, 0, 11))
  if (typeof e.register === 'number') out.register = Math.round(num(e.register, 0, -1, 1))
  for (const key of ['transpose', 'numberOffset', 'offset'] as const) {
    if (typeof e[key] === 'number' && Number.isFinite(e[key]))
      out[key] = Math.round(num(e[key], 0, -24, 24))
  }
  return out
}
export function ensemble(value: unknown = {}): Ensemble {
  const e = obj(value)
  return {
    arrangement: one(e.arrangement, ['original', 'piano', 'chamber', 'band', 'orchestra']),
    palette: one(e.palette, ['tracks', 'hands', 'aurora', 'sunset']),
    ...tuning(e),
  }
}
export function trackMix(value: unknown = {}): TrackMix {
  const t = obj(value)
  // Older backups had three independent switches. Preserve an explicit
  // hand or practice assignment. An unassigned hidden part is accompaniment.
  const saved = one<HandRoute>(t.route, ['auto', 'left', 'right', 'off'])
  const practice = bool(t.practice ?? t.isPractice)
  const route =
    saved === 'auto' && !practice && (t.sheet === false || t.digits === false) ? 'off' : saved
  return {
    muted: bool(t.muted),
    followInstrument: bool(
      t.followInstrument,
      t.instrumentId == null && (t.instrument == null || t.instrument === 1),
    ),
    route,
    instrument: Math.round(num(t.instrument ?? t.instrumentId, 1, 0, 120)),
    volume: num(t.volume, 1, 0, 2),
    sustain: num(t.sustain ?? t.fermata, 0.32, 0, 5),
    transpose: Math.round(num(t.transpose ?? t.playDelta, 0, -24, 24)),
    labelShift: Math.round(num(t.labelShift ?? t.noteTextDelta, 0, -24, 24)),
    color: color(t.color, ''),
    white: num(t.white ?? t.wAlpha, 1, 0, 1),
    black: num(t.black ?? t.bAlpha, 0.9, 0, 1),
    show: bool(t.show ?? t.isShow, true),
    audio: bool(t.audio ?? t.isPlay, true),
    midi: bool(t.midi ?? t.isMidiPlay, false),
    practice: route !== 'off' && practice,
  }
}
export function settings(value: unknown = {}): Settings {
  const s = obj(value)
  const editor = obj(s.trackEditor)
  const sheet =
    s.notation === true && !s.sheet ? 'jianpu' : one<Sheet>(s.sheet, ['staff', 'jianpu', 'both', 'off'])
  const independent =
    s.syncSource === 'hands' &&
    sheet === 'jianpu' &&
    (s.numberMode === 'adaptive' || s.numberMode === 'voices')
  const legacyHands =
    (s.syncSource === 'hands' && !independent) ||
    (s.syncSource === 'smart' &&
      (sheet === 'staff' || sheet === 'off') &&
      (s.numberMode === 'highest' || s.numberMode === 'separate'))
  const numberMode =
    legacyHands ||
    (!s.numberMode && s.syncSource !== 'numbers' && (sheet === 'staff' || sheet === 'off'))
      ? 'piano'
      : one<Settings['numberMode']>(s.numberMode, [
          'highest',
          'separate',
          'melody',
          'lowest',
          'adaptive',
          'voices',
          'piano',
        ])
  return {
    keepTuning: bool(s.keepTuning),
    commonTuning: tuning(s.commonTuning),
    lastPanel: one(s.lastPanel, [...settingPages]),
    trackEditor:
      validId(editor.song) &&
      typeof editor.id === 'number' &&
      Number.isInteger(editor.id) &&
      editor.id >= -1 &&
      editor.id <= 65535
        ? { song: editor.song, id: editor.id, defaults: bool(editor.defaults) }
        : undefined,
    expandedGroups: Object.fromEntries(
      Object.entries(obj(s.expandedGroups))
        .filter(([k, v]) => /^[a-z-]{1,32}$/.test(k) && typeof v === 'boolean')
        .slice(0, 48),
    ) as Record<string, boolean>,
    panelScroll: Object.fromEntries(
      settingPages.map((k) => [k, Math.round(num(obj(s.panelScroll)[k], 0, 0, 1000000))]),
    ),
    keyAudio: bool(s.keyAudio, true),
    songAudio: bool(s.songAudio, true),
    speed: num(s.speed, 1, 0.25, 2),
    volume: num(s.volume, 0.65, 0, 1),
    latency: num(s.latency, 0, -250, 500),
    inputOffset: num(s.inputOffset, 0, -250, 250),
    order: one(s.order, ['list', 'shuffle', 'single', 'once']),
    scene: one(s.scene, ['aurora', 'dusk', 'ink', 'plain']),
    left: color(s.left, palette.left),
    right: color(s.right, palette.right),
    effect: one(s.effect, ['hybrid', 'fluid', 'sparks', 'none']),
    effectHeight: num(s.effectHeight, 0.335, 0.12, 0.48),
    swirl: num(s.swirl, 0.69, 0, 1),
    prism: bool(s.prism, true),
    particles: num(s.particles, 0.68, 0, 1),
    glow: num(s.glow, 0.72, 0, 1),
    horizon: num(s.horizon, 5, 1.5, 10),
    opacity: num(s.opacity, 0.94, 0.2, 1),
    keyMap: one(s.keyMap, ['classic', 'split']),
    labels: one(s.labels, ['octave', 'names', 'keys', 'none']),
    originalFormat: one(s.originalFormat, ['both', 'numbers', 'staff', 'events']),
    sheet,
    numberFlow: one(s.numberFlow, ['fixed', 'scroll']),
    melodyHands:
      independent && numberMode === 'adaptive' ? 'both' : one(s.melodyHands, ['auto', 'score', 'both']),
    voiceHands: independent && numberMode === 'voices' ? 'both' : one(s.voiceHands, ['score', 'both']),
    numberMode,
    lineDetail: one(s.lineDetail, ['balanced', 'core', 'rich']),
    reduction: one(s.reduction, ['balanced', 'outline', 'sparse', 'full']),
    handsOpacity: num(s.handsOpacity, 0.94, 0.25, 1),
    waterfall: bool(s.waterfall, true),
    notationScale: num(s.notationScale, 1, 0.75, 1.4),
    bpm: typeof s.bpm === 'number' && s.bpm >= 30 ? Math.round(num(s.bpm, 0, 30, 250)) : 0,
    beats: Math.round(num(s.beats, 4, 1, 12)),
    useMeter: bool(s.useMeter, true),
    forceEstimate: bool(s.forceEstimate),
    rhythmStyle: one(s.rhythmStyle, ['readable', 'played']),
    keyPolicy: one(s.keyPolicy, ['single', 'stable', 'clear']),
    beatUnit: typeof s.beatUnit === 'number' && [2, 4, 8, 16].includes(s.beatUnit) ? s.beatUnit : 4,
    targetSheet: bool(s.targetSheet, true),
    tonic: Math.round(num(s.tonic, 0, 0, 11)),
    showFingers: bool(s.showFingers, true),
    handStyle: one(s.handStyle, ['glass', 'crystal', 'minimal']),
    showHands: bool(s.showHands, true),
    keyRange:
      s.compact === true
        ? 'manual'
        : s.keyRange == null && s.follow === false
          ? 'full'
          : one(s.keyRange, ['auto', 'full', 'manual']),
    keySpan: Math.round(num(s.keySpan, 3, 2, 6)),
    keyStart: Math.round(
      num(s.keyStart, Math.max(21, Math.min(72, Math.round(num(s.octave, 4, 0, 7)) * 12)), 21, 84),
    ),
    follow: bool(s.follow, true),
    guide: one(s.guide, ['wait', 'rhythm']),
    part: one(s.part, ['both', 'right', 'left', 'melody', 'line', 'numbers', 'tracks']),
    window: num(s.window, 180, 90, 320),
    octave: Math.round(num(s.octave, 4, 0, 7)),
    sustain: bool(s.sustain),
    quality: one(s.quality, ['auto', 'high', 'low']),
    master: trackMix(s.master),
  }
}
export function profile(value: unknown = {}): Profile {
  const p = obj(value)
  const result: Profile = {
    version: 2,
    settings: settings(p.settings),
    folders: [],
    recent: songIds(p.recent).slice(0, 100),
    attempts: [],
    queueFolder: str(p.queueFolder),
    last: validId(p.last) ? p.last : 'x-a1',
    position: num(p.position, 0, 0, 86400000),
    query: str(p.query),
    sidebar: bool(p.sidebar, true),
    mixes: {},
    ensembles: {},
    annotations: {},
    meters: {},
    melodies: {},
    lineEdits: {},
    keyEdits: {},
    linePins: {},
    voiceTracks: {},
  }
  const seen = new Set<string>()
  for (const f of list(p.folders)) {
    if (
      !f ||
      typeof f.id !== 'string' ||
      !/^(likes|f-[a-zA-Z0-9-]+)$/.test(f.id) ||
      !str(f.name) ||
      seen.has(f.id)
    )
      continue
    result.folders.push({ id: f.id, name: str(f.name, '', 40), ids: songIds(f.ids) })
    seen.add(f.id)
  }
  if (!seen.has(result.queueFolder)) result.queueFolder = ''
  if (!seen.has('likes')) result.folders.unshift({ id: 'likes', name: '我喜欢的', ids: [] })
  for (const x of list(p.attempts).slice(0, 200)) {
    if (!x || !validId(x.song)) continue
    const s = settings(x)
    result.attempts.push({
      song: x.song,
      date: num(x.date, 0, 0, 8640000000000000),
      score: num(x.score, 0, 0, 100),
      accuracy: num(x.accuracy, 0, 0, 100),
      combo: num(x.combo, 0, 0, 1500000),
      part: s.part,
      guide: s.guide,
      from: num(x.from, 0, 0, 86400000),
      to: num(x.to, 0, 0, 86400000),
      speed: s.speed,
      hits: num(x.hits, 0, 0, 1500000),
      total: num(x.total, 0, 0, 1500000),
      mistakes: num(x.mistakes, 0, 0, 1e8),
    })
  }
  for (const [id, values] of Object.entries(obj(p.linePins))) {
    if (!validId(id)) continue
    const pins: LinePins = {}
    for (const [i, v] of Object.entries(obj(values)))
      if (recordKey(i) && +i < 1_500_000 && (v === 1 || v === -1)) pins[+i] = v
    if (Object.keys(pins).length) result.linePins[id] = pins
  }
  for (const [id, rows] of Object.entries(obj(p.lineEdits))) {
    if (!validId(id)) continue
    const edits: LineEdit[] = []
    for (const r of list(rows).slice(0, 2048)) {
      if (
        !r ||
        !Number.isFinite(r.from) ||
        !Number.isFinite(r.to) ||
        r.from < 0 ||
        r.to <= r.from ||
        r.to > 91_000_000 ||
        r.from < (edits.at(-1)?.to ?? 0) ||
        !Number.isInteger(r.track) ||
        r.track < -1 ||
        r.track > 65535
      )
        continue
      edits.push({ from: r.from, to: r.to, track: r.track })
    }
    if (edits.length) result.lineEdits[id] = edits
  }
  for (const [id, ids] of Object.entries(obj(p.voiceTracks))) {
    if (!validId(id)) continue
    const voices = [
      ...new Set<number>(list(ids).filter((i) => Number.isInteger(i) && i >= 0 && i <= 65535)),
    ].slice(0, MAX_VOICES)
    if (voices.length) result.voiceTracks[id] = voices
  }
  for (const [id, track] of Object.entries(obj(p.melodies))) {
    if (
      validId(id) &&
      typeof track === 'number' &&
      Number.isInteger(track) &&
      track >= 0 &&
      track <= 65535
    )
      result.melodies[id] = track
  }
  for (const [id, edits] of Object.entries(obj(p.keyEdits))) {
    if (!validId(id)) continue
    const valid: import('../music/key-plan').KeyEdit[] = []
    for (const e of list(edits).slice(0, 2048)) {
      if (
        e &&
        Number.isFinite(e.from) &&
        Number.isFinite(e.to) &&
        e.from >= 0 &&
        e.to > e.from &&
        e.to <= 95_000_000 &&
        e.from >= (valid.at(-1)?.to ?? 0) &&
        Number.isInteger(e.root) &&
        e.root >= 0 &&
        e.root < 12
      )
        valid.push({ from: e.from, to: e.to, root: e.root })
    }
    if (valid.length) result.keyEdits[id] = valid
  }
  for (const [id, meter] of Object.entries(obj(p.meters))) {
    if (!validId(id)) continue
    const { bpm, beats, tonic, useMeter, beatUnit } = settings(meter)
    result.meters[id] = {
      bpm,
      beats,
      tonic,
      useMeter,
      beatUnit,
      ...(obj(meter).forceEstimate === true && useMeter ? { forceEstimate: true } : {}),
    }
  }
  if (!p.meters) {
    const { bpm, beats, tonic, useMeter, beatUnit } = result.settings
    if (bpm || beats !== 4 || tonic)
      result.meters[result.last] = { bpm, beats, tonic, useMeter, beatUnit }
  }
  for (const [song, value] of Object.entries(obj(p.ensembles)))
    if (validId(song)) result.ensembles[song] = ensemble(value)
  for (const [song, mix] of Object.entries(obj(p.mixes))) {
    if (!validId(song) && song !== 'default') continue
    const tracks: Record<number, TrackMix> = {}
    for (const [id, t] of Object.entries(obj(mix))) if (recordKey(id)) tracks[Number(id)] = trackMix(t)
    result.mixes[song] = tracks
  }
  for (const [song, edits] of Object.entries(obj(p.annotations))) {
    if (!validId(song)) continue
    const digits: Record<number, number> = {}
    for (const [i, v] of Object.entries(obj(edits)))
      if (recordKey(i) && typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 5 && v !== 0)
        digits[Number(i)] = v
    result.annotations[song] = digits
  }
  return result
}
export function migrate(legacy: string | null): Profile {
  if (!legacy) return profile()
  const old = obj(JSON.parse(legacy))
  const s = obj(old.settingInfo),
    tracks = list(s.tracks)
  const mixes: Record<number, TrackMix> = {}
  const hasText = tracks.some((t) => t?.isShowText)
  tracks.forEach((t, i) => {
    if (i) mixes[i] = trackMix({ ...t, sheet: hasText ? t?.isShowText : undefined })
  })
  return profile({
    settings: {
      speed: s.speed,
      latency: num(s.delay, 0, -25, 50) * 10,
      master: tracks[0],
      keyAudio: tracks[0]?.isPlay,
      sheet: tracks.some((t) => t?.isShowText)
        ? 'jianpu'
        : tracks.some((t) => t?.isShowText === false)
          ? 'off'
          : 'staff',
      order: old.random ? 'shuffle' : 'once',
      part: tracks.some((t) => t?.isPractice) ? 'tracks' : 'both',
    },
    sidebar: old.menuExpand,
    query: old.searchInfo,
    mixes: { default: mixes },
  })
}
// A copy of the legacy localStorage value may come from another origin.
// Only fields the old application owned are replaced.
export function importLegacy(current: Profile, value: unknown): Profile {
  const old = obj(value)
  const tracks = list(obj(old.settingInfo).tracks)
  if (
    old.format ||
    !tracks.length ||
    tracks.length > 65536 ||
    tracks.some((t) => !Object.keys(obj(t)).length)
  )
    throw Error('请选用旧版 appStore 的完整 JSON')
  const migrated = migrate(JSON.stringify(old))
  const { master, order, part, latency, speed, keyAudio, sheet } = migrated.settings
  return profile({
    ...current,
    sidebar: migrated.sidebar,
    query: migrated.query,
    settings: { ...current.settings, master, order, part, latency, speed, keyAudio, sheet },
    mixes: { ...current.mixes, default: migrated.mixes.default },
  })
}
export function resolveMix(p: Profile, song: string, track: number) {
  return p.mixes[song]?.[track] ?? p.mixes.default?.[track] ?? p.settings.master
}
