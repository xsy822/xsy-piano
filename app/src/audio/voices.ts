// Compact timbres for the source edition. No sound bank or audio download.
const families = [
  // partial amplitudes, attack and decay in seconds
  [[1, 0.25, 0.55, 0.18, 0.12, 0.24, 0.1], 0.002, 0.1], // percussion
  [[1, 0.42, 0.21, 0.09, 0.05, 0.02], 0.004, 0.59], // piano
  [[1, 0.08, 0.56, 0.04, 0.14, 0.21], 0.003, 0.85], // mallet
  [[1, 0.56, 0.03, 0.43, 0.02, 0.09], 0.025, 4.2], // organ
  [[1, 0.35, 0.38, 0.22, 0.03, 0.08], 0.003, 0.46], // guitar
  [[1, 0.67, 0.2, 0.15, 0.1], 0.008, 0.43], // bass
  [[1, 0.61, 0.4, 0.27, 0.21, 0.14, 0.08], 0.045, 2.9], // strings
  [[1, 0.37, 0.18, 0.13, 0.06], 0.074, 3.5], // choir
  [[1, 0.81, 0.47, 0.32, 0.27, 0.12], 0.024, 1.9], // brass
  [[1, 0.06, 0.46, 0.03, 0.19, 0.03], 0.019, 2.4], // reed
  [[1, 0.1, 0.06, 0.01], 0.02, 2.7], // pipe
  [[1, 0.04, 0.33, 0.02, 0.2, 0, 0.14], 0.005, 1.6],
  [[1, 0.21, 0.18, 0.07], 0.105, 4.8],
  [[1, 0.17, 0.14, 0.35, 0.05, 0.19], 0.025, 1.1],
  [[1, 0.26, 0.6, 0.07, 0.3, 0.12], 0.006, 0.63],
  [[1, 0.38, 0.2, 0.17, 0.3, 0.06], 0.002, 0.18],
] as const

export function timbre(bank: number) {
  const id = Number.isInteger(bank) && bank >= 0 && bank <= 120 ? bank : 1
  const [shape, attack, decay] = families[Math.ceil(id / 8)]
  const variation = id > 0 ? (id - 1) % 8 : 0
  const brightness = 1 - variation * 0.068
  const partials = Float32Array.from([0, ...shape.map((v, i) => v * brightness ** i)])
  return { partials, attack, decay: decay * (1 + variation / 22) }
}

export function voiceBank(ctx: BaseAudioContext) {
  const cache = new Map<number, { wave: PeriodicWave; attack: number; decay: number }>()
  return (bank: number) => {
    const entry = cache.get(bank)
    if (entry) return entry
    const { partials, attack, decay } = timbre(bank)
    const wave = ctx.createPeriodicWave(new Float32Array(partials.length), partials)
    const voice = { wave, attack, decay }
    cache.set(bank, voice)
    return voice
  }
}
