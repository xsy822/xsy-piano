import { onBeforeUnmount, reactive, ref, watch } from 'vue'
import { profile, settings, importLegacy, type Profile } from './profile'
import { Repository, download, validateBackup } from './storage'

export function useProfile(notify: (message: string) => void) {
  const user = reactive(profile())
  const warning = ref(''),
    status = ref('正在读取')
  const repo = new Repository((message) => {
    warning.value = message
    status.value = '请备份'
  })
  let enabled = false,
    dirty = false,
    timer: ReturnType<typeof setTimeout> | undefined
  let serial = 0
  async function persist(force = false) {
    if (!enabled || (!dirty && !force)) return
    const ticket = ++serial
    dirty = false
    clearTimeout(timer)
    try {
      await repo.save(user)
      if (ticket === serial && !dirty && !warning.value) status.value = '已在此设备保存'
    } catch {
      dirty = true
    }
  }
  function use(state: Profile) {
    enabled = false
    Object.assign(user, state)
    enabled = true
    if (!warning.value) status.value = '已在此设备保存'
  }
  async function open() {
    const { current, songs } = await repo.open()
    use(current)
    return songs
  }
  watch(
    user,
    () => {
      if (!enabled) return
      dirty = true
      if (!warning.value) status.value = '保存中'
      clearTimeout(timer)
      timer = setTimeout(persist, 180)
    },
    { deep: true },
  )
  onBeforeUnmount(() => {
    clearTimeout(timer)
    void persist()
  })
  function reset() {
    if (!confirm('重置显示、声音、练习和音轨设置？收藏、导入、手动标注和练习记录会保留。')) return
    user.settings = settings()
    user.mixes = {}
    user.ensembles = {}
    user.meters = {}
    user.melodies = {}
    user.voiceTracks = {}
    notify('已恢复默认设置')
  }
  async function backup() {
    try {
      const data = await repo.backup(user)
      download('小世炎钢琴-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data))
      notify('已生成设置、收藏、导入曲谱和练习记录备份')
    } catch {
      notify('备份失败，请检查本地曲谱和可用内存')
    }
  }
  async function restore(file: File) {
    try {
      const data = JSON.parse(await file.text())
      if (data?.settingInfo && !data.format) {
        const state = importLegacy(user, data)
        if (!confirm('导入旧版音色、通用音轨、播放选项与搜索记录？当前的收藏、本曲设置和成绩会保留。'))
          return
        await persist()
        await repo.save(state)
        use(state)
        return []
      }
      const { state, files } = await validateBackup(data)
      if (
        !confirm(
          '用备份中的设置、' +
            state.folders.length +
            ' 个收藏夹和练习记录覆盖当前记录？本地曲谱将合并。',
        )
      )
        return
      await persist()
      await repo.save(state, files)
      use(state)
      return [...files.values()].map((f) => f.song)
    } catch (error) {
      notify(error instanceof Error ? error.message : '备份读取失败')
    }
  }
  return { user, repo, status, warning, persist, open, backup, restore, reset }
}
