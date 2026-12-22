<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue'
import {
  Coffee,
  PanelLeft,
  Search,
  Heart,
  Music2,
  Clock3,
  X,
  FolderPlus,
  Filter,
  ChevronDown,
  Upload,
  Shuffle,
  Play,
  Trash2,
  FolderHeart,
  FolderOpen,
  MoreHorizontal,
  Check,
  ArrowUp,
  ArrowDown,
  Pencil,
} from '@lucide/vue'
import { useStudio } from '../studio'
import { clock } from '../music/model'
import Cover from './Cover.vue'
import { update } from '../data/release'
const {
  library,
  user,
  song,
  view,
  select,
  playList,
  importSong,
  mobile,
  opened,
  collection,
  removeLocal,
  toggleSidebar,
  panel,
  notify,
} = useStudio()
const { section, category, categories, sort, difficulty, songs, search, folder, folderId, liked } =
  library
const tabs = [
  { key: 'all', name: '曲库', icon: Music2 },
  { key: 'folders', name: '收藏', icon: Heart },
  { key: 'recent', name: '最近', icon: Clock3 },
  { key: 'imports', name: '导入', icon: FolderOpen },
] as const
const filters = ref(false),
  editing = ref<'new' | 'rename'>(),
  title = ref(''),
  manage = ref(false)
const input = ref<HTMLInputElement>(),
  scroller = ref<HTMLElement>()
const top = ref(0),
  height = ref(800)
