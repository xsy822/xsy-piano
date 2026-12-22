import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeMidi } from 'midi-file'
import {
  readBinary,
  encodeLegacy,
  convertMidi,
  identityPayload,
  mergeAnnotations,
  type LegacyNote,
} from '../app/src/music/codec'
import { BeatGrid, validateTiming, type Timing } from '../app/src/music/timing'
import { rhythmFor } from '../app/src/music/rhythm'
import { prepare } from '../app/src/music/score'
import { settings, trackMix, profile } from '../app/src/data/profile'
import { localId } from '../app/src/data/storage'
import { digit, transcribe, positionAt, timeAt } from '../app/src/music/notation'
import { applyKeys, doName, keyAt, setKeyEdit, planKeys } from '../app/src/music/key-plan'
import { sourceFor, withAccompaniment } from '../app/src/music/projection'
import { targets } from '../app/src/music/practice'
import { AttackPlanner } from '../app/src/audio/attacks'
import { RollIndex } from '../app/src/visual/roll-index'
import { planHand } from '../app/src/visual/hand-motion'

const row = (note: number, ms: number, duration = 360, track = 1, velocity = 86): LegacyNote => ({
  note,
  start_time: ms * 1000,
  duration: duration * 1000,
  track,
  velocity,
})
const tempo: Timing = { tempos: [[0, 500000]], meters: [[0, 4, 4]] }
const raw = (rows: LegacyNote[], timing: Timing | undefined = tempo) =>
  readBinary(encodeLegacy(rows, timing))
const mix = () => trackMix()
const cfg = settings({ sheet: 'both', numberMode: 'adaptive', keyPolicy: 'stable' })
const projection = { mode: 'adaptive', bpm: 0, labels: {}, fallback: 0 } as const
function pulses(v: number[], step: number, shift = 0) {
  return readBinary(
    encodeLegacy(
      Array.from({ length: v.length * 12 }, (_, i) =>
        row(60, i * step + shift, step * 0.9, 1, v[i % v.length]),
      ),
    ),
  )
}
test('legacy pulses distinguish simple, compound, irregular and unknown groupings', () => {
  for (const [v, step, beats, unit] of [
    [[110, 65], 500, 2, 4],
    [[110, 65, 65], 500, 3, 4],
    [[110, 70, 85, 70], 500, 4, 4],
    [[115, 67, 66, 92, 66], 500, 5, 4],
    [[110, 65, 65, 94, 65, 65], 250, 6, 8],
    [[110, 65, 65, 90, 65, 65, 86, 65, 65], 250, 9, 8],
  ] as const) {
    const notes = pulses([...v], step)
    const choice = rhythmFor(notes)
    assert.equal(choice.source, 'estimate')
    const m = choice.grid.meter(0)
    assert.deepEqual([m.beats, m.unit], [beats, unit])
    assert.equal(rhythmFor(notes), choice)
    const manual = rhythmFor(notes, { useMeter: false, beatUnit: 8, beats: 7 })
    assert.equal(manual.source, 'manual')
    assert.equal(manual.grid.meter(0).length, 3.5)
    assert.equal(manual.beatMs, choice.beatMs)
  }
  assert.equal(rhythmFor(pulses([80, 80, 80], 500)).source, 'reference')
  const pickup = rhythmFor(pulses([110, 65, 65], 500, 250))
  assert.equal(pickup.grid.bar(0.6), 0.5)
  const notes = pulses([110, 65, 65], 500)
  notes.timing = tempo
  assert.equal(rhythmFor(notes).grid.meter(0).beats, 4)
  assert.equal(rhythmFor(notes, { forceEstimate: true }).grid.meter(0).beats, 3)
})
test('a repeated low bass and two close dyads resolve the triple pulse even when melody attacks conceal it', () => {
  const rows = Array.from({ length: 12 }, (_, bar) => {
    const start = bar * 2400
    return [
      row(53 + (bar % 2), start, 350, 2),
      ...[800, 1600].flatMap((ms) => [row(55, start + ms, 340, 2), row(59, start + ms, 290, 2)]),
      ...Array.from({ length: 6 }, (_, i) => row(67 + i, start + i * 400, 260)),
    ]
  }).flat()
  const r = rhythmFor(readBinary(encodeLegacy(rows)))
  assert.equal(r.grid.meter(0).beats, 3)
  assert.equal(r.grid.meter(0).unit, 4)
  assert.equal(r.beatMs, 800)
})
test('accompaniment is excluded before ranking even with a saved lead track or melody pin', () => {
  const rows = Array.from({ length: 20 }, (_, i) => [
    row(52 + (i % 4), i * 480, 380, 1),
    row(72 + (i % 6), i * 480, 390, 2),
  ]).flat()
  const tracks = { 1: { route: 'left', transpose: 0 }, 2: { route: 'off', transpose: 0 } } as const
  const conf = (id: number) => trackMix(tracks[id as keyof typeof tracks])
  for (const mode of ['highest', 'lowest', 'voices', 'melody', 'adaptive', 'separate'] as const) {
    const score = prepare(raw(rows), {
      tracks,
      melodyTrack: 2,
      voiceTracks: [2, 1],
      line: { detail: 'balanced', pins: { 1: 1 } },
      projection: { ...projection, mode },
    })
    assert.equal(score.melody, 1)
    const sheet = transcribe(score, { ...cfg, numberMode: mode }, conf)
    const notes = sheet.columns.flatMap((c) => [...c.treble, ...c.bass])
    assert.ok(notes.length > 8, mode)
    assert.ok(
      notes.every((n) => score.track[n.index] === 1),
      mode,
    )
    assert.ok(!score.finger.some((f, i) => !!f && score.track[i] === 2), mode)
    assert.ok(!score.line!.some((f, i) => !!f && score.track[i] === 2), mode)
    assert.ok(!score.projection!.some((f, i) => !!f && score.track[i] === 2), mode)
    assert.equal(score.time.length, rows.length)
  }
})

