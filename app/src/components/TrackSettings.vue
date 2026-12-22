<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useStudio } from '../studio'
import { trackMix, resolveMix, type HandRoute } from '../data/profile'
import { clock } from '../music/model'
import Slider from './Slider.vue'
import TrackRouting from './TrackRouting.vue'
import SettingsGroup from './SettingsGroup.vue'
const editor = ref<HTMLElement>()
function openEditor(id: number) {
  selectTrack('song', id)
  if (id >= 0) settings.value.expandedGroups.editor = true
  if (id >= 0) void nextTick(() => editor.value?.scrollIntoView({ block: 'start' }))
}
function patch(event: Event) {
  const instrument = Number((event.target as HTMLSelectElement).value)
  syncing = true
  track.value.followInstrument = id.value < 0 || instrument < 0
  if (instrument >= 0) track.value.instrument = instrument
  syncing = false
  save()
}
const {
  song,
  score,
  banks,
  settings,
  user,
  editTrack,
  setTrackColor,
  trackSwatch,
  group,
  transport,
  notify,
} = useStudio()
const previous = settings.value.trackEditor
const resume = previous && previous.song === song.value?.id ? previous : undefined
const scope = ref<'song' | 'default'>(resume?.defaults ? 'default' : 'song')
const id = ref(resume?.id ?? -1)
const routing = ref<InstanceType<typeof TrackRouting>>()
function backToCard() {
  routing.value?.showTrack(id.value)
}
function setColor(value: string) {
  if (scope.value === 'song' && id.value >= 0) setTrackColor(id.value, value)
  else track.value.color = value
}
const color = computed(() =>
  id.value >= 0 && scope.value === 'song'
    ? trackSwatch(id.value)
    : track.value.color || settings.value.right,
)
const track = ref(trackMix())
const key = computed(() => (scope.value === 'default' ? 'default' : (song.value?.id ?? 'default')))
const slots = computed(() =>
  [
    ...new Set([
      ...(score.value?.tracks ?? []),
      ...Object.keys(user.mixes[key.value] ?? {}).map(Number),
    ]),
  ].sort((a, b) => a - b),
)
if (!resume || (id.value >= 0 && !slots.value.includes(id.value))) {
  id.value = -1
  settings.value.panelScroll.tracks = 0
}
watch(
  [id, scope, song],
  () => {
    if (song.value)
      settings.value.trackEditor = {
        song: song.value.id,
        id: id.value,
        defaults: scope.value === 'default',
      }
  },
  { immediate: true },
)
const customized = computed(() => !!user.mixes[key.value]?.[id.value])
const current = computed(() =>
  id.value < 0 ? settings.value.master : resolveMix(user, key.value, id.value),
)
let syncing = false
function load() {
  syncing = true
  track.value = { ...current.value }
  syncing = false
}
watch(song, () => {
  id.value = -1
  scope.value = 'song'
  settings.value.panelScroll.tracks = 0
  void nextTick(() => routing.value?.showTrack(-1))
})
watch(current, load, { immediate: true, flush: 'sync', deep: true })
function save() {
  const t = track.value
  if (id.value < 0) settings.value.master = { ...t }
  else if (scope.value === 'song') editTrack(id.value, { ...t })
  else {
    user.mixes.default ??= {}
    user.mixes.default[id.value] = { ...t }
  }
}
watch(
  track,
  () => {
    if (!syncing) save()
  },
  { deep: true, flush: 'sync' },
)
const drum = computed(
  () =>
    scope.value === 'song' &&
    score.value?.timing?.parts?.[id.value]?.channel === 9 &&
    score.value?.tracks.length !== 1,
)
function selectPractice(value: boolean) {
  const t = track.value
  track.value = {
    ...t,
    practice: value,
    route:
      value && (t.route === 'off' || (drum.value && t.route === 'auto'))
        ? drum.value
          ? 'left'
          : 'auto'
        : t.route,
  }
  if (value && scope.value === 'song') settings.value.part = 'tracks'
}
function selectRoute(route: HandRoute) {
  track.value = { ...track.value, route, practice: route === 'off' ? false : track.value.practice }
}
function addSlot() {
  if (scope.value === 'default' && id.value < 0) {
    let next = 1
    while (user.mixes.default?.[next]) next++
    id.value = next
    load()
  }
  save()
  notify('已添加音轨 ' + id.value + ' 的独立配置')
}
function reset() {
  if (id.value < 0) settings.value.master = trackMix()
  else delete user.mixes[key.value]?.[id.value]
  if (!slots.value.includes(id.value)) id.value = -1
  load()
  transport.reconfigure(true)
}
function selectTrack(region: 'song' | 'default', track = -1) {
  scope.value = region
  id.value = track
}
</script>
<template>
  <SettingsGroup
    label="声音与播放"
    name="sound"
    :summary="settings.songAudio ? '音量 ' + Math.round(settings.volume * 100) + '%' : '曲谱静音'"
  >
    <Slider label="主音量" v-model="settings.volume" />
    <div class="check-grid">
      <label>曲谱发声<input type="checkbox" v-model="settings.songAudio" /></label>
    </div>
    <label class="option"
      >播放顺序<select v-model="settings.order" aria-label="播放顺序">
        <option value="list">列表循环</option>
        <option value="shuffle">连续随机播放</option>
        <option value="single">单曲循环</option>
        <option value="once">播完停止</option>
      </select></label
    >
    <Slider label="声音提前" v-model="settings.latency" :min="-250" :max="500" :step="5" unit=" ms" />
    <p>蓝牙耳机声音落后时，可增加提前量。</p>
    <p v-if="song">
      {{ song.title }} · {{ song.count.toLocaleString() }} 音 · {{ clock(song.duration) }} · 峰值
      {{ song.peak }} 音/秒
    </p>
  </SettingsGroup>
  <TrackRouting
    ref="routing"
    :model-value="scope === 'song' ? id : -1"
    @update:model-value="openEditor"
  />
  <div ref="editor">
    <SettingsGroup
      label="音轨详情"
      name="editor"
      :summary="id < 0 ? '演奏与默认音轨' : (scope === 'song' ? '本曲 · 音轨 ' : '通用 · 音轨 ') + id"
    >
      <div class="option-buttons">
        <button :aria-pressed="scope === 'song'" @click="selectTrack('song')">本曲设置</button>
        <button :aria-pressed="scope === 'default'" @click="selectTrack('default')">通用音轨</button>
      </div>
      <div class="track-choice">
        <select aria-label="当前音轨" v-model.number="id">
          <option :value="-1">演奏与默认音轨</option>
          <option v-for="n of slots" :key="n" :value="n">
            音轨 {{ n }}{{ n === score?.melody ? ' · 旋律候选' : ''
            }}{{ user.mixes[key]?.[n] ? ' · 独立' : '' }}
          </option>
        </select>
        <button v-if="customized" @click="reset">删除音轨设置</button>
        <button v-else-if="id >= 0 || scope === 'default'" @click="addSlot">添加音轨设置</button>
        <button v-else @click="reset">重置默认</button>
      </div>
      <p v-if="id === -1">这里控制自己弹奏的音色，并作为所有未单独设置音轨的默认值。</p>
      <p v-else>
        {{ scope === 'song' ? '只修改当前乐曲。' : '跨曲目按原始轨号应用。本曲设置优先。' }}
        修改后自动保存，删除配置不影响原谱。
      </p>
      <label class="option"
        >音色<select
          :value="id >= 0 && track.followInstrument ? -1 : track.instrument"
          @change="patch"
          aria-label="音色"
          class="patch"
        >
          <option v-if="id >= 0" :value="-1">跟随配器</option>
          <option v-for="b of banks" :key="b.id" :value="b.id">{{ b.id }} · {{ b.label }}</option>
        </select></label
      >
      <div class="check-grid">
        <label>本机发声<input type="checkbox" v-model="track.audio" /></label>
        <label>MIDI 输出<input type="checkbox" v-model="track.midi" /></label>
        <label>显示瀑布音符<input type="checkbox" v-model="track.show" /></label>
        <label v-if="id >= 0"
          >自选跟练<input
            type="checkbox"
            :checked="track.practice"
            @change="selectPractice(($event.target as HTMLInputElement).checked)"
        /></label>
      </div>
      <label class="option"
        >谱与手<select
          :value="drum && track.route === 'auto' ? 'off' : track.route"
          aria-label="当前音轨谱与手"
          @change="selectRoute(($event.target as HTMLSelectElement).value as HandRoute)"
        >
          <option value="auto" v-if="!drum">自动分配</option>
          <option value="left">左手</option>
          <option value="right">右手</option>
          <option value="off">仅伴奏</option>
        </select></label
      >
      <Slider label="音轨音量" v-model="track.volume" :max="2" />
      <Slider label="松键延音" v-model="track.sustain" :max="5" :step="0.01" unit=" 秒" />

      <div class="option">
        <label
          >独立颜色
          <input
            type="color"
            :value="color"
            @input="setColor(($event.target as HTMLInputElement).value)"
          />
        </label>
        <button :aria-pressed="!track.color" :disabled="!track.color" @click="setColor('')">
          自动配色
        </button>
      </div>
      <p v-if="scope === 'song' && id >= 0 && group.palette !== 'tracks'">改色会切换到分轨配色。</p>
      <Slider label="白键音符" v-model="track.white" />
      <Slider label="黑键音符" v-model="track.black" />

      <p>调整谱与手或练习声部后，将重新安排指法和本轮计分。</p>
      <button v-if="scope === 'song' && id >= 0" class="secondary block" @click="backToCard">
        返回音轨 {{ id }}
      </button>
    </SettingsGroup>
  </div>
</template>