const row = 66
const start = computed(() => Math.max(0, Math.floor(top.value / row) - 4))
const slice = computed(() =>
  songs.value.slice(start.value, start.value + Math.ceil(height.value / row) + 9),
)
let observer: ResizeObserver
onMounted(() => {
  observer = new ResizeObserver(() => {
    height.value = scroller.value?.clientHeight ?? 800
  })
  observer.observe(scroller.value!)
})
onBeforeUnmount(() => observer.disconnect())
watch([section, folderId], () => {
  filters.value = false
  editing.value = undefined
  manage.value = false
})
watch([section, category, sort, difficulty, search, folderId], () => {
  top.value = 0
  scroller.value?.scrollTo(0, 0)
})
watch(
  () => song.value?.id,
  async (id) => {
    if (!id || !scroller.value) return
    await nextTick()
    const i = songs.value.findIndex((x) => x.id === id)
    if (i >= 0 && (i * row < top.value || i * row + row > top.value + height.value))
      scroller.value.scrollTop = Math.max(0, i * row - height.value / 2)
  },
)
function changeFile(e: Event) {
  const field = e.target as HTMLInputElement
  if (field.files?.[0]) void importSong(field.files[0])
  field.value = ''
}
function saveFolder() {
  if (editing.value === 'new') {
    if (!library.newFolder(title.value)) return
  } else {
    const name = title.value.trim()
    if (!name || user.folders.some((f) => f.id !== folder.value.id && f.name === name)) {
      notify('请输入不重复的名称')
      return
    }
    folder.value.name = name
  }
  editing.value = undefined
}
function move(id: string, delta: number) {
  const ids = folder.value.ids,
    i = ids.indexOf(id)
  if (i + delta < 0 || i + delta >= ids.length) return
  ids.splice(i, 1)
  ids.splice(i + delta, 0, id)
}
function editFolder(mode: 'new' | 'rename') {
  editing.value = mode
  title.value = mode === 'new' ? '' : folder.value.name
}
</script>
<template>
  <aside class="library" aria-label="曲库">
    <div v-if="!mobile" class="library-brand">
      <img src="/icon.svg" alt="" /><strong>小世炎钢琴</strong>
      <button title="收起曲库" aria-label="切换曲库" :aria-expanded="true" @click="toggleSidebar">
        <PanelLeft />
      </button>
    </div>
    <div class="library-top">
      <div class="library-tabs">
        <button
          v-for="t of tabs"
          :key="t.key"
          :aria-pressed="section === t.key"
          @click="library.show(t.key)"
        >
          <component :is="t.icon" />{{ t.name }}
        </button>
        <button v-if="mobile" aria-label="关闭曲库" @click="opened = false"><X /></button>
      </div>
      <label class="search"
        ><Search /><input
          v-model="search"
          maxlength="100"
          placeholder="搜索曲名、作者或 ID"
          aria-label="搜索乐谱" /><button
          v-if="search"
          aria-label="清空搜索"
          @click.prevent="search = ''"
        >
          <X /></button
      ></label>
      <div v-if="section === 'folders'" class="folder-head">
        <select aria-label="选择收藏夹" v-model="folderId">
          <option v-for="f in user.folders" :value="f.id" :key="f.id">
            {{ f.name }} ({{ f.ids.length }})
          </option>
        </select>
        <button title="新建收藏夹" aria-label="新建收藏夹" @click="editFolder('new')">
          <FolderPlus />
        </button>
        <button
          title="管理收藏夹"
          aria-label="管理收藏夹"
          :aria-pressed="manage"
          @click="manage = !manage"
        >
          <MoreHorizontal />
        </button>
      </div>
      <form v-if="editing" @submit.prevent="saveFolder" class="inline-edit">
        <input v-model="title" autofocus placeholder="收藏夹名称" maxlength="40" /><button
          aria-label="保存收藏夹"
        >
          <Check /></button
        ><button type="button" @click="editing = undefined"><X /></button>
      </form>
      <div v-else-if="manage && folder.id !== 'likes'" class="folder-tools">
        <button @click="editFolder('rename')"><Pencil />重命名</button
        ><button @click="library.removeFolder"><Trash2 />删除收藏夹</button>
      </div>
      <div class="library-meta">
        <button
          v-if="section === 'all'"
          class="filter-label"
          :class="{ tinted: filters || category || difficulty || sort !== 'featured' }"
          @click="filters = !filters"
        >
          <Filter v-if="category || difficulty" />{{ category || '全部曲目' }}<ChevronDown />
        </button>
        <span>{{ songs.length.toLocaleString() }} 首</span>
        <small v-if="section === 'folders' && folder.id === user.queueFolder && !search" class="tinted"
          >当前播放列表</small
        >
        <div class="spacer"></div>
        <button
          aria-label="播放列表"
          title="从第一首播放"
          :disabled="!songs.length"
          @click="playList(false)"
        >
          <Play />
        </button>
        <button aria-label="随机播放" title="随机播放" :disabled="!songs.length" @click="playList(true)">
          <Shuffle />
        </button>
      </div>
      <div v-if="filters" class="filters">
        <div class="chips">
          <button
            v-for="c in ['', ...categories]"
            :key="c"
            :aria-pressed="category === c"
            @click="category = c"
          >
            {{ c || '全部' }}
          </button>
        </div>
        <div class="filter-select">
          <select v-model="difficulty" aria-label="难度">
            <option value="">全部难度</option>
            <option v-for="v of ['入门', '中级', '进阶', '密集']" :key="v">{{ v }}</option>
          </select>
          <select v-model="sort" aria-label="排序">
            <option value="featured">推荐排序</option>
            <option value="title">按曲名</option>
            <option value="short">短曲优先</option>
            <option value="dense">密度优先</option>
          </select>
          <button @click="filters = false">收起</button>
        </div>
      </div>
    </div>
    <div ref="scroller" class="rows" @scroll="top = ($event.target as HTMLElement).scrollTop">
      <div v-if="songs.length" :style="{ height: songs.length * row + 'px', position: 'relative' }">
        <div
          class="song-row"
          v-for="(s, i) in slice"
          :key="s.id"
          :style="{ top: (start + i) * row + 'px', height: row + 'px' }"
          :class="{ chosen: s.id === song?.id }"
        >
          <button class="pick" @click="select(s)" :title="s.title + ' · ' + s.author + ' · ' + s.id">
            <span class="art"
              ><Cover :id="s.id" /><span class="equalizer" v-if="s.id === song?.id && view.playing"
                ><i /><i /><i /><i /></span
            ></span>
            <span class="song-meta"
              ><strong>{{ s.title }}</strong
              ><small>{{ s.author }}</small></span
            >
            <time v-if="!manage">{{ clock(Math.ceil(s.duration / 1000) * 1000) }}</time>
          </button>
          <template v-if="section === 'folders' && manage">
            <button title="上移" @click="move(s.id, -1)"><ArrowUp /></button
            ><button title="下移" @click="move(s.id, 1)"><ArrowDown /></button>
            <button title="移出收藏夹" @click="library.toggle(s, folder)"><X /></button>
          </template>
          <template v-else>
            <button
              v-if="section === 'folders' && folder.id !== 'likes'"
              title="管理收藏"
              @click="collection(s)"
            >
              <FolderHeart />
            </button>
            <button v-else-if="section === 'imports'" title="移除导入" @click="removeLocal(s)">
              <Trash2 />
            </button>
            <button
              v-else
              :class="{ liked: liked.has(s.id) }"
              :aria-label="(liked.has(s.id) ? '取消喜欢' : '喜欢') + s.title"
              @click="library.toggle(s)"
              @contextmenu.prevent="collection(s)"
            >
              <Heart :fill="liked.has(s.id) ? 'currentColor' : 'none'" />
            </button>
          </template>
        </div>
      </div>
      <div v-else class="empty">
        <Search v-if="search" /><FolderHeart v-else />
        <b>{{
          search || section === 'all'
            ? '没有符合条件的曲目'
            : section === 'folders'
              ? '收藏夹还是空的'
              : section === 'recent'
                ? '还没有播放记录'
                : '还没有导入乐谱'
        }}</b>
        <p v-if="section === 'folders' && !search">点曲目旁的爱心收藏，或用舞台上的文件夹按钮分类。</p>
        <button class="text-button" v-if="search || section === 'all'" @click="library.clear">
          清除筛选
        </button>
        <button class="text-button" v-else-if="section !== 'imports'" @click="library.show('all')">
          浏览曲库
        </button>
      </div>
    </div>
    <div class="library-bottom">
      <input ref="input" type="file" accept=".mid,.midi,.pno,.json" hidden @change="changeFile" />
      <button @click="input?.click()" title="MIDI / JSON / PNO"><Upload />导入乐谱</button>
      <button class="about" aria-label="关于钢琴" @click="panel = 'about'">
        <Coffee />{{ update === 'available' ? '有新版本' : '关于钢琴' }}
      </button>
    </div>
  </aside>
</template>