test('an early meter change is visible before the preceding 4/4 bar would end', () => {
  const grid = new BeatGrid(
    500,
    4,
    4,
    [
      [0, 500000],
      [1600, 250000],
    ],
    [
      [0, 4, 4],
      [1000, 6, 8],
    ],
  )
  const bars: number[] = []
  grid.barlines(90, 1300, (ms, m) => {
    bars.push(ms)
    assert.equal(m?.unit, 8)
  })
  assert.deepEqual(bars, [1000])
  assert.equal(grid.group(2.5), 2)
  assert.equal(grid.group(3), 2)
  assert.equal(grid.group(3.5), 3.5)
  assert.equal(grid.group(4.5), 3.5)
  assert.equal(grid.bar(5), 5)
  assert.equal(grid.durationAt(1600), 250)
  const irregular = new BeatGrid(500, 7, 8)
  assert.deepEqual(
    [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((q) => irregular.group(q)),
    [0, 0, 1, 1, 2, 2, 2, 3.5],
  )
  assert.equal(new BeatGrid(500, 3, 8).group(1), 0)
})
test('MIDI defaults are marked, explicit key changes survive conversion and legacy song IDs stay intact', async () => {
  const midi = writeMidi({
    header: { format: 0, numTracks: 1, ticksPerBeat: 480 },
    tracks: [
      [
        { type: 'keySignature', key: -2, scale: 1, deltaTime: 0 },
        { type: 'noteOn', noteNumber: 62, channel: 0, velocity: 78, deltaTime: 0 },
        { type: 'keySignature', key: 2, scale: 0, deltaTime: 240 },
        { type: 'noteOff', noteNumber: 62, channel: 0, velocity: 0, deltaTime: 240 },
      ],
    ],
  })
  const data = convertMidi(Uint8Array.from(midi))
  const score = readBinary(data)
  assert.deepEqual(score.timing?.signatures, [
    [0, -2, 1],
    [250, 2, 0],
  ])
  assert.equal(score.timing?.implicitMeter, true)
  assert.equal(score.timing?.implicitTempo, true)
  assert.equal(rhythmFor(score).source, 'reference')
  const legacy = identityPayload(data)
  assert.deepEqual(readBinary(legacy).timing, {
    ...tempo,
    parts: { 1: { channel: 0, name: '', programs: [] } },
  })
  assert.equal(await localId(data), await localId(legacy))
  const old = encodeLegacy([{ ...row(62, 0, 500, 1, 78), keyUp: 180000 }], readBinary(legacy).timing)
  assert.equal(await localId(old), await localId(data))
  for (const upgraded of [mergeAnnotations(old, data), mergeAnnotations(data, old)]) {
    const restored = readBinary(upgraded)
    assert.equal(restored.keyMicros?.[0], 180000)
    assert.deepEqual(restored.timing, score.timing)
    assert.equal(await localId(upgraded), await localId(data))
  }
  for (const signatures of [
    [[0, 8, 0]],
    [[0, 1, -1]],
    [
      [1, 1, 0],
      [0, 1, 1],
    ],
    [
      [0, 2, 1],
      [0, 1, 0],
    ],
  ])
    assert.throws(() => validateTiming({ ...tempo, signatures }))
  assert.throws(() => validateTiming({ ...tempo, implicitMeter: 1 }))
})
test('legato spacing for repeated staccato attacks is printed without changing sounds or fast runs', () => {
  const rows = Array.from({ length: 16 }, (_, i) => row(i % 2 ? 80 : 50, i * 500, 45))
  const notes = raw(rows)
  const score = prepare(notes, { projection: { ...projection, mode: 'highest' } })
  const times = score.time.slice(),
    durations = score.length.slice()
  const played = transcribe(score, settings({ sheet: 'both', rhythmStyle: 'played' }), mix)
  const readable = transcribe(score, settings({ sheet: 'both' }), mix)
  const staff = transcribe(score, settings({ sheet: 'staff' }), mix)
  assert.ok(played.columns.every((c) => c.numbers[0]?.value === 0.125))
  assert.equal(readable.columns.length, rows.length)
  for (const [i, c] of readable.columns.entries()) {
    assert.equal(c.numbers[0]?.value, 1)
    assert.equal((c.bass[0] ?? c.treble[0]).value, 1)
    assert.equal((staff.columns[i].bass[0] ?? staff.columns[i].treble[0]).value, 1)
  }
  assert.deepEqual(score.time, times)
  assert.deepEqual(score.length, durations)
  const fast = prepare(raw(rows.map((r, i) => ({ ...r, start_time: i * 62500 }))))
  const run = transcribe(fast, settings({ sheet: 'both' }), mix)
  assert.ok(run.columns.every((c) => c.numbers[0]?.value === 0.125))
  const spaced = transcribe(
    prepare(raw([row(60, 0, 45), row(62, 2300, 45)])),
    settings({ sheet: 'both' }),
    mix,
  )
  assert.ok(spaced.columns.every((c) => c.numbers[0]?.value === 0.125))
})
function changes() {
  const notes = Array.from({ length: 64 }, (_, i) =>
    row([60, 62, 64, 65, 67, 69, 71, 72][i % 8] + (i >= 32 ? 2 : 0), i * 500),
  )
  return prepare(
    raw(notes, {
      ...tempo,
      signatures: [
        [0, 0, 0],
        [16000, 2, 0],
      ],
    }),
    { projection },
  )
}
test('key planning respects phrase changes, written pitch, rests and seek position', () => {
  const score = changes()
  const sheet = transcribe(score, cfg, mix)
  const plan = sheet.keyPlan!
  assert.deepEqual(
    plan.sections.map((s) => [s.from, s.root]),
    [
      [0, 0],
      [16000, 2],
    ],
  )
  assert.equal(plan.after, 0)
  assert.equal(plan.before, 8)
  assert.equal(keyAt(plan, 15999.99), 0)
  assert.equal(keyAt(plan, 16000), 1)
  assert.equal(doName(plan.sections[1].root, 1), 'E♭')
  assert.equal(sheet.columns.filter((c) => c.modulation).length, 1)
  assert.ok(sheet.columns.every((c) => !c.numbers[0] || !digit(c.numbers[0].pitch, c.root!).sharp))
  assert.ok(sheet.columns[32].pos - sheet.columns[31].pos >= 13)
  const cropped = sheet.columns.slice(37).map((c) => ({ ...c, modulation: false, pos: 0 }))
  applyKeys(cropped, plan)
  assert.equal(cropped[0].pos, 0)
  assert.equal(cropped[0].root, 2)
  for (let ms = 0; ms < score.end; ms += 101)
    assert.ok(Math.abs(timeAt(sheet, positionAt(sheet, ms)) - ms) < 1e-4)
  const excerpt = transcribe(score, cfg, mix, { has: (i) => i >= 34 && i <= 37, to: 19000 }, plan)
  assert.ok(excerpt.times.every((t) => t < 19000))
  assert.equal(excerpt.keyPlan, plan)
  assert.equal(excerpt.columns[0].root, 2)
  assert.equal(excerpt.columns[0].pos, 0)
  const rawSheet = transcribe(score, { ...cfg, keyPolicy: 'single' }, mix)
  assert.ok(!rawSheet.keyPlan)
  assert.deepEqual(rawSheet.times, sheet.times)
  for (const [i, c] of rawSheet.columns.entries()) assert.deepEqual(c.numbers, sheet.columns[i].numbers)
})
test('a brief decoration cannot switch the key of a song and clear never adds more sharps than stable', () => {
  const notes = Array.from({ length: 120 }, (_, i) =>
    row(i === 60 ? 61 : [60, 62, 64, 65, 67, 69, 71, 72][i % 8], i * 240, 174),
  )
  const score = prepare(raw(notes), { projection: { ...projection, mode: 'highest' } })
  const sheet = transcribe(score, { ...cfg, numberMode: 'highest' }, mix)
  const clear = planKeys(sheet.columns, score, sheet.grid, 'clear', 0)!
  assert.equal(sheet.keyPlan!.sections.length, 1)
  assert.equal(clear.sections.length, 1)
  assert.equal(clear.after, 1)
  let state = 83207
  const rand = () => (state = Math.imul(48271, state) >>> 0) % 12
  for (let trial = 0; trial < 44; trial++) {
    const notes = Array.from({ length: 180 }, (_, i) => row(60 + rand(), i * 250, 190))
    const score = prepare(raw(notes), { projection: { ...projection, mode: 'highest' } })
    const sheet = transcribe(score, { ...cfg, numberMode: 'highest' }, mix)
    const stable = sheet.keyPlan!
    const clear = planKeys(sheet.columns, score, sheet.grid, 'clear', 0)!
    assert.ok(clear.after <= stable.after && stable.after <= stable.before)
    assert.equal(clear.total, 180)
  }
})
test('manual tonal boundaries survive whole-score transposition, backup and interval overwrite', () => {
  const orig = [{ from: 1000, to: 9000, root: 4 }]
  const split = setKeyEdit(orig, { from: 4200, to: 7400, root: 2 })
  assert.deepEqual(split, [
    { from: 1000, to: 4200, root: 4 },
    { from: 4200, to: 7400, root: 2 },
    { from: 7400, to: 9000, root: 4 },
  ])
  assert.equal(setKeyEdit(split, { from: 1200, to: 1200, root: 1 }), split)
  const score = changes()
  const moved = transcribe(score, cfg, () => trackMix({ transpose: 5, labelShift: 5 }), undefined, split)
  assert.equal(moved.columns.find((c) => c.time === 1500)?.root, 9)
  assert.equal(moved.columns.find((c) => c.time === 5000)?.root, 7)
  assert.equal(moved.columns.find((c) => c.time === 7500)?.root, 9)
  const id = 'jp-4'
  const restored = profile({
    settings: {
      keyPolicy: 'clear',
      rhythmStyle: 'played',
      syncSource: 'numbers',
      expandedGroups: { 'key-edit': true, rhythm: true, broken: 4 },
    },
    keyEdits: {
      [id]: [...split, { from: 8800, to: 9700, root: 6 }, { from: 9000, to: 9600, root: 12 }],
      'bad id': orig,
    },
    meters: { [id]: { forceEstimate: true } },
  })
  assert.deepEqual(restored.keyEdits, { [id]: split })
  assert.equal(restored.settings.keyPolicy, 'clear')
  assert.equal(sourceFor(restored.settings), 'numbers')
  assert.equal(restored.meters[id].forceEstimate, true)
  assert.deepEqual(restored.settings.expandedGroups, { 'key-edit': true, rhythm: true })
  assert.deepEqual(profile(JSON.parse(JSON.stringify(restored))).keyEdits, restored.keyEdits)
})
test('a projected part drives both renderers and the optional audio filter without mutating ensemble events', () => {
  const rows = Array.from({ length: 32 }, (_, i) => [
    row(47 + (i % 3), 500 * i, 380, 1),
    row(62, 500 * i, 320, 2),
    row(74 + (i % 3), 500 * i, 360, 3),
  ]).flat()
  for (const mode of ['adaptive', 'highest', 'lowest', 'voices', 'separate', 'melody'] as const) {
    const score = prepare(raw(rows), { projection: { ...projection, mode }, voiceTracks: [3, 1] })
    const options = { ...cfg, numberMode: mode }
    const sheet = transcribe(score, options, mix)
    const single = transcribe(score, { ...options, sheet: 'staff' }, mix)
    const numbers = transcribe(score, { ...options, sheet: 'jianpu' }, mix)
    const ordered = (events: number[]) => events.sort((a, b) => a - b)
    const indices = ordered(sheet.columns.flatMap((c) => c.numbers.flatMap((n) => (n ? [n.index] : []))))
    assert.ok(indices.length)
    if (mode === 'separate')
      for (const col of sheet.columns)
        for (const [lane, n] of col.numbers.entries()) if (n) assert.equal(n.hand, 2 - lane)
    const chosen = targets(
      score,
      { part: 'numbers', guide: 'wait', window: 140, speed: 1, from: 0, to: score.end, offset: 0 },
      mix,
    )
    assert.ok(chosen.length)
    assert.deepEqual(
      chosen.map((n) => n.index),
      indices.filter((i) => !!score.playable[i]),
    )
    assert.deepEqual(
      ordered(single.columns.flatMap((c) => [...c.treble, ...c.bass].map((n) => n.index))),
      indices,
    )
    assert.deepEqual(
      ordered(numbers.columns.flatMap((c) => c.numbers.flatMap((n) => (n ? [n.index] : [])))),
      indices,
    )
    for (const h of [1, 2] as const)
      for (const path of planHand(score, h, mix).fingers)
        for (const n of path) assert.ok(indices.includes(n.index))
    const attacks = (only?: Uint8Array) => {
      const occurred: number[] = []
      new AttackPlanner().play(
        score,
        0,
        rows.length,
        1,
        mix,
        { only, local: true, output: false },
        (a) => occurred.push(a.i),
      )
      return occurred
    }
    assert.equal(attacks().length, rows.length)
    assert.deepEqual(attacks(score.projection), indices)
    const roll = new RollIndex(score, mix, { horizon: 5000, lightweight: false, only: score.projection })
    const visible: number[] = []
    roll.visit(0, score.end, (i) => visible.push(i))
    assert.deepEqual(ordered(visible), indices)
    assert.ok(
      indices.every((i) =>
        mode === 'lowest' ? score.track[i] === 1 : mode === 'highest' ? score.track[i] === 3 : true,
      ),
    )
  }
  const one = prepare(raw(rows), {
    voiceTracks: [3, 1],
    projection: { ...projection, mode: 'voices' },
    tracks: { 3: { route: 'off', transpose: 0 } },
  })
  const selected = transcribe(one, { ...cfg, numberMode: 'voices' }, mix)
  assert.deepEqual(selected.voiceTracks, [1])
  assert.equal(selected.lines, 1)
  assert.ok(selected.columns.every((c) => one.track[c.numbers[0]!.index] === 1))
  assert.equal(sourceFor(cfg), 'numbers')
  assert.equal(sourceFor({ ...cfg, sheet: 'staff' }), 'numbers')
  assert.equal(sourceFor({ ...cfg, sheet: 'off' }), 'numbers')
  assert.equal(sourceFor(settings({ ...cfg, syncSource: 'hands' })), 'hands')
  assert.equal(sourceFor(cfg, true), 'practice')
  assert.equal(sourceFor({ ...cfg, part: 'numbers' }, true), 'numbers')
  assert.equal(sourceFor({ ...cfg, sheet: 'both', numberMode: 'highest' }), 'numbers')
  assert.equal(sourceFor({ ...cfg, sheet: 'staff', numberMode: 'highest' }), 'numbers')
})

test('crossed, all-left and all-right assignments stay on the chosen staff at any octave', () => {
  const rows = Array.from({ length: 8 }, (_, i) => [
    row(40 + i, 500 * i, 350, 1),
    row(83 + i, 500 * i, 350, 2),
  ]).flat()
  for (const left of ['left', 'right'] as const)
    for (const high of ['left', 'right'] as const) {
      const tracks = { 1: { route: left, transpose: 0 }, 2: { route: high, transpose: 0 } }
      const mix = (i: number) => trackMix(tracks[i as 1 | 2])
      for (const numberMode of ['separate', 'piano', 'voices', 'adaptive'] as const) {
        const score = prepare(raw(rows), {
          tracks,
          followHands: numberMode === 'piano',
          projection: numberMode === 'piano' ? undefined : { ...projection, mode: numberMode },
        })
        for (const sheet of ['staff', 'both'] as const) {
          const written = transcribe(score, { ...cfg, numberMode, sheet }, mix)
          assert.ok(written.columns.length >= 6)
          let count = 0
          for (const c of written.columns) {
            for (const [part, notes] of [
              ['right', c.treble],
              ['left', c.bass],
            ] as const)
              for (const n of notes) {
                count++
                assert.equal(mix(score.track[n.index]).route, part)
                assert.equal(n.hand, part === 'right' ? 2 : 1)
              }
            if (sheet === 'both' && (numberMode === 'piano' || numberMode === 'separate'))
              for (const [k, n] of c.numbers.entries()) if (n) assert.equal(n.hand, 2 - k)
          }
          assert.ok(count >= 6)
        }
      }
    }
})

test('the melody can keep its own two lines while a second hand accompanies it without adding lesson targets', () => {
  const s = settings({ sheet: 'jianpu', numberMode: 'adaptive', syncSource: 'hands' })
  assert.equal(s.numberMode, 'adaptive')
  assert.ok(withAccompaniment(s))
  assert.ok(!withAccompaniment(s, true))
  assert.ok(!withAccompaniment({ ...s, melodyHands: 'score' }))
  const rows = Array.from({ length: 28 }, (_, i) => [
    row(42 + (i % 4), i * 480, 330, 1, 48),
    row(72 + (i % 5), i * 480, 430, 2, 106),
    row(61, i * 480, 250, 3, 40),
  ]).flat()
  const tracks = {
    1: { route: 'left', transpose: 0 },
    2: { route: 'right', transpose: 0 },
    3: { route: 'off', transpose: 0 },
  } as const
  const line = prepare(raw(rows), { tracks, projection })
  const duet = prepare(raw(rows), { tracks, projection: { ...projection, accompaniment: true } })
  assert.deepEqual(duet.projection, line.projection)
  assert.ok(duet.finger.some((v, i) => v && duet.hand[i] === 1 && !duet.projection![i]))
  assert.ok(!duet.finger.some((v, i) => v && duet.track[i] === 3))
  assert.ok(duet.projection!.every((v, i) => !v || duet.finger[i]))
  const scoreA = transcribe(line, s, mix),
    scoreB = transcribe(duet, s, mix)
  assert.equal(scoreB.lines, 1)
  assert.deepEqual(scoreA.columns, scoreB.columns)
  assert.deepEqual(scoreA.keyPlan, scoreB.keyPlan)
  assert.equal(
    targets(
      duet,
      { part: 'line', guide: 'wait', speed: 1, window: 80, offset: 0, from: 0, to: duet.end },
      mix,
    ).length,
    line.projection!.filter(Boolean).length,
  )
})

test('multi-voice rows retain order, independent rhythms and the highest note on each enabled track', () => {
  const chosen = [3, 2, 7, 6, 4, 5, 1, 8]
  const rows = Array.from({ length: 9 }, (_, i) =>
    chosen.flatMap((track, k) =>
      k === 2 ? [] : [row(51 + k * 4, i * 400, 75, track), row(54 + k * 4, i * 400, 75, track)],
    ),
  ).flat()
  const persisted = profile({
    voiceTracks: { 'jp-12': [...chosen, 1, 99, -1, 6] },
    settings: { numberMode: 'voices', voiceHands: 'both', sheet: 'jianpu' },
  })
  assert.deepEqual(persisted.voiceTracks['jp-12'], [...chosen, 99])
  const take = prepare(raw(rows), {
    voiceTracks: persisted.voiceTracks['jp-12'],
    tracks: { 2: { transpose: 0, route: 'off' } },
    projection: { ...projection, mode: 'voices', accompaniment: true },
  })
  const sheet = transcribe(take, persisted.settings, mix)
  assert.equal(sheet.lines, 6)
  assert.deepEqual(sheet.voiceTracks, [3, 6, 4, 5, 1, 8])
  assert.equal(sheet.columns.length, 9)
  for (const c of sheet.columns)
    assert.deepEqual(
      c.numbers.map((n) => n?.pitch),
      [54, 66, 70, 74, 78, 82],
    )
  assert.ok(withAccompaniment(persisted.settings))
})
