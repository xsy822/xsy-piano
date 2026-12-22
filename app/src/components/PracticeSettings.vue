<script setup lang="ts">
import { computed } from 'vue'
import { useStudio } from '../studio'
import Slider from './Slider.vue'
import SettingsGroup from './SettingsGroup.vue'
import { partNames as parts, reductionNames, melodyCoverage } from '../music/practice'
import { clock } from '../music/model'
const { settings: s, user, song, score, openSettings, exportFingers, library, view, mode } = useStudio()
const records = computed(() => user.attempts.filter((a) => a.song === song.value?.id))
const coverage = computed(() => score.value && melodyCoverage(score.value))
</script>
<template>
  <h3>练习方式</h3>
  <div class="option-buttons">
    <button :aria-pressed="s.guide === 'wait'" @click="s.guide = 'wait'">练习 · 等音</button
    ><button :aria-pressed="s.guide === 'rhythm'" @click="s.guide = 'rhythm'">跟弹 · 不停</button>
  </div>
  <p>
    {{
      s.guide === 'wait'
        ? '到目标音时暂停，弹对后继续。和弦可以分次按下，越准时得分越高。'
        : '按原节奏前进，超时记为漏音。用倍速或 A–B 区间分段练习。'
    }}
    非练习声部自动伴奏。
  </p>
  <label class="option"
    >练习声部<select aria-label="练习声部" v-model="s.part">
      <option v-for="(name, k) in parts" :key="k" :value="k">{{ name }}</option>
    </select></label
  >
  <button class="text-button" v-if="s.part === 'tracks'" @click="openSettings('tracks')">
    选择练习音轨
  </button>
  <p v-if="s.part === 'line'">
    跟随分段提取的单音旋律，休止处由伴奏继续。可在「乐谱」中修正来源轨或留白。
  </p>
  <p v-if="s.part === 'numbers'">
    沿用乐谱的取音方式，按当前简谱练单音或两行分谱。<button
      class="text-button"
      @click="openSettings('notation')"
    >
      选择简谱
    </button>
  </p>
  <p v-if="s.part === 'melody'">从旋律候选轨提取每 110 毫秒内的最高音，适合先练单音。</p>
  <label class="option"
    >示范与计分<select v-model="s.reduction" aria-label="示范与计分">
      <option v-for="(name, k) in reductionNames" :key="k" :value="k">{{ name }}</option>
    </select></label
  >
  <p v-if="s.reduction === 'full'" class="caution">
    保留钢琴音域内的全部有效落键，同一时刻的同音合并。双手仍只演示可及的音，超大和弦可以分次按。
  </p>
  <p v-else-if="s.reduction === 'outline'">
    右手主要弹旋律，左手保留低音支撑。其余音由伴奏播放。选「自动跟旋律」可以只练旋律。
  </p>
  <p v-else>
    {{
      s.reduction === 'sparse'
        ? '每只手优先保留一条旋律或低音线，适合高密度曲谱。'
        : '先为旋律留出换位时间，再补上能同时按下的和弦。'
    }}
    其余音由伴奏播放。
  </p>
  <p v-if="coverage?.found" class="melody-count">
    本曲识别出 {{ coverage.found.toLocaleString() }} 个主旋律音，{{
      coverage.assigned === coverage.found
        ? '全部已安排指法'
        : '其中 ' + coverage.assigned.toLocaleString() + ' 个已安排指法'
    }}。
    <button v-if="s.part !== 'line'" class="text-button" @click="s.part = 'line'">只练主旋律</button>
  </p>
  <button class="text-button" v-if="s.part !== 'tracks'" @click="openSettings('tracks')">
    选择演示音轨
  </button>
  <Slider v-model="s.speed" label="速度" :min="0.25" :max="2" :step="0.05" unit="×" />
  <SettingsGroup
    name="scoring"
    label="评分与延迟"
    :summary="s.window + ' ms · 补偿 ' + s.inputOffset + ' ms'"
  >
    <Slider v-model="s.window" label="判定窗口" :min="90" :max="320" :step="5" unit=" ms" />
    <Slider v-model="s.inputOffset" label="输入补偿" :min="-250" :max="250" :step="5" unit=" ms" />
    <p>输入稳定偏晚时增加补偿。修改判定参数会从区间起点重新计分。</p>
  </SettingsGroup>
  <button class="primary block" v-if="view.mode !== 'practice'" @click="mode('practice')">
    进入练习
  </button>
  <h3>指法教学</h3>
  <div class="check-grid">
    <label class="option">只显示计分音符<input type="checkbox" v-model="s.targetSheet" /></label>
    <label class="option">音符指号<input type="checkbox" v-model="s.showFingers" /></label>
  </div>
  <p>1 到 5 为拇指至小指。暂停后可点音名修正指法。评分只依据音高和时机，MIDI 无法识别实际用指。</p>
  <p v-if="score">
    本曲自动示范 {{ (score.time.length - score.overflow).toLocaleString() }} 音<span
      v-if="score.overflow"
      >，省略 {{ score.overflow.toLocaleString() }} 个重复、过密、超出手距或未选中的音</span
    >。
  </p>
  <button class="text-button" @click="exportFingers">导出含建议与修正的指法 JSON</button>
  <h3>本曲成绩 · {{ records.length }} 次</h3>
  <p v-if="!records.length">完成一次演奏后，这里会记录声部、速度、区间和分数。</p>
  <div v-for="a in records.slice(0, 12)" :key="a.date" class="attempt">
    <strong>{{ a.score }} 分</strong>
    <div>
      {{ parts[a.part] }} · {{ a.guide === 'wait' ? '等音' : '节奏' }} · {{ a.speed }}×<small
        >{{ clock(a.from) }}–{{ clock(a.to) }} · {{ new Date(a.date).toLocaleDateString() }}</small
      >
    </div>
    <span>{{ a.combo }} 连击</span>
  </div>
  <h3 v-if="user.attempts.length">最近练习</h3>
  <div v-for="a in user.attempts.slice(0, 6)" :key="a.date" class="attempt">
    <strong>{{ a.score }} 分</strong
    ><span>{{ library.byId.value.get(a.song)?.title || '本地曲目' }} · {{ parts[a.part] }}</span>
  </div>
</template>
