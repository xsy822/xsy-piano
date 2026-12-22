import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeLegacy, readBinary, type LegacyNote } from '../app/src/music/codec'
import { prepare } from '../app/src/music/score'
import { type Arrangement } from '../app/src/music/fingering'
import { planHand, poseHand, newShape } from '../app/src/visual/hand-motion'
import { fittedRange, Layout, keyboardBounds, manualStart } from '../app/src/music/keyboard'
import { digit, transcribe, positionAt, timeAt, estimateBeat } from '../app/src/music/notation'
import { Practice, targets, type Drill } from '../app/src/music/practice'
import { settings, trackMix, profile } from '../app/src/data/profile'
const note = (key: number, time = 0, track = 1, length = 300, velocity = 90): LegacyNote => ({
  note: key,
  start_time: time * 1000,
  duration: length * 1000,
  velocity,
  track,
})
const make = (rows: LegacyNote[], plan?: Arrangement) => prepare(readBinary(encodeLegacy(rows)), plan)
const options = settings({ sheet: 'both', bpm: 120 })
const mix = () => options.master
const drill: Drill = { from: 0, to: 9999, part: 'both', guide: 'wait', window: 180, offset: 0, speed: 1 }

test('keyboard width is exact across screen sizes, modes and all legal manual positions', () => {
  for (let span = 2; span <= 6; span++)
    for (let n = 18; n <= 109; n++) {
      const start = manualStart(n, span)
      assert.ok(start >= 21 && start + span * 12 <= 108)
      const s = settings({ keyRange: 'manual', keyStart: n, keySpan: span })
      const b = keyboardBounds(s, n % 2 ? 390 : 1040, n % 2 ? 'free' : 'listen')
      const layout = new Layout(800, b.low, b.high)
      assert.equal(layout.low, start)
      assert.equal(layout.high, start + span * 12)
      assert.ok(!layout.byKey[layout.low].black && !layout.byKey[layout.high].black)
    }
  assert.equal(settings({ compact: true, octave: 3 }).keyRange, 'manual')
  assert.equal(settings({ compact: true, octave: 3 }).keyStart, 36)
  assert.equal(settings({ follow: false }).keyRange, 'full')
  assert.equal(settings({ keyRange: 'auto', follow: false }).keyRange, 'auto')
  const full = settings({ keyRange: 'full', follow: true, labels: 'keys' })
  const practice = keyboardBounds(full, 320, 'practice')
  assert.deepEqual([practice.low, practice.high, practice.following], [21, 108, false])
  assert.equal(keyboardBounds({ ...full, keyRange: 'manual' }, 1200, 'practice').following, true)
})

