<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Play,
  Pause,
  Headphones,
  AudioWaveform,
  Piano,
  GraduationCap,
  Settings2,
  Maximize,
  Minimize,
  AudioLines,
  PanelLeft,
  Volume2,
  VolumeX,
  RotateCcw,
  BookOpen,
  Hand,
  Heart,
  FolderPlus,
  ChevronDown,
  Keyboard,
  Ellipsis,
  Music2,
  ChevronLeft,
  ChevronRight,
  Scan,
  SlidersHorizontal,
  X,
  Check,
  Palette,
  ListMusic,
} from '@lucide/vue'
import { useStudio } from '../studio'
import { clock, clamp } from '../music/model'
import { partNames, reductionNames } from '../music/practice'
import HandGuide from './HandGuide.vue'
import ToneSelect from './ToneSelect.vue'
const {
  view,
  audition,
  settings,
  solo,
  focus,
  fullscreen,
  play,
  next,
  song,
  score,
  transport,
  panel,
  openOriginal,
  openSettings,
  mode,
  setLoop,
  clearLoop,
  sidebar,
  toggleSidebar,
  toggleFullscreen,
  library,
  collection,
} = useStudio()
const { liked } = library
type Menu = 'mode' | 'more'
const menu = ref<Menu>()
const holder = ref<HTMLElement>()
const modes = [
  { id: 'listen', name: '聆听', icon: Headphones, hint: '听完整演奏', guide: undefined },
  { id: 'practice', name: '练习', icon: GraduationCap, hint: '等你弹对再继续', guide: 'wait' },
  { id: 'practice', name: '跟弹', icon: AudioWaveform, hint: '跟着节奏，不停顿', guide: 'rhythm' },
  { id: 'free', name: '自由演奏', icon: Piano, hint: '键盘、触摸或 MIDI', guide: undefined },
] as const
const current = computed(() =>
  modes.find((m) => m.id === view.value.mode && (!m.guide || m.guide === settings.value.guide))!,
)
const sheetNames = { staff: '五线谱', jianpu: '简谱', both: '双谱', off: '乐谱' }
const reading = computed(() => !settings.value.waterfall && settings.value.sheet !== 'off')
const practice = computed(() => view.value.mode === 'practice')
const free = computed(() => view.value.mode === 'free')
const preview = ref<number>()
const hoverAt = ref<number>()
const point = computed(() => Math.max(0, preview.value ?? view.value.position))
const end = computed(() => score.value?.end || 1)
const last = ref(0.65)
const speeds = computed(() =>
  [...new Set([0.25, 0.5, 0.65, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, settings.value.speed])].sort(
    (a, b) => a - b,
  ),
)
const percent = (n: number) => clamp((n / end.value) * 100, 0, 100) + '%'
function mute() {
  if (settings.value.volume) {
    last.value = settings.value.volume
    settings.value.volume = 0
  } else settings.value.volume = last.value
}
function seek(e: Event) {
  transport.seek(Number((e.target as HTMLInputElement).value))
  preview.value = undefined
}
function hover(e: PointerEvent) {
  if (e.pointerType === 'touch') return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  hoverAt.value = end.value * clamp((e.clientX - rect.left) / rect.width, 0, 1)
}
function selectMode(m: (typeof modes)[number]) {
  menu.value = undefined
  mode(m.id, m.guide)
}
function toggleReading() {
  const s = settings.value
  if (reading.value) {
    s.waterfall = true
    return
  }
  if (s.sheet === 'off') s.sheet = 'staff'
  s.waterfall = false
}
function more(name: Menu) {
  menu.value = menu.value === name ? undefined : name
}
function clickAway(event: Event) {
  const target = event.target as Element
  if (!holder.value?.contains(target) || !target.closest('.quick-menu,.menu-open'))
    menu.value = undefined
}
function closeMenu(event: KeyboardEvent) {
  if (event.key === 'Escape' && menu.value) {
    menu.value = undefined
    event.preventDefault()
    event.stopPropagation()
  }
}
function restart() {
  if (practice.value) transport.restart()
  else transport.seek(0)
  menu.value = undefined
}
function skip(direction: number) {
  menu.value = undefined
  next(direction)
}
function markLoop() {
  menu.value = undefined
  setLoop()
}
function toggleFocus() {
  menu.value = undefined
  focus.value = !focus.value
}
watch([panel, song, focus], () => (menu.value = undefined))
onMounted(() => {
  document.addEventListener('pointerdown', clickAway, true)
  document.addEventListener('keydown', closeMenu, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', clickAway, true)
  document.removeEventListener('keydown', closeMenu, true)
})
</script>
<template>
  <header ref="holder" class="studio-bar" :class="{ expanded: !!menu }">
    <button
      v-if="!sidebar && !focus"
      title="曲库"
      aria-label="切换曲库"
      :aria-expanded="false"
      @click="toggleSidebar"
    >
      <PanelLeft />
    </button>
    <button
      v-if="!free"
      class="play"
      :aria-label="view.playing ? '暂停' : '播放'"
      :title="view.playing ? '暂停 · 空格' : '播放 · 空格'"
      @click="play"
    >
      <Pause v-if="view.playing || view.buffering" fill="currentColor" /><Play
        v-else
        fill="currentColor"
      />
    </button>
    <div class="piece" v-if="song">
      <h1 :title="free ? '自由演奏' : song.title">{{ free ? '自由演奏' : song.title }}</h1>
      <template v-if="!free && !practice">
        <button
          v-if="audition"
          class="audition-exit"
          title="只听示范，点击恢复合奏"
          aria-label="恢复完整合奏"
          @click="audition = false"
        >
          <Headphones /><span>示范</span><X />
        </button>
        <span class="byline" v-else-if="song.author && song.author !== '作者不详'">{{
          song.author
        }}</span>
        <button
          class="heart"
          :title="liked.has(song.id) ? '取消喜欢' : '喜欢'"
          :aria-label="liked.has(song.id) ? '取消喜欢' : '喜欢'"
          :class="{ liked: liked.has(song.id) }"
          @click="library.toggle(song)"
        >
          <Heart :fill="liked.has(song.id) ? 'currentColor' : 'none'" />
        </button>
        <span class="position"
          >{{ clock(point) }} <i>/</i> {{ clock(Math.ceil(end / 1000) * 1000) }}</span
        >
      </template>
    </div>
    <HandGuide v-if="practice && score" />
    <div class="free-options" v-else-if="free">
      <ToneSelect label="弹奏音色" class="free-tone" v-model="settings.master.instrument" />
      <button aria-label="降低八度" @click="settings.octave--" :disabled="settings.octave <= 0">
        −
      </button>
      <span>C{{ settings.octave }}</span>
      <button aria-label="升高八度" @click="settings.octave++" :disabled="settings.octave >= 7">
        +
      </button>
      <button
        aria-label="琴键按键标注"
        :aria-pressed="settings.labels === 'keys'"
        @click="settings.labels = settings.labels === 'keys' ? 'none' : 'keys'"
      >
        <Keyboard />
      </button>
      <button
        title="延音踏板"
        :aria-pressed="settings.sustain"
        @click="settings.sustain = !settings.sustain"
      >
        延音
      </button>
    </div>
    <div v-if="!free" class="toolbar-speed">
      <select aria-label="播放速度" title="播放速度" v-model.number="settings.speed">
        <option v-for="v in speeds" :value="v" :key="v">{{ v }}×</option>
      </select>
    </div>
    <button
      class="mode-toggle menu-open"
      aria-label="切换模式"
      title="切换演奏模式"
      :aria-expanded="menu === 'mode'"
      @click="more('mode')"
    >
      <component :is="current.icon" />{{ current.name }}<ChevronDown />
    </button>
    <button
      v-if="!free && score && score.tracks.length > 1"
      class="mixer-button"
      :aria-pressed="solo.size > 0"
      aria-label="音轨与音色"
      :title="solo.size ? '正在独奏，打开音轨' : '音轨与音色'"
      @click="openSettings('tracks')"
    >
      <Headphones v-if="solo.size" /><SlidersHorizontal v-else /><span
        >{{ solo.size || score.tracks.length }}<i>{{ solo.size ? '独奏' : '轨' }}</i></span
      >
    </button>
    <button
      v-if="!free"
      class="notation-button"
      title="乐谱与排版"
      aria-label="选择乐谱"
      @click="openSettings('notation')"
    >
      <Music2 /><span>{{ sheetNames[settings.sheet] }}</span>
    </button>
    <button
      v-if="!free"
      class="reading-toggle"
      :title="reading ? '恢复瀑布' : '看谱演示'"
      :aria-label="reading ? '恢复瀑布' : '看谱演示'"
      :aria-pressed="reading"
      @click="toggleReading"
    >
      <BookOpen />
    </button>
    <button
      class="bar-settings"
      aria-label="设置"
      title="设置 · 继续上次调整"
      @click="panel = settings.lastPanel"
    >
      <Settings2 />
    </button>
    <button
      class="menu-open"
      aria-label="更多操作"
      title="更多操作"
      :aria-expanded="menu === 'more'"
      @click="more('more')"
    >
      <Ellipsis />
    </button>
    <button
      class="concentrate"
      :title="focus ? '退出专注' : '专注模式'"
      :aria-label="focus ? '退出专注' : '专注模式'"
      @click="toggleFocus"
    >
      <X v-if="focus" /><Scan v-else />
    </button>
    <nav v-if="menu === 'mode'" class="quick-menu mode-menu" aria-label="演奏模式">
      <button
        v-for="m in modes"
        :key="m.name"
        :aria-label="m.name"
        :aria-pressed="current === m"
        @click="selectMode(m)"
      >
        <component :is="m.icon" /><span
          >{{ m.name }}<small>{{ m.hint }}</small></span
        ><Check v-if="current === m" />
      </button>
      <button
        v-if="!free && score"
        aria-label="声部与指法"
        class="practice-link"
        @click="openSettings('practice')"
      >
        <SlidersHorizontal />
        <span
          >声部与指法<small
            >{{ partNames[settings.part] }} · {{ reductionNames[settings.reduction] }}</small
          ></span
        >
        <ChevronRight />
      </button>
    </nav>
    <div v-if="menu === 'more'" class="quick-menu options-menu">
      <template v-if="!free">
        <div class="menu-caption">
          {{ song?.title }} <span>{{ clock(point) }} / {{ clock(end) }}</span>
        </div>
        <div class="menu-row">
          <button aria-label="上一首" @click="skip(-1)"><ChevronLeft />上一首</button>
          <button :aria-label="practice ? '重新练习' : '回到开头'" @click="restart">
            <RotateCcw />{{ practice ? '重练' : '重播' }}
          </button>
          <button aria-label="下一首" @click="skip(1)">下一首<ChevronRight /></button>
        </div>
        <div class="menu-row">
          <button
            title="设置 A–B 区间"
            aria-label="区间循环"
            :aria-pressed="view.a != null"
            @click="markLoop"
          >
            {{ view.a == null ? 'A–B 循环' : view.b == null ? '设置 B 点' : '停止循环' }}
          </button>
          <button v-if="view.a != null" aria-label="清除区间" @click="clearLoop"><X />清除</button>
          <label
            >速度<select v-model.number="settings.speed" aria-label="调整倍速">
              <option v-for="v in speeds" :value="v" :key="v">{{ v }}×</option>
            </select></label
          >
        </div>
        <label v-if="!practice" class="menu-line"
          >播放顺序<select aria-label="顺序" v-model="settings.order">
            <option value="list">列表循环</option>
            <option value="single">单曲循环</option>
            <option value="shuffle">连续随机</option>
            <option value="once">播完停止</option>
          </select></label
        >
      </template>
      <div class="menu-line">
        <button :aria-label="settings.volume ? '静音' : '取消静音'" @click="mute">
          <Volume2 v-if="settings.volume" /><VolumeX v-else />
        </button>
        <input
          aria-label="主音量"
          type="range"
          min="0"
          max="1"
          step=".01"
          v-model.number="settings.volume"
          :style="{ '--fill': 100 * settings.volume + '%' }"
        />
        <span>{{ Math.round(100 * settings.volume) }}%</span>
      </div>
      <div class="menu-actions">
        <template v-if="song && !free">
          <button
            class="compact-reading"
            :aria-label="reading ? '打开瀑布' : '专注看谱'"
            :aria-pressed="reading"
            @click="toggleReading"
          >
            <BookOpen />{{ reading ? '恢复瀑布' : '看谱演示' }}
          </button>
          <button
            aria-label="实时双手"
            :aria-pressed="settings.showHands"
            @click="settings.showHands = !settings.showHands"
          >
            <Hand />实时双手
          </button>

          <button v-if="practice" aria-label="练习选项" @click="openSettings('practice')">
            <GraduationCap />练习选项
          </button>
          <button v-if="practice" class="compact-notation" @click="openSettings('notation')">
            <Music2 />乐谱设置
          </button>
          <button aria-label="原谱分轨" @click="openOriginal()"><ListMusic />原谱分轨</button>
        </template>
        <button
          v-if="free || !score || score.tracks.length <= 1"
          aria-label="音轨与音色"
          @click="openSettings('tracks')"
        >
          <SlidersHorizontal />音轨与音色
        </button>
        <button v-if="song && !free" aria-label="加入收藏夹" @click="collection(song)">
          <FolderPlus />加入收藏夹
        </button>
        <button @click="openSettings('scene')"><Palette />画面与动效</button>
        <button aria-label="键盘快捷键" @click="panel = 'help'"><Keyboard />键盘映射</button>
        <button
          :class="{ connected: transport.midi.state.input }"
          aria-label="MIDI"
          @click="openSettings('devices')"
        >
          <AudioLines />MIDI
        </button>

        <button :aria-label="fullscreen ? '退出全屏' : '全屏'" @click="toggleFullscreen">
          <Minimize v-if="fullscreen" /><Maximize v-else />{{ fullscreen ? '退出全屏' : '全屏' }}
        </button>
        <button class="compact-focus" aria-label="切换专注显示" @click="toggleFocus">
          <Scan />{{ focus ? '退出专注' : '专注模式' }}
        </button>
      </div>
    </div>
    <div v-if="!free" class="seek" @pointermove="hover" @pointerleave="hoverAt = undefined">
      <div class="track-line"><div :style="{ width: percent(point) }"></div></div>
      <div
        v-if="view.a != null"
        class="segment"
        :style="{ left: percent(view.a), width: percent((view.b ?? view.a) - view.a) }"
      ></div>
      <input
        type="range"
        min="0"
        :max="end"
        step="1"
        aria-label="播放进度"
        :value="point"
        :aria-valuetext="clock(point)"
        @input="preview = Number(($event.target as HTMLInputElement).value)"
        @change="seek"
        @pointercancel="preview = undefined"
      />
      <span
        v-if="preview != null || hoverAt != null"
        :style="{ left: percent(preview ?? hoverAt ?? 0) }"
        class="scrub-time"
        >{{ clock(preview ?? hoverAt ?? 0) }}</span
      >
    </div>
  </header>
</template>
