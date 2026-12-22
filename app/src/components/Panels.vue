<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { settingPages, type SettingPage } from '../data/profile'
import AboutPiano from './AboutPiano.vue'
import TransposeControls from './TransposeControls.vue'
import {
  X,
  Star,
  Play,
  Pause,
  Check,
  Plus,
  AudioLines,
  RefreshCw,
  Download,
  Upload,
  FolderHeart,
  HardDrive,
  Keyboard,
} from '@lucide/vue'
import { useStudio } from '../studio'
import { clock, pitchName, isBlack } from '../music/model'
import { mappings } from '../music/keyboard'
import NotationSettings from './NotationSettings.vue'
import SceneSettings from './SceneSettings.vue'
import TrackSettings from './TrackSettings.vue'
import PracticeSettings from './PracticeSettings.vue'
const {
  panel,
  view,
  play,
  toast,
  user,
  settings,
  transport,
  notify,
  song,
  folderSong,
  result,
  replay,
  library,
  persistence,
  stage,
  restore,
  exportSong,
} = useStudio()
const tabs = [
  ['scene', '画面'],
  ['notation', '乐谱'],
  ['tune', '移调'],
  ['tracks', '音轨'],
  ['practice', '练习'],
  ['devices', '设备'],
  ['data', '数据'],
] as const
const sheet = ref<HTMLDialogElement>(),
  field = ref<HTMLInputElement>()
const title = ref(''),
  connecting = ref(false)
