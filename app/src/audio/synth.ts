import { Samples } from './samples'
import { voiceBank } from './voices'
import { clamp, type SampleBank } from '../music/model'

type Voice = {
  node: AudioScheduledSourceNode
  gain: GainNode
  start: number
  stop: number
  live: boolean
}
export class Synth {
  private context?: AudioContext
  private master?: GainNode
  private channels = new Map<number, GainNode>()
  private samples?: Samples
  private voices = new Set<Voice>()
  // A slot can be reused at a future attack. Keep the earlier source reachable
  // until then so a pause or seek can still silence it.
  private retiring = new Set<Voice>()
  private volume = 0.65
  private timbres?: ReturnType<typeof voiceBank>
  banks: SampleBank[] = []
  stats = { played: 0, limited: 0, synthetic: 0, maximum: 0 }
  constructor(private warn: (text: string) => void) {}
  get current() {
    return this.context?.currentTime ?? 0
  }
  get active() {
    return this.voices.size
  }
  prepare() {
    if (!this.context) {
      const ctx = (this.context = new AudioContext({ latencyHint: 'interactive' }))
      const master = (this.master = ctx.createGain())
      master.gain.value = this.volume
      const compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -16
      compressor.knee.value = 12
      compressor.ratio.value = 5
      compressor.attack.value = 0.004
      compressor.release.value = 0.18
      master.connect(compressor).connect(ctx.destination)
      this.samples ??= new Samples(ctx, this.warn)
      this.samples.banks = this.banks
      this.timbres = voiceBank(ctx)
    }
    return this.context
  }
  async unlock() {
    const context = this.prepare()
    if (context.state !== 'running') await context.resume()
  }
  setVolume(value: number) {
    this.volume = value
    this.master?.gain.setTargetAtTime(value, this.current, 0.018)
  }
  level(track: number, volume: number) {
    this.channels.get(track)?.gain.setTargetAtTime(volume, this.current, 0.012)
  }
  resetChannels() {
    for (const channel of this.channels.values()) channel.disconnect()
    this.channels.clear()
  }
  private output(track: number | undefined, volume: number) {
    if (track === undefined) return this.master!
    let channel = this.channels.get(track)
    if (!channel) {
      channel = this.context!.createGain()
      channel.gain.value = volume
      channel.connect(this.master!)
      this.channels.set(track, channel)
    }
    return channel
  }
  warm(bank: number, key: number) {
    if (!this.samples && this.banks.length && typeof OfflineAudioContext !== 'undefined') {
      // Decode short attack samples before the first gesture. No audio device
      // opened, no silent stream running in the background.
      try {
        this.samples = new Samples(new OfflineAudioContext(1, 1, 44100), this.warn)
        this.samples.banks = this.banks
      } catch {
        // The live audio context will retry after a gesture on limited devices.
        return
      }
    }
    return this.samples?.load(bank, key)
  }
  note(
    bank: number,
    key: number,
    velocity: number,
    start: number,
    duration: number,
    tail: number,
    live = false,
    elapsed = 0,
    track?: number,
    volume = 1,
  ) {
    const ctx = this.context
    if (!ctx || key < 0 || key > 127 || velocity <= 0) return
    start = Math.max(start, ctx.currentTime)
    const sample = this.samples!.lookup(bank, key)
    const offset = sample ? elapsed * sample.rate : 0
    if (sample && offset >= sample.buffer.duration) return
    if (this.voices.size >= 96) {
      let victim: Voice | undefined
      for (const voice of this.voices) {
        // Playback must never steal a live key or a scheduled attack. Slots
        // are on the audio timeline, not the time the scheduler wakes up.
        if (voice.live || voice.start + 0.048 > start) continue
        if (!victim || voice.start < victim.start) victim = voice
        if (voice.stop <= start) {
          victim = voice
          break
        }
      }
      if (!victim && live) victim = this.voices.values().next().value
      if (!victim) {
        this.stats.limited++
        return
      }
      this.cut(victim, 0.018, Math.max(start, victim.start + 0.038))
      this.retire(victim)
    }
    const gain = ctx.createGain()
    let node: AudioScheduledSourceNode
    const voiceShape = sample ? undefined : this.timbres!(bank)
    if (sample) {
      const source = ctx.createBufferSource()
      source.buffer = sample.buffer
      source.playbackRate.value = sample.rate
      node = source
    } else {
      const source = ctx.createOscillator()
      source.setPeriodicWave(voiceShape!.wave)
      source.frequency.value = 440 * 2 ** ((key - 69) / 12)
      node = source
      this.stats.synthetic++
    }
    const level = Math.pow(clamp(velocity / 127, 0, 1.6), 1.25) * (sample ? 0.68 : 0.12)
    const release = start + Math.max(0.03, duration)
    const stop = release + tail + 0.055
    gain.gain.setValueAtTime(0.00001, start)
    const attack = voiceShape ? Math.min(voiceShape.attack, (release - start) * 0.55) : 0.004
    const resumedLevel = voiceShape ? level * Math.exp(-elapsed / voiceShape.decay) : level
    gain.gain.linearRampToValueAtTime(resumedLevel, start + attack)
    if (voiceShape) gain.gain.setTargetAtTime(0.00001, start + attack, voiceShape.decay)
    gain.gain.setTargetAtTime(0.00001, release, (tail + 0.035) / 5)
    node.connect(gain).connect(this.output(track, volume))
    const voice = { node, gain, start, stop, live }
    this.voices.add(voice)
    this.stats.played++
    this.stats.maximum = Math.max(this.stats.maximum, this.active)
    node.onended = () => {
      this.voices.delete(voice)
      this.retiring.delete(voice)
      node.disconnect()
      gain.disconnect()
    }
    if (sample && offset > 0) (node as AudioBufferSourceNode).start(start, offset)
    else node.start(start)
    node.stop(stop)
    if (live)
      return () => this.cut(voice, Math.max(0.065, tail), Math.max(this.current, voice.start + 0.038))
  }
  private retire(voice: Voice) {
    this.voices.delete(voice)
    this.retiring.add(voice)
  }
  private cut(voice: Voice, fade: number, now = this.current) {
    if (!this.voices.has(voice) && !this.retiring.has(voice)) return
    if (now >= voice.stop) return
    const gain = voice.gain.gain
    if (voice.start > now) {
      gain.cancelScheduledValues(now)
      gain.setValueAtTime(0, now)
    } else {
      if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now)
      else {
        const v = gain.value
        gain.cancelScheduledValues(now)
        if (now <= this.current) gain.setValueAtTime(v, now)
      }
      gain.setTargetAtTime(0.00001, now, fade / 5)
    }
    voice.stop = Math.min(voice.stop, now + fade)
    voice.node.stop(voice.stop)
  }
  private stopMatching(live: boolean, playback: boolean) {
    const now = this.current
    for (const pool of [this.retiring, this.voices]) {
      for (const voice of pool) {
        if (voice.live ? !live : !playback) continue
        this.cut(voice, 0.032, now)
        if (pool === this.voices) this.retire(voice)
      }
    }
  }
  stopLive() {
    this.stopMatching(true, false)
  }
  stop(live = false) {
    this.stopMatching(live, true)
  }
  dispose() {
    this.stop(true)
    this.resetChannels()
    this.samples?.dispose()
    void this.context?.close()
  }
}
