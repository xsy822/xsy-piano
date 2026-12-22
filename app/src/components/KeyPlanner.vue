<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRight, Pin, X, ListMusic, ChevronLeft, ChevronRight } from '@lucide/vue'
import { useStudio } from '../studio'
import { doName, keyAt, planKeys, setKeyEdit, type KeyPolicy, type KeySection } from '../music/key-plan'
import { pitchClass } from '../music/tuning'
import { letters, transcribe } from '../music/notation'
import { printedTargets } from '../music/practice'
import { clock } from '../music/model'
import SettingsGroup from './SettingsGroup.vue'
const {
  settings: s,
  user,
  score,
  keyInfo,
  openSettings,
  completeSheet,
  view,
  notationMix,
  keyEdits,
  transport,
  notify,
  song,
} = useStudio()
// The single-key selector should agree with what the reader actually
// prints, including an earlier simplification in the transpose panel.
const writtenTonic = computed({
  get: () => keyInfo.value.source,
  set: (root: number) => {
    s.value.tonic = pitchClass(root + keyInfo.value.offset)
  },
})
const training = computed(() => view.value.mode === 'practice')
const policy = [
  ['single', '单一首调'],
  ['stable', '少换调'],
  ['clear', '少半音'],
] as const
const active = computed(() => s.value.keyPolicy !== 'single')
const preview = computed(() => {
  const source = completeSheet.value,
    raw = score.value,
    settings = s.value
  if (!source || !raw) return
  if (source.keyPlan) return source.keyPlan
  if (settings.sheet === 'both' || settings.sheet === 'jianpu')
    return planKeys(source.columns, raw, source.grid, 'stable', settings.tonic, keyEdits.value)
  return transcribe(
    raw,
    { ...settings, sheet: 'jianpu', keyPolicy: active.value ? settings.keyPolicy : 'stable' },
    notationMix,
    printedTargets(raw, settings, notationMix, training.value),
    keyEdits.value,
  ).keyPlan
})
const sections = computed(() => preview.value?.sections ?? [])
const shift = computed(() => keyInfo.value.shift)
const names = computed(() =>
  Array.from(new Set(sections.value.map((section) => doName(section.root, shift.value)))).join(' · '),
)
const detailed = computed({
  get: () => s.value.expandedGroups['key-list'] ?? false,
  set: (value: boolean) => (s.value.expandedGroups['key-list'] = value),
})
const current = computed(() => (preview.value ? keyAt(preview.value, view.value.position) : 0))
// Only render a page of the map on exceptionally long imported scores.
const page = ref(0),
  size = 12
const pages = computed(() => Math.ceil(sections.value.length / size))
const shown = computed(() => sections.value.slice(page.value * size, (page.value + 1) * size))
watch([current, sections], () => (page.value = Math.floor(current.value / size)), { immediate: true })
const stamp = (ms: number) => {
  const tenths = Math.round(ms / 100)
  return clock(tenths * 100) + (tenths % 10 ? '.' + (tenths % 10) : '')
}
const gap = (ms: number) => (ms < 100 ? '连奏' : (ms / 1000).toFixed(1) + ' 秒')
const start = ref(0),
  stop = ref(0),
  key = ref(0)
