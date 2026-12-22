import { Synth } from './synth'
import { AttackPlanner, scheduleUntil } from './attacks'
import { MidiPort } from './midi'
import { lowerBound, clamp, type Mode, type Score } from '../music/model'
import { visible } from '../music/score'
import { bankAt } from '../music/ensemble'
import { Practice, targets } from '../music/practice'
import type { Settings, TrackMix } from '../data/profile'

export interface PlaybackHooks {
  changed: () => void
  ended: (practice?: Practice) => void
  warn: (message: string) => void
  strike: (key: number, hand: number, velocity: number) => void
}
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
export class Transport {
  readonly synth: Synth
  readonly midi: MidiPort
  score?: Score
  audition = false
  get auditionMask() {
    if (this.audition && this.mode === 'listen' && this.score)
      return this.score.accompaniment ? this.score.finger : (this.score.projection ?? this.score.finger)
  }
  mode: Mode = 'listen'
  practice?: Practice
  playing = false
  buffering = false
  loopA?: number
  loopB?: number
  revision = 0
  get moving() {
    return this.playing && this.synth.current > this.anchor && !this.practice?.waiting
  }
  private anchor = 0
  private position = 0
  private rate = 1
  private cursor = 0
  private warmed = 0
  private epoch = 0
  private timer?: ReturnType<typeof setInterval>
  private planner = new AttackPlanner()
  private pressed = new Map<string, { key: number; off?: () => void }>()
  private sustained: (() => void)[] = []
  private pedal = false
  readonly held = new Uint16Array(128)
  constructor(
    private config: () => Settings,
    private mix: (id: number) => TrackMix,
    private hooks: PlaybackHooks,
  ) {
    this.synth = new Synth(hooks.warn)
    this.midi = new MidiPort(
      (id, k, v) => this.press(id, k, v),
      (id) => this.release(id),
      (on) => this.setPedal(on),
    )
  }
  get end() {
    return this.score?.end ?? 0
  }
  get now() {
    if (!this.playing) return this.position
    const pos = this.position + Math.max(0, this.synth.current - this.anchor) * 1000 * this.rate
    if (this.practice?.drill.guide === 'wait' && !this.practice.done)
      return Math.min(pos, this.practice.next.time)
    return pos
  }
  get loop() {
    return this.loopA != null && this.loopB != null
  }
  private get from() {
    return this.loop ? this.loopA! : 0
  }
  private get to() {
    return this.loop ? this.loopB! : this.end
  }
  private resetClock(position: number, preRoll = 0) {
    this.revision++
    this.position = position
    this.anchor = this.synth.current + preRoll
    this.rate = this.config().speed
    this.cursor = this.warmed = this.score
      ? lowerBound(this.score.time, Math.max(this.practice?.drill.from ?? this.from, position))
      : 0
    this.planner.clear()
  }
  setScore(score: Score) {
    this.pause()
    this.synth.resetChannels()
    this.score = score
    this.practice = undefined
    this.loopA = this.loopB = undefined
    this.resetClock(0)
    this.prime()
    this.hooks.changed()
  }
  setMode(mode: Mode) {
    this.pause()
    this.practice = undefined
    this.mode = mode
    if (mode === 'free') this.warmKeyboard()
    if (mode === 'practice') this.resetClock(this.from)
    this.hooks.changed()
  }
  private silence() {
    this.synth.stop()
    this.midi.silence()
  }
  pause() {
    this.epoch++
    this.buffering = false
    if (this.playing) {
      this.position = clamp(this.now, -1800, this.end)
      this.playing = false
      clearInterval(this.timer)
      this.silence()
      this.prime()
      if (this.practice) this.practice.waitingSince = null
    }
    this.hooks.changed()
  }
  restart() {
    this.pause()
    this.practice = undefined
    this.resetClock(this.from)
    this.hooks.changed()
  }
  seek(ms: number) {
    const playing = this.playing
    this.pause()
    this.practice = undefined
    this.resetClock(clamp(ms, this.from, this.to))
    this.prime()
    if (playing) void this.start()
    else this.hooks.changed()
  }
  reconfigure(resetPractice = false) {
    const resume = this.playing
    this.pause()
    if (resetPractice && this.mode === 'practice') {
      this.practice = undefined
      this.resetClock(this.from)
    }
    if (resume) void this.start()
    else this.hooks.changed()
  }
  async toggle() {
    if (this.playing || this.buffering) this.pause()
    else await this.start()
  }
  remix() {
    if (!this.playing) {
      this.prime()
      return
    }
    const pos = this.now
    this.silence()
    this.resetClock(pos, 0.008)
    this.resumeHeld(pos)
    this.tick()
  }
  warmKeyboard() {
    const s = this.config()
    if (!s.keyAudio) return
    const bank = s.master.instrument
    for (const k of [60, 67, 53, 74, 46, 81, 39, 88, 32, 95, 25, 102]) void this.synth.warm(bank, k)
  }
  prime() {
    if (!this.score || this.playing || this.mode === 'free' || !this.config().songAudio) return
    const pos = Math.max(this.position, 0)
    this.warmed = lowerBound(this.score.time, pos)
    this.preload(pos, 3000, 18)
  }
  // Resume within long notes from their sample offset instead of waiting
  // for the next note or attacking the chord again.
  private resumeHeld(position: number) {
    if (position <= 0 || this.practice || !this.score) return
    const score = this.score,
      settings = this.config()
    // A pedal can hold thousands of overlapping notes on a single key.
    // Restart the newest sounding layer per pitch and instrument at a seek.
    const held = new Map<number, number>()
    visible(score, position, 0, score.peak >= 72 ? 512 : 96, (i) => {
      if (
        (this.auditionMask && !this.auditionMask[i]) ||
        held.size >= 60 ||
        score.time[i] >= position ||
        score.time[i] + score.length[i] <= position + 20 * this.rate
      )
        return
      const id = score.track[i],
        m = this.mix(id),
        key = score.key[i] + m.transpose + (m.soundShift ?? 0)
      if (
        key < 0 ||
        key > 127 ||
        !m.volume ||
        (!(settings.songAudio && m.audio) && !(m.midi && this.midi.state.output))
      )
        return
      const bank = bankAt(score.timing?.parts?.[id], score.time[i], m)
      const voice = (score.peak >= 72 ? bank : id) * 128 + key
      if (!held.has(voice)) held.set(voice, i)
    })
    for (const i of held.values()) {
      const id = score.track[i],
        m = this.mix(id),
        key = score.key[i] + m.transpose + (m.soundShift ?? 0)
      const active = (position - score.time[i]) / this.rate
      const duration = Math.min(score.length[i], this.to - score.time[i]) / this.rate - active
      const part = score.timing?.parts?.[id]
      if (settings.songAudio && m.audio)
        this.synth.note(
          bankAt(part, score.time[i], m),
          key,
          score.velocity[i],
          this.anchor,
          duration / 1000,
          m.sustain,
          false,
          active / 1000,
          id,
          m.volume,
        )
      if (m.midi && this.midi.state.output)
        this.midi.send(
          key,
          score.velocity[i] * m.volume,
          duration,
          (this.anchor - this.synth.current) * 1000,
          bankAt(part, score.time[i], m, true),
          id,
          part?.channel,
        )
    }
  }
  private preload(position: number, ms: number, max: number) {
    const score = this.score!
    const jobs: Promise<void>[] = []
    if (!this.config().songAudio) return jobs
    const unique = new Set<number>()
    const mixes = new Map<number, TrackMix>()
    let count = 0
    for (; this.warmed < score.time.length && score.time[this.warmed] <= position + ms; this.warmed++) {
      if (++count > 1200 || unique.size >= max) break
      if (this.auditionMask && !this.auditionMask[this.warmed]) continue
      const i = this.warmed,
        id = score.track[i]
      let track = mixes.get(id)
      if (!track) mixes.set(id, (track = this.mix(id)))
      const key = score.key[i] + track.transpose + (track.soundShift ?? 0)
      if (!track.audio || !track.volume || key < 0 || key > 127) continue
      const bank = bankAt(score.timing?.parts?.[score.track[i]], score.time[i], track)
      const address = bank * 128 + key
      if (unique.has(address)) continue
      unique.add(address)
      const job = this.synth.warm(bank, key)
      if (job) jobs.push(job)
    }
    return jobs
  }
  async start() {
    const score = this.score
    if (!score || this.mode === 'free' || this.buffering || this.playing) return
    const token = ++this.epoch
    this.buffering = true
    this.hooks.changed()
    try {
      await this.synth.unlock()
      if (token !== this.epoch) return
      const s = this.config()
      if (this.position >= this.to || this.practice?.done) {
        this.position = this.from
        this.practice = undefined
      }
      if (this.mode === 'practice' && !this.practice) {
        const drill = {
          part: s.part,
          guide: s.guide,
          speed: s.speed,
          from: Math.max(this.from, this.position),
          to: this.to,
          offset: s.inputOffset,
          window: s.window,
        }
        const notes = targets(score, drill, this.mix)
        if (!notes.length)
          throw Error(
            s.part === 'tracks'
              ? '请在音轨设置里勾选要练习的音轨'
              : '这段没有可练习的音符，请切换声部或调整区间',
          )
        this.practice = new Practice(notes, drill)
        this.position = drill.from - 1350 * s.speed
      }
      this.warmed = lowerBound(
        score.time,
        Math.max(this.practice?.drill.from ?? this.from, this.position),
      )
      // Only wait briefly for the immediate attack on a cold start. Pending
      // samples several bars ahead must never block play or resume.
      const cold = this.preload(Math.max(0, this.position), 100, 8)
      if (cold.length && this.position <= 0) await Promise.race([Promise.all(cold), delay(60)])
      if (token !== this.epoch) return
      this.resetClock(this.position, 0.016 + Math.max(0, s.latency) / 1000)
      this.resumeHeld(this.position)
      this.playing = true
      this.timer = setInterval(() => this.tick(), 24)
      this.tick()
    } catch (e) {
      if (token === this.epoch) this.hooks.warn(e instanceof Error ? e.message : '音频启动失败')
    } finally {
      if (token === this.epoch) {
        this.buffering = false
        this.hooks.changed()
      }
    }
  }
  private tick() {
    if (!this.playing || !this.score) return
    const score = this.score,
      s = this.config(),
      session = this.practice,
      wall = performance.now()
    let pos = this.now
    if (session) {
      pos = session.advance(pos, wall)
      if (session.waiting) {
        this.position = pos
        this.anchor = this.synth.current
      }
    }
    if (session?.done || (!session && pos >= this.to)) {
      if (this.loop && !session) {
        this.silence()
        this.resetClock(this.from, 0.01)
        return
      }
      this.pause()
      if (!session) this.resetClock(0)
      this.hooks.ended(session)
      return
    }
    this.preload(pos, 2400, 12)
    const limit = Math.min(
      this.to,
      scheduleUntil(pos + (152 + Math.max(s.latency, 0)) * this.rate, this.rate),
      session?.drill.guide === 'wait' ? session.next.time + 0.001 : Infinity,
    )
    if (this.cursor < score.time.length && score.time[this.cursor] < pos - 200 * this.rate)
      this.cursor = lowerBound(score.time, pos - 100 * this.rate)
    const until = lowerBound(score.time, limit)
    this.planner.play(
      score,
      this.cursor,
      until,
      this.rate,
      this.mix,
      {
        local: s.songAudio,
        output: !!this.midi.state.output,
        session,
        only: this.auditionMask,
      },
      ({ i, track, key, local, out, mix: m, bank }) => {
        const at = score.time[i]
        const scheduled = this.anchor + (at - this.position) / 1000 / this.rate - s.latency / 1000
        const ms = Math.max(30, Math.min(score.length[i], this.to - at) / this.rate)
        const part = score.timing?.parts?.[track]
        if (local)
          this.synth.note(
            bank,
            key,
            score.velocity[i],
            scheduled,
            ms / 1000,
            m.sustain,
            false,
            0,
            track,
            m.volume,
          )
        if (out)
          this.midi.send(
            key,
            score.velocity[i] * m.volume,
            ms,
            (scheduled - this.synth.current) * 1000,
            bankAt(part, at, m, true),
            track,
            part?.channel,
          )
      },
    )
    this.cursor = Math.max(this.cursor, until)
  }
  press(source: string, key: number, velocity = 96, when = this.synth.current) {
    if (key < 0 || key > 127) return
    if (this.pressed.has(source)) this.release(source)
    this.held[key]++
    const input: { key: number; off?: () => void } = { key }
    this.pressed.set(source, input)
    const session = this.practice
    let side = key < 60 ? 1 : 2
    if (session && this.playing && !session.done) {
      const wall = performance.now(),
        pos = session.advance(this.now, wall),
        wasWaiting = session.waiting
      const target = session.press(key, pos, wall)
      if (target) side = this.score!.hand[target.index]
      if (wasWaiting && !session.waiting) {
        this.position = pos
        this.anchor = this.synth.current
      }
    }
    this.hooks.strike(key, side, velocity)
    if (session) this.hooks.changed()
    const { master, keyAudio } = this.config()
    const shift = this.mode !== 'free' && this.score ? (this.mix(this.score.melody).soundShift ?? 0) : 0
    const pitch = key + master.transpose + shift
    if (!keyAudio || pitch < 0 || pitch > 127) return
    // Build and schedule the voice synchronously. Even if unlock is still
    // pending we can release it safely in the same pointermove.
    void this.synth.unlock().catch(() => this.hooks.warn('请点击播放按钮启用声音'))
    input.off = this.synth.note(
      master.instrument,
      pitch,
      velocity * master.volume,
      when,
      15,
      master.sustain,
      true,
    )
  }
  release(source: string) {
    const input = this.pressed.get(source)
    if (!input) return
    this.pressed.delete(source)
    this.held[input.key]--
    if (input.off) {
      if (this.pedal || this.config().sustain) this.deferRelease(input.off)
      else input.off()
    }
  }
  private deferRelease(stop: () => void) {
    if (this.sustained.length >= 128) this.sustained.shift()!()
    this.sustained.push(stop)
  }
  setPedal(down: boolean) {
    this.pedal = down
    if (!down && !this.config().sustain) this.flushSustain()
  }
  flushSustain() {
    for (const stop of this.sustained) stop()
    this.sustained.length = 0
  }
  releaseAll() {
    for (const source of this.pressed.keys()) this.release(source)
    this.pedal = false
    this.flushSustain()
  }
  dispose() {
    this.pause()
    this.releaseAll()
    this.midi.dispose()
    this.synth.dispose()
  }
}
