import { reactive } from 'vue'

type Device = { id: string; name: string }
export class MidiPort {
  state = reactive({
    inputs: [] as Device[],
    outputs: [] as Device[],
    input: '',
    output: '',
    ready: false,
  })
  private access?: MIDIAccess
  private input?: MIDIInput
  private output?: MIDIOutput
  private programs = new Map<number, number>()
  private notes = new Set<number>()
  private pedals = new Set<number>()
  private releaseChannel(channel?: number) {
    for (const id of this.notes)
      if (channel === undefined || id >> 7 === channel) {
        this.notes.delete(id)
        this.release('midi-' + id)
      }
    if (channel === undefined) this.pedals.clear()
    else this.pedals.delete(channel)
    this.pedal(this.pedals.size > 0)
  }
  constructor(
    private press: (source: string, key: number, velocity: number) => void,
    private release: (source: string) => void,
    private pedal: (down: boolean) => void,
  ) {}
  async connect() {
    if (!navigator.requestMIDIAccess)
      throw Error('此浏览器不支持 Web MIDI，请使用 HTTPS 或本机的 Edge / Chrome')
    if (!this.access) {
      this.access = await navigator.requestMIDIAccess({ sysex: false })
      this.access.onstatechange = () => this.refresh()
    }
    this.state.ready = true
    this.refresh()
    if (!this.input && this.state.inputs.length) this.selectInput(this.state.inputs[0].id)
  }
  private refresh() {
    if (!this.access) return
    const device = (d: MIDIPort) => ({ id: d.id, name: d.name || d.manufacturer || 'MIDI' })
    this.state.inputs = Array.from(this.access.inputs.values(), device)
    this.state.outputs = Array.from(this.access.outputs.values(), device)
    if (this.input?.state === 'disconnected') this.selectInput('')
    if (this.output?.state === 'disconnected') this.selectOutput('')
  }
  selectInput(id: string) {
    if (this.input) {
      this.input.onmidimessage = null
      this.releaseChannel()
    }
    this.input = this.access?.inputs.get(id)
    this.state.input = this.input?.id ?? ''
    if (this.input)
      this.input.onmidimessage = (event) => {
        if (!event.data) return
        const [status, key, value] = event.data,
          cmd = status & 0xf0,
          channel = status & 15,
          id = channel * 128 + key,
          source = 'midi-' + id
        if (cmd === 0x90 && value > 0) {
          this.notes.add(id)
          this.press(source, key, value)
        } else if (cmd === 0x80 || (cmd === 0x90 && !value)) {
          if (this.notes.delete(id)) this.release(source)
        } else if (cmd === 0xb0 && key === 64) {
          if (value >= 64) this.pedals.add(channel)
          else this.pedals.delete(channel)
          this.pedal(this.pedals.size > 0)
        } else if (cmd === 0xb0 && (key === 120 || key === 123)) this.releaseChannel(channel)
      }
  }
  selectOutput(id: string) {
    this.silence()
    this.output = this.access?.outputs.get(id)
    this.state.output = this.output?.id ?? ''
  }
  send(
    key: number,
    velocity: number,
    duration: number,
    delay: number,
    instrument: number,
    track: number,
    originalChannel?: number,
  ) {
    if (!this.output || this.output.state === 'disconnected' || key < 0 || key > 127) return
    const channel =
      instrument === 0
        ? 9
        : originalChannel != null && originalChannel !== 9
          ? originalChannel
          : (track % 15) + (track % 15 >= 9 ? 1 : 0)
    const now = performance.now() + Math.max(0, delay)
    if (instrument > 0 && this.programs.get(channel) !== instrument) {
      this.output.send([0xc0 + channel, instrument - 1], now)
      this.programs.set(channel, instrument)
    }
    this.output.send([0x90 + channel, key, Math.max(1, Math.min(127, Math.round(velocity)))], now)
    this.output.send([0x80 + channel, key, 0], now + duration)
  }
  silence() {
    if (!this.output || this.output.state === 'disconnected') {
      this.programs.clear()
      return
    }
    ;(this.output as MIDIOutput & { clear?: () => void }).clear?.()
    for (const channel of this.programs.keys()) this.output.send([0xb0 + channel, 123, 0])
    this.output.send([0xb9, 123, 0])
    this.programs.clear()
  }
  dispose() {
    this.selectInput('')
    this.selectOutput('')
    if (this.access) this.access.onstatechange = null
  }
}
