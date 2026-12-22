import test from 'node:test'
import assert from 'node:assert/strict'
import { Ribbon, ScoreClock, visibleRows } from '../app/src/visual/score-clock'
import { settings, trackMix } from '../app/src/data/profile'
import { transcribe, positionAt } from '../app/src/music/notation'
import { prepare } from '../app/src/music/score'
import { readBinary, encodeLegacy } from '../app/src/music/codec'
import { Practice } from '../app/src/music/practice'

test('clock interpolates discrete audio samples at 144 Hz without dropping a step', () => {
  for (const speed of [0.25, 1, 2]) {
    const clock = new ScoreClock()
    let prev = 0
    for (let i = 0; i < 2400; i++) {
      const now = (i * 1000) / 144
      const audio = Math.floor(now / 10) * 10 * speed
      const rendered = clock.sync(audio, now, speed, true)
      assert.ok(Math.abs(rendered - audio) <= 14 * speed)
      if (i) assert.ok(Math.abs(rendered - prev - (1000 / 144) * speed) < 1.1 * speed)
      prev = rendered
    }
    assert.equal(clock.sync(115, 30000, speed, true), 115)
    assert.equal(clock.sync(0, 30004, speed, false), 0)
  }
})

test('staff, hands and notes share frame time, and a short seek or waiting target takes precedence', () => {
  const clock = new ScoreClock()
  const player = { revision: 1, now: 130, moving: true }
  assert.equal(clock.sample(player, 3, 1), 130)
  player.now = 140
  assert.equal(clock.sample(player, 3, 1), 130)
  player.revision++
  player.now = 128
  assert.equal(clock.sample(player, 4, 1), 128)
  const practice = new Practice([{ time: 130, key: 64, index: 0 }], {
    from: 0,
    to: 1400,
    part: 'both',
    speed: 1,
    guide: 'wait',
    offset: 0,
    window: 160,
  })
  for (let now = 10; now < 100; now += 10)
    assert.equal(clock.sample({ ...player, practice, now: 130 }, now, 1), 130)
  practice.waitingSince = 104
  player.moving = false
  assert.equal(clock.sample({ ...player, practice, now: 130 }, 109, 1), 130)
})

test('horizontal camera follows accelerations smoothly and keeps its playhead visible', () => {
  const times = [
    0, 620, 1190, 1710, 1820, 1900, 1980, 2050, 2120, 2190, 2250, 2320, 2440, 2950, 3900, 6550, 6780,
    7130,
  ]
  const raw = times.map((time, i) => ({
    note: 60 + (i % 7),
    track: 1,
    start_time: 1000 * time,
    duration: 100000,
  }))
  const score = prepare(readBinary(encodeLegacy(raw)))
  const sheet = transcribe(score, settings({ sheet: 'jianpu', numberFlow: 'scroll' }), () => trackMix())
  const camera = new Ribbon(sheet)
  for (const width of [21, 75, 110]) {
    for (const speed of [0.5, 1, 2]) {
      let previous = -Infinity
      for (let t = -1300; t < 8200; t += 5) {
        const view = camera.at(t, width, speed)
        const cursor = positionAt(sheet, t) - view
        assert.ok(view >= previous - 1e-6)
        assert.ok(cursor >= -width * 0.18 - 0.001 && cursor <= width * 0.32 + 0.001)
        previous = view
      }
    }
  }
})
test('fixed numbered rows never relocate the line about to be played', () => {
  assert.deepEqual(visibleRows(0, 0, 2), [])
  for (const rows of [2, 3, 4, 5])
    for (let active = 0; active < 25; active++) {
      const current = visibleRows(26, active, rows)
      const next = visibleRows(26, active + 1, rows)
      assert.equal(new Set(current.map((r) => r.slot)).size, rows)
      const upcoming = current.find((r) => r.row === active + 1)
      assert.ok(upcoming)
      assert.deepEqual(
        upcoming,
        next.find((r) => r.row === active + 1),
      )
    }
})

import { fixedLayout, laneCapacity, rowLayers, cueStrength } from '../app/src/visual/score-layout'
test('two melody lines alternate, the new active row never moves and only the retired slot dissolves', () => {
  const opts = settings({ sheet: 'jianpu', numberFlow: 'fixed' })
  for (const waterfall of [true, false])
    for (const notationScale of [0.75, 1, 1.4])
      for (const h of [84, 122, 180, 460]) {
        const info = fixedLayout(1, 900, h, { ...opts, waterfall, notationScale })
        assert.equal(info.rows, 2)
        assert.ok(info.gap >= 5.8)
      }
  assert.equal(fixedLayout(2, 1080, 206, opts).rows, 2)
  assert.equal(fixedLayout(3, 1200, 296, opts).rows, 2)
  assert.equal(laneCapacity(12, 235, opts), 4)
  for (let i = 1; i <= 4; i++) {
    const layers = (t: number, moving = true) => rowLayers(7, i, 2, t, 800, 1, moving)
    for (const time of [0, 30, 80, 100, 130, 172, 300]) {
      const frame = layers(time)
      assert.deepEqual(
        frame.find((x) => x.row === i),
        { row: i, slot: i % 2, opacity: 1 },
      )
      assert.equal(frame.length, 2)
      const part = frame.find((x) => x.row !== i)!
      assert.equal(part.row, time < 86 ? i - 1 : i + 1)
      assert.ok(part.opacity >= 0 && part.opacity <= 1)
    }
    assert.deepEqual(layers(0, false), layers(300))
  }
  assert.ok(cueStrength(100, 1) > cueStrength(220, 1))
  assert.equal(cueStrength(550, 1), 0)
})