test('a merged single track produces two ordered, reachable hand poses', () => {
  const score = make([36, 43, 48, 64, 67, 71].map((k) => note(k)))
  assert.deepEqual(score.tracks, [1])
  assert.deepEqual([...score.hand], [1, 1, 1, 2, 2, 2])
  for (const hand of [1, 2] as const) {
    const digits = Array.from(score.finger).filter((_, i) => score.hand[i] === hand)
    assert.equal(new Set(digits).size, 3)
    assert.ok(digits.every((d) => d >= 1 && d <= 5))
    assert.ok(hand === 1 ? digits[0] > digits[2] : digits[0] < digits[2])
  }
})
test('explicit routing takes precedence over register and accompaniment remains in the score', () => {
  const tracks = {
    1: { route: 'right', transpose: 2 },
    2: { route: 'left', transpose: -1 },
    3: { route: 'off', transpose: 0 },
  } as const
  const score = make([note(45, 0, 1), note(82, 0, 2), note(72, 0, 3)], { tracks })
  const config = (track: number) => trackMix(tracks[track as keyof typeof tracks])
  assert.deepEqual([...score.key], [45, 82, 72])
  assert.deepEqual([...score.hand.slice(0, 2)], [2, 1])
  assert.equal(score.finger[2], 0)
  assert.deepEqual(
    targets(score, drill, config).map((x) => x.key),
    [47, 81],
  )
  assert.equal(planHand(score, 2, config).fingers.flat()[0].key, 47)
})
test('extreme chords are reduced for the hands, full scoring remains optional', () => {
  const chord = Array.from({ length: 88 }, (_, i) => note(i + 21))
  const automatic = make(chord),
    full = make(chord, { reduction: 'full' })
  assert.equal(automatic.key.length, 88)
  assert.equal(
    automatic.playable.reduce((s, n) => s + n, 0),
    2,
  )
  assert.equal(targets(full, drill, mix).length, 88)
  assert.equal(full.finger.filter(Boolean).length, 2)
  for (const s of [automatic, full]) {
    for (const side of [1, 2] as const) assert.ok(planHand(s, side, mix).fingers.flat().length <= 5)
  }
})
test('sparse demonstration does not oscillate over rapid alternating leaps', () => {
  const rows = Array.from({ length: 200 }, (_, i) => note(i % 2 === 0 ? 31 : 99, i * 16))
  const score = make(rows, { reduction: 'sparse', fallback: { route: 'right', transpose: 0 } })
  const p = planHand(score, 2, mix)
  assert.ok(p.palms.length > 10 && p.palms.length < 25)
  assert.equal(
    p.palms.some((n, i) => i > 0 && n.time - p.palms[i - 1].time < 145),
    false,
  )
})
test('coincident doubles preserve chosen melody, are not scored twice and cannot play for the user', () => {
  const score = make([note(68, 0, 2, 400, 104), note(68, 3, 1, 400, 80), note(41, 4, 3)], {
    melodyTrack: 1,
  })
  assert.equal(score.melody, 1)
  const p = new Practice(targets(score, { ...drill, part: 'melody' }, mix), drill)
  assert.equal(p.notes.length, 1)
  assert.equal(p.notes[0].index, 1)
  assert.ok(p.mutes(68, 0))
  assert.ok(!p.mutes(68, 60))
  assert.ok(!p.mutes(41, 4))
})
test('melody-only drill selects one highest note for each fixed 110 ms group', () => {
  const score = make([note(60), note(62, 75), note(64, 150), note(65, 225)], { reduction: 'full' })
  assert.deepEqual(
    targets(score, { ...drill, part: 'melody' }, mix).map((x) => x.key),
    [62, 65],
  )
})
test('both sheets share strictly spaced columns and highest, lowest, split, melody choices', () => {
  const score = make(
    [note(41, 0, 1), note(48, 1, 1), note(67, 3, 2), note(71, 5, 2), note(74, 7, 3), note(65, 250, 2)],
    { melodyTrack: 2 },
  )
  for (const [mode, expected] of [
    ['highest', [74]],
    ['lowest', [41]],
    ['melody', [71]],
    ['separate', [74, 48]],
  ] as const) {
    const s = transcribe(score, { ...options, numberMode: mode }, mix)
    assert.deepEqual(
      s.columns[0].numbers.map((n) => n?.pitch),
      expected,
    )
    assert.equal(s.columns.length, 2)
    assert.equal(s.columns[0].treble.length + s.columns[0].bass.length, 5)
    assert.ok(s.positions[1] - s.positions[0] >= 4)
    for (const t of [0, 3, 100, 200, 250, 1400])
      assert.ok(Math.abs(timeAt(s, positionAt(s, t)) - t) < 0.0001)
  }
})
test('legacy hidden tracks become accompaniment for both staves and digits without losing sound notes', () => {
  const score = make([note(50, 0, 1), note(65, 0, 2), note(77, 0, 3)])
  const s = transcribe(score, options, (id) =>
    trackMix({ sheet: id !== 3, digits: id !== 2, labelShift: 12 }),
  )
  assert.deepEqual(
    s.columns[0].treble.map((n) => n.pitch),
    [],
  )
  assert.equal(s.columns[0].numbers[0]?.numberPitch, 62)
  assert.deepEqual([...score.key], [50, 65, 77])
  assert.equal(transcribe(score, options, () => trackMix({ sheet: false })).columns.length, 0)
})
test('numbered degrees include accidental, tonic and octave; steady onsets yield a pulse', () => {
  assert.deepEqual(digit(60, 0), { digit: 1, sharp: false, octave: 0 })
  assert.deepEqual(digit(73, 0), { digit: 1, sharp: true, octave: 1 })
  assert.deepEqual(digit(58, 2), { digit: 5, sharp: true, octave: -1 })
  assert.ok(Math.abs(estimateBeat(Float64Array.from([0, 500, 1000, 1500, 2000])) - 500) < 5)
})
test('at every onset the computed fingertip touches its key, including black keys and compact screens', () => {
  const rows = [48, 52, 55, 63, 66, 70].flatMap((k) => [
    note(k, 300),
    note(k + 2, 700),
    note(k + 5, 1200),
  ])
  const score = make(rows)
  const [lo, hi] = fittedRange(score, () => 0)
  for (const [width, height] of [
    [390, 85],
    [844, 54],
    [1280, 130],
  ]) {
    const layout = new Layout(width, lo, hi)
    for (const side of [1, 2] as const) {
      const plan = planHand(score, side, mix),
        shape = newShape(side)
      for (let d = 0; d < 5; d++)
        for (const e of plan.fingers[d]) {
          poseHand(plan, e.time, layout, height, shape)
          assert.ok(shape.alpha > 0)
          assert.ok(shape.force[d] > 0.98)
          const x = shape.cx + shape.target[d * 2] * shape.unit
          const y = shape.cy + shape.target[d * 2 + 1] * shape.depthUnit
          assert.ok(Math.abs(x - layout.byKey[e.key].center) < 0.01)
          assert.equal(layout.hit(x, y, height), e.key)
          const earlier = shape.joints.slice()
          poseHand(plan, 70, layout, height, shape)
          poseHand(plan, e.time, layout, height, shape)
          assert.deepEqual(shape.joints, earlier)
        }
    }
  }
})
test('input compensation cannot deadlock a waiting chord', () => {
  const p = new Practice(
    [
      { index: 0, key: 60, time: 500 },
      { index: 1, key: 64, time: 500 },
    ],
    { ...drill, offset: 240, window: 90 },
  )
  p.advance(500, 500)
  p.press(60, 500, 740)
  assert.ok(p.waiting)
  p.press(64, 500, 745)
  assert.equal(p.points, 100)
  assert.ok(p.done)
})
test('per-song meter, melody selection and new track settings validate on reload', () => {
  const p = profile({
    settings: {
      keyAudio: false,
      songAudio: true,
      reduction: 'sparse',
      sheet: 'both',
      numberMode: 'separate',
    },
    meters: { 'jp-12': { beats: 3, bpm: 97, tonic: 3 }, invalid: {} },
    melodies: { 'jp-12': 0, 'jp-34': -1 },
    mixes: { 'jp-12': { 3: { route: 'left', sheet: false } } },
  })
  assert.deepEqual(p.meters, { 'jp-12': { beats: 3, bpm: 97, tonic: 3, useMeter: true, beatUnit: 4 } })
  assert.deepEqual(p.melodies, { 'jp-12': 0 })
  assert.equal(p.mixes['jp-12'][3].route, 'left')
  assert.equal('sheet' in p.mixes['jp-12'][3], false)
  assert.equal(p.settings.keyAudio, false)
  assert.equal(p.settings.numberMode, 'separate')
})
