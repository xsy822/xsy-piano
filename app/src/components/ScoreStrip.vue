<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useStudio } from '../studio'
import { laneCapacity } from '../visual/score-layout'
import { observeSurface } from '../visual/surface-observer'
import { SheetPainter } from '../visual/sheet'

const { stage, settings, keyInfo, transport, practice, sheet, score, tracks } = useStudio()
const emit = defineEmits<{ toggle: [] }>()
const holder = ref<HTMLElement>(),
  canvas = ref<HTMLCanvasElement>()
// Repaint text at the requested scale immediately. Move the keyboard
// only after the gesture settles, instead of reallocating its WebGL
// surfaces and fluid textures on every intermediate slider input.
const layoutScale = ref(settings.value.notationScale)
watch(
  () => settings.value.notationScale,
  (value, _, cleanup) => {
    const timer = setTimeout(() => (layoutScale.value = value), 145)
    cleanup(() => clearTimeout(timer))
  },
)
const rows = computed(() => sheet.value?.lines ?? 1)
const group = computed(() => settings.value.sheet === 'jianpu' && settings.value.numberFlow === 'fixed')
const desired = computed(() => {
  const s = settings.value
  const count = rows.value
  return group.value
    ? (count === 1 ? 122 : count === 2 ? 212 : count * 94 + 10) * layoutScale.value
    : ((s.sheet === 'jianpu' ? 0 : 190) + (s.sheet === 'staff' ? 0 : 60 * count + 10)) *
        layoutScale.value
})
const height = ref(1),
  scroll = ref(0)
const visible = computed(() => laneCapacity(rows.value, height.value, settings.value))
const overflow = computed(() => Math.max(0, rows.value - visible.value))
const first = computed(() => Math.min(overflow.value, Math.max(0, Math.round(scroll.value / 52))))
function scrolled() {
  scroll.value = holder.value?.scrollTop ?? 0
  invalid = true
}
watch([() => score.value, rows], () => {
  if (holder.value) holder.value.scrollTop = 0
  scroll.value = 0
})
let observer: ReturnType<typeof observeSurface>,
  painter: SheetPainter,
  frame = 0,
  previous = NaN,
  advancing = false,
  revision = -1,
  invalid = true
function color(index: number) {
  return score.value ? tracks.value.get(score.value.track[index])?.color : undefined
}
function tick(now: number) {
  frame = requestAnimationFrame(tick)
  paint(now)
}
function paint(now: number) {
  const t = stage.value?.clock.sample(transport, now, settings.value.speed) ?? transport.now
  const moving = transport.moving
  if (
    !sheet.value ||
    (!invalid && t === previous && moving === advancing && revision === transport.revision)
  )
    return
  const animate =
    advancing &&
    moving &&
    revision === transport.revision &&
    t >= previous &&
    t - previous < 180 * settings.value.speed
  previous = t
  advancing = moving
  revision = transport.revision
  invalid = false
  painter.paint(
    sheet.value,
    t,
    settings.value,
    transport.practice,
    keyInfo.value.shift,
    color,
    { first: first.value, count: visible.value },
    animate,
    (track) => tracks.value.get(track)?.color,
  )
}
function seek(event: PointerEvent) {
  if (!sheet.value || !canvas.value) return
  const rect = canvas.value.getBoundingClientRect()
  const nx = (event.clientX - rect.left) / rect.width
  const ny = (event.clientY - rect.top) / rect.height
  // In sheet-only view reserve the centre for the same pause gesture as the roll.
  if (!settings.value.waterfall && !event.shiftKey && nx >= 0.39 && nx <= 0.61 && ny >= 0.32) {
    emit('toggle')
    return
  }
  const ms = painter.seekAt(sheet.value, event.clientX - rect.left, event.clientY - rect.top)
  if (ms != null) transport.seek(ms)
}
watch(
  () => practice.value?.hits,
  () => (invalid = true),
)
watch([settings, sheet, tracks], () => (invalid = true), { deep: false })
watch(
  () => [
    settings.value.left,
    settings.value.right,
    settings.value.tonic,
    keyInfo.value.shift,
    settings.value.beats,
    settings.value.sheet,
    settings.value.waterfall,
    settings.value.numberFlow,
    settings.value.speed,
    settings.value.notationScale,
  ],
  () => (invalid = true),
)
onMounted(() => {
  painter = new SheetPainter(canvas.value!)
  observer = observeSurface(holder.value!, () => {
    height.value = holder.value!.clientHeight
    painter.resize(holder.value!.clientWidth, height.value)
    invalid = true
    paint(performance.now())
  })
  void document.fonts.load('36px Bravura').then(() => (invalid = true))
  frame = requestAnimationFrame(tick)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.dispose()
})
</script>
<template>
  <section
    ref="holder"
    class="sheet-strip"
    :class="{ stacked: rows > 1 && settings.sheet !== 'staff', scrollable: overflow > 0 }"
    @scroll="scrolled"
    :tabindex="overflow ? 0 : undefined"
    :aria-label="
      overflow
        ? '上下滚动切换声部，第 ' + (first + 1) + ' 至 ' + (first + visible) + ' 行，共 ' + rows + ' 行'
        : undefined
    "
    :style="{ '--desired': desired + 'px' }"
  >
    <canvas
      ref="canvas"
      :aria-label="
        settings.sheet === 'staff'
          ? '滚动五线谱'
          : settings.sheet === 'jianpu'
            ? '滚动简谱'
            : '五线谱与简谱'
      "
      :title="
        settings.waterfall ? '点击谱面定位' : '点中央播放或暂停 · 点两侧定位 · Shift 点击任意处定位'
      "
      @pointerup="seek"
    ></canvas>
    <div
      v-if="overflow"
      class="voice-space"
      :style="{ height: overflow * 52 + 'px' }"
      aria-hidden="true"
    ></div>
  </section>
</template>
