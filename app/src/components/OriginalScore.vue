<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import {
  ChevronLeft,
  ChevronRight,
  X,
  Play,
  Pause,
  Download,
  LocateFixed,
  Layers,
  Check,
  Volume2,
  CornerUpLeft,
  Locate,
} from '@lucide/vue'
import { useStudio } from '../studio'
import { Original, pageSize, sourceTime } from '../music/original'
import { clamp, pitchName, numbered, lowerBound } from '../music/model'
import { changeLinePin } from '../music/melody'
import { download } from '../data/storage'
import OriginalLane from './OriginalLane.vue'

const {
  panel,
  score,
  song,
  originalBytes,
  sourceOrigin,
  editMelody,
  transport,
  view,
  play,
  toast,
  notify,
  settings,
  user,
  editTrack,
  mix,
} = useStudio()
const dialog = ref<HTMLDialogElement>(),
  holder = ref<HTMLElement>()
const width = ref(900)
const filter = ref<number[]>([])
const menu = ref<'filter' | 'save'>()
// A visit for correction should not change the preferred full-score view.
const fullColumns = ref(false)
const melodyChanged = ref(false)
const showMelody = computed(() => editMelody.value || melodyChanged.value)
const editFormat = ref<typeof settings.value.originalFormat>('events')
const format = computed({
  get: () => (editMelody.value ? editFormat.value : settings.value.originalFormat),
  set: (n) => {
    if (editMelody.value) editFormat.value = n
    else settings.value.originalFormat = n
  },
})
const following = ref(true),
  ordinal = ref(0),
  bundle = ref(0),
  exporting = ref(false)
