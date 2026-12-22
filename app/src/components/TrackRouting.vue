<script setup lang="ts">
import { computed, ref, shallowRef, watch, nextTick } from 'vue'
import { ListChecks, Undo2, ChevronLeft, ChevronRight, Headphones } from '@lucide/vue'
import { useStudio } from '../studio'
import { styles, palettes } from '../music/ensemble'
import { pitchName } from '../music/model'
import type { TrackMix, Ensemble, ArrangementStyle } from '../data/profile'
import TrackCard from './TrackCard.vue'
import ToneSelect from './ToneSelect.vue'
const props = defineProps<{ modelValue: number }>()
const emit = defineEmits<{ 'update:modelValue': [id: number] }>()
const {
  song,
  score,
  group,
  openSettings,
  solo,
  user,
  settings,
  base,
  mix,
  setGroup,
  editTrack,
  isolate,
  notify,
} = useStudio()
const mixer = ref<HTMLElement>()
async function showTrack(id: number) {
  if (id < 0) {
    mixer.value?.closest('.panel-body')?.scrollTo(0, 0)
    return
  }
  const row = filtered.value.findIndex((r) => r.id === id)
  if (row < 0) query.value = ''
  await nextTick()
  page.value = Math.max(0, Math.floor(filtered.value.findIndex((r) => r.id === id) / size))
  await nextTick()
  mixer.value?.querySelector<HTMLElement>('.part-card.active')?.scrollIntoView({ block: 'center' })
}
defineExpose({ showTrack })
const batch = ref(false),
  picked = ref<Record<number, boolean>>({}),
  page = ref(0),
  query = ref('')
const level = ref(1),
  instrument = ref(-1)
const all = computed(() => score.value?.info ?? [])
const ids = computed(() => score.value?.tracks ?? [])
const selection = computed(() => ids.value.filter((id) => picked.value[id]))
const practiceCount = computed(
  () => ids.value.filter((id) => mix(id).practice && mix(id).route !== 'off').length,
)
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return all.value
  return all.value.filter((row) =>
    (row.id + ' ' + (score.value?.timing?.parts?.[row.id]?.name ?? '')).toLowerCase().includes(q),
  )
})
const size = 10
const pages = computed(() => Math.ceil(filtered.value.length / size))
const listed = computed(() => filtered.value.slice(page.value * size, (page.value + 1) * size))
const melody = computed({
  get: () => {
    const id = user.melodies[song.value?.id ?? '']
    return ids.value.includes(id) && mix(id).route !== 'off' ? id : -1
  },
  set: (v: number) => {
    if (!song.value) return
    if (v < 0) delete user.melodies[song.value.id]
    else user.melodies[song.value.id] = v
  },
})
const backup = shallowRef<
  { group: Ensemble; mixes: Record<number, TrackMix>; part: typeof settings.value.part } | undefined
