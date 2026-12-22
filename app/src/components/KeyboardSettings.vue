<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { useStudio } from '../studio'
import { manualStart } from '../music/keyboard'
import { isBlack, pitchName } from '../music/model'
import type { Settings } from '../data/profile'
import Slider from './Slider.vue'
const { settings: s, keyBounds, view } = useStudio()
const options = [
  ['auto', '自动'],
  ['full', '88 键'],
  ['manual', '自定范围'],
] as const
const max = computed(() => 108 - s.value.keySpan * 12)
const start = computed({
  get: () => manualStart(s.value.keyStart, s.value.keySpan),
  set: (n: number) => (s.value.keyStart = manualStart(n, s.value.keySpan)),
})
const span = computed({
  get: () => s.value.keySpan,
  set: (value: number) => {
    const center = start.value + s.value.keySpan * 6
    s.value.keySpan = value
    start.value = center - value * 6
  },
})
function stepWhite(direction: number) {
  const next = start.value + direction
  start.value = isBlack(next) ? next + direction : next
}
function choose(value: Settings['keyRange']) {
  s.value.keyRange = value
}
const label = computed(
  () =>
    pitchName(keyBounds.value.low) +
    ' – ' +
    pitchName(keyBounds.value.high) +
    ' · ' +
    (keyBounds.value.high - keyBounds.value.low + 1) +
    ' 键',
)
</script>
<template>
  <div class="range-heading">
    <h3>键盘范围</h3>
    <output aria-live="polite">{{ label }}</output>
  </div>
  <div class="option-buttons" aria-label="键盘范围">
    <button
      v-for="[value, text] of options"
      :key="value"
      :aria-pressed="s.keyRange === value"
      @click="choose(value)"
    >
      {{ text }}
    </button>
  </div>
  <template v-if="s.keyRange === 'manual'">
    <Slider label="显示八度" v-model="span" :min="2" :max="6" :step="1" unit=" 组" />
    <div class="range-preview">
      <button aria-label="键区左移八度" :disabled="start <= 21" @click="start -= 12">
        <ChevronLeft />
      </button>
      <div class="overview">
        <div
          class="band"
          :style="{ left: (100 * (start - 21)) / 87 + '%', width: (100 * (s.keySpan * 12)) / 87 + '%' }"
        ></div>
        <input
          type="range"
          min="21"
          :max="max"
          step="1"
          v-model.number="start"
          @keydown.right.prevent="stepWhite(1)"
          @keydown.left.prevent="stepWhite(-1)"
          @keydown.up.prevent="stepWhite(1)"
          @keydown.down.prevent="stepWhite(-1)"
          aria-label="移动键区"
          :aria-valuetext="label"
          :style="{ '--thumb': (100 * (s.keySpan * 12)) / 87 + '%' }"
        />
      </div>
      <button aria-label="键区右移八度" :disabled="start >= max" @click="start += 12">
        <ChevronRight />
      </button>
    </div>
    <p>拖动色块平移键区。范围外的音仍会发声。</p>
  </template>
  <p v-else-if="s.keyRange === 'auto'">按屏幕和曲目调整，看谱时放大演奏区域。</p>
  <label
    class="option"
    v-if="s.keyRange === 'manual' || (view.mode === 'practice' && s.keyRange === 'auto')"
    >练习时跟随目标音<input type="checkbox" v-model="s.follow"
  /></label>
  <label class="option"
    >琴键标注<select aria-label="琴键标注" v-model="s.labels">
      <option value="octave">八度</option>
      <option value="keys">电脑按键</option>
      <option value="names">音名</option>
      <option value="none">无</option>
    </select></label
  >
  <template v-if="s.labels === 'keys' || view.mode === 'free'">
    <label class="option"
      >电脑键位<select v-model="s.keyMap">
        <option value="classic">经典 · A 与数字行</option>
        <option value="split">双排 · Z 和 Q</option>
      </select></label
    >
    <Slider label="键盘基准" v-model="s.octave" :min="0" :max="7" :step="1" unit=" 组" />
  </template>
</template>
<style scoped>
.range-heading,
.range-preview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.range-heading h3 {
  margin-top: 14px;
}
.range-heading output {
  color: #bfc3de;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.range-preview {
  margin-top: 6px;
}
.overview {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  border-radius: 5px;
  height: 27px;
  background: repeating-linear-gradient(
    90deg,
    #bdc5ed4a 0 calc(100% / 52 - 1px),
    #64719c22 calc(100% / 52 - 1px) calc(100% / 52)
  );
}
.band {
  position: absolute;
  inset-block: 0;
  background: #aea2fd6b;
  border: 1.5px solid #d5caff;
  border-radius: 4px;
  box-shadow: inset 0 0 0 2px #9680e9;
}
.overview input[type='range'] {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: grab;
  margin: 0;
  touch-action: pan-y;
}
.overview:focus-within {
  outline: 2px solid #9a90fb;
  outline-offset: 3px;
}
.overview input[type='range']::-webkit-slider-thumb {
  width: var(--thumb);
  height: 27px;
  margin: 0;
}
.overview input[type='range']::-moz-range-thumb {
  width: var(--thumb);
  height: 27px;
}
</style>
