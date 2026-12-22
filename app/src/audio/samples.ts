import type { SampleBank } from '../music/model'

interface Entry {
  buffer: AudioBuffer
  cost: number
}
const budget = 96 * 1024 * 1024
export class Samples {
  private cache = new Map<number, Entry>()
  private pending = new Map<number, Promise<void>>()
  private failed = new Map<number, number>()
  private bytes = 0
  private active = 0
  private jobs: (() => void)[] = []
  banks: SampleBank[] = []
  private warned = false
  constructor(
    private context: BaseAudioContext,
    private warn: (message: string) => void,
  ) {}
  private source(bank: number, key: number) {
    const keys = this.banks[bank]?.keys
    if (!keys?.length) return key
    if (keys[key - keys[0]] === key) return key
    return keys.reduce((a, b) => (Math.abs(a - key) <= Math.abs(b - key) ? a : b))
  }
  private launch() {
    while (this.jobs.length && this.active < 6) {
      this.active++
      this.jobs.shift()!()
    }
  }
  load(bank: number, key: number) {
    if (!this.banks[bank]?.keys.length) return
    const source = this.source(bank, key)
    const id = bank * 128 + source
    if (this.cache.has(id) || (this.failed.get(id) ?? 0) > Date.now()) return
    if (this.pending.has(id)) return this.pending.get(id)
    if (this.pending.size >= 90) return
    const task = new Promise<void>((resolve) => {
      this.jobs.push(async () => {
        try {
          const response = await fetch('./sounds/' + bank + '/' + source + '.ogg', {
            signal: AbortSignal.timeout(10000),
          })
          if (!response.ok) throw Error()
          const buffer = await this.context.decodeAudioData(await response.arrayBuffer())
          const cost = buffer.numberOfChannels * buffer.length * 4
          this.cache.set(id, { buffer, cost })
          this.bytes += cost
          while (this.bytes > budget && this.cache.size > 1) {
            const [old, entry] = this.cache.entries().next().value!
            this.bytes -= entry.cost
            this.cache.delete(old)
          }
          this.failed.delete(id)
        } catch {
          this.failed.set(id, Date.now() + 60000)
          if (!this.warned) {
            this.warned = true
            this.warn('部分音源无法加载，已用相邻采样或合成音补足')
          }
        } finally {
          this.pending.delete(id)
          this.active--
          resolve()
          this.launch()
        }
      })
      this.launch()
    })
    this.pending.set(id, task)
    return task
  }
  lookup(bank: number, key: number) {
    if (!this.banks[bank]?.keys.length) return
    const source = this.source(bank, key)
    const id = bank * 128 + source
    const entry = this.cache.get(id)
    if (entry) {
      this.cache.delete(id)
      this.cache.set(id, entry)
      return { buffer: entry.buffer, rate: 2 ** ((key - source) / 12) }
    }
    if (this.jobs.length < 64) void this.load(bank, key)
    if (bank !== 0)
      for (let d = 1; d <= 12; d++)
        for (const n of [key - d, key + d]) {
          if (n < 0 || n > 127) continue
          const found = this.cache.get(bank * 128 + n)
          if (found) return { buffer: found.buffer, rate: 2 ** ((key - n) / 12) }
        }
  }
  dispose() {
    this.cache.clear()
    this.bytes = 0
  }
}
