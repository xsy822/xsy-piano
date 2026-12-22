import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { AttackPlanner, scheduleUntil, type Attack } from '../app/src/audio/attacks'
import { Synth } from '../app/src/audio/synth'
import { Impulses, type Impact } from '../app/src/visual/impulses'
import { RollIndex } from '../app/src/visual/roll-index'
import { encodeLegacy, readBinary, type LegacyNote } from '../app/src/music/codec'
import { prepare } from '../app/src/music/score'
import { trackMix } from '../app/src/data/profile'

const note = (note: number, ms: number, track = 1, velocity = 92): LegacyNote => ({
  note,
  start_time: ms * 1000,
  duration: 750000,
  velocity,
  track,
})
const music = (rows: LegacyNote[]) => prepare(readBinary(encodeLegacy(rows)))
const mix = (track: number) => trackMix({ instrument: track })
const local = { local: true, output: false }

test('ordinary unisons sound both timbres, while one key gets one stable colour', () => {
  const score = music([note(60, 0), note(60, 0, 2), note(60, 60), note(60, 60, 2)])
  const out: Attack[] = []
  new AttackPlanner().play(score, 0, 4, 1, mix, local, (a) => out.push(a))
  assert.deepEqual(
    out.map((o) => [o.i, o.bank]),
    [
      [0, 1],
      [1, 2],
      [2, 1],
      [3, 2],
    ],
  )
  const roll = new RollIndex(score, mix, { horizon: 3000, lightweight: false })
  const ends: number[] = []
  roll.visit(0, 1000, (_i, _k, end) => ends.push(end))
  assert.deepEqual(ends, [60, 810])
  const pulses = new Impulses(),
    seen: string[] = []
  const hit = (color: string, priority: number): Impact => ({
    color,
    key: 60,
    velocity: 100,
    x: 120,
    priority,
    pressure: 0,
  })
  const accept = (h: Impact) => seen.push(h.color)
  pulses.add(hit('red', 10))
  pulses.add(hit('blue', 20))
  pulses.flush(500, 20, accept)
  pulses.add(hit('red', 10))
  pulses.flush(516, 20, accept)
  pulses.add(hit('red', 10))
  pulses.flush(700, 20, accept)
  assert.deepEqual(seen, ['blue', 'blue'])
  pulses.reset()
  pulses.add(hit('red', 10))
  pulses.flush(710, 20, accept)
  assert.equal(seen.at(-1), 'red')
})

test('dense attacks preserve the quiet tune and bass and stay stable across scheduler wakes', () => {
  const rows = Array.from({ length: 6 }, (_, i) => [
    ...Array.from({ length: 128 }, (_, j) => note(48 + (j % 28), i * 48)),
    note(31, i * 48, 2, 52),
    note(76 + i, i * 48, 3, 36),
  ]).flat()
  const score = music(rows)
  score.primary.fill(0)
  for (let i = 129; i < rows.length; i += 130) score.primary[i] = 1
  const play = (split: number) => {
    const planner = new AttackPlanner(),
      out: number[] = []
    for (let i = 0; i < rows.length; i += split)
      planner.play(score, i, Math.min(rows.length, i + split), 1, mix, local, (a) => out.push(a.i))
    return out
  }
  const all = play(rows.length)
  assert.deepEqual(play(260), all)
  assert.equal(all.length, 12 * 6)
  for (let i = 129; i < rows.length; i += 130) {
    assert.ok(all.includes(i) && all.includes(i - 1))
    assert.equal(new Set(all.filter((n) => n <= i && n > i - 130).map((n) => score.key[n])).size, 12)
  }
  assert.equal(scheduleUntil(137, 1.5), 108)
})

test('a moving camera never evicts an interior note in a dense roll', () => {
  const score = music(Array.from({ length: 5000 }, (_, i) => note(21 + (i % 88), i)))
  for (const lightweight of [true, false]) {
    const roll = new RollIndex(score, mix, { horizon: 3000, lightweight })
    const visible = (ms: number) => {
      const ids = new Set<number>()
      roll.visit(ms, 3000, (id, _key, end) => {
        assert.ok(end > ms && score.time[id] < ms + 3000)
        ids.add(id)
      })
      return ids
    }
    const a = visible(1000),
      b = visible(1041)
    assert.ok(a.size > 200)
    for (const i of a) if (score.time[i] >= 1041) assert.ok(b.has(i))
    assert.deepEqual(a, visible(1000))
  }
})

test('a dense chord caps emission and separates adjacent jets even after a long pause', () => {
  const jets = new Impulses()
  for (let frame = 0; frame < 2; frame++) {
    const fired: number[] = []
    for (let key = 21; key <= 108; key++)
      jets.add({ key, x: key * 10, velocity: 92, priority: 110 - key, color: 'blue', pressure: 0 })
    jets.flush(500 + frame * 60000, 10, (n, scale) => {
      fired.push(n.key)
      assert.ok(scale < 0.5 && scale > 0)
    })
    assert.equal(fired.length, 6)
    for (let i = 1; i < fired.length; i++) assert.ok(fired[i] - fired[i - 1] >= 2)
  }
})

test('voice stealing is scheduled at the new attack, and pause also cancels retiring sources', () => {
  const sources: { startAt: number; stops: number[] }[] = []
  const connect = (next: unknown) => next
  const param = {
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelAndHoldAtTime() {},
    cancelScheduledValues() {},
  }
  const context = {
    currentTime: 0,
    createGain: () => ({ gain: param, connect }),
    createBufferSource: () => {
      const events = { startAt: -1, stops: [] as number[] }
      sources.push(events)
      return {
        connect,
        playbackRate: { value: 1 },
        start(at: number) {
          events.startAt = at
        },
        stop(at: number) {
          events.stops.push(at)
        },
      }
    },
  }
  const synth = new Synth(() => {})
  Object.assign(synth, {
    context,
    master: {},
    samples: { lookup: () => ({ rate: 1, buffer: { duration: 100 } }) },
  })
  for (let i = 0; i < 96; i++) synth.note(1, 36 + (i % 64), 96, i < 48 ? 0.03 : 0.06, 1, 0.1)
  synth.note(1, 82, 100, 0.065, 1, 0.1)
  assert.equal(synth.stats.limited, 1)
  for (let i = 0; i < 24; i++) synth.note(1, 56 + i, 94, 0.12, 1, 0.1)
  assert.equal(sources.length, 120)
  assert.equal(synth.active, 96)
  assert.equal(sources.filter((s) => s.stops.length > 1).length, 24)
  for (const source of sources) assert.ok(source.stops.at(-1)! >= 0.12)
  context.currentTime = 0.01
  synth.stop()
  assert.equal(synth.active, 0)
  for (const source of sources) assert.ok(source.stops.at(-1)! < 0.043)
})
