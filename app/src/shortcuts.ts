import { onBeforeUnmount, onMounted, type Ref } from 'vue'
import type { Transport } from './audio/transport'
import { keyboardPitch } from './music/keyboard'
import type { Profile } from './data/profile'
import { clamp } from './music/model'
import type { Stage } from './visual/stage'
import type { Panel } from './studio'

type Shortcuts = {
  panel: Ref<Panel | undefined>
  opened: Ref<boolean>
  focus: Ref<boolean>
  ready: Ref<boolean>
  user: Profile
  transport: Transport
  stage: Ref<Stage | undefined>
  play: () => Promise<void>
  notify: (message: string) => void
}
export function useShortcuts({
  panel,
  opened,
  focus,
  ready,
  user,
  transport,
  stage,
  play,
  notify,
}: Shortcuts) {
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (panel.value) panel.value = undefined
      else if (opened.value) opened.value = false
      else focus.value = false
      return
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || panel.value || opened.value || !ready.value)
      return
    if ((e.target as Element)?.closest?.('input,textarea,select,[contenteditable]')) return
    if (e.code === 'Space' && transport.mode !== 'free') {
      if ((e.target as Element)?.closest?.('button:focus-visible')) return
      e.preventDefault()
      void play()
    } else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      e.preventDefault()
      transport.seek(transport.now + (e.code === 'ArrowLeft' ? -5000 : 5000))
    } else if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      (user.settings.keyMap === 'classic' && (e.code === 'KeyZ' || e.code === 'KeyX'))
    ) {
      e.preventDefault()
      user.settings.octave = clamp(
        user.settings.octave + (e.code === 'KeyZ' || e.code === 'ArrowDown' ? -1 : 1),
        0,
        7,
      )
      notify('键盘基准 C' + user.settings.octave)
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') transport.setPedal(true)
    else {
      const key = keyboardPitch(e.code, user.settings.octave, user.settings.keyMap)
      if (key !== null) {
        e.preventDefault()
        transport.press(e.code, key)
      }
    }
  }
  function offKey(e: KeyboardEvent) {
    if (e.code.startsWith('Shift')) transport.setPedal(false)
    transport.release(e.code)
    stage.value?.invalidate()
  }
  function blur() {
    transport.releaseAll()
    stage.value?.invalidate()
  }
  onMounted(() => {
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', offKey)
    window.addEventListener('blur', blur)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('keyup', offKey)
    window.removeEventListener('blur', blur)
  })
}