const source = computed(() => {
  const bytes = originalBytes()
  return score.value && bytes ? new Original(score.value, bytes, filter.value) : undefined
})
const formats = { numbers: '简谱', staff: '五线谱', both: '双谱', events: '音符明细' }
const colors = ['#75d7f2', '#fab486', '#b9aaff', '#7ce4ba', '#ff9ccb', '#ffd389']
const per = computed(() => (format.value === 'events' ? 32 : pageSize(width.value)))
const unit = computed(() => Math.max(1, (width.value - 64) / per.value))
const total = computed(() => source.value?.ordinals.length ?? 0)
const picked = computed(() => {
  if (!source.value) return 0
  if (following.value) return source.value.atTime(view.value.position)
  return clamp(ordinal.value, 0, Math.max(0, total.value - 1))
})
const slot = computed(() =>
  format.value === 'events' ? picked.value : (source.value?.column(picked.value) ?? 0),
)
const count = computed(() =>
  Math.max(
    1,
    Math.ceil(
      (format.value === 'events' ? total.value : (source.value?.starts.length ?? 0)) / per.value,
    ),
  ),
)
const page = computed(() => Math.floor(slot.value / per.value))
const start = computed(() => page.value * per.value)
const current = computed(() => source.value?.time(picked.value) ?? 0)
const portion = computed(() =>
  format.value === 'events' ? undefined : source.value?.page(start.value, per.value),
)
const rows = computed(() => portion.value?.rows.slice(bundle.value * 8, bundle.value * 8 + 8))
const events = computed(() => {
  const data = source.value
  if (format.value !== 'events' || !data) return []
  return Array.from({ length: Math.min(per.value, total.value - start.value) }, (_, j) =>
    data.event(j + start.value),
  )
})
const at = computed(() => (source.value && total.value ? source.value.event(picked.value) : undefined))
const first = computed(() => portion.value?.first ?? start.value)
const last = computed(() => portion.value?.last ?? Math.min(total.value, start.value + per.value))
const names = computed(() => score.value?.timing?.parts)
const pins = computed(() => user.linePins[song.value?.id ?? ''] ?? {})
const eligible = computed(() => {
  const n = at.value
  if (!n || !n.velocity || names.value?.[n.track]?.channel === 9) return false
  const key = n.key + mix(n.track).transpose
  return key >= 21 && key <= 108
})
function pin() {
  const n = at.value,
    music = score.value
  if (!song.value || !music || !n || !eligible.value) return
  choose(picked.value)
  const i = n.index,
    id = song.value.id
  const value = pins.value[i] ? 0 : music.line?.[i] ? -1 : 1
  if (value === 1 && mix(n.track).route === 'off') editTrack(n.track, { route: 'auto' })
  melodyChanged.value = true
  user.linePins[id] = changeLinePin(music, pins.value, i, value)
  notify(
    pitchName(n.key) +
      ' · ' +
      (value === 0 ? '已恢复自动判断' : value === 1 ? '已加入主旋律' : '已从主旋律移出'),
  )
}
const pinText = computed(() =>
  !at.value
    ? ''
    : pins.value[at.value.index]
      ? '恢复自动'
      : score.value?.line?.[at.value.index]
        ? '移出旋律'
        : '设为旋律',
)
let sound = 0
const sounding = ref(false)
async function hear() {
  const n = at.value
  if (!n) return
  choose(picked.value)
  const id = ++sound
  sounding.value = true
  try {
    const { synth } = transport
    await synth.unlock()
    const job = synth.warm(1, n.key)
    if (job) await Promise.race([job, new Promise((r) => setTimeout(r, 120))])
    if (id !== sound) return
    synth.note(1, n.key, 91, synth.current, clamp((n.held ?? n.duration) / 1e6, 0.25, 1.1), 0.14, true)
    if (!settings.value.volume) notify('当前主音量为 0')
  } catch {
    notify('无法试听此音，请检查声音设置')
  } finally {
    setTimeout(() => {
      if (id === sound) sounding.value = false
    }, 340)
  }
}
function goToNote(melody = false) {
  if (!at.value) return
  if (transport.loop && (current.value < transport.loopA! || current.value >= transport.loopB!))
    return notify('此音在循环区间外，请先清除循环')
  if (melody) {
    settings.value.numberMode = 'adaptive'
    if (!['jianpu', 'both'].includes(settings.value.sheet)) settings.value.sheet = 'jianpu'
    if (view.value.mode === 'practice') {
      settings.value.part = 'line'
      settings.value.targetSheet = true
    }
  }
  if (view.value.playing) transport.pause()
  transport.seek(current.value)
  panel.value = undefined
}
let observer: ResizeObserver
onMounted(() => {
  dialog.value?.showModal()
  observer = new ResizeObserver(() => {
    if (holder.value) width.value = holder.value.clientWidth
  })
  observer.observe(holder.value!)
})
onBeforeUnmount(() => {
  sound++
  observer?.disconnect()
})
watch(song, () => {
  melodyChanged.value = false
  filter.value = []
  following.value = true
  ordinal.value = 0
  menu.value = undefined
})
watch(
  [page, filter, format],
  () => {
    bundle.value = 0
    if (holder.value) holder.value.scrollTop = 0
  },
  { flush: 'post' },
)
function soloTrack(id: number) {
  setFilter([id])
  menu.value = undefined
}
function setFilter(next: number[]) {
  const t = current.value
  filter.value = next
  ordinal.value = source.value?.atTime(t) ?? 0
}
function toggleTrack(id: number) {
  const ids = new Set(source.value?.tracks)
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  if (!ids.size) return
  setFilter(ids.size === score.value?.tracks.length ? [] : [...ids])
}
function choose(k: number) {
  following.value = false
  ordinal.value = clamp(k, 0, Math.max(0, total.value - 1))
}
function turn(p: number) {
  const k = Math.round(clamp(p, 0, count.value - 1)) * per.value
  choose(format.value === 'events' ? k : (source.value?.starts[k] ?? 0))
}
function find(j: number) {
  const n = source.value?.starts[j]
  if (n != null) choose(n)
}
function point(index: number) {
  if (!source.value) return
  if (index < 0) return notify('这一轨此处没有起音，请点具体音符')
  const k = lowerBound(source.value.ordinals, index)
  if (source.value.ordinals[k] === index) choose(k)
}
function preview() {
  if (view.value.mode !== 'listen') return
  if (!view.value.playing) {
    if (!following.value) transport.seek(current.value)
    following.value = true
  }
  void play()
}
function keyboard(event: KeyboardEvent) {
  if (menu.value && event.key === 'Escape') {
    event.preventDefault()
    menu.value = undefined
    return
  }
  if ((event.target as HTMLElement).matches('input,select,textarea')) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    const k = slot.value + (event.key === 'ArrowLeft' ? -1 : 1)
    if (format.value === 'events') choose(k)
    else find(k)
  }
}
async function save(csv: boolean) {
  const data = source.value,
    name = song.value?.title
  if (!data || !name || !data.ordinals.length) return
  exporting.value = true
  menu.value = undefined
  try {
    const stem = name + (filter.value.length ? '-分轨' : '-原谱')
    if (csv) download(stem + '.csv', await data.csv())
    else download(stem + '.pno', data.extract())
  } catch {
    notify('导出失败，请缩小所选的音轨范围')
  } finally {
    exporting.value = false
  }
}
watch(
  [picked, format],
  () => {
    if (format.value !== 'events') return
    const box = holder.value
    const row = box?.querySelector<HTMLElement>('tbody tr.here')
    if (!box || !row) return
    const bounds = box.getBoundingClientRect()
    const cell = row.getBoundingClientRect()
    if (cell.top < bounds.top + 40 || cell.bottom > bounds.bottom)
      box.scrollTop += cell.top - bounds.top - box.clientHeight * 0.35
  },
  { flush: 'post', immediate: true },
)
const close = () => (panel.value = undefined)
</script>