const seconds = (ms: number) => Math.round(ms) / 1000
const end = computed(() => Math.ceil(score.value?.end ?? 0) / 1000)
const box = ref<HTMLElement>()
const title = (i: number) => '1=' + doName(i, shift.value)
function change(v: KeyPolicy) {
  s.value.keyPolicy = v
  if (v !== 'single' && !['jianpu', 'both'].includes(s.value.sheet))
    s.value.sheet = s.value.sheet === 'staff' ? 'both' : 'jianpu'
}
function range(section: KeySection | undefined) {
  if (!section) return
  start.value = Math.floor(section.from) / 1000
  stop.value = section.to === score.value?.end ? end.value : Math.floor(section.to) / 1000
  key.value = pitchClass(section.root + shift.value)
}
function here() {
  range(sections.value[current.value])
  start.value = Math.floor(Math.max(0, transport.now)) / 1000
}
function loop() {
  start.value = seconds(transport.loopA ?? 0)
  stop.value = seconds(transport.loopB ?? 0)
}
function choose(section: KeySection) {
  range(section)
  if (transport.loop && (section.from < transport.loopA! || section.from >= transport.loopB!))
    return notify('当前段在循环区间外，已选中供修正')
  transport.seek(section.from)
}
function fix() {
  if (!song.value || !preview.value) return
  if (
    !Number.isFinite(start.value) ||
    !Number.isFinite(stop.value) ||
    start.value < 0 ||
    stop.value > end.value ||
    Math.round(stop.value * 1000) <= Math.round(start.value * 1000)
  )
    return notify('请输入曲目范围内的起止秒数')
  const next = setKeyEdit(keyEdits.value, {
    from: Math.round(start.value * 1000),
    to: Math.round(stop.value * 1000),
    root: pitchClass(key.value - shift.value - preview.value.base),
  })
  if (next.length > 2048) return notify('已达分段上限，请先合并相邻区间')
  user.keyEdits[song.value.id] = next
  notify('已保存本曲调号')
}
function remove(index: number) {
  if (!song.value) return
  user.keyEdits[song.value.id] = keyEdits.value.filter((_, i) => i !== index)
}
watch([song, sections, shift], () => range(sections.value[current.value]), { immediate: true })
watch(
  [current, box, sections, detailed],
  () => {
    const el = box.value?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!box.value || !el || detailed.value) return
    box.value.scrollLeft = el.offsetLeft - (box.value.clientWidth - el.clientWidth) / 2
  },
  { flush: 'post' },
)
</script>
<template>
  <section class="key-planner">
    <div class="key-header">
      <strong title="仅改变数字与调号的写法，播放音高不变">简谱标调</strong>
      <span v-if="preview && !preview.before && !preview.after">无临时升号</span>
      <span v-else-if="preview"
        >{{ active ? '临时升号' : '预计升号' }} {{ preview.before }} → <b>{{ preview.after }}</b></span
      >
    </div>
    <div class="option-buttons">
      <button
        v-for="[id, name] of policy"
        :key="id"
        :aria-pressed="s.keyPolicy === id"
        @click="change(id)"
      >
        {{ name }}
      </button>
    </div>
    <template v-if="!active">
      <div v-if="keyInfo.guess != null" class="option">
        简谱首调 · 1 = {{ letters[keyInfo.source] }}
        <button class="text-button" @click="openSettings('tune')">自动找调中 · 调整</button>
      </div>
      <label class="option" v-else>
        简谱首调<select v-model.number="writtenTonic" aria-label="简谱首调">
          <option v-for="(name, i) of letters" :key="name" :value="i">1 = {{ name }}</option>
        </select></label
      >
      <p v-if="shift % 12">
        谱面数字按 1={{ letters[keyInfo.source] }} 写，发声与谱首标记为 1={{
          doName(keyInfo.sounding)
        }}。
      </p>
      <button
        v-if="preview && (preview.before > preview.after || sections.length > 1)"
        class="key-enable"
        @click="change('stable')"
        aria-label="应用分段建议"
      >
        <span>建议用调 · {{ names }}</span
        ><ArrowRight />
      </button>
    </template>
    <template v-else-if="preview">
      <div class="key-names">
        全曲用调 <b>{{ names }}</b>
        <button
          v-if="sections.length > 1"
          aria-label="用调明细"
          :aria-expanded="detailed"
          @click="detailed = !detailed"
        >
          <ListMusic />{{ sections.length }} 段 · {{ detailed ? '收起' : '明细' }}
        </button>
        <small v-else>1 段</small>
      </div>
      <div v-if="pages > 1" class="pages">
        <button :disabled="!page" aria-label="上页调号" @click="page--"><ChevronLeft /></button>
        {{ page + 1 }} / {{ pages }}
        <button :disabled="page + 1 === pages" aria-label="下页调号" @click="page++">
          <ChevronRight />
        </button>
      </div>
      <div class="key-list" ref="box" :class="{ detailed: detailed && sections.length > 1 }">
        <div v-if="detailed && sections.length > 1" class="key-fields">
          <span>调号</span><span>起点</span><span>前方空隙</span><span>临时升号</span>
        </div>
        <button
          v-for="(section, i) of shown"
          :key="section.from"
          :aria-pressed="current === page * size + i"
          :aria-label="'定位调号 ' + (page * size + i + 1) + ' ' + title(section.root)"
          @click="choose(section)"
          :title="
            '从 ' +
            stamp(section.from) +
            ' 开始，本段剩余 ' +
            section.after +
            ' 个临时升号，前方空隙约 ' +
            (section.gap / 1000).toFixed(1) +
            ' 秒'
          "
        >
          <span><Pin v-if="section.manual" />{{ title(section.root) }}</span>
          <small>{{ stamp(section.from) }}</small>
          <template v-if="detailed && sections.length > 1">
            <small>{{ !page && !i ? '—' : gap(section.gap) }}</small>
            <small>{{ section.after }} 个</small>
          </template>
        </button>
      </div>
      <p v-if="detailed && sections.length > 1">空隙按本声部上一个音的松键时间估算。点调号定位。</p>
      <p v-else>点调号定位。标调只改变简谱写法，音高不变。</p>
      <SettingsGroup
        name="key-edit"
        label="手动标调"
        :summary="keyEdits.length ? '已标 ' + keyEdits.length + ' 段' : '本曲'"
      >
        <div class="ranges">
          <label
            >起点（秒）<input
              aria-label="标调起点"
              type="number"
              v-model.number="start"
              min="0"
              :max="end"
              step=".001"
          /></label>
          <label
            >终点（秒）<input
              aria-label="标调终点"
              type="number"
              v-model.number="stop"
              min="0"
              :max="end"
              step=".001"
          /></label>
        </div>
        <div class="key-presets">
          <button @click="range(sections[current])">当前段</button>
          <button @click="here">从这里</button>
          <button @click="stop = seconds(transport.now)">到这里</button>
          <button v-if="view.a != null && view.b != null" @click="loop">使用 A–B</button>
        </div>
        <div class="option">
          <select v-model.number="key" aria-label="本段调号">
            <option v-for="n in 12" :key="n" :value="n - 1">1 = {{ doName(n - 1) }}</option>
          </select>
          <button class="text-button" @click="fix">应用本段调号</button>
        </div>
        <div v-for="(edit, i) in keyEdits" :key="edit.from" class="option">
          <span>{{ stamp(edit.from) }} – {{ stamp(edit.to) }}</span>
          <b>{{ title(edit.root + preview.base) }}</b>
          <button :aria-label="'删除手动调号 ' + (i + 1)" @click="remove(i)"><X /></button>
        </div>
      </SettingsGroup>
    </template>
    <p v-else>当前声部没有可分析的简谱音符。</p>
  </section>
