import { ref } from 'vue'

// Hosted builds have an immutable base directory. Local files never check
// the public site or fetch update metadata from a development server.
export const release =
  document.querySelector<HTMLMetaElement>('meta[name="piano-release"]')?.content ?? ''
export const version = import.meta.env.VITE_PIANO_VERSION
export const update = ref<'idle' | 'loading' | 'current' | 'available' | 'offline'>('idle')
let checked = -Infinity
export async function checkRelease(force = false) {
  if (!release || update.value === 'loading' || (!force && performance.now() - checked < 15 * 60000))
    return
  checked = performance.now()
  update.value = 'loading'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6500)
  try {
    const res = await fetch('/version.json', { cache: 'no-store', signal: controller.signal })
    if (!res.ok) throw Error()
    const data = await res.json()
    if (!/^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{12}$/.test(data.release)) throw Error()
    update.value = data.release === release ? 'current' : 'available'
  } catch {
    update.value = 'offline'
  } finally {
    clearTimeout(timer)
  }
}
export function refreshApp() {
  window.location.reload()
}
