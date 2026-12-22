<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRight, ChevronLeft, ChevronRight, LocateFixed, X } from '@lucide/vue'
import { useStudio } from '../studio'
import { lineSections, setLineEdit } from '../music/melody'
import { clock } from '../music/model'
const {
  settings: s,
  score,
  song,
  user,
  transport,
  mode,
  panel,
  mix,
  editTrack,
  openOriginal,
  notify,
  view,
} = useStudio()
const id = computed(() => song.value?.id ?? '')
const ids = computed(
  () => score.value?.tracks.filter((i) => score.value?.timing?.parts?.[i]?.channel !== 9) ?? [],
)
const active = (i: number) => mix(i).route !== 'off'
function include(i: number) {
  if (!active(i)) editTrack(i, { route: 'auto' })
}
const visible = computed(() => ids.value.filter(active))
const sections = computed(() => {
  const music = score.value
  return music?.line ? lineSections(music, music.line) : []
})
const total = computed(() => sections.value.reduce((n, v) => n + v.count, 0))
const edits = computed(() => user.lineEdits[id.value] ?? [])
const pins = computed(() => Object.keys(user.linePins[id.value] ?? {}).length)
const focus = computed({
  get: () => (active(user.melodies[id.value]) ? (user.melodies[id.value] ?? -1) : -1),
  set: (v: number) => {
    if (v < 0) delete user.melodies[id.value]
    else {
      include(v)
      user.melodies[id.value] = v
    }
  },
})
const from = ref(0),
  to = ref(0),
  track = ref(-1)
const end = computed(() => Math.ceil((score.value?.end ?? 0) / 100) / 10)
const seconds = (n: number) => Math.round(n / 100) / 10
function now() {
  from.value = seconds(Math.max(0, transport.now))
  to.value = Math.min(end.value, from.value + 8)
}
function loop() {
  from.value = seconds(transport.loopA ?? 0)
  to.value = seconds(transport.loopB ?? 0)
}
watch(id, now, { immediate: true })
function correct() {
  const a = Math.round(from.value * 1000),
    b = Math.round(to.value * 1000)
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b <= a || b > 1000 * end.value)
    return notify('请填写本曲范围内的起止秒数，结束时间需晚于起点')
  if (track.value >= 0) include(track.value)
  const next = setLineEdit(edits.value, { from: a, to: b, track: track.value })
  if (next.length > 2048) return notify('本曲修正太多，请先合并相邻区段')
  user.lineEdits[id.value] = next
  notify('已保存本曲旋律修正')
}
function practice() {
  if (!total.value) return
  s.value.part = 'line'
  s.value.targetSheet = true
  if (s.value.sheet === 'off' || s.value.sheet === 'staff') s.value.sheet = 'jianpu'
  mode('practice')
  panel.value = undefined
}
function seek(time: number) {
  if (transport.loop && (time < transport.loopA! || time >= transport.loopB!))
    return notify('请先清除当前循环区间')
  transport.seek(time)
  now()
}
const current = computed(() => {
  let lo = 0,
    hi = sections.value.length
  while (lo + 1 < hi) {
    const i = (lo + hi) >>> 1
    if (sections.value[i].from <= view.value.position) lo = i
    else hi = i
  }
  return lo
})
const first = ref(0)
watch(
  [current, sections],
  ([i]) => {
    first.value = Math.floor(i / 8) * 8
  },
  { immediate: true },
)
const visibleSections = computed(() => sections.value.slice(first.value, first.value + 8))
</script>
<template>
  <section class="melody-settings" v-if="score && song">
    <template v-if="s.numberMode === 'adaptive'">
      <div class="option-buttons">
        <button
          v-for="(name, k) in { core: '主干音', balanced: '平衡', rich: '保留装饰音' }"
          :key="k"
          :aria-pressed="s.lineDetail === k"
          @click="s.lineDetail = k"
        >
          {{ name }}
        </button>
      </div>
      <p>旋律自动换轨，句尾的伴奏留给播放器。浅色 0 表示休止，不用弹。</p>
      <div class="line-route" v-if="total">
        <div class="line-title">
          旋律走向 · {{ total }} 音
          <template v-if="sections.length > 8">
            <button aria-label="前八段" :disabled="!first" @click="first -= 8"><ChevronLeft /></button>
            {{ 1 + first / 8 }} / {{ Math.ceil(sections.length / 8) }}
            <button aria-label="后八段" :disabled="first + 8 >= sections.length" @click="first += 8">
              <ChevronRight />
            </button>
          </template>
        </div>
        <div>
          <template v-for="(section, k) of visibleSections" :key="section.from">
            <ArrowRight v-if="k" />
            <button
              :aria-pressed="first + k === current"
              :title="'定位到 ' + section.from / 1000 + ' 秒'"
              @click="seek(section.from)"
            >
              <b>{{ section.track }} 轨</b><small>{{ clock(section.from) }}</small>
            </button>
          </template>
        </div>
      </div>
      <p v-else-if="!score.line">正在分析旋律…</p>
      <p v-else>没有可显示的旋律，请检查候选音轨和分段修正。</p>
      <details>
        <summary>候选音轨 · 已选 {{ visible.length }} / {{ ids.length }}</summary>
        <div class="line-options">
          <button
            v-for="i of ids"
            :key="i"
            :aria-label="'旋律候选 ' + i + ' 轨'"
            :aria-pressed="active(i)"
            @click="active(i) ? editTrack(i, { route: 'off' }) : include(i)"
          >
            {{ i }} 轨
          </button>
          <button @click="ids.forEach(include)">全部加入</button>
        </div>
        <p>已选音轨用于谱面和双手。取消选择后仍可听到伴奏。</p>
      </details>
      <details>
        <summary>分段修正{{ edits.length ? ' · ' + edits.length : '' }}</summary>
        <p>只改这首曲子。选定起止秒数，指定旋律轨或让该段休止。</p>
        <div class="line-input">
          <label
            >起点<input
              type="number"
              min="0"
              :max="end"
              step=".1"
              v-model.number="from"
              aria-label="修正起点秒数"
          /></label>
          <label
            >终点<input
              type="number"
              min="0"
              :max="end"
              step=".1"
              v-model.number="to"
              aria-label="修正终点秒数"
          /></label>
        </div>
        <div class="line-options">
          <button @click="now"><LocateFixed />从当前开始</button>
          <button @click="to = seconds(transport.now)">到当前结束</button>
          <button v-if="view.a != null && view.b != null" @click="loop">使用 A–B</button>
        </div>
        <div class="option">
          <select aria-label="修正方式" v-model.number="track">
            <option :value="-1">指定休止</option>
            <option v-for="i of ids" :key="i" :value="i">指定第 {{ i }} 轨</option>
            <option :value="-2">恢复自动</option>
          </select>
          <button class="text-button" @click="correct">应用到本段</button>
        </div>
        <div class="option" v-for="(mark, i) of edits" :key="mark.from">
          <button @click="seek(mark.from)">{{ mark.from / 1000 }} – {{ mark.to / 1000 }} 秒</button>
          {{ mark.track < 0 ? '休止' : mark.track + ' 轨' }}
          <button :aria-label="'删除修正 ' + (i + 1)" @click="edits.splice(i, 1)"><X /></button>
        </div>
      </details>
      <button class="text-button" aria-label="逐音修正" @click="openOriginal(true)">
        逐音修正{{ pins ? ' · 已改 ' + pins + ' 音' : ' · 选择或移除旋律音' }} →
      </button>
      <button v-if="total" class="secondary block" @click="practice">按这条旋律练习</button>
    </template>
    <label v-if="s.numberMode === 'melody'" class="option">
      固定旋律轨<select aria-label="固定旋律轨" v-model.number="focus">
        <option :value="-1">自动选择 · {{ score.melody }} 轨</option>
        <option v-for="i of ids" :key="i" :value="i">第 {{ i }} 轨</option>
      </select>
    </label>
  </section>
