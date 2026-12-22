import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { encodeLegacy, readBinary, type LegacyNote } from '../app/src/music/codec'
import { prepare } from '../app/src/music/score'
import { changeLinePin, followMelody, lineSections, setLineEdit } from '../app/src/music/melody'
import { profile, trackMix, settings } from '../app/src/data/profile'
import { targets, type Drill, Practice } from '../app/src/music/practice'
import { planHand } from '../app/src/visual/hand-motion'
import { reserveMelody } from '../app/src/music/contacts'
import { transcribe } from '../app/src/music/notation'
import type { Score } from '../app/src/music/model'
import { RollIndex } from '../app/src/visual/roll-index'
const note = (note: number, ms: number, track = 1, held = 330, velocity = 92): LegacyNote => ({
  note,
  start_time: ms * 1000,
  duration: held * 1000,
  velocity,
  track,
})
const music = (rows: LegacyNote[]) => readBinary(encodeLegacy(rows))
const mix = () => trackMix()
const drill: Drill = {
  from: 0,
  to: 90000,
  part: 'both',
  guide: 'wait',
  window: 135,
  speed: 1,
  offset: 0,
}
const line = (s: Score) => Array.from(s.key).filter((_, i) => s.primary[i])
const made = (s: Score) => Array.from(s.key).filter((_, i) => s.finger[i])
const mask = (s: Score) => [...s.key.keys()].filter((i) => s.primary[i])

