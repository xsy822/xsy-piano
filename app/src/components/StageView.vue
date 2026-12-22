<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { LoaderCircle, Play, Pause } from '@lucide/vue'
import { observeSurface } from '../visual/surface-observer'
import { Stage } from '../visual/stage'
import { useStudio } from '../studio'
import Controls from './Controls.vue'
import ScoreStrip from './ScoreStrip.vue'
const { stage, transport, mix, score, settings, view, focus, loading, play, panel, keyBounds } =
  useStudio()
const hidden = ref(false)
const flash = ref<'play' | 'pause'>()
let idleTimer: ReturnType<typeof setTimeout>
let feedbackTimer: ReturnType<typeof setTimeout>
function reveal() {
  hidden.value = false
  clearTimeout(idleTimer)
  if (focus.value && view.value.playing) idleTimer = setTimeout(() => (hidden.value = true), 1700)
}
function toggleStage() {
  if (view.value.mode === 'free' || loading.value || panel.value) return
  flash.value = view.value.playing || view.value.buffering ? 'pause' : 'play'
  clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => (flash.value = undefined), 600)
  void play()
}
watch([focus, () => view.value.playing], reveal)
const box = ref<HTMLElement>()
const hands = ref<HTMLCanvasElement>(),
  tips = ref<HTMLCanvasElement>()
const background = ref<HTMLCanvasElement>(),
  notes = ref<HTMLCanvasElement>(),
  labels = ref<HTMLCanvasElement>(),
  keys = ref<HTMLCanvasElement>()
let observer: ReturnType<typeof observeSurface>
function resize() {
  if (box.value) stage.value?.resize(box.value.clientWidth, box.value.clientHeight)
}
onMounted(() => {
  stage.value = new Stage(
    {
      background: background.value!,
      notes: notes.value!,
      labels: labels.value!,
      keys: keys.value!,
      hands: hands.value!,
      tips: tips.value!,
    },
    transport,
    () => settings.value,
    mix,
    (low, high) => {
      if (keyBounds.value.low !== low || keyBounds.value.high !== high) keyBounds.value = { low, high }
    },
  )
  observer = observeSurface(box.value!, resize)
})
// The transport refreshes its view many times per second. Observe primitive
// values separately: returning a new array would resize all canvases on every tick.
watch(
  [
    () => settings.value.waterfall,
    () => settings.value.sheet,
    () => settings.value.showHands,
    () => settings.value.scene,
    () => settings.value.labels,
    () => settings.value.keyMap,
    () => settings.value.octave,
    () => settings.value.keyRange,
    () => settings.value.keyStart,
    () => settings.value.keySpan,
    () => settings.value.follow,
    () => settings.value.quality,
    () => view.value.mode,
  ],
  () => observer?.refresh(),
  { flush: 'post' },
)
watch([() => settings.value.effect, () => !!settings.value.particles], () => stage.value?.styleEffect())
watch(
  () => settings.value.effectHeight,
  (_, __, cleanup) => {
    const timer = setTimeout(() => stage.value?.styleEffect(), 120)
    cleanup(() => clearTimeout(timer))
  },
)
watch(score, () => {
  if (!settings.value.waterfall || (box.value && box.value.clientWidth < 625)) observer?.refresh()
})
watch(settings, () => stage.value?.invalidate(), { deep: true })
onBeforeUnmount(() => {
  clearTimeout(idleTimer)
  clearTimeout(feedbackTimer)
  observer?.dispose()
  stage.value?.dispose()
  stage.value = undefined
})
type Touch = { x: number; y: number; key?: number; due: number }
const pointers = new Map<number, Touch>()
function pointer(e: PointerEvent) {
  const canvas = keys.value,
    piano = stage.value
  if (!canvas || !piano) return
  const start = e.type === 'pointerdown'
  if (start) {
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
  } else if (!pointers.has(e.pointerId)) return
  const rect = canvas.getBoundingClientRect()
  // Track attack times on the audio timeline so a second fast sweep
  // can never overtake keys that were scheduled in the preceding event.
  const now = transport.synth.current
  const state: Touch = pointers.get(e.pointerId) ?? {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
    due: now,
  }
  const path: (number | undefined)[] = []
  if (start) path.push(piano.hit(state.x, state.y))
  else {
    // Preserve coalesced turns and the final point even when the OS skipped
    // the last move. Never extrapolate a cancelled contact.
    const follow = (p: PointerEvent) => {
      const x = p.clientX - rect.left,
        y = p.clientY - rect.top
      if (state.x === x && state.y === y) return
      path.push(...piano.glide(state.x, state.y, x, y))
      state.x = x
      state.y = y
    }
    e.getCoalescedEvents?.().forEach(follow)
    follow(e)
  }
  pointers.set(e.pointerId, state)
  if (!path.length) return
  const id = 'pointer-' + e.pointerId
  const hits = path.reduce<number>((n, key) => n + Number(key !== undefined), 0)
  state.due = Math.max(now, state.due)
  const step = Math.min(0.008, Math.max(0, now + 0.078 - state.due) / Math.max(1, hits))
  for (const key of path) {
    if (key === state.key) continue
    transport.release(id)
    state.key = key
    if (key !== undefined) {
      transport.press(id, key, 96, state.due)
      state.due += step
    }
  }
  piano.invalidate()
}
function up(e: PointerEvent) {
  if (e.type === 'pointerup') pointer(e)
  pointers.delete(e.pointerId)
  transport.release('pointer-' + e.pointerId)
  stage.value?.invalidate()
}
</script>
<template>
  <div
    class="performance"
    @pointermove="reveal"
    @focusin="reveal"
    :class="{
      'no-hands': !settings.showHands,
      reading: !settings.waterfall && settings.sheet !== 'off' && view.mode !== 'free',
      training: view.mode === 'practice',
    }"
  >
    <Controls :class="{ idle: hidden }" />
    <div v-if="flash" :key="flash" class="stage-feedback" aria-hidden="true">
      <Pause v-if="flash === 'pause'" fill="currentColor" /><Play v-else fill="currentColor" />
    </div>
    <ScoreStrip @toggle="toggleStage" v-if="settings.sheet !== 'off' && view.mode !== 'free' && score" />
    <section
      ref="box"
      class="stage"
      :class="{ interactive: view.mode !== 'free' }"
      aria-label="钢琴瀑布"
      @click.self="toggleStage"
    >
      <canvas ref="background" class="backdrop"></canvas>
      <canvas ref="notes" class="roll"></canvas>
      <canvas ref="labels" class="labels"></canvas>
      <canvas
        ref="keys"
        class="keys"
        aria-label="钢琴键盘"
        :data-low="keyBounds.low"
        :data-high="keyBounds.high"
        @pointerdown.prevent="pointer"
        @pointermove="pointer"
        @pointerup="up"
        @pointercancel="up"
        @lostpointercapture="up"
        @contextmenu.prevent
      ></canvas>
      <canvas class="performer" ref="hands" aria-label="实时双手示范"></canvas>
      <canvas class="performer" ref="tips" aria-hidden="true"></canvas>
      <div v-if="loading || view.buffering" class="busy glass" role="status">
        <LoaderCircle />{{ loading ? '正在解析乐谱' : '准备音源' }}
      </div>
    </section>
  </div>
</template>
