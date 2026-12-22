import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { convertMidi, readBinary } from '../app/src/music/codec'
import { catalogRow } from '../scripts/summary'
import { timbre } from '../app/src/audio/voices'
import { Samples } from '../app/src/audio/samples'

test('all three bundled MIDI examples decode, including one short practice and a full ensemble', () => {
  const examples = ['潮生 · 钢琴', '潮生 · 练习', '潮生']
  const pieces = examples.map((title, i) => {
    const file = new URL('../examples/' + title + '.mid', import.meta.url)
    const notes = readBinary(convertMidi(readFileSync(file)))
    return catalogRow(notes, 'x-a' + (i + 1), title, '演示')
  })
  assert.equal(pieces[1][5], 5)
  assert.equal(pieces[0][6], 2)
  assert.equal(pieces[2][6], 5)
  assert.equal(pieces[2][5], 1612)
  assert.ok(pieces[2][4] > 200_000 && pieces[2][7] > 1)
})

test('the source edition has finite timbres and makes no sample requests', () => {
  const samples = new Samples({} as AudioContext, () => assert.fail('unexpected warning'))
  for (let bank = 0; bank <= 120; bank++) {
    samples.banks[bank] = { id: bank, keys: [], label: '演示' }
    assert.equal(samples.load(bank, 60), undefined)
    assert.equal(samples.lookup(bank, 60), undefined)
    const voice = timbre(bank)
    assert.ok(voice.partials.every(Number.isFinite))
    assert.ok(voice.attack > 0 && voice.decay > 0)
  }
  assert.notDeepEqual(timbre(1), timbre(2))
  assert.deepEqual(timbre(-1), timbre(1))
  assert.deepEqual(timbre(128), timbre(1))
})
