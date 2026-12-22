<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUp, X } from '@lucide/vue'
import { useStudio } from '../studio'
import { MAX_VOICES } from '../music/model'
import { voiceIds } from '../music/projection'

const { score, song, user, mix, editTrack, settings } = useStudio()
const id = computed(() => song.value?.id ?? '')
const pitched = computed(
  () =>
    score.value?.tracks.filter(
      (i) =>
        score.value?.timing?.parts?.[i]?.channel !== 9 ||
        mix(i).route === 'left' ||
        mix(i).route === 'right',
    ) ?? [],
)
const included = computed(() => pitched.value.filter((i) => mix(i).route !== 'off'))
const voices = computed(() =>
  voiceIds(included.value, score.value?.melody ?? -1, user.voiceTracks[id.value]),
)
const available = computed(() => pitched.value.filter((i) => !voices.value.includes(i)))
function label(i: number) {
  const name = score.value?.timing?.parts?.[i]?.name
  return '第 ' + i + ' 轨' + (name ? ' · ' + name : '') + (mix(i).route === 'off' ? ' · 选中后加入' : '')
}
function change(slot: number, track: number) {
  const rows = voices.value.slice()
  if (track < 0) rows.splice(slot, 1)
  else {
    if (mix(track).route === 'off') editTrack(track, { route: 'auto' })
    const other = rows.indexOf(track)
    if (other !== -1) rows[other] = rows[slot]
    rows[slot] = track
  }
  if (rows.length) user.voiceTracks[id.value] = rows
}
function all() {
  user.voiceTracks[id.value] = [...new Set([...voices.value, ...included.value])].slice(0, MAX_VOICES)
}
function add(event: Event) {
  const el = event.target as HTMLSelectElement
  if (el.value !== '') change(voices.value.length, +el.value)
  el.value = ''
}
function name(slot: number) {
  if (voices.value.length <= 2) return slot === 0 ? '上行音轨' : '下行音轨'
  return '第 ' + (slot + 1) + ' 行音轨'
}
</script>
<template>
  <section class="voices">
    <div class="voice-actions">
      <strong>分谱 · {{ voices.length }} 声部</strong>
      <button
        v-if="included.length > voices.length && voices.length < MAX_VOICES"
        class="text-button"
        @click="all"
      >
        全选演示轨
      </button>
      <button v-if="user.voiceTracks[id]" class="text-button" @click="delete user.voiceTracks[id]">
        恢复自动
      </button>
    </div>
    <div class="voice-list">
      <div v-for="(track, k) in voices" :key="k" class="voice-row">
        <span
          ><i :style="{ background: mix(track).color || (k ? settings.left : settings.right) }" />{{
            k + 1
          }}</span
        >
        <select
          :aria-label="name(k)"
          :value="track"
          @change="change(k, +($event.target as HTMLSelectElement).value)"
        >
          <option v-if="k === 1 && voices.length === 2" value="-1">只看一轨</option>
          <option v-for="i in pitched" :key="i" :value="i">{{ label(i) }}</option>
        </select>
        <button
          v-if="k"
          :aria-label="'上移第 ' + (k + 1) + ' 声部'"
          @click="change(k - 1, track)"
          title="上移"
        >
          <ArrowUp />
        </button>
        <button
          v-if="voices.length > 1"
          :aria-label="'移除第 ' + (k + 1) + ' 声部'"
          title="从分谱移除，保留原曲声音"
          @click="change(k, -1)"
        >
          <X />
        </button>
      </div>
    </div>
    <select
      v-if="available.length && voices.length < MAX_VOICES"
      :aria-label="voices.length === 1 ? '下行音轨' : '添加声部'"
      class="add-voice"
      @change="add"
    >
      <option value="">＋ 添加声部</option>
      <option v-for="i in available" :key="i" :value="i">{{ label(i) }}</option>
    </select>
    <p>
      简谱每轨一行，同时发音取该轨最高音。{{
        settings.sheet === 'staff' ? '五线谱合并到高低音谱表。' : ''
      }}顺序随本曲保存。
    </p>
  </section>
</template>
<style scoped>
.voices {
  font-size: 13px;
  color: #ccd2e9;
  margin: 8px 0;
}
.voice-actions,
.voice-row,
.voice-row span {
  display: flex;
  align-items: center;
  gap: 4px;
}
.voice-actions {
  flex-wrap: wrap;
  margin: 0 0 5px;
}
.voice-actions strong {
  margin-right: auto;
  font-weight: 550;
}
.voice-actions button {
  font-size: 12px;
  padding: 5px;
}
.voice-list {
  max-height: 216px;
  overflow-y: auto;
  scrollbar-width: thin;
}
.voice-row {
  min-height: 42px;
}
.voice-row span {
  gap: 7px;
  width: 34px;
  font-variant-numeric: tabular-nums;
}
.voice-row i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.voice-row select {
  min-width: 0;
  flex: 1;
  margin-right: auto;
  max-width: calc(100% - 110px);
}
.voice-row button {
  width: 32px;
  height: 33px;
  padding: 5px;
  background: #ffffff07;
}
.voice-row svg {
  width: 15px;
  height: 15px;
}
select.add-voice {
  width: 100%;
  max-width: 100%;
  margin-top: 5px;
  color: #ccbeff;
}
</style>
