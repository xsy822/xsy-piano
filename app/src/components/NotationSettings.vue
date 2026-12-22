<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight, Headphones, Layers, GraduationCap } from '@lucide/vue'
import { useStudio } from '../studio'
import Slider from './Slider.vue'
import MelodySettings from './MelodySettings.vue'
import VoicePicker from './VoicePicker.vue'
import { withAccompaniment } from '../music/projection'
import KeyPlanner from './KeyPlanner.vue'
import RhythmSettings from './RhythmSettings.vue'
import SettingsGroup from './SettingsGroup.vue'
const {
  settings: s,
  score,
  panel,
  mix,
  editTrack,
  view,
  audition,
  mode,
  openOriginal,
  openSettings,
} = useStudio()
const enabled = computed(() => score.value?.tracks.filter((id) => mix(id).route !== 'off') ?? [])
const visible = computed(() => s.value.sheet !== 'off')
const numbers = computed(() => s.value.sheet === 'jianpu' || s.value.sheet === 'both')
function showMelody() {
  s.value.numberMode = 'adaptive'
  if (!numbers.value) s.value.sheet = 'jianpu'
}
function setSheet(value: typeof s.value.sheet) {
  if (value === 'off') s.value.waterfall = true
  s.value.sheet = value
}
function practiceNumbers() {
  s.value.part = s.value.numberMode === 'piano' ? 'both' : 'numbers'
  s.value.targetSheet = true
  if (!visible.value) s.value.sheet = 'jianpu'
  if (view.value.mode !== 'practice') mode('practice')
  panel.value = undefined
}
function include() {
  for (const id of score.value?.tracks ?? [])
    if (score.value?.timing?.parts?.[id]?.channel !== 9 || score.value?.tracks.length === 1)
      editTrack(id, { route: 'auto' })
}
const modes = [
  ['staff', '五线谱'],
  ['jianpu', '简谱'],
  ['both', '双谱'],
  ['off', '关闭'],
] as const
const layout = computed(
  () =>
    (s.value.sheet === 'jianpu'
      ? s.value.numberFlow === 'fixed'
        ? '固定谱行'
        : '平滑横移'
      : '横向走谱') +
    ' · ' +
    Math.round(s.value.notationScale * 100) +
    '%',
)
const paired = computed(() => withAccompaniment(s.value, view.value.mode === 'practice'))
const flexible = computed(
  () =>
    view.value.mode === 'listen' &&
    (s.value.numberMode === 'adaptive' || s.value.numberMode === 'voices'),
)
function demonstrate(value: 'both' | 'score') {
  if (s.value.numberMode === 'adaptive') s.value.melodyHands = value
  else s.value.voiceHands = value
  s.value.showHands = true
}
const canHear = computed(
  () => score.value?.projection?.some(Boolean) ?? score.value?.finger.some(Boolean),
)
</script>
<template>
  <div class="section-heading first">
    <h3>谱面</h3>
    <button
      v-if="score"
      class="text-button"
      @click="openOriginal()"
      aria-label="原谱分轨"
      title="查看、试听或导出各轨全部原始音符"
    >
      <Layers />原谱分轨<ChevronRight />
    </button>
  </div>
  <div class="option-buttons">
    <button
      v-for="[key, label] of modes"
      :key="key"
      :aria-pressed="s.sheet === key"
      @click="setSheet(key)"
    >
      {{ label }}
    </button>
  </div>
  <div class="option content-select">
    <label for="notation-mode">谱面内容</label>
    <button
      v-if="s.numberMode !== 'adaptive' || !numbers"
      class="text-button shortcut"
      @click="showMelody"
    >
      只看主旋律
    </button>
    <select id="notation-mode" v-model="s.numberMode" aria-label="谱与手">
      <option value="piano">双手演奏</option>
      <option value="adaptive">主旋律 · 自动跨轨</option>
      <option value="highest">只取最高音</option>
      <option value="lowest">只取最低音</option>
      <option value="separate">左右手各一音</option>
      <option value="melody">固定旋律轨</option>
      <option value="voices">多声部 · 指定音轨</option>
    </select>
  </div>
  <button v-if="score && !enabled.length" class="secondary block" @click="include">
    当前只播放伴奏 · 恢复自动分配
  </button>
  <template v-else>
    <div v-if="flexible" class="option demonstration">
      <span>手部示范</span>
      <div class="option-buttons">
        <button :aria-pressed="s.showHands && paired" @click="demonstrate('both')">双手伴奏</button>
        <button :aria-pressed="s.showHands && !paired" @click="demonstrate('score')">
          {{ s.numberMode === 'adaptive' ? '只弹旋律' : '跟随分谱' }}
        </button>
      </div>
    </div>
    <div class="listen-line" v-if="view.mode === 'listen' && score">
      <span>{{
        audition
          ? '已暂停其他伴奏'
          : flexible && !s.showHands
            ? '双手已隐藏，选择示范即可显示'
            : paired
              ? s.numberMode === 'adaptive'
                ? '谱上只读旋律，双手加上和弦与低音'
                : '按选中声部优先，双手补足伴奏'
              : s.numberMode === 'piano'
                ? '双手保留可弹的和弦'
                : '双手跟随谱面，保留能弹的音'
      }}</span>
      <button
        aria-label="只听示范"
        :disabled="!canHear && !audition"
        :aria-pressed="audition"
        @click="audition = !audition"
      >
        <Headphones />{{ audition ? '恢复合奏' : '只听示范' }}
      </button>
    </div>
    <p v-if="numbers && s.numberMode === 'piano'">
      简谱按左右手分行，各写一个高音。选「左右手各一音」可让示范也只弹这两个音。
    </p>
    <p v-if="view.mode === 'practice'">双手跟随练习声部，计分范围可在「练习」中调整。</p>
    <VoicePicker v-if="s.numberMode === 'voices' && score" />
    <MelodySettings v-if="s.numberMode === 'melody'" />
    <button class="more-tracks" v-if="score" @click="openSettings('tracks')">
      演示音轨<span>{{ enabled.length }} / {{ score.tracks.length }} 轨</span><ChevronRight />
    </button>
    <button
      class="text-button print-practice"
      v-if="
        score &&
        s.numberMode !== 'adaptive' &&
        visible &&
        (view.mode !== 'practice' || s.part !== (s.numberMode === 'piano' ? 'both' : 'numbers'))
      "
      @click="practiceNumbers"
    >
      <GraduationCap />{{
        s.numberMode === 'piano' ? '按双手练习' : numbers ? '按当前简谱练' : '按当前声部练'
      }}
    </button>
  </template>
  <KeyPlanner v-if="numbers && enabled.length" />
  <RhythmSettings v-if="visible" />
  <SettingsGroup v-if="visible" label="走谱与大小" name="layout" :summary="layout">
    <label class="option" v-if="s.sheet === 'jianpu'"
      >走谱方式<select v-model="s.numberFlow" aria-label="简谱走谱">
        <option value="fixed">固定谱行 · 轮换跟随</option>
        <option value="scroll">平滑横移</option>
      </select></label
    >
    <Slider label="乐谱大小" v-model="s.notationScale" :min="0.75" :max="1.4" :step="0.05" />
    <p v-if="numbers">
      上下点表示八度，下划线减时，右侧横线延长。<template v-if="s.sheet === 'both'"
        >双谱同步横移，单看简谱可固定谱行。</template
      >
    </p>
  </SettingsGroup>
  <template v-if="s.numberMode === 'adaptive'">
    <h3>旋律取舍</h3>
    <MelodySettings />
  </template>