const midi = transport.midi
const { state } = midi
const { status } = persistence
const isSettings = computed(() => tabs.some(([id]) => id === panel.value))
const header = computed(() =>
  panel.value === 'about'
    ? '关于钢琴'
    : panel.value === 'folders'
      ? '加入收藏夹'
      : panel.value === 'help'
        ? '演奏键盘'
        : panel.value === 'result'
          ? '完成练习'
          : panel.value === 'tracks'
            ? '音轨与音色'
            : '设置',
)
const hits = computed(() => result.value?.counts)
const body = ref<HTMLDivElement>()
function isPage(id: unknown): id is SettingPage {
  return settingPages.includes(id as SettingPage)
}
function remember(id: unknown) {
  if (isPage(id) && body.value) settings.value.panelScroll[id] = Math.round(body.value.scrollTop)
}
function resume() {
  const id = panel.value
  if (isPage(id)) {
    settings.value.lastPanel = id
    body.value?.scrollTo(0, settings.value.panelScroll[id] ?? 0)
  } else body.value?.scrollTo(0, 0)
}
onMounted(() => {
  sheet.value?.showModal()
  resume()
})
watch(panel, (_, last) => remember(last), { flush: 'sync' })
watch(panel, resume, { flush: 'post' })
onBeforeUnmount(() => remember(panel.value))
function openTab(id: SettingPage) {
  if (id === panel.value) body.value?.scrollTo(0, 0)
  else panel.value = id
}
function close() {
  panel.value = undefined
}
async function connect() {
  connecting.value = true
  try {
    await midi.connect()
    notify(
      state.inputs.length
        ? '已发现 ' + state.inputs.length + ' 个 MIDI 输入'
        : '未发现输入设备，请接入后选择',
    )
  } catch (e) {
    notify(
      e instanceof Error && e.name === 'Error' ? e.message : '未获得 MIDI 访问权限，请检查浏览器设置',
    )
  } finally {
    connecting.value = false
  }
}
function create() {
  const created = library.newFolder(title.value)
  if (!created || !folderSong.value) return
  created.ids.push(folderSong.value.id)
  title.value = ''
  notify('已加入新收藏夹')
}
async function loadFile() {
  const file = field.value?.files?.[0]
  if (!file) return
  await restore(file)
  field.value!.value = ''
}
const keyboardRows = computed(() =>
  mappings[settings.value.keyMap].map((letters, index) => {
    const start = (settings.value.octave + index) * 12
    let whites = 0
    const keys = Array.from(letters, (letter, i) => {
      const black = isBlack(start + i)
      const key = { letter, black, at: whites, enabled: start + i >= 21 && start + i <= 108 }
      if (!black) whites++
      return key
    })
    return { keys, whites, range: pitchName(start) + ' – ' + pitchName(start + letters.length - 1) }
  }),
)
function showShortcuts() {
  settings.value.labels = settings.value.labels === 'keys' ? 'none' : 'keys'
  close()
}
</script>
<template>
  <dialog
    ref="sheet"
    :class="{ drawer: isSettings, mixing: panel === 'tracks' }"
    @cancel.prevent="close"
    @click.self="close"
    :aria-label="header"
  >
    <div class="panel-content">
      <div class="panel-title">
        <h2>{{ header }}</h2>
        <button
          v-if="isSettings && panel !== 'data' && panel !== 'devices' && view.mode === 'listen'"
          class="preview-ensemble"
          @click="play"
        >
          <Pause v-if="view.playing" /><Play v-else />{{
            view.playing
              ? '暂停试听'
              : panel === 'tune'
                ? '试听伴奏'
                : panel === 'notation'
                  ? '试听乐谱'
                  : panel === 'tracks'
                    ? '试听合奏'
                    : '试听'
          }}
        </button>
        <button aria-label="关闭" @click="close"><X /></button>
      </div>
      <div class="panel-tabs" v-if="isSettings">
        <button v-for="[id, text] of tabs" :aria-pressed="panel === id" :key="id" @click="openTab(id)">
          {{ text }}
        </button>
      </div>
      <div v-if="toast" class="panel-toast" role="status">{{ toast }}</div>
      <div class="panel-body" ref="body">
        <SceneSettings v-if="panel === 'scene'" />
        <NotationSettings v-else-if="panel === 'notation'" />
        <TransposeControls v-else-if="panel === 'tune'" />
        <TrackSettings v-else-if="panel === 'tracks'" />
        <PracticeSettings v-else-if="panel === 'practice'" />
        <template v-else-if="panel === 'devices'">
          <h3>外接乐器</h3>
          <p>通过 USB 连接电钢琴或 MIDI 键盘，再授权浏览器使用设备。演奏、跟练均可用外接键盘。</p>
          <button class="primary block" :disabled="connecting" @click="connect">
            <AudioLines />{{ connecting ? '正在连接' : state.ready ? '重新检测' : '连接 MIDI' }}
          </button>
          <template v-if="state.ready">
            <label class="option"
              >输入<select
                aria-label="MIDI 输入"
                :value="state.input"
                @change="midi.selectInput(($event.target as HTMLSelectElement).value)"
              >
                <option value="">关闭</option>
                <option v-for="d in state.inputs" :key="d.id" :value="d.id">{{ d.name }}</option>
              </select></label
            >
            <label class="option"
              >输出<select
                aria-label="MIDI 输出"
                :value="state.output"
                @change="midi.selectOutput(($event.target as HTMLSelectElement).value)"
              >
                <option value="">关闭</option>
                <option v-for="d in state.outputs" :key="d.id" :value="d.id">{{ d.name }}</option>
              </select></label
            >
            <button v-if="state.output" class="secondary block" @click="midi.send(60, 75, 900, 0, 1, 0)">
              试听中央 C
            </button>
            <p>输出默认关闭。选择输出后，还需在音轨设置中启用 MIDI 输出。</p>
          </template>
          <label class="option">自己按键发声<input type="checkbox" v-model="settings.keyAudio" /></label>
          <p>外接电钢琴自带扬声器时可关闭，避免同时听到两遍按键声。网页仍会判分。</p>
          <h3>电脑键盘</h3>
          <button class="secondary block" @click="panel = 'help'"><Keyboard />查看按键映射</button>
          <label class="option">延音踏板<input type="checkbox" v-model="settings.sustain" /></label>
        </template>
        <template v-else-if="panel === 'data'">
          <h3>本机数据</h3>
          <div class="saved"><HardDrive />{{ status }}</div>
          <p>
            {{ user.folders.length }} 个收藏夹 · {{ library.imports.value.length }} 首导入 ·
            {{ user.attempts.length }} 条成绩
          </p>
          <p>
            设置、指法修正和记录只保存在当前浏览器。换设备、换域名或清理站点数据前请导出备份。备份包含导入文件，不含内置曲库。
          </p>
          <button class="primary block" @click="persistence.backup"><Download />导出备份</button>
          <button class="secondary block" @click="field?.click()"><Upload />恢复备份</button>
          <p>
            也可以用「恢复备份」导入旧站的 appStore 设置 JSON。只迁移旧版选项，已有收藏和成绩会保留。
          </p>
          <input hidden ref="field" type="file" accept=".json" @change="loadFile" />
          <button class="secondary block" @click="persistence.reset"><RefreshCw />重置设置</button>
          <h3>当前乐谱</h3>
          <p>
            {{ song?.title }} · {{ song?.id }}<br />{{ song?.tracks }} 条音轨 ·
            {{ song?.count.toLocaleString() }} 个音符 · {{ song?.peak }} 音/秒峰值
          </p>
          <button class="text-button" @click="exportSong">导出 PNO 乐谱</button>
          <button class="secondary block" @click="panel = 'about'">演示曲、版本与第三方许可</button>
          <h3>播放引擎</h3>
          <p>
            {{ stage?.batch.engine }} · {{ stage?.stats.quality === 'low' ? '流畅' : '高画质' }} ·
            {{ library.builtin.value.length.toLocaleString() }} 首内置曲目
          </p>
        </template>
        <AboutPiano v-else-if="panel === 'about'" />
        <template v-else-if="panel === 'help'">
          <label class="option"
            >电脑键位<select v-model="settings.keyMap" aria-label="电脑键位">
              <option value="classic">经典 · A 与数字行</option>
              <option value="split">双排 · Z 和 Q</option>
            </select></label
          >
          <div v-for="row of keyboardRows" :key="row.range" class="key-map">
            <small>{{ row.range }}</small>
            <div class="mini-keys">
              <kbd
                v-for="k of row.keys"
                :key="k.letter"
                :class="{ dark: k.black, unavailable: !k.enabled }"
                :style="
                  k.black ? { left: (k.at * 100) / row.whites + '%', width: 68 / row.whites + '%' } : {}
                "
                >{{ k.letter }}</kbd
              >
            </div>
          </div>
          <p>按住 Shift 延音。鼠标或手指在琴键上滑动可连续弹奏，超出 88 键的部分变灰。</p>
          <div class="option">播放或暂停<kbd>空格</kbd></div>
          <div class="option">快退 / 快进 5 秒<kbd>← / →</kbd></div>
          <div class="option">
            降低 / 升高八度<kbd>{{ settings.keyMap === 'classic' ? 'Z / X 或 ' : '' }}↓ / ↑</kbd>
          </div>
          <div class="option">退出专注或关闭面板<kbd>Esc</kbd></div>
          <button
            class="primary block"
            :aria-pressed="settings.labels === 'keys'"
            @click="showShortcuts"
          >
            {{ settings.labels === 'keys' ? '关闭琴键按键标注' : '在琴键上显示按键' }}
          </button>
        </template>
        <template v-else-if="panel === 'folders' && folderSong">
          <p>{{ folderSong.title }} · {{ folderSong.author }}</p>
          <button
            v-for="f of user.folders"
            :key="f.id"
            class="folder-select"
            :aria-pressed="f.ids.includes(folderSong.id)"
            @click="library.toggle(folderSong, f)"
          >
            <FolderHeart /><span>{{ f.name }}</span
            ><small>{{ f.ids.length }} 首</small><Check v-if="f.ids.includes(folderSong.id)" />
          </button>
          <form class="inline-edit" @submit.prevent="create">
            <input placeholder="新建收藏夹" maxlength="40" v-model="title" /><button
              aria-label="新建并加入"
              type="submit"
            >
              <Plus />
            </button>
          </form>
        </template>
        <section class="result" v-else-if="panel === 'result' && result && hits">
          <p>
            {{ song?.title }} · {{ result.drill.speed }}× · {{ clock(result.drill.from) }}–{{
              clock(result.drill.to)
            }}
          </p>
          <div class="stars">
            <Star v-for="n in 3" :key="n" :fill="n <= result.stars ? 'currentColor' : 'none'" />
          </div>
          <strong>{{ result.points }}<small> 分</small></strong>
          <p>
            命中率 {{ result.accuracy }}% · 最高连击 {{ result.best }} · 命中 {{ result.hits }} /
            {{ result.notes.length }}
          </p>
          <div class="breakdown">
            <span
              >完美<b>{{ hits.perfect }}</b></span
            ><span
              >准确<b>{{ hits.good }}</b></span
            ><span
              >跟上<b>{{ hits.late }}</b></span
            ><span
              >漏音<b>{{ hits.miss }}</b></span
            ><span
              >错音<b>{{ hits.wrong }}</b></span
            >
          </div>
          <button class="primary block" @click="replay()">再练一次</button>
          <button v-if="result.hardest()" class="secondary block" @click="replay(true)">
            重练易错段 · {{ clock(result.hardest()!.from) }}–{{ clock(result.hardest()!.to) }}
          </button>
          <button class="text-button" @click="panel = 'practice'">查看历史成绩</button>
        </section>
      </div>
    </div>
  </dialog>
</template>
