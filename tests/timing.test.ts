import { wrapNumbers } from '../app/src/visual/numbered'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeMidi } from 'midi-file'
import { BeatGrid, validateTiming, type Timing } from '../app/src/music/timing'
import { readBinary, encodeLegacy, importFile, convertMidi } from '../app/src/music/codec'
import { prepare } from '../app/src/music/score'
import { transcribe } from '../app/src/music/notation'
import { settings, trackMix } from '../app/src/data/profile'

test('numbered systems split very long bars and keep every onset exactly once', () => {
  const rows = Array.from({ length: 500 }, (_, i) => ({
    note: 60 + (i % 12),
    start_time: i * 125000,
    duration: 95000,
  }))
  const sheet = transcribe(
    prepare(readBinary(encodeLegacy(rows))),
    settings({ sheet: 'jianpu', beats: 8 }),
    () => trackMix(),
  )
  for (const width of [1, 13.4, 25, 64, 95, 1024]) {
    const starts = wrapNumbers(sheet, width)
    assert.equal(starts[0], 0)
    const all = starts.flatMap((i, r) => {
      const next = starts[r + 1] ?? sheet.columns.length
      assert.ok(next > i)
      assert.ok(sheet.positions[next - 1] - sheet.positions[i] < width + 0.001)
      return sheet.columns.slice(i, next)
    })
    assert.deepEqual(all, sheet.columns)
  }
})
const timing: Timing = {
  tempos: [
    [0, 500000],
    [1500, 1000000],
  ],
  meters: [
    [0, 3, 4],
    [1500, 6, 8],
  ],
}
test('the score timing grid inverts tempo boundaries, handles changing meter and caps extremely long gaps', () => {
  const grid = new BeatGrid(500, 4, 4, timing.tempos, timing.meters)
  assert.equal(grid.beat(2500), 4)
  assert.equal(grid.durationAt(1499), 500)
  assert.equal(grid.durationAt(1500), 1000)
  assert.equal(grid.bar(2.99), 0)
  assert.equal(grid.bar(3), 3)
  assert.equal(grid.meter(4).unit, 8)
  const lines: number[] = []
  grid.barlines(0, 8200, (t) => lines.push(t))
  assert.deepEqual(lines, [0, 1500, 4500, 7500])
  for (let time = -2500; time < 20000; time += 11.21)
    assert.ok(Math.abs(grid.ms(grid.beat(time)) - time) < 0.00001)
  grid.barlines(0, 24 * 3600 * 1000, (t) => lines.push(t))
  assert.ok(lines.length < 160)
})
test('MIDI to PNO3 retains tempo and time signature changes; staff note lengths follow the conductor', () => {
  const data = writeMidi({
    header: { format: 1, numTracks: 2, ticksPerBeat: 480 },
    tracks: [
      [
        {
          type: 'timeSignature',
          numerator: 3,
          denominator: 4,
          metronome: 24,
          thirtyseconds: 8,
          deltaTime: 0,
        },
        { type: 'setTempo', microsecondsPerBeat: 500000, deltaTime: 0 },
        { type: 'setTempo', microsecondsPerBeat: 1000000, deltaTime: 1440 },
        {
          type: 'timeSignature',
          numerator: 6,
          denominator: 8,
          metronome: 24,
          thirtyseconds: 8,
          deltaTime: 0,
        },
      ],
      [
        { type: 'noteOn', channel: 0, noteNumber: 60, velocity: 90, deltaTime: 0 },
        { type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0, deltaTime: 480 },
        { type: 'noteOn', channel: 0, noteNumber: 67, velocity: 90, deltaTime: 960 },
        { type: 'noteOff', channel: 0, noteNumber: 67, velocity: 0, deltaTime: 480 },
      ],
    ],
  })
  const file = convertMidi(Uint8Array.from(data))
  assert.equal(Buffer.from(file, 0, 4).toString(), 'PNO3')
  const s = prepare(readBinary(file))
  assert.deepEqual(s.timing, { ...timing, parts: { 1: { channel: 0, name: '', programs: [] } } })
  assert.deepEqual([...s.time], [0, 1500])
  assert.deepEqual([...s.length], [500, 1000])
  const sheet = transcribe(s, settings(), () => trackMix())
  assert.deepEqual(
    sheet.columns.map((c) => c.treble[0].value),
    [1, 1],
  )
  assert.equal(sheet.grid.meter(4).unit, 8)
  const manual = transcribe(s, settings({ bpm: 120, useMeter: false, beatUnit: 2 }), () => trackMix())
  assert.deepEqual(
    manual.columns.map((c) => c.treble[0].value),
    [1, 2],
  )
  assert.equal(manual.grid.meter(4).unit, 2)
  assert.throws(() => readBinary(file.slice(0, -1)))
})
test('timing metadata rejects nonpositive tempos, disordered maps and invalid meters', () => {
  for (const tempos of [
    [[0, 0]],
    [
      [0, 500000],
      [0, 610000],
    ],
    [[5, 800000]],
    [
      [0, 50000],
      [120, -25],
    ],
  ])
    assert.throws(() => validateTiming({ ...timing, tempos }))
  assert.throws(() => validateTiming({ ...timing, meters: [[0, 3, 0]] }))
  assert.throws(() => validateTiming({ ...timing, meters: [] }))
})
test('annotated JSON imports user-confirmed finger hints in onset order but does not freeze auto-generated fingers', () => {
  const rows = [
    { note: 48, start_time: 900000, duration: 280000, hand: 'left', finger: 4, manual: true },
    { note: 72, start_time: 0, duration: 300000, hand: 'right', finger: 2, manual: true },
    { note: 76, start_time: 0, duration: 300000, hand: 'right', finger: 3, manual: false },
  ]
  let edits: number[] = []
  const buffer = importFile(
    new TextEncoder().encode(JSON.stringify({ notes: rows, timing })).buffer,
    'JSON',
    (d) => {
      edits = [...d]
    },
  )
  assert.deepEqual([...readBinary(buffer).key], [72, 76, 48])
  assert.deepEqual(edits, [2, 0, -4])
  assert.deepEqual(readBinary(buffer).timing, timing)
  const legacy = encodeLegacy(rows)
  assert.equal(Buffer.from(legacy, 0, 4).toString(), 'PNO2')
  const score = prepare(readBinary(legacy))
  const target = transcribe(score, settings({ sheet: 'jianpu' }), () => trackMix(), new Set([0]))
  assert.deepEqual(
    target.columns.map((c) => c.numbers[0]?.pitch),
    [72],
  )
})
