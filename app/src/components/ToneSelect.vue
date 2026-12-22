<script setup lang="ts">
import { computed } from 'vue'
import { useStudio } from '../studio'
import { toneName } from '../music/ensemble'
const { banks } = useStudio()
const props = defineProps<{ label: string; automatic?: string }>()
const value = defineModel<number>({ required: true })
const families = [
  '打击乐',
  '钢琴',
  '钟琴与木琴',
  '风琴',
  '吉他',
  '贝司',
  '弦乐',
  '合奏与合唱',
  '铜管',
  '簧管',
  '木管',
  '合成主音',
  '合成铺底',
  '合成效果',
  '民族乐器',
  '打击乐器',
]
const groups = computed(() =>
  families.map((name, i) => ({ name, banks: banks.value.filter((b) => Math.ceil(b.id / 8) === i) })),
)
</script>
<template>
  <select class="tone-select" :aria-label="props.label" v-model.number="value">
    <option v-if="automatic" :value="-1">{{ automatic }}</option>
    <optgroup v-for="g of groups" :key="g.name" :label="g.name">
      <option v-for="b of g.banks" :key="b.id" :value="b.id" :title="b.label">
        {{ b.id }} · {{ toneName(b.label) }}
      </option>
    </optgroup>
  </select>
</template>