<template>
  <dialog
    ref="dialog"
    class="source-reader"
    aria-label="原谱分轨"
    @cancel.prevent="close"
    @click.self="close"
    @keydown="keyboard"
  >
    <div class="source-shell" v-if="source && score && song" @click="menu = undefined">
      <header>
        <div class="source-title">
          <button
            v-if="sourceOrigin"
            aria-label="返回乐谱设置"
            title="返回乐谱设置"
            @click="panel = sourceOrigin"
          >
            <CornerUpLeft />
          </button>
          <span>{{ editMelody ? '逐音修正' : '原谱分轨' }}</span><strong>{{ song.title }}</strong>
        </div>
        <div class="source-formats">
          <button v-for="(name, k) in formats" :key="k" :aria-pressed="format === k" @click="format = k">
            {{ name }}
          </button>
        </div>
        <div class="source-tools">
          <button
            aria-label="筛选原谱音轨"
            :aria-expanded="menu === 'filter'"
            @click.stop="menu = menu === 'filter' ? undefined : 'filter'"
          >
            <Layers />{{ source.tracks.length }} 轨
          </button>
          <button
            aria-label="导出原谱"
            :aria-expanded="menu === 'save'"
            :disabled="exporting"
            @click.stop="menu = menu === 'save' ? undefined : 'save'"
          >
            <Download />
          </button>
          <button aria-label="关闭原谱" @click="close"><X /></button>
        </div>
        <section class="source-pop" v-if="menu === 'filter'" @click.stop>
          <div><b>显示音轨</b><button @click="setFilter([])">全部显示</button></div>
          <div v-for="r of score.info" :key="r.id">
            <label
              ><input
                type="checkbox"
                :aria-label="'原谱音轨 ' + r.id"
                :checked="source.tracks.includes(r.id)"
                @change="toggleTrack(r.id)"
                :disabled="source.tracks.length === 1 && source.tracks[0] === r.id"
              />
              {{ r.id }} 轨 {{ names?.[r.id]?.name }}<small>{{ r.count }} 音</small>
            </label>
            <button :aria-label="'只看原谱 ' + r.id + ' 轨'" @click="soloTrack(r.id)">只看</button>
          </div>
          <button class="secondary block" @click="menu = undefined"><Check />完成</button>
        </section>
        <section class="source-pop save" v-if="menu === 'save'" @click.stop>
          <b>{{ filter.length ? '已选音轨' : '全部音轨' }} · {{ total.toLocaleString() }} 音</b>
          <button @click="save(false)">导出乐谱 · PNO</button
          ><button @click="save(true)">导出音符明细 · CSV</button>
        </section>
      </header>
      <div class="source-status">
        <span>{{ first + 1 }} – {{ last }} / {{ total.toLocaleString() }} 音</span>
        <span v-if="format !== 'events'">原调 · 点击音符可试听和定位</span>
        <span v-else-if="!filter.length" class="source-hint">选行后可加入或移出主旋律</span>
        <button
          v-if="format === 'events'"
          class="column-switch"
          aria-label="切换完整参数"
          :aria-pressed="fullColumns"
          @click="fullColumns = !fullColumns"
        >
          {{ fullColumns ? '精简列' : '全部参数' }}
        </button>
        <button v-if="filter.length" @click="setFilter([])">
          显示全部 {{ score.tracks.length }} 轨
        </button>
      </div>
      <div ref="holder" class="source-scroll">
        <template v-if="portion">
          <div class="source-ruler">
            <span>起音 / 秒</span>
            <button
              v-for="(time, i) of portion.times"
              :key="i"
              :style="{ width: unit + 'px' }"
              :class="{ here: slot === start + i }"
              @click="find(start + i)"
              :title="sourceTime(time)"
            >
              {{ portion.continued[i] ? '同起 · 续' : (time / 1000).toFixed(3) }}
            </button>
          </div>
          <div class="lane-group" v-for="(row, i) of rows" :key="row.id">
            <div class="source-lane-name">
              <b :style="{ color: colors[i % colors.length] }">第 {{ row.id }} 轨</b>
              <span v-if="names?.[row.id]"
                >通道 {{ names[row.id].channel + 1 }} · {{ names[row.id].name }}</span
              >
              <span>{{ row.count }} 音</span>
              <button v-if="source.tracks.length > 1" @click="setFilter([row.id])">只看此轨</button>
            </div>
            <div class="source-paper">
              <i
                class="source-here"
                :style="{ left: 64 + (slot - start) * unit + 'px', width: unit + 'px' }"
              ></i>
              <OriginalLane
                :row="row"
                :selected="following ? undefined : at?.index"
                @pick="point"
                :times="portion.times"
                :unit="unit"
                :width="width"
                :accent="colors[i % colors.length]"
                :grid="source.grid"
                :format="format"
              />
            </div>
          </div>
        </template>
        <table v-else aria-label="原始音符明细" :class="{ compact: !fullColumns }">
          <thead>
            <tr>
              <th>序号</th>
              <th>音轨</th>
              <th>音名</th>
              <th>旋律</th>
              <th>起音 / 秒</th>
              <th>发声 / 毫秒</th>
              <th v-if="score.keyMicros">按键 / 毫秒</th>
              <th>简谱 1=C</th>
              <th>MIDI 音高</th>
              <th>力度</th>
              <th>通道</th>
              <th>音色编号</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(n, j) of events"
              :key="n.index"
              :class="{ here: picked === start + j }"
              :aria-selected="picked === start + j"
              @click="choose(start + j)"
            >
              <td>
                <button @click.stop="choose(start + j)">{{ n.index + 1 }}</button>
              </td>
              <td>{{ n.track }}</td>
              <td>{{ pitchName(n.key) }}</td>
              <td :class="{ leader: score.line?.[n.index] }">
                {{
                  pins[n.index] > 0
                    ? '选定'
                    : pins[n.index] < 0
                      ? '移出'
                      : score.line?.[n.index]
                        ? '自动'
                        : '—'
                }}
              </td>
              <td>{{ (n.start / 1e6).toFixed(6) }}</td>
              <td>{{ n.duration / 1000 }}</td>
              <td v-if="score.keyMicros">{{ (n.held ?? n.duration) / 1000 }}</td>
              <td>{{ numbered(n.key) }}</td>
              <td>{{ n.key }}</td>
              <td>{{ n.velocity }}</td>
              <td>{{ n.channel ?? '—' }}</td>
              <td>{{ n.bank ?? '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="source-selection" v-if="at">
        <span
          ><strong>{{ pitchName(at.key) }}</strong> · {{ at.track }} 轨 · {{ sourceTime(current) }} ·
          {{ at.duration / 1000 }} ms · 力度 {{ at.velocity }}</span
        >
        <div v-if="portion && portion.rows.length > 8">
          <button :disabled="bundle === 0" @click="bundle--">上组</button>
          {{ bundle + 1 }} / {{ Math.ceil(portion.rows.length / 8) }} 组
          <button :disabled="(bundle + 1) * 8 >= portion.rows.length" @click="bundle++">下组</button>
        </div>
        <div class="note-actions">
          <button aria-label="试听单音" title="用钢琴试听原音高" :class="{ sounding }" @click="hear">
            <Volume2 /><span>试听单音</span>
          </button>
          <button v-if="format !== 'events'" @click="format = 'events'">逐音查看</button>
          <button v-else-if="eligible" class="line-pin" @click="pin">{{ pinText }}</button>
          <small v-else>仅供查阅</small>
          <button v-if="view.mode !== 'free'" class="jump-note" @click="goToNote(showMelody)">
            <Locate />{{ showMelody ? '回看旋律' : '定位到此音' }}
          </button>
        </div>
      </div>
      <footer>
        <button
          v-if="view.mode === 'listen'"
          class="source-play"
          aria-label="原谱播放暂停"
          title="按当前音色与移调播放"
          @click="preview"
        >
          <Pause v-if="view.playing" /><Play v-else /><span>{{
            view.playing ? '暂停' : '从此试听'
          }}</span>
        </button>
        <button
          :aria-pressed="following"
          title="跟随当前播放进度"
          aria-label="跟随播放位置"
          @click="following ? choose(picked) : (following = true)"
        >
          <LocateFixed /><span>跟随</span>
        </button>
        <input
          type="range"
          aria-label="浏览原谱"
          :value="picked"
          min="0"
          :max="total - 1"
          @input="choose(+($event.target as HTMLInputElement).value)"
        />
        <div class="source-pager">
          <button aria-label="原谱上一页" :disabled="page <= 0" @click="turn(page - 1)">
            <ChevronLeft />
          </button>
          <input
            aria-label="原谱页码"
            type="number"
            :min="1"
            :max="count"
            :value="page + 1"
            @change="turn(+($event.target as HTMLInputElement).value - 1)"
          />
          <span>/ {{ count }}</span>
          <button aria-label="原谱下一页" :disabled="page >= count - 1" @click="turn(page + 1)">
            <ChevronRight />
          </button>
        </div>
      </footer>
      <div v-if="toast" class="panel-toast" role="status">{{ toast }}</div>
    </div>
  </dialog>
</template>
<style scoped src="../styles/original.css"></style>
