import { computed, ref, shallowRef, watch } from 'vue'
import { fromCatalog, level, type Song } from '../music/model'
import type { Folder, Profile } from './profile'

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
export type Section = 'all' | 'folders' | 'recent' | 'imports'
export function useLibrary(user: Profile, notify: (s: string) => void) {
  const builtin = shallowRef<Song[]>([]),
    imports = shallowRef<Song[]>([])
  const section = ref<Section>('all'),
    category = ref(''),
    difficulty = ref(''),
    folderId = ref('likes')
  const search = ref(''),
    sort = ref<'featured' | 'title' | 'short' | 'dense'>('featured')
  const query = ref('')
  const all = computed(() => [...imports.value, ...builtin.value])
  const byId = computed(() => new Map(all.value.map((s) => [s.id, s])))
  const searchCache = computed(
    () =>
      new Map(
        all.value.map((s) => [
          s.id,
          normalize(s.title + ' ' + s.author + ' ' + s.category + ' ' + s.id),
        ]),
      ),
  )
  const categories = computed(() => [...new Set(builtin.value.map((s) => s.category))])
  const favorite = computed(() => user.folders.find((f) => f.id === 'likes')!)
  const liked = computed(() => new Set(favorite.value.ids))
  const folder = computed(() => user.folders.find((f) => f.id === folderId.value) ?? favorite.value)
  function resolve(ids: string[]) {
    return ids.map((id) => byId.value.get(id)).filter((song): song is Song => !!song)
  }
  const songs = computed(() => {
    let result =
      section.value === 'all'
        ? builtin.value
        : section.value === 'imports'
          ? imports.value
          : section.value === 'recent'
            ? resolve(user.recent)
            : resolve(folder.value.ids)
    if (section.value === 'all') {
      if (category.value) result = result.filter((song) => song.category === category.value)
      if (difficulty.value) result = result.filter((song) => level(song) === difficulty.value)
    }
    if (query.value) {
      const tokens = query.value.split(/\s+/).map(normalize)
      result =
        tokens.length === 1 && byId.value.has(tokens[0])
          ? result.filter((song) => song.id === tokens[0])
          : result.filter((song) => tokens.every((q) => searchCache.value.get(song.id)?.includes(q)))
    }
    if (section.value === 'all' && sort.value !== 'featured') {
      result = [...result].sort(
        sort.value === 'short'
          ? (a, b) => a.duration - b.duration
          : sort.value === 'dense'
            ? (a, b) => b.peak - a.peak
            : (a, b) => a.title.localeCompare(b.title, 'zh'),
      )
    }
    return result
  })
  watch(search, (v) => {
    query.value = v.trim()
    user.query = v
  })
  function show(tab: Section) {
    section.value = tab
    query.value = search.value = ''
  }
  async function load() {
    const res = await fetch('./library/catalog.json')
    if (!res.ok) throw Error('曲库加载失败，请检查本地资源')
    const data = await res.json()
    if (data.version !== 2 || !data.songs?.length) throw Error('曲库版本错误或为空')
    builtin.value = fromCatalog(data.songs)
  }
  function toggle(song: Song, group: Folder = favorite.value) {
    const i = group.ids.indexOf(song.id)
    if (i < 0) group.ids.push(song.id)
    else group.ids.splice(i, 1)
    notify(i < 0 ? '已加入「' + group.name + '」' : '已从「' + group.name + '」移除')
  }
  function newFolder(name: string) {
    const title = name.trim().slice(0, 40)
    if (!title || user.folders.some((f) => f.name === title)) {
      notify('请输入不重复的收藏夹名称')
      return
    }
    const created = { id: 'f-' + crypto.randomUUID(), name: title, ids: [] as string[] }
    user.folders.push(created)
    folderId.value = created.id
    return created
  }
  function removeFolder() {
    const f = folder.value
    if (f.id === 'likes' || !confirm('删除收藏夹「' + f.name + '」？曲谱会保留。')) return
    if (user.queueFolder === f.id) user.queueFolder = ''
    user.folders = user.folders.filter((item) => item.id !== f.id)
    folderId.value = 'likes'
  }
  function queueOrigin() {
    return section.value === 'folders' && !query.value ? folder.value.id : ''
  }
  const activeFolder = computed(() => user.folders.find((f) => f.id === user.queueFolder))
  function playlist(fallback: Song[]) {
    return activeFolder.value
      ? resolve(activeFolder.value.ids)
      : fallback.filter((s) => byId.value.has(s.id))
  }
  function visit(id: string) {
    if (user.recent[0] === id) return
    user.recent = [id, ...user.recent.filter((x) => x !== id)].slice(0, 100)
  }
  function clear() {
    query.value = search.value = category.value = difficulty.value = ''
    sort.value = 'featured'
  }
  return {
    builtin,
    imports,
    all,
    byId,
    category,
    categories,
    difficulty,
    sort,
    section,
    folder,
    folderId,
    favorite,
    liked,
    search,
    songs,
    show,
    load,
    toggle,
    newFolder,
    removeFolder,
    visit,
    clear,
    queueOrigin,
    activeFolder,
    playlist,
  }
}
export function nextSong(
  queue: Song[],
  current: string,
  direction: number,
  shuffle = false,
  random = Math.random,
) {
  const index = queue.findIndex((s) => s.id === current)
  if (!queue.length) return
  if (shuffle && queue.length > 1) {
    const selected = Math.floor(random() * (queue.length - (index < 0 ? 0 : 1)))
    return queue[index >= 0 && selected >= index ? selected + 1 : selected]
  }
  if (index < 0) return queue[direction < 0 ? queue.length - 1 : 0]
  return queue[(index + direction + queue.length) % queue.length]
}