</template>
<style scoped>
.first {
  margin: 0 0 6px;
  align-items: center;
}
.first h3 {
  margin: 0;
}
.first svg,
.more-tracks svg,
.listen-line svg,
.print-practice svg {
  width: 15px;
  height: 15px;
}
.content-select {
  margin-top: 5px;
}
.demonstration {
  padding: 6px 0;
}
.demonstration .option-buttons {
  min-width: 58%;
}
.shortcut {
  font-size: 12px;
  margin-left: auto;
  margin-right: 5px;
}
#notation-mode {
  max-width: 51%;
}
.listen-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--muted);
  font-size: 12px;
  gap: 8px;
  padding: 5px 0;
}
.listen-line button {
  font-size: 12px;
  color: #c7bcff;
  padding: 5px 8px;
}
.listen-line button[aria-pressed='true'] {
  background: #39315b;
}
.more-tracks {
  width: 100%;
  padding: 7px 0;
  min-height: 40px;
  font-size: 13px;
  font-weight: 550;
  color: #d9def1;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
}
.more-tracks span {
  margin-left: auto;
  font-weight: 400;
  font-size: 12px;
  color: var(--muted);
}
@media (max-width: 360px) {
  .shortcut {
    margin: 0;
  }
  #notation-mode {
    max-width: 47%;
    padding-right: 1px;
  }
}
</style>
