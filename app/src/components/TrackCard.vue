<script setup lang="ts">
import { computed } from 'vue'
import { Headphones, VolumeX, Volume2, SlidersHorizontal, Eye, EyeOff } from '@lucide/vue'
import type { TrackInfo } from '../music/model'
import { pitchName } from '../music/model'
import type { HandRoute } from '../data/profile'
import { originalBank, toneName } from '../music/ensemble'
import { useStudio } from '../studio'
import ToneSelect from './ToneSelect.vue'
const props = defineProps<{ row: TrackInfo; active: boolean; batch: boolean }>()
const picked = defineModel<boolean>({ default: false })
const emit = defineEmits<{ edit: []; practice: [checked: boolean] }>()
const { score, view, mix, base, editTrack, setTrackColor, trackSwatch, group, solo, isolate, banks } =
  useStudio()
const id = computed(() => props.row.id)
const part = computed(() => score.value?.timing?.parts?.[id.value])
const name = computed(() => part.value?.name || '音轨 ' + id.value)
const status = computed(() => mix(id.value))
const raw = computed(() => base(id.value))
const current = computed(() => {
  const m = status.value
  if (!part.value || !m.followInstrument || part.value.programs.length < 2) return m.instrument
  return originalBank(part.value, view.value.position, m.instrument)
})
const tone = computed({
  get: () => (raw.value.followInstrument ? -1 : status.value.instrument),
  set: (patch: number) =>
    editTrack(
      id.value,
      patch < 0 ? { followInstrument: true } : { followInstrument: false, instrument: patch },
    ),
})
const source = computed(() => {
  if (!raw.value.followInstrument) return '跟随配器'
  const value = current.value
  const original = part.value && group.value.arrangement === 'original'
  const label = value > 120 ? '钢琴代奏' : toneName(banks.value[value]?.label ?? '钢琴')
  return (original ? '原谱 · ' : group.value.arrangement === 'original' ? '默认 · ' : '自动 · ') + label
})
const route = computed({
  get: () => status.value.route,
  set: (route: HandRoute) => editTrack(id.value, { route }),
})
const audioOff = computed(() => status.value.muted || (!raw.value.audio && !raw.value.midi))
const isSolo = computed(() => solo.value.has(id.value))
const color = computed(() => trackSwatch(id.value))
function mute() {
  if (!raw.value.audio && !raw.value.midi) editTrack(id.value, { muted: false, audio: true })
  else editTrack(id.value, { muted: !raw.value.muted })
}
function toggleSolo() {
  if (isSolo.value) isolate([])
  else {
    if (audioOff.value) mute()
    isolate([id.value])
  }
}
function setLevel(event: Event) {
  editTrack(id.value, { volume: Number((event.target as HTMLInputElement).value) })
}
function setColor(event: Event) {
  setTrackColor(id.value, (event.target as HTMLInputElement).value)
}
</script>
<template>
  <article
    class="part-card"
    :class="{ chosen: batch && picked, active, quiet: audioOff || (solo.size && !isSolo) }"
    :style="{ '--part': color }"
  >
    <div class="part-head">
      <input v-if="batch" type="checkbox" v-model="picked" :aria-label="'批选音轨 ' + id" />
      <input
        type="color"
        :value="color"
        @input="setColor"
        :aria-label="'音轨 ' + id + ' 颜色'"
        :title="group.palette === 'tracks' ? '更改此轨颜色' : '改色将切换到分轨配色'"
      />
      <button
        class="part-title"
        @click="emit('edit')"
        :aria-label="'编辑音轨 ' + id"
        :title="name + ' · 详细设置'"
      >
        <b>{{ name }}</b><span v-if="score?.melody === id">旋律</span>
        <small
          >{{ part ? '轨 ' + id + ' · 通道 ' + (part.channel + 1) + ' · ' : ''
          }}{{ pitchName(row.lo) }}–{{ pitchName(row.hi) }} · {{ row.count.toLocaleString() }} 音</small
        >
      </button>
      <button
        @click="mute"
        :aria-label="'音轨 ' + id + ' 静音'"
        :aria-pressed="audioOff"
        :title="audioOff ? '取消静音' : '静音'"
      >
        <VolumeX v-if="audioOff" /><Volume2 v-else />
      </button>
      <button
        @click="toggleSolo"
        :aria-label="'音轨 ' + id + ' 独奏'"
        :aria-pressed="isSolo"
        :title="isSolo ? '退出独奏' : '单独试听'"
      >
        <Headphones />
      </button>
      <button @click="emit('edit')" :aria-label="'音轨 ' + id + ' 详细设置'" title="详细设置">
        <SlidersHorizontal />
      </button>
    </div>
    <div class="part-audio">
      <ToneSelect :label="'音轨 ' + id + ' 音色'" v-model="tone" :automatic="source" />
      <input
        type="range"
        min="0"
        max="2"
        step=".01"
        :aria-label="'音轨 ' + id + ' 音量'"
        :value="status.volume"
        @input="setLevel"
        :style="{ '--fill': status.volume * 50 + '%' }"
      />
      <output>{{ Math.round(status.volume * 100) }}%</output>
    </div>
    <div class="part-options">
      <button
        :aria-label="'音轨 ' + id + ' 显示瀑布'"
        :aria-pressed="status.show"
        @click="editTrack(id, { show: !status.show })"
        :title="status.show ? '隐藏瀑布音符' : '显示瀑布音符'"
      >
        <Eye v-if="status.show" /><EyeOff v-else />
      </button>
      <label class="part-hand"
        >谱与手
        <select v-model="route" :aria-label="'音轨 ' + id + ' 谱与手'">
          <option value="auto" v-if="part?.channel !== 9 || score?.tracks.length === 1">自动分配</option>
          <option value="left">左手</option>
          <option value="right">右手</option>
          <option value="off">仅伴奏</option>
        </select>
      </label>
      <label :title="status.route === 'off' ? '开启后同时加入谱面和双手' : '只练勾选的音轨'">
        <input
          type="checkbox"
          :aria-label="'音轨 ' + id + ' 练习'"
          :checked="status.practice"
          @change="emit('practice', ($event.target as HTMLInputElement).checked)"
        />练习
      </label>
    </div>
    <small
      class="part-desc"
      v-if="part?.programs.length && raw.followInstrument && group.arrangement === 'original'"
    >
      MIDI ·
      {{
        part.programs.length > 1
          ? '跟随 ' + part.programs.length + ' 段音色标记'
          : '音色编号 ' + (part.programs[0][1] + 1)
      }}{{ part.programs.some((p) => p[1] >= 120) ? ' · 超出本机音库的音色用钢琴代奏' : '' }}
    </small>
  </article>
</template>
