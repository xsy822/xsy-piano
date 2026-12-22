import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeMidi } from 'midi-file'
import {
  encodeLegacy,
  readBinary,
  convertMidi,
  importFile,
  type LegacyNote,
} from '../app/src/music/codec'
import { isBlack, lowerBound, pitchName, clock, numbered, allocate } from '../app/src/music/model'
import { Layout, keyboardPitch } from '../app/src/music/keyboard'
import { prepare, visible } from '../app/src/music/score'
import { Practice, targets, type Drill, type Target } from '../app/src/music/practice'
import { trackMix } from '../app/src/data/profile'

const note = (note: number, start: number, duration = 300, track = 1) => ({
  note,
  track,
  start_time: start * 1000,
  duration: duration * 1000,
})
const get = (notes: LegacyNote[]) => prepare(readBinary(encodeLegacy(notes)))
const drill: Drill = { part: 'both', guide: 'wait', speed: 1, window: 180, offset: 0, from: 0, to: 5000 }
const target = (key: number, time: number, index = 0): Target => ({ index, key, time })

test('88 keys align with white and black key hit tests', () => {
  const board = new Layout(1040)
  assert.equal(board.white.length, 52)
  assert.equal(board.black.length, 36)
  for (const k of [...board.white, ...board.black]) {
    assert.equal(board.hit(k.center, 5, 100), k.key)
    assert.equal(isBlack(k.key), k.black)
  }
  assert.equal(board.hit(20, 85, 100), 23)
  assert.equal(board.hit(-1, 0, 100), undefined)
  assert.equal(board.hit(1039, 90, 100), 108)
  assert.equal(keyboardPitch('KeyA', 4), 60)
  assert.equal(keyboardPitch('KeyW', 4), 61)
  assert.equal(keyboardPitch('Tab', 4), null)
  assert.equal(pitchName(60), 'C4')
  assert.equal(numbered(60), '1')
  assert.equal(clock(3901123), '65:01')
})
test('legacy notes preserve microsecond onset, velocity, long song times and sort', () => {
  const a = readBinary(encodeLegacy([note(80, 5e6), { ...note(45, 1.567), velocity: 32 }]))
  assert.deepEqual([...a.time], [1.567, 5e6])
  assert.deepEqual([...a.velocity], [32, 80])
  assert.deepEqual([...a.key], [45, 80])
})
test('binary and JSON formats reject invalid input', () => {
  assert.throws(() => encodeLegacy([]))
  assert.throws(() => encodeLegacy([note(150, 0)]))
  assert.throws(() => encodeLegacy([note(40, -1)]))
  assert.throws(() => encodeLegacy([note(40, 0, NaN)]))
  assert.throws(() => readBinary(encodeLegacy([note(50, 30)]).slice(0, -1)))
  assert.throws(() => importFile(new ArrayBuffer(5), 'txt'))
  const json = new TextEncoder().encode(JSON.stringify({ notes: [note(70, 40)] }))
  assert.equal(readBinary(importFile(json.buffer, 'json')).key[0], 70)
})
test('MIDI conductor tempo, overlapping channels and pedal releases share absolute time', () => {
  const bytes = writeMidi({
    header: { format: 1, numTracks: 2, ticksPerBeat: 480 },
    tracks: [
      [{ deltaTime: 480, type: 'setTempo', microsecondsPerBeat: 1000000 }],
      [
        { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 60, velocity: 90 },
        { deltaTime: 240, type: 'controller', channel: 0, controllerType: 64, value: 127 },
        { deltaTime: 240, type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0 },
        { deltaTime: 0, type: 'noteOn', channel: 1, noteNumber: 60, velocity: 65 },
        { deltaTime: 240, type: 'noteOff', channel: 1, noteNumber: 60, velocity: 0 },
        { deltaTime: 240, type: 'controller', channel: 0, controllerType: 64, value: 0 },
      ],
    ],
  })
  const data = readBinary(convertMidi(Uint8Array.from(bytes)))
  assert.deepEqual([...data.time], [0, 500])
  assert.deepEqual([...data.length], [1500, 500])
})
test('peak excludes a note exactly one second earlier, including fractional milliseconds', () => {
  const s = get([note(60, 34.567), note(61, 1034.567)])
  assert.equal(s.peak, 1)
})
test('hand split and fingering obey chord order and octave span', () => {
  const s = get([note(36, 0, 200, 2), note(48, 0, 200, 2), note(60, 0), note(64, 0), note(67, 0)])
  assert.deepEqual([...s.hand], [1, 1, 2, 2, 2])
  assert.ok(s.finger[0] > s.finger[1])
  assert.ok(s.finger[2] < s.finger[3] && s.finger[3] < s.finger[4])
  const impossible = get(Array.from({ length: 11 }, (_, i) => note(40 + i, 0)))
  assert.ok(impossible.finger.some((x) => !!x))
  assert.ok(impossible.overflow >= 1)
  assert.equal(
    impossible.playable.reduce((a, b) => a + b),
    11 - impossible.overflow,
  )
})
test('DP chooses adjacent fingers for a five-note line, repeat stays on the same digit', () => {
  const s = get([72, 74, 76, 77, 79, 79].map((v, i) => note(v, 400 * i)))
  assert.deepEqual([...s.finger], [1, 2, 3, 4, 5, 5])
})
test('view keeps sustained notes through a seek and observes dense budget', () => {
  const s = get([note(60, 0, 7000), ...Array.from({ length: 1000 }, (_, i) => note(61, i * 5, 2))])
  const seen: number[] = []
  visible(s, 5100, 2000, 10, (i) => seen.push(i))
  assert.deepEqual(seen, [0])
  const data = allocate(500000)
  for (let i = 0; i < data.time.length; i++) {
    data.time[i] = i / 100
    data.key[i] = 21 + (i % 88)
    data.length[i] = 55
  }
  const huge = prepare(data)
  let count = 0
  visible(huge, 2400, 1000, 1300, () => count++)
  assert.ok(count <= 1300 && count > 0)
  assert.equal(lowerBound(data.time, 2400), 240000)
})
test('single hand, custom tracks, transposition, and melody extraction', () => {
  const s = get([note(48, 0, 300, 2), note(60, 0), note(72, 0), note(72, 400)])
  const mix = (id: number) => trackMix({ transpose: 2, practice: id === 2 })
  assert.deepEqual(
    targets(s, { ...drill, part: 'left' }, mix).map((x) => x.key),
    [50],
  )
  assert.deepEqual(
    targets(s, { ...drill, part: 'tracks' }, mix).map((x) => x.key),
    [50],
  )
  assert.deepEqual(
    targets(s, { ...drill, part: 'melody' }, mix).map((x) => x.key),
    [74, 74],
  )
  assert.equal(targets(s, { ...drill, from: 300, to: 401 }, mix).length, 1)
})
test('one input consumes one target, waits through a chord and tracks actual lateness', () => {
  const s = new Practice([target(60, 100), target(64, 100, 1), target(60, 300, 2)], drill)
  assert.equal(s.advance(120, 520), 100)
  s.press(64, 100, 530)
  assert.equal(s.waiting, true)
  s.press(72, 100, 540)
  assert.equal(s.counts.wrong, 1)
  s.press(60, 100, 1000)
  assert.equal(s.counts.late, 1)
  assert.equal(s.waiting, false)
  assert.equal(s.hits, 2)
  assert.equal(s.done, false)
  s.press(60, 300, 1200)
  assert.ok(s.done && s.points < 100)
  assert.deepEqual(s.hardest(), { from: 0, to: 5000 })
})
test('rhythm nearest match and misses, speed-scaled windows, input compensation', () => {
  const s = new Practice([target(60, 0), target(60, 100, 1), target(62, 500, 2)], {
    ...drill,
    guide: 'rhythm',
    speed: 0.5,
    offset: 50,
  })
  s.press(60, 115, 50)
  assert.equal(s.notes[1].hit, 'perfect')
  s.advance(190, 300)
  assert.equal(s.counts.miss, 1)
  s.press(62, 525, 1000)
  assert.equal(s.done, true)
  assert.equal(s.accuracy, 67)
  assert.equal(s.points, 67)
})
test('perfect round awards three stars and correct combo', () => {
  const session = new Practice([target(60, 0), target(62, 400)], drill)
  session.press(60, 0, 0)
  session.press(62, 400, 400)
  assert.equal(session.points, 100)
  assert.equal(session.stars, 3)
  assert.equal(session.best, 2)
})