</template>
<style scoped>
.key-planner {
  padding-top: 14px;
}
.key-header,
.key-names,
.key-enable {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.key-header {
  font-size: 14px;
  margin-bottom: 9px;
}
.key-header span,
.key-names {
  font-size: 12px;
  color: var(--muted);
}
.key-header b,
.key-names b {
  color: #9be1d9;
  font-weight: 600;
}
.key-names {
  margin: 6px 0 4px;
  min-height: 32px;
}
.key-names button,
.pages button {
  padding: 3px 0 3px 7px;
  gap: 5px;
  color: #c8beff;
  font-size: 12px;
}
.key-names button svg,
.pages svg {
  width: 15px;
  height: 15px;
}
.pages {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  font-size: 12px;
  gap: 6px;
  color: var(--muted);
}
.pages button {
  padding: 2px;
}
.key-names b {
  flex: 1;
  line-height: 1.55;
  word-break: break-word;
}
.key-names small {
  font-size: 12px;
  white-space: nowrap;
}
.key-enable {
  width: 100%;
  padding: 6px 0;
  text-align: left;
  font-size: 12px;
  color: #b9bbdc;
  white-space: normal;
}
.key-enable svg {
  flex-shrink: 0;
  width: 15px;
}
.key-list {
  display: flex;
  gap: 6px;
  position: relative;
  overflow-x: auto;
  padding-block: 1px 4px;
}
.key-list button {
  flex: none;
  flex-direction: column;
  gap: 3px;
  min-width: 67px;
  padding: 8px 10px;
  background: #ffffff08;
  border: 1px solid transparent;
}
.key-list button[aria-pressed='true'] {
  background: #333050;
  border-color: #b3a4ff44;
  color: #efeaff;
}
.key-list span {
  display: flex;
  gap: 3px;
  align-items: center;
  font-weight: 600;
  font-size: 14px;
}
.key-list svg {
  width: 12px;
  height: 12px;
}
.key-list small {
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
}
.key-list.detailed {
  flex-direction: column;
  gap: 3px;
}
.key-fields,
.key-list.detailed button {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr;
  justify-items: center;
  align-items: center;
  gap: 2px;
  padding: 7px 2px;
}
.key-fields span {
  font-size: 12px;
  font-weight: 400;
  color: var(--muted);
}
.key-list.detailed button span {
  font-size: 13px;
}
.key-list.detailed button small {
  font-size: 12px;
}
.ranges,
.key-presets {
  display: flex;
  gap: 8px;
  font-size: 12px;
  color: #b1b8cc;
}
.ranges label {
  flex: 1;
  min-width: 0;
}
.ranges input {
  width: 100%;
  background: #0c1023;
  color: var(--ink);
  border: 1px solid var(--line);
  padding: 8px;
  border-radius: 7px;
  margin-top: 6px;
}
.key-presets {
  flex-wrap: wrap;
  margin-top: 7px;
  gap: 5px;
}
.key-presets button {
  padding: 3px 7px;
  font-size: 12px;
}
</style>
