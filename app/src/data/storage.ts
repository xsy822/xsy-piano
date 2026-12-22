import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { profile, migrate, validId, type Profile } from './profile'
import type { Song } from '../music/model'
import { identityPayload, readBinary } from '../music/codec'

type Snapshot = { revision: number; profile: Profile }
interface PianoDB extends DBSchema {
  profiles: { key: string; value: Snapshot }
  scores: { key: string; value: ArrayBuffer }
  meta: { key: string; value: Song }
}
export interface Backup {
  format: 'xsy-piano'
  version: 2
  profile: Profile
  files: { song: Song; data: string; digest?: string }[]
}
function encode(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
async function hash(data: ArrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('')
}
export async function localId(data: ArrayBuffer) {
  return 'local-' + (await hash(identityPayload(data))).slice(0, 32)
}
export async function validateBackup(input: unknown) {
  const data = input as Backup
  if (
    data?.format !== 'xsy-piano' ||
    data.version !== 2 ||
    data.profile?.version !== 2 ||
    !Array.isArray(data.files)
  )
    throw Error('请选择小世炎钢琴 v2 备份')
  const files = new Map<string, { song: Song; data: ArrayBuffer }>()
  for (const file of data.files) {
    const id = file.song.id
    if (!validId(id) || typeof file.data !== 'string' || files.has(id)) throw Error('备份曲目异常')
    const buffer = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)).buffer
    if ((await localId(buffer)) !== id) throw Error('导入曲谱校验失败')
    const notes = readBinary(buffer)
    if (
      (notes.keyMicros ||
        notes.timing?.signatures ||
        notes.timing?.implicitMeter ||
        notes.timing?.implicitTempo ||
        file.digest != null) &&
      file.digest !== (await hash(buffer))
    )
      throw Error('导入曲谱完整性校验失败')
    let duration = 0,
      peak = 0,
      left = 0
    for (let i = 0; i < notes.time.length; i++) {
      duration = Math.max(duration, notes.time[i] + Math.max(35, notes.length[i]))
      while (Math.round(notes.time[left] * 1000) <= Math.round(notes.time[i] * 1000) - 1_000_000) left++
      peak = Math.max(peak, i - left + 1)
    }
    files.set(id, {
      song: {
        id,
        local: true,
        title: String(file.song.title).slice(0, 150),
        author: '本地导入',
        category: '我的导入',
        count: notes.time.length,
        duration,
        tracks: new Set(notes.track).size,
        peak,
      },
      data: buffer,
    })
  }
  return { state: profile(data.profile), files }
}

export class Repository {
  private db?: IDBPDatabase<PianoDB>
  private revision = 0
  private lastSaved = ''
  private memory = new Map<string, { song: Song; data: ArrayBuffer }>()
  private queue: Promise<void> = Promise.resolve()
  constructor(private warn: (text: string) => void) {}
  async open() {
    let current: Profile | undefined
    let songs: Song[] = []
    try {
      this.db = await openDB<PianoDB>('xsy-piano', 2, {
        upgrade(db) {
          for (const name of ['profiles', 'meta', 'scores'] as const)
            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name)
        },
        blocked: () => this.warn('请关闭其他旧版本钢琴页面后重试'),
      })
      const saved = await this.db.get('profiles', 'current')
      this.revision = saved?.revision ?? 0
      if (saved?.profile?.version === 2) current = profile(saved.profile)
      else if (saved) {
        current = profile((await this.db.get('profiles', 'previous'))?.profile)
        this.warn('当前记录格式异常，已尝试读取上一份快照')
      }
      songs = await this.db.getAll('meta')
    } catch {
      this.db = undefined
      this.warn('浏览器存储不可用，本次更改仅留在当前页面，请导出备份')
    }
    let migrated = false
    if (!current) {
      try {
        const legacy = localStorage.getItem('appStore')
        current = migrate(legacy)
        migrated = !!legacy
      } catch {
        current = profile()
        this.warn('旧设置无法读取，已使用默认值。原数据保留。')
      }
    }
    this.lastSaved = migrated ? '' : JSON.stringify(current)
    return { current, songs }
  }
  private async write(state: Profile, files?: Map<string, { song: Song; data: ArrayBuffer }>) {
    if (!this.db) {
      if (files) for (const [id, entry] of files) this.memory.set(id, entry)
      return
    }
    const tx = this.db.transaction(['profiles', 'meta', 'scores'], 'readwrite')
    const profiles = tx.objectStore('profiles')
    const saved = await profiles.get('current')
    if ((saved?.revision ?? 0) !== this.revision) {
      throw Error('另一页面已保存更改。请先导出本页备份，再刷新同步')
    }
    if (saved) await profiles.put(saved, 'previous')
    await profiles.put({ profile: state, revision: this.revision + 1 }, 'current')
    if (files)
      for (const [id, entry] of files) {
        await tx.objectStore('meta').put(entry.song, id)
        await tx.objectStore('scores').put(entry.data, id)
      }
    await tx.done
    this.revision++
  }
  save(state: Profile, files?: Map<string, { song: Song; data: ArrayBuffer }>) {
    // An untouched tab must not advance the revision when it loses focus.
    // Compare inside the queue as an earlier write may still be pending.
    const serialized = JSON.stringify(state)
    const writing = this.queue.then(async () => {
      if (!files && serialized === this.lastSaved) return
      await this.write(JSON.parse(serialized), files)
      this.lastSaved = serialized
    })
    this.queue = writing.catch((error) =>
      this.warn(
        error instanceof Error && error.message.startsWith('另一页面')
          ? error.message
          : '无法保存更改，请检查存储空间并导出备份',
      ),
    )
    return writing
  }
  async read(id: string) {
    const buffer = this.db ? await this.db.get('scores', id) : this.memory.get(id)?.data.slice(0)
    if (!buffer) throw Error('本地曲谱已丢失，请重新导入或恢复备份')
    return buffer
  }
  async add(song: Song, data: ArrayBuffer) {
    if (!this.db) {
      this.memory.set(song.id, { song, data })
      return
    }
    const tx = this.db.transaction(['scores', 'meta'], 'readwrite')
    await Promise.all([
      tx.objectStore('meta').put(song, song.id),
      tx.objectStore('scores').put(data, song.id),
      tx.done,
    ])
  }
  async remove(id: string) {
    if (!this.db) {
      this.memory.delete(id)
      return
    }
    const tx = this.db.transaction(['scores', 'meta'], 'readwrite')
    await Promise.all([tx.objectStore('meta').delete(id), tx.objectStore('scores').delete(id), tx.done])
  }
  async backup(state: Profile): Promise<Backup> {
    const songs = this.db ? await this.db.getAll('meta') : [...this.memory.values()].map((x) => x.song)
    const files: Backup['files'] = []
    for (const song of songs) {
      const bytes = await this.read(song.id)
      files.push({ song, data: encode(bytes), digest: await hash(bytes) })
    }
    return { format: 'xsy-piano', version: 2, profile: state, files }
  }
}
export function download(name: string, data: string | ArrayBuffer | Blob) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(
    data instanceof Blob
      ? data
      : new Blob([data], {
          type: typeof data === 'string' ? 'application/json' : 'application/octet-stream',
        }),
  )
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 15000)
}
