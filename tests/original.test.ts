import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { encodeLegacy, identityPayload, readBinary, type LegacyNote } from '../app/src/music/codec'
import { localId, validateBackup } from '../app/src/data/storage'
import { prepare } from '../app/src/music/score'
import { Original } from '../app/src/music/original'
import { profile } from '../app/src/data/profile'
import { staffOctave } from '../app/src/visual/staff'
import { step, type WrittenNote } from '../app/src/music/notation'
import type { Timing } from '../app/src/music/timing'
const timing: Timing = {
  tempos: [
    [0, 500000],
    [900, 600000],
  ],
  meters: [[0, 4, 4]],
  parts: {
    3: {
      name: 'Piano',
      channel: 0,
      programs: [
        [0, 0],
        [500, 73],
      ],
    },
    5: { name: 'Percussion', channel: 9, programs: [] },
  },
}
const notes: LegacyNote[] = [
  { note: 60, velocity: 90, track: 3, start_time: 0, duration: 1200100, keyUp: 125003 },
  { note: 38, velocity: 78, track: 5, start_time: 375000, duration: 120000 },
  { note: 81, velocity: 78, track: 3, start_time: 780000, duration: 160000, keyUp: 60000 },
]
test('an articulated score preserves both key release and pedal release, with a stable previous ID', async () => {
  const data = encodeLegacy(notes, timing)
  const before = encodeLegacy(
    notes.map(({ keyUp: _, ...n }) => n),
    timing,
  )
  assert.equal(new DataView(data).getUint32(0), 0x504e4f34)
  assert.deepEqual(identityPayload(data), before)
  assert.equal(await localId(before), await localId(data))
  const n = readBinary(data)
  assert.deepEqual([...n.keyMicros!], [125003, 120000, 60000])
  assert.ok(Math.abs(n.length[0] - 1200.1) < 0.001)
  const damaged = data.slice(0)
  new DataView(damaged).setUint32(damaged.byteLength - 4, 160001, true)
  assert.throws(() => readBinary(damaged), /按键时长/)
})
test('backup verifies physical release data independently of the old ID', async () => {
  const bytes = encodeLegacy(notes, timing)
  const id = await localId(bytes)
  const digest = createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
  const input = {
    format: 'xsy-piano',
    version: 2,
    profile: profile(),
    files: [{ song: { id, title: 'score' }, data: Buffer.from(bytes).toString('base64'), digest }],
  }
  const restored = await validateBackup(input)
  assert.deepEqual(restored.files.get(id)?.data, bytes)
  new DataView(bytes).setUint32(bytes.byteLength - 4, 80001, true)
  assert.equal(await localId(bytes), id)
  input.files[0].data = Buffer.from(bytes).toString('base64')
  await assert.rejects(validateBackup(input), /完整性校验/)
})
test('a part export only contains its events, physical releases, tempo and matching programs', async () => {
  const data = encodeLegacy(notes, timing)
  const score = prepare(readBinary(data), { fallback: { route: 'auto', transpose: 4 } })
  const all = new Original(score, data)
  assert.equal(all.extract(), data)
  const melody = new Original(score, data, [3]),
    only = readBinary(melody.extract())
  assert.deepEqual([...only.key], [60, 81])
  assert.deepEqual([...only.keyMicros!], [125003, 60000])
  assert.deepEqual(only.timing?.tempos, timing.tempos)
  assert.deepEqual(Object.keys(only.timing!.parts!), ['3'])
  assert.equal(melody.event(1).bank, 74)
  assert.equal(melody.atTime(776), 0)
  assert.equal(melody.atTime(780), 1)
  const percussion = new Original(score, data, [5])
  assert.equal(percussion.event(0).channel, 10)
  assert.deepEqual([...prepare(readBinary(percussion.extract())).playable], [1])
  const csv = await (await melody.csv()).text()
  assert.match(csv, /1,3,1,0,1200100,125003,60,90,1/)
  assert.match(csv, /3,3,1,780000,160000,60000,81,78,74/)
  assert.equal(csv.trim().split('\n').length, 3)
})
test('the full reader keeps zero lengths, unpitched events and very high stacks on continuation columns', () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({
    note: i === 25 ? 127 : i,
    track: i === 25 ? 1 : 7,
    start_time: i === 25 ? 1 : 0,
    duration: 0,
    velocity: i === 11 ? 0 : 90,
  }))
  const data = encodeLegacy(rows)
  const score = prepare(readBinary(data))
  const raw = new Original(score, data)
  assert.equal(score.length[0], 35)
  assert.equal(raw.event(0).duration, 0)
  assert.equal(raw.ordinals.length, 26)
  assert.equal(raw.event(25).key, 127)
  assert.equal(raw.event(11).velocity, 0)
  assert.deepEqual([...raw.starts], [0, 6, 12, 18, 24, 25])
  assert.deepEqual(raw.page(1, 2).continued, [true, true])
  const seen = new Set<number>()
  for (let page = 0; page < raw.starts.length; page += 2) {
    for (const row of raw.page(page, 2).rows)
      for (const slot of row.slots) {
        assert.ok(slot.length <= 6)
        for (const n of slot) seen.add(n.index)
      }
  }
  assert.equal(seen.size, 26)
})
test('octave marks fit the staff without folding individual members of a chord onto the same head', () => {
  const n = (pitch: number): WrittenNote => ({ index: 0, pitch, numberPitch: pitch, hand: 2, value: 1 })
  for (let k = 0; k < 128; k++) {
    const bass = k < 60
    const oct = staffOctave([n(k)], bass)
    assert.notEqual(oct, undefined)
    const distance = step(bass ? 57 : 77) - step(k) + 7 * oct!
    assert.ok(distance >= -5 && distance <= 13)
  }
  assert.equal(staffOctave([n(76), n(88)], false), 1)
  assert.equal(staffOctave([n(96), n(108)], false), 2)
  assert.equal(staffOctave([n(24), n(36)], true), -1)
})