</template>

<style scoped>
.melody-settings {
  font-size: 13px;
  color: #c5cbe0;
}
.melody-settings .option-buttons {
  margin-top: 10px;
}
.melody-settings .option-buttons button {
  font-size: 13px;
  padding: 8px 5px;
}
.line-route {
  padding: 12px;
  background: #11142580;
  border-radius: 12px;
  margin: 8px 0;
}
.line-route .line-title {
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--muted);
  gap: 3px;
}
.line-route .line-title button {
  padding: 4px;
  min-height: 22px;
  min-width: 22px;
}
.line-title button:first-child {
  margin-left: auto;
}
.line-route div,
.line-options {
  display: flex;
  gap: 6px;
  align-items: center;
  overflow-x: auto;
}
.line-route button,
.line-options button {
  background: #ffffff09;
  padding: 6px 9px;
  min-width: auto;
  flex: none;
  font-size: 13px;
}
.line-route button {
  flex-direction: column;
  gap: 3px;
  min-width: 58px;
}
.line-route button[aria-pressed='true'],
.line-options button[aria-pressed='true'] {
  background: #383556;
  color: #ded8ff;
}
.line-route small {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.line-route svg,
.line-options svg {
  width: 14px;
  height: 14px;
  flex: none;
  color: #989db5;
}
.line-options {
  flex-wrap: wrap;
  margin: 10px 0;
}
details {
  border-bottom: 1px solid var(--line);
  padding: 4px 0;
}
summary {
  padding-block: 10px;
  cursor: pointer;
}
.line-input {
  display: flex;
  gap: 14px;
}
.line-input label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}
.line-input input {
  width: 100%;
  min-width: 0;
  padding: 9px;
  border-radius: 8px;
  background: #0c1023;
  border: 1px solid var(--line);
  color: var(--ink);
}
.melody-settings .secondary {
  margin: 12px 0;
}
</style>
