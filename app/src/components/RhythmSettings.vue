<script setup lang="ts">
import { computed } from 'vue'
import { useStudio } from '../studio'
import { clock } from '../music/model'
import { rhythmFor } from '../music/rhythm'
import SettingsGroup from './SettingsGroup.vue'
import Slider from './Slider.vue'
const { settings: s, score, transport, view, notify } = useStudio()
const rhythm = computed(() => (score.value ? rhythmFor(score.value, s.value) : undefined))
const original = computed(() => score.value?.timing && !score.value.timing.implicitMeter)
const source = computed({
  get: () =>
    !s.value.useMeter ? 'manual' : original.value && !s.value.forceEstimate ? 'score' : 'estimate',
  set: (v: string) => {
    const current = meter.value
    if (v === 'manual' && current) {
      if (current.beats <= 12) s.value.beats = current.beats
      if ([2, 4, 8, 16].includes(current.unit)) s.value.beatUnit = current.unit
    } else {
      s.value.beats = 4
      s.value.beatUnit = 4
    }
    s.value.useMeter = v !== 'manual'
    s.value.forceEstimate = v === 'estimate' && !!original.value
  },
})
const meter = computed(() => rhythm.value?.grid.meter(rhythm.value.grid.beat(view.value.position)))
const bpm = computed(() =>
  Math.round(60000 / (rhythm.value?.grid.durationAt(view.value.position) ?? 500)),
)
const names = { score: '原谱', estimate: '估算', manual: '手动', reference: '参考' }
const summary = computed(() => {
  const m = meter.value,
    r = rhythm.value
  return m && r ? names[r.source] + ' ' + m.beats + '/' + m.unit + ' · ' + bpm.value + ' BPM' : '自动'
})
const changes = computed(
  () =>
    rhythm.value?.grid.meters.map((m) => ({
      time: rhythm.value!.grid.ms(m.start),
      name: m.beats + '/' + m.unit,
    })) ?? [],
)
function jump(t: number) {
  if (transport.loop && (t < transport.loopA! || t >= transport.loopB!))
    return notify('请先清除循环区间')
  transport.seek(t)
}
</script>
<template>
  <SettingsGroup name="rhythm" label="拍号与时值" :summary="summary">
    <label class="option"
      >拍号来源<select aria-label="拍号来源" v-model="source">
        <option v-if="original" value="score">按原谱</option>
        <option value="estimate">自动估算</option>
        <option value="manual">手动指定</option>
      </select></label
    >
    <div v-if="source === 'manual'" class="option">
      拍号<label
        ><select aria-label="拍号" v-model.number="s.beats">
          <option v-for="n of 12" :value="n" :key="n">{{ n }}</option></select
        >/<select aria-label="拍号分母" v-model.number="s.beatUnit">
          <option v-for="n of [2, 4, 8, 16]" :value="n" :key="n">{{ n }}</option>
        </select></label
      >
    </div>
    <div v-if="changes.length > 1" class="meter-map">
      <button v-for="m in changes" :key="m.time" @click="jump(m.time)">
        {{ m.name }}<small>{{ clock(m.time) }}</small>
      </button>
    </div>
    <p v-if="rhythm?.source === 'reference'">重音规律不明显，暂按 4/4 分组。可以手动指定。</p>
    <p v-else-if="source === 'estimate'">按重音、低音和重复节奏分组。估算结果可以手动调整。</p>
    <label class="option"
      >拍速 · {{ bpm }} BPM<select
        aria-label="拍速来源"
        :value="s.bpm ? 'manual' : 'auto'"
        @change="
          s.bpm =
            ($event.target as HTMLSelectElement).value === 'manual'
              ? Math.min(250, Math.max(30, bpm))
              : 0
        "
      >
        <option value="auto">
          {{ score?.timing ? (score.timing.implicitTempo ? '默认拍速' : '按原谱') : '自动估速' }}
        </option>
        <option value="manual">手动指定</option>
      </select></label
    >
    <Slider v-if="s.bpm" label="参考拍速" v-model="s.bpm" :min="30" :max="250" :step="1" unit=" BPM" />
    <label class="option"
      >时值写法<select aria-label="时值写法" v-model="s.rhythmStyle">
        <option value="readable">按节奏规整</option>
        <option value="played">按触键时长</option>
      </select></label
    >
    <p>规整时参考相邻落键间隔。拍号、拍速按曲保存，只影响读谱。</p>
  </SettingsGroup>
</template>
<style scoped>
.meter-map {
  display: flex;
  gap: 6px;
  overflow: auto;
  padding: 6px 0;
}
.meter-map button {
  background: var(--raised);
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  padding: 7px 11px;
}
.meter-map small {
  color: var(--muted);
}
</style>
