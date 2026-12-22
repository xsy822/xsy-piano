<script setup lang="ts">
import { computed } from 'vue'
import { Volume2, ArrowRight, RotateCcw } from '@lucide/vue'
import { useStudio } from '../studio'
import { printedTargets } from '../music/practice'
import { easiestShift } from '../music/ensemble'
import { keyAt, doName } from '../music/key-plan'
import { pitchClass } from '../music/tuning'
import { letters } from '../music/notation'
import { tuning, type Tuning } from '../data/profile'
import Slider from './Slider.vue'

const {
  settings,
  pitch,
  keyInfo,
  setPitch,
  keepPitch,
  score,
  notationMix,
  notify,
  view,
  practice,
  completeSheet,
  transport,
} = useStudio()
const modes = [
  ['linked', '同步移调'],
  ['sound', '只调声音'],
  ['fixed', '固定首调'],
] as const
const transpose = computed({
  get: () => keyInfo.value.base,
  set: (n: number) => setPitch({ transpose: n }),
})
const numberOffset = computed({
  get: () => keyInfo.value.offset,
  set: (n: number) => setPitch({ numberOffset: n }),
})
const sound = computed({
  get: () => pitch.value.offset ?? 0,
  set: (n: number) => setPitch({ offset: n }),
})
const concert = computed({
  get: () => keyInfo.value.concert,
  set: (n: number) => setPitch({ concert: n }),
})
const register = computed({
  get: () => pitch.value.register ?? 0,
  set: (n: number) => setPitch({ register: n }),
})
const automatic = computed({
  get: () => !!pitch.value.automatic,
  set: (on: boolean) => setPitch({ automatic: on }),
})
const section = computed(() => {
  const plan = completeSheet.value?.keyPlan
  return plan?.sections[keyAt(plan, view.value.position)]
})
const source = computed(() => section.value?.root ?? keyInfo.value.source)
const sounding = computed(() => pitchClass(source.value + keyInfo.value.shift))
const recall = computed(() => {
  if (settings.value.keepTuning) return ''
  const old = tuning(settings.value.commonTuning)
  if (!Object.keys(old).length || JSON.stringify(old) === JSON.stringify(tuning(pitch.value))) return ''
  if (old.mode === 'fixed') return '1 = ' + letters[old.concert ?? 0]
  if (old.mode === 'sound') return '声音 ' + signed(old.offset ?? 0) + ' 半音'
  return '同步 ' + signed(old.transpose ?? 0) + ' 半音'
})
const signed = (n: number) => (n > 0 ? '+' : '') + n
function changeMode(mode: Tuning['mode']) {
  if (mode === 'fixed' && pitch.value.concert == null)
    setPitch({ mode, concert: keyInfo.value.sounding })
  else setPitch({ mode })
}
function reset() {
  setPitch({ mode: 'linked', transpose: 0, numberOffset: 0, offset: 0, automatic: false, register: 0 })
}
async function reference() {
  const { synth } = transport
  const key = 60 + sounding.value
  try {
    await synth.unlock()
    const job = synth.warm(1, key)
    if (job) await Promise.race([job, new Promise((r) => setTimeout(r, 120))])
    synth.note(1, key, 91, synth.current, 0.64, 0.18, true)
  } catch {
    notify('试听音暂时不可用')
  }
}
function simplify(alsoSound = false) {
  if (!score.value) return
  const selected = printedTargets(
    score.value,
    settings.value,
    notationMix,
    view.value.mode === 'practice',
    practice.value,
  )
  const { step, before, after, total } = easiestShift(
    score.value,
    notationMix,
    settings.value,
    selected,
    alsoSound ? transpose.value : undefined,
  )
  if (!total) return notify('当前简谱没有可用的音，请在音轨中选择参与演示的声部')
  if (after > before) return notify('保留当前设置可以减少更多升号')
  settings.value.keyPolicy = 'single'
  if (alsoSound) setPitch({ transpose: transpose.value + step, numberOffset: 0 })
  else if (after < before) numberOffset.value = step
  notify(
    (alsoSound ? '整曲同步调整' : '只调整简谱') +
      ' · ' +
      (before === after ? '当前升号已最少' : '升号从 ' + before + ' 个减到 ' + after + ' 个'),
  )
}
</script>
<template>
  <div class="transposition">
    <div class="section-heading">
      <h3>移调方式</h3>
      <button class="text-button" @click="reset"><RotateCcw />恢复原调</button>
    </div>
    <div class="option-buttons tune-modes">
      <button
        v-for="[id, label] of modes"
        :key="id"
        :aria-pressed="keyInfo.mode === id"
        @click="changeMode(id)"
      >
        {{ label }}
      </button>
    </div>
    <div class="key-preview">
      <div>
        <small>{{ section ? '本段谱面' : '谱面' }}</small><strong
          >1 = {{ section ? doName(source) : letters[source] }}</strong
        >
      </div>
      <div>
        <ArrowRight /><small>{{ signed(keyInfo.shift) }} 半音</small>
      </div>
      <div>
        <small>实际听到</small><strong>1 = {{ section ? doName(sounding) : letters[sounding] }}</strong>
      </div>
      <button @click="reference" title="试听 1" aria-label="试听 1"><Volume2 /></button>
    </div>
    <template v-if="keyInfo.mode === 'linked'">
      <Slider label="全曲移调" :min="-24" :max="24" :step="1" unit=" 半音" v-model="transpose" />
      <p v-if="settings.keyPolicy !== 'single'">
        分段标调已开启。额外偏移和整曲简化仅适用于单一首调。<button
          class="text-button"
          @click="settings.keyPolicy = 'single'"
        >
          切回单一首调
        </button>
      </p>
      <Slider
        v-else
        label="简谱额外偏移"
        :min="-24"
        :max="24"
        :step="1"
        unit=" 半音"
        v-model="numberOffset"
      />
      <div v-if="settings.keyPolicy === 'single'" class="tune-actions">
        <button @click="simplify(false)">只减少简谱升号</button>
        <button @click="simplify(true)">简谱和声音一起调</button>
      </div>
      <p>
        全曲移调同时改变声音、谱面、琴键和练习目标。<template v-if="settings.keyPolicy === 'single'"
          >额外偏移只改变简谱。</template
        >
      </p>
    </template>
    <template v-else-if="keyInfo.mode === 'sound'">
      <Slider label="声音偏移" :min="-24" :max="24" :step="1" unit=" 半音" v-model="sound" />
      <p>只改变发声的音高，五线谱、简谱数字、琴键和练习目标保持原位。</p>
      <button class="text-button" v-if="sound" @click="sound = 0">清除声音偏移</button>
    </template>
    <template v-else>
      <label class="option"
        >目标首调
        <select aria-label="目标首调" v-model.number="concert">
          <option v-for="(name, i) of letters" :key="name" :value="i">1 = {{ name }}</option>
        </select>
      </label>
      <div class="common-tonics">
        <button
          v-for="i of [0, 2, 4, 5, 7, 9, 10]"
          :key="i"
          :aria-label="'首调 ' + letters[i]"
          :aria-pressed="concert === i"
          @click="concert = i"
        >
          {{ i === 10 ? 'B♭' : letters[i] }}
        </button>
      </div>
      <Slider label="发声八度" :min="-1" :max="1" :step="1" unit=" 组" v-model="register" />
      <label class="option">自动找调，减少简谱升号<input type="checkbox" v-model="automatic" /></label>
      <p v-if="settings.keyPolicy !== 'single'">
        整曲按单一首调移调，分段标注随发声变化。要让所有段落的 1 都固定，请<button
          class="text-button"
          @click="settings.keyPolicy = 'single'"
        >
          切回单一首调</button
        >。
      </p>
      <p v-else-if="!automatic">
        保留原来的简谱数字，让谱上的 1 始终发出所选音高。换曲时按新谱的首调自动计算。
      </p>
      <p v-else-if="keyInfo.guess != null">
        本曲估计为 1 =
        {{
          letters[keyInfo.source]
        }}。按估计的首调重排简谱数字，伴奏跟随目标首调。遇到转调或估计不准可关闭。
      </p>
      <p v-else>音符不足或调性不明显，已按现有简谱移调。</p>
    </template>
    <label class="option keep-pitch"
      >换曲沿用移调设置
      <input
        type="checkbox"
        aria-label="换曲沿用移调设置"
        :checked="settings.keepTuning"
        @change="keepPitch(($event.target as HTMLInputElement).checked)"
      />
    </label>
    <button
      v-if="recall"
      class="text-button"
      aria-label="沿用上次的移调"
      @click="settings.keepTuning = true"
    >
      沿用上次的移调 · {{ recall }}
    </button>
    <p v-if="settings.keepTuning">所有曲目共用，重开后保留。关闭即可恢复各曲原有的移调设置。</p>
    <p v-else>当前只保存到本曲。所有旋律和伴奏一起移调，MIDI 鼓组保持原键。</p>
    <p v-if="keyInfo.mode !== 'linked' && keyInfo.base">
      当前谱面已同步移调 {{ signed(keyInfo.base) }} 半音，声音在此基础上调整。
    </p>
  </div>
</template>
