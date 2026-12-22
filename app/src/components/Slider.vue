<script setup lang="ts">
import { computed } from 'vue'
import { Minus, Plus } from '@lucide/vue'
import { clamp } from '../music/model'
const props = withDefaults(
  defineProps<{ label: string; min?: number; max?: number; step?: number; unit?: string }>(),
  { min: 0, max: 1, step: 0.01, unit: '%' },
)
const value = defineModel<number>({ required: true })
const fill = computed(() => (100 * (value.value - props.min)) / (props.max - props.min) + '%')
const display = computed(() => (props.unit === '%' ? Math.round(value.value * 100) : value.value))
function adjust(sign: number) {
  value.value = clamp(Number((value.value + props.step * sign).toFixed(6)), props.min, props.max)
}
</script>
<template>
  <div class="slider-row">
    <span>{{ label }}</span>
    <button class="nudge" :aria-label="'减小' + label" :disabled="value <= min" @click="adjust(-1)">
      <Minus />
    </button>
    <input
      type="range"
      :aria-label="label"
      :min="min"
      :max="max"
      :step="step"
      :style="{ '--fill': fill }"
      v-model.number="value"
    />
    <button class="nudge" :aria-label="'增大' + label" :disabled="value >= max" @click="adjust(1)">
      <Plus />
    </button>
    <output>{{ min < 0 && value > 0 ? '+' : '' }}{{ display }}{{ unit }}</output>
  </div>
</template>
