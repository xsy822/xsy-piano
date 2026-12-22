import test from 'node:test'
import assert from 'node:assert/strict'
import { Layout, keyboardPitch, shortcut } from '../app/src/music/keyboard'

test('one pointer event traverses every white key in either direction', () => {
  const k = new Layout(884)
  const whites = k.white.map((n) => n.key)
  assert.deepEqual(k.glide(1, 90, 883, 90, 100), whites.slice(1))
  assert.deepEqual(k.glide(883, 100, 1, 100, 100), whites.reverse().slice(1))
  assert.deepEqual(k.glide(1, 70, -2, 70, 100), [undefined])
  assert.deepEqual(k.glide(-2, 70, 1, 70, 100), [21])
})
test('hit testing integrates actual black key width and height along the path', () => {
  const k = new Layout(800, 60, 72)
  assert.deepEqual(k.glide(50, 10, 750, 10, 100), [61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72])
  assert.deepEqual(k.glide(98, 90, 98, 2, 100), [61])
  assert.deepEqual(k.glide(95, 44, 95, 88, 100), [60])
  assert.deepEqual(k.glide(96, 62, 101, 62, 100), [62])
  assert.deepEqual(k.glide(82, 10, 110, 15, 100), [])
  assert.deepEqual(k.glide(45, 95, 170, 30, 100), [62, 61, 62, 63])
})
test('combined keyboard mappings are reversible, bounded and retain traditional A/W', () => {
  const extras: Record<string, string> = {
    ';': 'Semicolon',
    "'": 'Quote',
    '[': 'BracketLeft',
    ']': 'BracketRight',
    '-': 'Minus',
    '=': 'Equal',
  }
  for (const map of ['classic', 'split'] as const) {
    let count = 0
    for (let n = 21; n <= 108; n++) {
      const k = shortcut(n, 4, map)
      if (!k) continue
      const code = extras[k] || (/^[0-9]$/.test(k) ? 'Digit' : 'Key') + k
      assert.equal(keyboardPitch(code, 4, map), n)
      count++
    }
    assert.equal(count, map === 'classic' ? 30 : 32)
  }
  assert.equal(keyboardPitch('Digit1', 4), 48)
  assert.equal(keyboardPitch('KeyZ', 4, 'split'), 48)
  assert.equal(keyboardPitch('KeyQ', 4, 'split'), 60)
  assert.equal(keyboardPitch('BracketRight', 7, 'split'), null)
  assert.equal(keyboardPitch('Digit2', 0), null)
})