test('a sustained upper melody survives repeated inner notes, the same attack guides wait and rhythm', () => {
  const raw = music([
    note(62, 0),
    note(59, 250),
    note(48, 500),
    note(67, 500, 1, 980),
    note(76, 500, 1, 1020),
    note(59, 750, 1, 110),
    note(59, 875, 1, 630),
    note(74, 1000, 1, 510),
    note(50, 1500),
    note(78, 1500, 1, 1010),
    note(66, 1500),
    note(74, 2000),
  ])
  for (const reduction of ['balanced', 'outline'] as const) {
    const score = prepare(raw, { reduction })
    assert.ok(line(score).includes(76))
    assert.ok(line(score).includes(74))
    assert.ok(!mask(score).some((i) => [750, 875].includes(score.time[i])))
    const contacts = [1, 2]
      .flatMap((side) => planHand(score, side as 1 | 2, mix).fingers.flat())
      .map((n) => n.index)
    const list = targets(score, drill, mix)
    assert.deepEqual(
      list.map((n) => n.index),
      contacts.sort((a, b) => a - b),
    )
    for (const i of mask(score)) assert.ok(contacts.includes(i), 'The melody has a real contact')
    for (const guide of ['wait', 'rhythm'] as const) {
      const run = new Practice(targets(score, { ...drill, guide }, mix), { ...drill, guide })
      for (const n of list) {
        run.advance(n.time, n.time)
        run.press(n.key, n.time, n.time)
      }
      assert.equal(run.points, 100)
      assert.ok(run.done)
    }
  }
})
test('protect the next melody before accepting a distracting chord or a late inner attack', () => {
  const rows = [
    note(83, 0, 2),
    note(71, 0, 1),
    note(74, 125, 1),
    note(71, 250, 1, 150),
    note(83, 250, 2, 150),
    note(69, 375, 1),
    note(74, 375, 1),
    note(81, 375, 2, 530),
    note(79, 625, 2),
  ]
  const raw = music(rows)
  const s = prepare(raw, {
    melodyTrack: 2,
    tracks: { 1: { route: 'right', transpose: 0 }, 2: { route: 'right', transpose: 0 } },
  })
  assert.deepEqual(line(s), [83, 83, 81, 79])
  assert.ok(mask(s).every((i) => s.finger[i] && s.hand[i] === 2))
  assert.deepEqual(
    [...s.key],
    rows.map((r) => r.note),
  )
  const full = prepare(raw, { reduction: 'full' })
  assert.equal(targets(full, drill, mix).length, rows.length)
})
test('short high grace, long inner pitch and a doubled low octave on the same track', () => {
  const notes = music(
    Array.from({ length: 8 }, (_, i) =>
      [48, 69, 81, 93].map((n, k) => note(n, i * 250, 2, k === 3 ? 35 : 205, [80, 85, 87, 82][k])),
    ).flat(),
  )
  const s = prepare(notes)
  assert.deepEqual(line(s), Array(8).fill(81))
  assert.ok(!made(s).includes(93))
  const rich = followMelody(s, { detail: 'rich' })
  assert.equal(s.key.filter((key, i) => key === 93 && rich[i] === 1).length, 8)
  assert.equal(s.key.length, 32)
})
test('a quiet high octave does not steal the tune from a stronger parallel part', () => {
  const notes = music(
    [63, 65, 67, 70, 69, 67].flatMap((k, i) => [
      note(k, 400 * i, 9, 310, 115),
      note(k + 24, 400 * i + 6, 3, 310, 62),
      note(k + 12, 400 * i + 12, 13, 310, 79),
    ]),
  )
  const s = prepare(notes)
  assert.deepEqual(
    lineSections(s, s.primary).map((n) => n.track),
    [9],
  )
  assert.equal(
    s.primary.reduce((a, b) => a + b, 0),
    6,
  )
})
test('change active track after a breath, do not fill a rest with continuing accompaniment', () => {
  const melody = [72, 74, 76, 77, 79, 81, 79, 77]
  const notes = music([
    ...melody.map((k, i) => note(k, i * 500, 2, 405)),
    ...Array.from({ length: 23 }, (_, i) => note(44 + (i % 3), i * 500, 1, 350, 55)),
    ...melody.map((k, i) => note(k - 3, 6000 + i * 500, 3, 405)),
  ])
  const s = prepare(notes)
  assert.deepEqual(
    lineSections(s, s.primary).map((n) => n.track),
    [2, 3],
  )
  assert.equal(line(s).length, 16)
  const sheet = transcribe(s, settings({ numberMode: 'adaptive', sheet: 'jianpu', bpm: 120 }), mix)
  assert.ok(sheet.columns.some((c) => c.rest && c.time >= 3900 && c.time < 6000))
  assert.equal(sheet.columns.filter((c) => c.numbers[0]).length, 16)
  const filtered = prepare(notes, { line: { detail: 'balanced', exclude: [2] } })
  assert.notEqual(filtered.primary, filtered.line)
  assert.ok(!filtered.line?.some((v, i) => v && filtered.track[i] === 2))
  assert.ok(filtered.primary.some((v, i) => v && filtered.track[i] === 2))
  const off = prepare(notes, { tracks: { 2: { route: 'off', transpose: 0 } } })
  assert.ok(!off.finger.some((v, i) => v && off.track[i] === 2))
})
test('time-range correction, silence, note pins, exclusions and removal are independent and reversible', () => {
  let edits = setLineEdit([], { from: 0, to: 5000, track: 1 })
  edits = setLineEdit(edits, { from: 1300, to: 2800, track: -1 })
  edits = setLineEdit(edits, { from: 2700, to: 3200, track: -2 })
  assert.deepEqual(edits, [
    { from: 0, to: 1300, track: 1 },
    { from: 1300, to: 2700, track: -1 },
    { from: 3200, to: 5000, track: 1 },
  ])
  const raw = music([note(72, 0), note(76, 0), note(74, 1500), note(71, 3500)])
  const hidden = prepare(raw, { line: { detail: 'balanced', edits } })
  assert.deepEqual(line(hidden), [76, 71])
  let pins = changeLinePin(raw, {}, 0, 1)
  const pinned = prepare(raw, { line: { detail: 'balanced', edits, pins, only: true } })
  assert.deepEqual(line(pinned), [72, 71])
  assert.deepEqual(made(pinned), [72, 71])
  pins = changeLinePin(raw, pins, 1, 1)
  assert.deepEqual(pins, { 1: 1 })
  pins = changeLinePin(raw, pins, 1, 0)
  pins = changeLinePin(raw, pins, 3, -1)
  assert.deepEqual(line(prepare(raw, { line: { detail: 'balanced', edits, pins } })), [76])
  const p = profile({
    lineEdits: { 'jp-21': edits },
    linePins: { 'jp-21': { ...pins, '-1': 1, 2: 16 } },
    voiceTracks: { 'jp-21': [3, 1, 3] },
    settings: { reduction: 'outline', lineDetail: 'core' },
  })
  assert.deepEqual(p.lineEdits['jp-21'], edits)
  assert.deepEqual(p.linePins['jp-21'], { 3: -1 })
  assert.deepEqual(p.voiceTracks['jp-21'], [3, 1])
  assert.equal(p.settings.reduction, 'outline')
  assert.equal(p.settings.lineDetail, 'core')
})
test('a free hand can take an inner pickup before a large leap, explicit routing remains authoritative', () => {
  const s = music([
    note(57, 0),
    note(59, 125),
    note(62, 250),
    note(59, 380, 1, 120),
    note(78, 500),
    note(69, 750),
  ])
  const path = reserveMelody(s, new Uint8Array(s.key.length).fill(1), {})
  assert.ok(path[1].some((c) => c.index === 3))
  assert.ok(path[2].some((c) => c.index === 4))
  const locked = reserveMelody(s, new Uint8Array(s.key.length).fill(1), {
    fallback: { route: 'right', transpose: 0 },
  })
  assert.equal(locked[1].length, 0)
})
test('a unison double straddling a chord boundary has only one physical contact and one target', () => {
  const s = prepare(music([note(59, 0, 3), note(62, 15, 2), note(62, 31, 1), note(66, 500, 1)]), {
    melodyTrack: 1,
    tracks: {
      1: { route: 'right', transpose: 0 },
      2: { route: 'left', transpose: 0 },
      3: { route: 'left', transpose: 0 },
    },
  })
  assert.equal(s.finger[1], 0)
  assert.ok(s.finger[2])
  assert.equal(made(s).length, targets(s, drill, mix).length)
})
test('preview targets, hands and practice match before the first keystroke', () => {
  const s = prepare(music([note(52, 0), note(69, 0), note(76, 0), note(79, 500)]))
  for (const training of ['both', 'right', 'left', 'line', 'melody'] as const) {
    const roll = new RollIndex(s, mix, { training, horizon: 3000, lightweight: false })
    const ids = targets(s, { ...drill, part: training }, mix).map((n) => n.index)
    const contacts = [1, 2]
      .flatMap((h) => planHand(s, h as 1 | 2, mix, roll.focus).fingers.flat())
      .map((n) => n.index)
      .sort((a, b) => a - b)
    assert.deepEqual(contacts, ids)
  }
})
test('a dropped register of steady triads can accompany a breath between sung phrases', () => {
  const tune = [79, 81, 83, 86, 84, 81]
  const choir = Array.from({ length: 8 }, (_, j) =>
    [48, 60, 64, 67].map((k) => note(k, 3000 + j * 500)),
  ).flat()
  const s = prepare(
    music([
      ...tune.flatMap((k, i) => [note(48, i * 500), note(k, i * 500)]),
      ...choir,
      ...tune.map((k, i) => note(k, i * 500 + 7000)),
    ]),
  )
  assert.deepEqual(line(s), [...tune, ...tune])
  const rich = followMelody(s, { detail: 'rich' })
  assert.equal(
    rich.reduce((a, b) => a + b),
    20,
  )
  assert.equal(s.key.length, 50)
})
test('a short broken-chord flourish is optional while both of its grounded ends remain', () => {
  const tune = [79, 81, 83, 86, 84, 81]
  const s = prepare(
    music([
      ...tune.flatMap((k, i) => [note(48, i * 500), note(k, i * 500)]),
      note(48, 3000),
      note(74, 3000),
      note(78, 3125, 1, 51),
      note(81, 3250, 1, 51),
      note(85, 3375, 1, 51),
      note(74, 3500),
      note(76, 4000),
      note(79, 4500),
    ]),
  )
  assert.deepEqual(line(s), [...tune, 74, 74, 76, 79])
  const rich = followMelody(s, { detail: 'rich' })
  assert.deepEqual(
    [...s.key].filter((_, i) => rich[i]),
    [...tune, 74, 78, 81, 85, 74, 76, 79],
  )
})
test('an explicit decorated line can alternate octaves without losing upper targets', () => {
  const keys = [84, 96, 84, 96, 84]
  const s = prepare(music(keys.map((key, i) => note(key, 125 * i))), { line: { detail: 'rich' } })
  assert.deepEqual(line(s), keys)
  assert.deepEqual(made(s), keys)
  assert.deepEqual(
    targets(s, drill, mix).map((n) => n.key),
    keys,
  )
})

test('scrub preview agrees with a full drill even when a fixed track pickup moves inside a chord', () => {
  const raw = music(
    [0, 94, 100, 111, 118, 210, 295, 600, 690].flatMap((t, j) => [note(40 + j, t), note(55 + j, t)]),
  )
  const s = prepare(raw, { reduction: 'full' })
  for (const part of ['both', 'melody', 'left', 'right', 'tracks', 'line'] as const) {
    for (const from of [0, 1, 90, 99, 100, 110, 113, 200, 210, 289, 600, 688, 700]) {
      const plan = { ...drill, part, from }
      const all = targets(s, plan, mix)
      const first = targets(s, plan, mix, true)
      assert.deepEqual(
        first,
        all.filter((n) => n.time <= all[0].time + 24),
      )
    }
  }
})
