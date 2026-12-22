<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown } from '@lucide/vue'
import { useStudio } from '../studio'
const { settings } = useStudio()
const p = defineProps<{ name: string; label: string; summary?: string; initial?: boolean }>()
const open = computed(() => settings.value.expandedGroups[p.name] ?? !!p.initial)
</script>
<template>
  <section class="settings-group" :data-open="open">
    <button
      class="group-label"
      :aria-label="label"
      :aria-expanded="open"
      @click="settings.expandedGroups[name] = !open"
    >
      <strong>{{ label }}</strong>
      <span>{{ summary }}</span>
      <ChevronDown />
    </button>
    <div class="group-body" v-if="open"><slot /></div>
  </section>
</template>
<style scoped>
.settings-group {
  border-bottom: 1px solid var(--line);
}
.group-label {
  width: 100%;
  display: flex;
  align-items: center;
  min-height: 45px;
  gap: 9px;
  padding: 6px 0;
  text-align: left;
}
.group-label strong {
  font-size: 13px;
  font-weight: 550;
  color: #d9def1;
}
.group-label span {
  margin-left: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}
.group-label svg {
  margin-right: 4px;
  width: 15px;
  height: 15px;
  flex: none;
  transition: transform 0.12s;
}
.group-label[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.group-label[aria-expanded='true'] strong {
  color: #d3c8ff;
}
.group-body {
  padding: 0 0 12px;
}
.group-body :deep(.option:last-child),
.group-body :deep(.slider-row:last-child) {
  border: 0;
}
</style>
