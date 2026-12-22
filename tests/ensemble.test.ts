import test from 'node:test'
import assert from 'node:assert/strict'
import { writeMidi, type MidiEvent } from 'midi-file'
import { convertMidi, encodeLegacy, readBinary } from '../app/src/music/codec'
import { prepare } from '../app/src/music/score'
import { validateTiming } from '../app/src/music/timing'
import { bankAt, easiestShift, mixForSong, originalBank, trackColor } from '../app/src/music/ensemble'
import { profile, trackMix, ensemble } from '../app/src/data/profile'
import { transcribe, degreeTitle } from '../app/src/music/notation'
import { targets } from '../app/src/music/practice'
import { newShape, planHand, poseHand } from '../app/src/visual/hand-motion'
import { Layout } from '../app/src/music/keyboard'

const start = (channel: number, noteNumber: number, deltaTime = 0): MidiEvent => ({
  channel,
  type: 'noteOn',
  noteNumber,
  velocity: 98,
  deltaTime,
})
const end = (channel: number, noteNumber: number, deltaTime = 0): MidiEvent => ({
  channel,
  type: 'noteOff',
  noteNumber,
  velocity: 0,
  deltaTime,
})
const program = (channel: number, programNumber: number, deltaTime = 0): MidiEvent => ({
  type: 'programChange',
  programNumber,
  channel,
  deltaTime,
})
function open(tracks: MidiEvent[][]) {
  const file = writeMidi({
    header: { format: tracks.length === 1 ? 0 : 1, numTracks: tracks.length, ticksPerBeat: 480 },
    tracks,
  })
  return readBinary(convertMidi(Uint8Array.from(file)))
}
const drill = {
  guide: 'wait' as const,
  part: 'both' as const,
  speed: 1,
  window: 150,
  offset: 0,
  from: 0,
  to: 4000,
}
const id = 'local-6'
test('MIDI format 0 preserves human names, separate channels, GM program changes and channel 10 percussion', () => {
  const bytes = Buffer.from('清亮的琴', 'utf8').toString('latin1')
  const music = open([
    [
      { type: 'trackName', deltaTime: 0, text: bytes },
      program(2, 40),
      start(2, 60),
      start(9, 40),
      end(2, 60, 480),
      end(9, 40),
      program(2, 73),
      start(2, 65),
      end(2, 65, 480),
    ],
  ])
  assert.deepEqual([...music.track], [3, 10, 3])
  const parts = music.timing!.parts!
  assert.equal(parts[3].name, '清亮的琴')
  assert.deepEqual(parts[3].programs, [
    [0, 40],
    [500, 73],
  ])
  const p = profile({ ensembles: { [id]: { transpose: 3 } } })
  const s = prepare(music, { fallback: { route: 'auto', transpose: 3 } })
  const m = mixForSong(p, id, s)
  assert.equal(m.get(3)!.instrument, 41)
  assert.equal(m.get(10)!.instrument, 0)
  assert.equal(m.get(10)!.transpose, 0)
  assert.equal(m.get(10)!.route, 'off')
  assert.deepEqual(
    targets(s, drill, (k) => m.get(k)!).map((n) => n.key),
    [63, 68],
  )
  assert.equal(bankAt(parts[3], 499, m.get(3)!), 41)
  assert.equal(bankAt(parts[3], 500, m.get(3)!), 74)
  assert.equal(bankAt(parts[3], 0, m.get(3)!), 41)
})
test('MIDI format 1 splits mixed channels and preserves unsupported patches for external hardware', () => {
  const s = prepare(
    open([
      [program(1, 32)],
      [program(3, 124), start(3, 60), start(1, 60), end(1, 60, 240), end(3, 60)],
      [start(4, 36), end(4, 36, 480)],
    ]),
  )
  assert.deepEqual(s.tracks, [1, 2, 3])
  const part = s.timing!.parts!
  assert.equal(part[3].channel, 1)
  assert.equal(originalBank(part[3], 120), 33)
  assert.equal(bankAt(part[1], 0, trackMix(), true), 125)
  assert.equal(bankAt(part[1], 0, trackMix()), 1)
  assert.equal(bankAt(part[1], 0, trackMix({ instrument: 44 })), 44)
  const p = profile({ mixes: { [id]: { 1: { instrument: 2, followInstrument: false, volume: 0.7 } } } })
  const m = mixForSong(p, id, s, new Set([2, 3]))
  assert.equal(m.get(1)!.audio, false)
  assert.equal(m.get(1)!.instrument, 2)
  assert.equal(m.get(2)!.audio, true)
  assert.equal(mixForSong(p, id, s).get(1)!.audio, true)
  assert.equal(p.mixes[id][1].audio, true)
})
test('a program change inside the song must not change earlier notes or a manual patch', () => {
  const part = {
    channel: 0,
    name: 'p',
    programs: [
      [600, 4],
      [1200, 8],
    ] as [number, number][],
  }
  assert.equal(originalBank(part, 300), 1)
  assert.equal(originalBank(part, 600), 5)
  assert.equal(originalBank(part, 1200), 9)
  assert.equal(bankAt(part, 950, trackMix({ instrument: 41 })), 41)
})
test('MIDI metadata and per-song settings validate on backup restore', () => {
  const part = { channel: 1, name: 'viola', programs: [[0, 41]] }
  for (const update of [
    { channel: 17 },
    {
      programs: [
        [30, 25],
        [0, 99],
      ],
    },
    { name: 22 },
    { programs: [[0, 128]] },
    { programs: [[0, -1]] },
  ]) {
    assert.throws(() =>
      validateTiming({
        tempos: [[0, 500000]],
        meters: [[0, 4, 4]],
        parts: { 1: { ...part, ...update } },
      }),
    )
  }
  const p = profile({
    ensembles: {
      [id]: { arrangement: 'chamber', palette: 'sunset', transpose: 29, numberOffset: -30 },
      test: { transpose: 3 },
    },
    mixes: { [id]: { 0: { followInstrument: true, muted: true } } },
  })
  assert.deepEqual(p.ensembles, {
    [id]: { arrangement: 'chamber', palette: 'sunset', transpose: 24, numberOffset: -24 },
  })
  assert.ok(p.mixes[id][0].muted && p.mixes[id][0].followInstrument)
  assert.deepEqual(profile(JSON.parse(JSON.stringify(p))), p)
})
test('custom patches, scored hand routes, color palette and whole-song transposition remain independent', () => {
  const notes = readBinary(
    encodeLegacy(
      [37, 49, 61, 78, 80, 87].map((note, i) => ({
        note,
        track: i,
        duration: 400000,
        start_time: i * 350000,
      })),
    ),
  )
  const s = prepare(notes)
  const p = profile({
    mixes: { [id]: { 0: { instrument: 33, transpose: -2 }, 4: { color: '#abcdef', instrument: 74 } } },
  })
  const raw = JSON.stringify(p.mixes)
  const original = mixForSong(p, id, s)
  assert.equal(original.get(0)!.transpose, -2)
  assert.equal(original.get(4)!.color, '#abcdef')
  assert.equal(new Set([...original.values()].map((v) => v.color)).size, 6)
  p.ensembles[id] = ensemble({ arrangement: 'orchestra', transpose: 4, numberOffset: -3 })
  const current = mixForSong(p, id, s)
  assert.equal(current.get(4)!.instrument, 74)
  assert.ok(new Set([...current.values()].map((v) => v.instrument)).size >= 4)
  for (const m of current.values()) {
    assert.equal(m.transpose, 4)
    assert.equal(m.labelShift, 1)
  }
  assert.equal(JSON.stringify(p.mixes), raw)
  for (const palette of ['tracks', 'sunset', 'aurora'] as const) {
    const colors = Array.from({ length: 35 }, (_, i) => trackColor(palette, i, 35))
    assert.equal(new Set(colors).size, 35)
    assert.ok(colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)))
  }
})
test('simplified numbered spelling can avoid accidentals while keeping all sounding pitches', () => {
  const score = prepare(
    readBinary(
      encodeLegacy(
        [61, 63, 66, 68, 70].map((note, i) => ({
          note,
          track: 1,
          start_time: i * 300000,
          duration: 150000,
        })),
      ),
    ),
  )
  const p = profile({ settings: { sheet: 'jianpu' } })
  assert.deepEqual(
    easiestShift(score, () => trackMix(), p.settings),
    { step: -1, before: 5, after: 0, total: 5 },
  )
  p.ensembles[id] = ensemble({ numberOffset: -1 })
  const mix = mixForSong(p, id, score)
  const sheet = transcribe(score, p.settings, (t) => mix.get(t)!)
  assert.equal(degreeTitle(sheet, 0), '1=C♯')
  assert.equal(sheet.columns[0].numbers[0]?.numberPitch, 60)
  assert.equal(sheet.columns[0].numbers[0]?.pitch, 61)
  assert.equal(targets(score, drill, (t) => mix.get(t)!)[0].key, 61)
})
test('number simplification counts visible chord tops, respects the scoring selection and transposition bounds', () => {
  const raw = [61, 63, 66, 68, 70].flatMap((note, i) =>
    [48, 52, 55, note].map((pitch) => ({
      note: pitch,
      track: pitch < 60 ? 1 : 2,
      start_time: i * 300000,
      duration: 150000,
    })),
  )
  const score = prepare(readBinary(encodeLegacy(raw)))
  const p = profile({ settings: { sheet: 'jianpu' } })
  const mix = () => trackMix()
  assert.deepEqual(easiestShift(score, mix, p.settings), { step: -1, before: 5, after: 0, total: 5 })
  const inRange = easiestShift(score, mix, p.settings, undefined, -24)
  assert.ok(inRange.step >= 0)
  assert.equal(inRange.after, 0)
  p.settings.numberMode = 'lowest'
  assert.deepEqual(easiestShift(score, mix, p.settings), { step: 0, before: 0, after: 0, total: 5 })
  p.settings.numberMode = 'highest'
  const selected = new Set([0, 1, 2])
  assert.equal(easiestShift(score, mix, p.settings, selected).total, 1)
  assert.equal(easiestShift(score, mix, p.settings, selected).before, 0)
})
test('the wrist turns during mirrored thumb unders, while each finger still lands on the key', () => {
  for (const side of [1, 2] as const) {
    const notes = readBinary(
      encodeLegacy(
        [60, 62, 64, 65, 67, 69].map((pitch, i) => ({
          note: side === 2 ? pitch : 120 - pitch,
          track: 1,
          start_time: i * 220000,
          duration: 190000,
        })),
      ),
    )
    const score = prepare(notes)
    score.finger.set([1, 2, 3, 1, 2, 3])
    score.hand.fill(side)
    score.playable.fill(1)
    const layout = new Layout(780),
      plan = planHand(score, side, () => trackMix()),
      shape = newShape(side)
    let turn = 0
    for (let i = 0; i < 6; i++) {
      poseHand(plan, notes.time[i], layout, 114, shape)
      const finger = score.finger[i] - 1
      const x = shape.cx + shape.target[finger * 2] * shape.unit
      const y = shape.cy + shape.target[finger * 2 + 1] * shape.depthUnit
      assert.equal(layout.hit(x, y, 114), notes.key[i])
      if (i === 3) turn = shape.angle * (side === 1 ? 1 : -1)
    }
    assert.ok(turn > 0.17 && turn < 0.55, 'wrist turn ' + turn)
  }
})
