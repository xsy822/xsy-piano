import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importLegacy, migrate, profile, resolveMix, settings, trackMix } from '../app/src/data/profile'
import { nextSong } from '../app/src/data/library'
import { localId, validateBackup } from '../app/src/data/storage'
import { encodeLegacy } from '../app/src/music/codec'

test('legacy appStore conversion includes track overrides, delay and search', () => {
  const p = migrate(
    JSON.stringify({
      random: true,
      menuExpand: false,
      searchInfo: '卡农',
      settingInfo: {
        speed: 0.75,
        delay: 8,
        tracks: [
          { instrumentId: 3, isShowText: true },
          { instrumentId: 5, isPractice: true, volume: 0.6, color: '#123ABC' },
        ],
      },
    }),
  )
  assert.equal(p.settings.order, 'shuffle')
  assert.equal(p.settings.master.instrument, 3)
  assert.equal(p.settings.latency, 80)
  assert.equal(p.settings.speed, 0.75)
  assert.equal(p.query, '卡农')
  assert.equal(p.sidebar, false)
  assert.equal(resolveMix(p, 'jp-1', 1).instrument, 5)
  assert.equal(resolveMix(p, 'jp-1', 3).route, 'auto')
})
test('migrating a legacy file keeps new per-song data and honors hidden digits, 5s tails and play once', () => {
  const current = profile({
    last: 'jp-9',
    annotations: { 'jp-9': { 2: -4 } },
    mixes: { 'jp-9': { 1: { instrument: 27 } } },
    settings: { particles: 0.15 },
  })
  const migrated = importLegacy(current, {
    random: false,
    settingInfo: {
      speed: 0.8,
      tracks: [
        {
          instrumentId: 6,
          fermata: 5,
          isShowText: false,
          isPlay: false,
          playDelta: 2,
          noteTextDelta: -2,
        },
        { instrumentId: 12, fermata: 4.9, isShowText: false, isPractice: true },
      ],
    },
  })
  assert.equal(migrated.settings.sheet, 'off')
  assert.equal(migrated.settings.keyAudio, false)
  assert.equal(migrated.settings.order, 'once')
  assert.equal(migrated.settings.master.sustain, 5)
  assert.equal(migrated.settings.master.transpose, 2)
  assert.equal(migrated.settings.master.labelShift, -2)
  assert.equal(migrated.settings.particles, 0.15)
  assert.equal(migrated.settings.part, 'tracks')
  assert.deepEqual(migrated.annotations, current.annotations)
  assert.equal(resolveMix(migrated, 'jp-9', 1).instrument, 27)
  assert.equal(resolveMix(migrated, 'jp-5', 1).instrument, 12)
  assert.throws(() => importLegacy(current, { settingInfo: { tracks: [null] } }))
})
test('legacy track selection becomes a single route and editor state only accepts local score IDs', () => {
  for (const flags of [{ sheet: false }, { digits: false }, { sheet: false, digits: false }]) {
    assert.equal(trackMix(flags).route, 'off')
    assert.equal(trackMix({ ...flags, route: 'right' }).route, 'right')
    assert.equal(trackMix({ ...flags, practice: true }).route, 'auto')
  }
  assert.equal(trackMix({ route: 'off', practice: true }).practice, false)
  assert.equal(
    settings({ syncSource: 'smart', sheet: 'staff', numberMode: 'highest' }).numberMode,
    'piano',
  )
  assert.equal(
    settings({ syncSource: 'numbers', sheet: 'staff', numberMode: 'lowest' }).numberMode,
    'lowest',
  )
  const editor = { song: 'jp-346', id: 0, defaults: false }
  assert.deepEqual(profile({ settings: { trackEditor: editor } }).settings.trackEditor, editor)
  for (const bad of [{ song: '../other' }, { id: 1.5 }, { id: 65536 }, { id: -2 }]) {
    assert.equal(settings({ trackEditor: { ...editor, ...bad } }).trackEditor, undefined)
  }
})

test('invalid settings and duplicate folders do not poison profile', () => {
  const p = profile({
    last: '../private',
    settings: { speed: -2, scene: 'missing', left: 'url(invalid)' },
    folders: [
      { id: 'f-a', name: 'A', ids: ['bad', 'jp-1', 'jp-1'] },
      { id: 'f-a', name: 'B', ids: [] },
      null,
    ],
  })
  assert.equal(p.settings.scene, 'aurora')
  assert.equal(p.settings.left, settings().left)
  assert.equal(p.settings.speed, 0.25)
  assert.equal(p.last, 'x-a1')
  assert.equal(p.folders.length, 2)
  assert.deepEqual(p.folders[1].ids, ['jp-1'])
})
test('restore validates local score checksum and rebuilds metadata', async () => {
  const bytes = encodeLegacy([{ note: 60, duration: 800000, start_time: 500000 }])
  const id = await localId(bytes)
  const data = Buffer.from(bytes).toString('base64')
  const backup = {
    format: 'xsy-piano',
    version: 2,
    profile: profile(),
    files: [{ song: { id, title: '自编' }, data }],
  }
  const restored = await validateBackup(backup)
  assert.equal(restored.files.get(id)?.song.duration, 1300)
  backup.files[0].song.id = 'local-23'
  await assert.rejects(validateBackup(backup))
  await assert.rejects(validateBackup({ version: 1 }))
})
test('queue navigation stays within the selected collection, shuffle skips current', () => {
  const q = ['jp-5', 'jp-22', 'x-ab'].map((id) => ({
    id,
    title: '同名',
    author: '',
    count: 1,
    duration: 1,
    tracks: 1,
    peak: 1,
    category: '原创',
  }))
  assert.equal(nextSong(q, 'jp-5', -1)?.id, 'x-ab')
  assert.equal(nextSong(q, 'x-ab', 1)?.id, 'jp-5')
  assert.equal(nextSong(q, 'jp-22', 1, true, () => 0.8)?.id, 'x-ab')
  assert.equal(nextSong([], '', 1), undefined)
})
