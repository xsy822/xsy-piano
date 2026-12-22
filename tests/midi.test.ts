import test from 'node:test'
import assert from 'node:assert/strict'
import { MidiPort } from '../app/src/audio/midi'
test('same pitch on separate MIDI channels releases independently and reconnect restores programs', async () => {
  const notes = new Map<string, number>(),
    messages: number[][] = []
  let down = false
  const input = {
    id: 'keyboard',
    state: 'connected',
    name: 'keyboard',
    onmidimessage: null as null | ((e: { data: Uint8Array }) => void),
  }
  const output = {
    id: 'synth',
    state: 'connected',
    name: 'synth',
    send: (data: number[]) => messages.push(data),
  }
  const access = {
    inputs: new Map([[input.id, input]]),
    outputs: new Map([[output.id, output]]),
    onstatechange: null as null | (() => void),
  }
  const port = new MidiPort(
    (src, key) => notes.set(src, key),
    (src) => notes.delete(src),
    (v) => (down = v),
  )
  const midi = (...bytes: number[]) => input.onmidimessage?.({ data: new Uint8Array(bytes) })
  const previous = Object.getOwnPropertyDescriptor(navigator, 'requestMIDIAccess')
  try {
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => access,
    })
    await port.connect()
    port.selectOutput(output.id)
    midi(0x90, 60, 92)
    midi(0x91, 60, 81)
    assert.equal(notes.size, 2)
    midi(0x91, 60, 0)
    assert.deepEqual([...notes.values()], [60])
    midi(0xb0, 64, 127)
    midi(0xb1, 64, 127)
    midi(0xb0, 64, 0)
    assert.equal(down, true)
    midi(0xb0, 123, 0)
    assert.equal(notes.size, 0)
    midi(0x92, 64, 70)
    port.send(60, 90, 150, 10, 42, 1, 3)
    port.send(36, 89, 180, 12, 0, 3, 9)
    assert.deepEqual(messages.slice(0, 4), [
      [0xc3, 41],
      [0x93, 60, 90],
      [0x83, 60, 0],
      [0x99, 36, 89],
    ])
    input.state = output.state = 'disconnected'
    access.onstatechange?.()
    assert.equal(down, false)
    assert.equal(notes.size, 0)
    output.state = 'connected'
    port.selectOutput(output.id)
    port.send(64, 96, 100, 0, 42, 1, 3)
    assert.deepEqual(messages.at(-3), [0xc3, 41])
  } finally {
    port.dispose()
    if (previous) Object.defineProperty(navigator, 'requestMIDIAccess', previous)
    else Reflect.deleteProperty(navigator, 'requestMIDIAccess')
  }
})