>()
function remember() {
  if (!song.value) return
  backup.value = {
    group: { ...group.value },
    mixes: { ...user.mixes[song.value.id] },
    part: settings.value.part,
  }
}
function undo() {
  if (!backup.value || !song.value) return
  user.ensembles[song.value.id] = backup.value.group
  user.mixes[song.value.id] = backup.value.mixes
  settings.value.part = backup.value.part
  backup.value = undefined
}
watch(query, () => (page.value = 0))
watch(song, () => {
  batch.value = false
  picked.value = {}
  query.value = ''
  page.value = 0
  backup.value = undefined
})
function arrange(arrangement: ArrangementStyle) {
  remember()
  setGroup({ arrangement })
  for (const id of ids.value) if (!base(id).followInstrument) editTrack(id, { followInstrument: true })
}
function editPalette() {
  openSettings('scene')
}
function selectAll() {
  if (selection.value.length) picked.value = {}
  else picked.value = Object.fromEntries(filtered.value.map((x) => [x.id, true]))
}
function apply(change: Partial<TrackMix>) {
  if (!selection.value.length) return
  remember()
  for (const id of selection.value) editTrack(id, change)
}
function practice(id: number, checked: boolean) {
  const current = base(id)
  editTrack(id, {
    practice: checked,
    route:
      checked && mix(id).route === 'off'
        ? score.value?.timing?.parts?.[id]?.channel === 9
          ? 'left'
          : 'auto'
        : current.route,
  })
  if (checked) settings.value.part = 'tracks'
  else if (!practiceCount.value && settings.value.part === 'tracks') settings.value.part = 'both'
}
function useSelection() {
  remember()
  for (const id of ids.value) {
    const chosen = !!picked.value[id]
    if (chosen !== mix(id).practice || (chosen && mix(id).route === 'off')) practice(id, chosen)
  }
  settings.value.part = 'tracks'
}
function auto() {
  remember()
  for (const id of ids.value)
    if (base(id).route !== 'auto' || base(id).practice) editTrack(id, { route: 'auto', practice: false })
  settings.value.part = 'both'
}
function reset() {
  if (!song.value || !confirm('恢复本曲的默认音轨与配器？移调、配色方案和旋律修正会保留。')) return
  delete user.mixes[song.value.id]
  setGroup({ arrangement: 'original' })
  melody.value = -1
  emit('update:modelValue', -1)
  backup.value = undefined
  isolate([])
  if (settings.value.part === 'tracks') settings.value.part = 'both'
  notify('已恢复本曲的默认音轨')
}
</script>
<template>
  <section ref="mixer" class="mixer" v-if="song && score">
    <div class="mixer-top">
      <h3>{{ all.length }} 条音轨</h3>
      <span v-if="practiceCount" class="training-count">已选 {{ practiceCount }} 轨练习</span>
      <button v-if="solo.size" @click="isolate([])" class="text-button"><Headphones />退出独奏</button>
      <button v-if="backup" @click="undo" aria-label="撤销上次搭配" title="撤销上次搭配">
        <Undo2 />
      </button>
      <button v-if="all.length > 1" :aria-pressed="batch" @click="batch = !batch">
        <ListChecks />{{ batch ? '完成' : '批量' }}
      </button>
    </div>
    <div class="arrange-row" v-if="all.length > 1">
      <label
        >配器<select
          :value="group.arrangement"
          aria-label="整曲配器"
          @change="arrange(($event.target as HTMLSelectElement).value as ArrangementStyle)"
        >
          <option v-for="(name, k) in styles" :key="k" :value="k">{{ name }}</option>
        </select></label
      >
      <button class="text-button" aria-label="调整音符配色" @click="editPalette">
        配色 · {{ palettes[group.palette] }} ›
      </button>
    </div>
    <div class="batch-mix" v-if="batch">
      <div class="mix-tools">
        <button @click="selectAll">
          {{ selection.length ? '清空' : query ? '选中筛选结果' : '全选' }}
        </button>
        <span>已选 {{ selection.length }}</span>
        <button :disabled="!selection.length" @click="isolate(selection)">独奏所选</button>
        <button :disabled="!selection.length" @click="useSelection">只练所选</button>
      </div>
      <div class="mix-tools">
        <ToneSelect automatic="跟随配器" label="批量音色" v-model="instrument" />
        <button
          :disabled="!selection.length"
          @click="
            apply(
              instrument === -1 ? { followInstrument: true } : { followInstrument: false, instrument },
            )
          "
        >
          统一音色
        </button>
      </div>
      <div class="mix-tools">
        <input
          type="range"
          min="0"
          max="2"
          step=".01"
          aria-label="批量音量"
          v-model.number="level"
          :style="{ '--fill': level * 50 + '%' }"
        />
        <span>{{ Math.round(level * 100) }}%</span>
        <button :disabled="!selection.length" @click="apply({ volume: level })">统一音量</button>
      </div>
      <div class="mix-tools batch-switches">
        <button :disabled="!selection.length" @click="apply({ muted: true })">静音</button>
        <button :disabled="!selection.length" @click="apply({ muted: false, audio: true })">发声</button>
        <button :disabled="!selection.length" @click="apply({ show: false })">隐藏</button>
        <button :disabled="!selection.length" @click="apply({ show: true })">显示</button>
        <button :disabled="!selection.length" @click="apply({ route: 'auto' })">自动分配</button>
        <button :disabled="!selection.length" @click="apply({ route: 'left' })">左手</button>
        <button :disabled="!selection.length" @click="apply({ route: 'right' })">右手</button>
        <button :disabled="!selection.length" @click="apply({ route: 'off' })">仅伴奏</button>
      </div>
    </div>
    <div v-if="ids.length > size" class="mix-tools pager">
      <input type="search" placeholder="按轨号、轨名查找" aria-label="筛选音轨" v-model="query" />
      <button :disabled="!page" @click="page--" aria-label="上一页音轨"><ChevronLeft /></button>
      {{ pages ? page + 1 : 0 }} / {{ pages }}
      <button :disabled="page + 1 >= pages" @click="page++" aria-label="下一页音轨">
        <ChevronRight />
      </button>
    </div>
    <div class="part-cards">
      <TrackCard
        v-for="row in listed"
        :key="row.id"
        :row="row"
        :active="props.modelValue === row.id"
        :batch="batch"
        v-model="picked[row.id]"
        @edit="emit('update:modelValue', row.id)"
        @practice="practice(row.id, $event)"
      />
    </div>
    <p v-if="!listed.length">没有匹配的音轨。</p>
    <p v-else-if="all.length > 1">
      「仅伴奏」保留声音和瀑布。勾选练习后，进入练习或跟弹时只练所选音轨。
    </p>
    <label class="option" v-if="all.length > 1 && all.some((row) => mix(row.id).route !== 'off')"
      >首选旋律轨<select aria-label="旋律轨" v-model.number="melody">
        <option :value="-1">自动识别 · {{ score.melody }} 轨</option>
        <option v-for="r of all" :key="r.id" :value="r.id" :disabled="mix(r.id).route === 'off'">
          音轨 {{ r.id }} · {{ pitchName(r.lo) }}–{{ pitchName(r.hi) }}
        </option>
      </select></label
    >
    <p v-if="all.length > 1 && melody >= 0">用于固定旋律轨、旋律练习和自动配器。自动跟旋律仍可换轨。</p>
    <div class="routing-actions">
      <button class="text-button" @click="auto">全部自动分配</button>
      <button
        v-if="
          melody >= 0 ||
          group.arrangement !== 'original' ||
          Object.keys(user.mixes[song.id] ?? {}).length
        "
        class="text-button"
        @click="reset"
      >
        重置本曲音轨设置
      </button>
    </div>
  </section>
</template>
