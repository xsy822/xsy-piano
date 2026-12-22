<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useStudio } from '../studio'
import { pitchName } from '../music/model'
import { judgments, targets } from '../music/practice'
import { Undo2 } from '@lucide/vue'
const { practice, view, score, settings, mix, markFinger, canMark, user, song } = useStudio()
const preview = computed(() => {
  const s = score.value,
    p = settings.value
  if (!s) return []
  return targets(
    s,
    {
      from: Math.max(0, view.value.position),
      to: s.end,
      part: p.part,
      guide: p.guide,
      speed: p.speed,
      window: p.window,
      offset: 0,
    },
    mix,
    true,
  )
})
const next = computed(() => practice.value?.targets ?? preview.value)
const selected = ref<number>()
watch(
  () => next.value[0]?.index,
  () => {
    selected.value = undefined
  },
)
const index = computed(() => selected.value ?? next.value[0]?.index)
const edited = computed(
  () => index.value !== undefined && song.value && user.annotations[song.value.id]?.[index.value],
)
const edit = ref(false)
const sides = [1, 2] as const
function editFinger(i: number) {
  if (view.value.playing) return
  edit.value = i !== selected.value || !edit.value
  selected.value = i
}
function pick(side: number, digit: number) {
  if (view.value.playing || index.value === undefined) return
  markFinger(index.value, side === 1 ? -digit : digit)
  edit.value = false
}
const flash = computed(() =>
  practice.value?.last && view.value.wall - practice.value.last.at < 700
    ? practice.value.last
    : undefined,
)
function resetFinger(note: number) {
  markFinger(note, 0)
  edit.value = false
}
</script>
<template>
  <div class="practice-hud">
    <div class="cue-box" v-if="score">
      <span class="cue-label" :class="{ waiting: practice?.waiting }">{{
        practice?.done ? '本轮完成' : practice?.waiting ? '请按' : '下一组'
      }}</span>
      <div class="target-list">
        <button
          v-for="t in next"
          :key="t.index"
          :style="{ color: score.hand[t.index] === 1 ? settings.left : settings.right }"
          :aria-label="'指法 ' + pitchName(t.key)"
          :title="view.playing ? '暂停可修改指法' : '点击修改指法'"
          :disabled="view.playing"
          @click="editFinger(t.index)"
        >
          {{ pitchName(t.key) }} · {{ score.hand[t.index] === 1 ? '左' : '右'
          }}{{ score.finger[t.index] || '–' }}
        </button>
        <span v-if="!next.length && !practice?.done">无目标音</span>
      </div>
      <div class="edit-digits glass" v-if="edit && !view.playing && index != null">
        <div v-for="side of sides" :key="side">
          <span>{{ side === 1 ? '左手' : '右手' }}</span>
          <button
            v-for="digit of 5"
            :key="digit"
            :disabled="!canMark(index, side === 1 ? -digit : digit)"
            :title="
              canMark(index, side === 1 ? -digit : digit) ? '调整指法' : '与此和弦的指序或手距冲突'
            "
            :aria-label="(side === 1 ? '左手' : '右手') + digit + '指'"
            @click="pick(side, digit)"
          >
            {{ digit }}
          </button>
        </div>
        <button v-if="edited" @click="resetFinger(index)"><Undo2 />还原</button>
        <button @click="edit = false">关闭</button>
      </div>
    </div>
    <div class="scoreboard">
      <div>
        <strong>{{ practice?.points ?? 0 }}</strong><small>得分</small>
      </div>
      <div>
        <strong>{{ practice?.combo ?? 0 }}</strong><small>连击</small>
      </div>
      <div>
        <strong>{{ practice?.hits ? practice.accuracy + '%' : '—' }}</strong><small>命中率</small>
      </div>
      <progress v-if="practice" :max="practice.notes.length" :value="practice.cursor"></progress>
    </div>
    <div class="judge" v-if="flash && view.playing" :class="flash.type">
      {{ judgments[flash.type] }}
      <small v-if="flash.error">{{ flash.error > 0 ? '+' : '' }}{{ flash.error }} ms</small>
    </div>
    <div class="count-in" v-else-if="view.playing && practice && view.position < practice.drill.from">
      {{ Math.ceil((practice.drill.from - view.position) / settings.speed / 500) }}
    </div>
  </div>
</template>
