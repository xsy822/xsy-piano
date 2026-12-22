<script setup lang="ts">
import { computed, ref, onMounted, watch, shallowRef } from 'vue'
import type { SourceRow } from '../music/original'
import type { BeatGrid } from '../music/timing'
import { resizeCanvas } from '../visual/scene'
import { stave, heads, stems, line, type ChordMark } from '../visual/staff'
import { numberGlyph } from '../visual/numbered'
const props = defineProps<{
  row: SourceRow
  times: number[]
  grid: BeatGrid
  width: number
  unit: number
  format: string
  accent: string
  selected?: number
}>()
const emit = defineEmits<{ pick: [index: number] }>()
type Hit = { index: number; x: number; y: number; slot: number }
const hits = shallowRef<Hit[]>([])
const markers = computed(() =>
  props.selected == null ? [] : hits.value.filter((h) => h.index === props.selected),
)
function point(event: MouseEvent) {
  const rect = canvas.value!.getBoundingClientRect()
  const x = ((event.clientX - rect.left) * props.width) / rect.width
  const y = ((event.clientY - rect.top) * height.value) / rect.height
  const slot = Math.floor((x - 64) / props.unit)
  if (slot < 0 || slot >= props.times.length) return
  let nearest = -1,
    distance = Infinity
  for (const h of hits.value) {
    if (h.slot !== slot) continue
    const d = (x - h.x) ** 2 + (y - h.y) ** 2
    if (d < distance) {
      distance = d
      nearest = h.index
    }
  }
  emit('pick', nearest)
}
const canvas = ref<HTMLCanvasElement>()
const staves = computed(() => {
  if (props.format === 'numbers') return []
  return [false, true].filter((bass) =>
    props.row.slots.some((slot) => slot.some((n) => n.pitch < 60 === bass)),
  )
})
const height = computed(() => {
  const depth = Math.max(1, ...props.row.slots.map((s) => s.length))
  return staves.value.length * 145 + (props.format === 'staff' ? 0 : depth * 61 + 12)
})
function paint() {
  if (!canvas.value || props.width <= 0 || !props.times.length) return
  const ctx = resizeCanvas(canvas.value, props.width, height.value, Math.min(devicePixelRatio, 2))
  ctx.clearRect(0, 0, props.width, height.value)
  const { unit, row, grid, times } = props
  const placed: Hit[] = []
  hits.value = placed
  const x = (i: number) => 64 + unit * (i + 0.5)
  const meter = grid.meter(grid.beat(times[0]))
  for (let lane = 0; lane < staves.value.length; lane++) {
    const bass = staves.value[lane],
      top = lane * 145 + 49,
      g = 9.6
    const accidental = new Map<number, boolean>(),
      marks: ChordMark[] = []
    stave(ctx, 1, top, props.width - 1, g, bass ? 'F' : 'G', meter.beats, meter.unit)
    let bar = -1
    for (let i = 0; i < row.slots.length; i++) {
      const beat = grid.beat(times[i]),
        current = grid.bar(beat + 0.002)
      if (current !== bar) {
        accidental.clear()
        if (i) line(ctx, x(i) - unit / 2, top, x(i) - unit / 2, top + 4 * g, 1, '#8693b0')
        bar = current
      }
      const notes = row.slots[i].filter((n) => n.pitch < 60 === bass)
      if (!notes.length) continue
      const ink = '#eff2ff'
      marks.push(
        heads(ctx, notes, x(i), top, g, bass, ink, beat, accidental, undefined, (note, x, y) =>
          placed.push({ index: note.index, x, y, slot: i }),
        ),
      )
      const overlap = notes.length - new Set(notes.map((n) => n.pitch)).size
      if (overlap) {
        ctx.font = '11px system-ui'
        ctx.fillStyle = props.accent
        ctx.textAlign = 'center'
        ctx.fillText('同音 +' + overlap, x(i), lane * 145 + 14)
      }
    }
    stems(ctx, marks, g, 0, grid)
  }
  if (props.format === 'staff') return
  const offset = staves.value.length * 145
  if (offset) line(ctx, 4, offset, props.width - 4, offset, 1, '#8b93b02e')
  ctx.font = '600 13px system-ui'
  ctx.fillStyle = props.accent
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const bottom = height.value - 40
  ctx.fillText('1 = C', 30, bottom)
  for (let i = 0; i < row.slots.length; i++) {
    const notes = row.slots[i]
    for (let j = 0; j < notes.length; j++) {
      const note = notes[j],
        y = bottom - j * 61
      placed.push({ index: note.index, x: x(i), y, slot: i })
      numberGlyph(ctx, note, x(i), y, 8.35, props.accent, 0, unit / 8.35)
      if (note.pitch < 12) {
        ctx.fillStyle = props.accent
        ctx.beginPath()
        const bars = note.value < 0.25 ? 3 : note.value < 0.5 ? 2 : note.value < 1 ? 1 : 0
        ctx.arc(x(i), y + (1.35 + 4 * 0.44 + bars * 0.36) * 8.35, 1.34, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
}
watch(
  [() => props.width, () => props.row, () => props.unit, () => props.format, () => props.accent],
  paint,
  { flush: 'post' },
)
onMounted(() => {
  paint()
  void document.fonts.load('36px Bravura').then(paint)
})
</script>
<template>
  <canvas
    ref="canvas"
    @click="point"
    :aria-label="'原谱第 ' + row.id + ' 轨，共 ' + row.count + ' 音'"
    :data-count="row.count"
  ></canvas>
  <i
    v-for="(h, i) of markers"
    :key="i"
    class="selected-note"
    :style="{ left: (100 * h.x) / width + '%', top: (100 * h.y) / height + '%' }"
    aria-hidden="true"
  ></i>
</template>
<style scoped>
.selected-note {
  position: absolute;
  pointer-events: none;
  transform: translate(-50%, -50%);
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1.5px solid #ffe09c;
  background: #ffd6771e;
  box-shadow: 0 0 11px #ffd67736;
}
</style>
