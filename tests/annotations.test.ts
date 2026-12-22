import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trackMix } from '../app/src/data/profile'
import { editableChords } from '../app/src/music/annotations'
import { refitChord } from '../app/src/music/fingering'
import { prepare } from '../app/src/music/score'
import { readBinary, encodeLegacy } from '../app/src/music/codec'

test('manual chord pins reassign free neighbours, preserve mirrored ordering and reject impossible combinations', () => {
  const keys = [60, 64, 67].map((pitch, id) => ({ pitch, id, hand: 2, finger: id + 1, pin: 0 }))
  keys[0].pin = 2
  const fit = refitChord(keys)!
  assert.deepEqual([...fit.values()], [2, 3, 4])
  keys[2].pin = 2
  assert.equal(refitChord(keys), undefined)
  keys[2].pin = 1
  assert.equal(refitChord(keys), undefined)
  keys[0].pin = -5
  keys[1].pin = -3
  keys[2].pin = -1
  assert.deepEqual(
    [...refitChord(keys)!.entries()],
    [
      [2, -1],
      [1, -3],
      [0, -5],
    ],
  )
  keys[0].pitch = 37
  assert.equal(refitChord(keys), undefined)
})
test('unpin restores the entire original chord, even across nearby onset groups and transposed tracks', () => {
  const notes = [60, 64, 67, 69].map((note, i) => ({
    note,
    track: i === 2 ? 2 : 1,
    start_time: i * 12000,
    duration: 180000,
  }))
  const score = prepare(readBinary(encodeLegacy(notes)))
  score.hand.fill(2)
  score.finger.set([1, 2, 3, 1])
  score.playable.fill(1)
  const original = score.finger.slice()
  const mix = (_: string, t: number) => trackMix({ transpose: t === 2 ? 12 : 0 })
  const g = editableChords(score, 'jp-7', mix)
  assert.deepEqual([...g.start], [0, 0, 0, 3])
  assert.equal(g.fit(0, {}, 2), undefined)
  const normal = editableChords(score, 'jp-7', () => trackMix())
  normal.fit(0, {}, 2)!()
  assert.deepEqual([...score.finger], [2, 3, 4, 1])
  assert.equal(normal.fit(1, { 0: 2 }, 2), undefined)
  normal.fit(0, { 0: 2 }, 0)!()
  assert.deepEqual(score.finger, original)
})
