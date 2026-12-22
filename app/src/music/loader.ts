import type { Arrangement } from './fingering'
import type { Score } from './model'

export class Decoder {
  private cancel?: () => void
  dispose() {
    this.cancel?.()
  }
  read(buffer: ArrayBuffer, format = 'pno', local = false, options: Arrangement = {}) {
    this.dispose()
    return new Promise<{ score: Score; data?: ArrayBuffer; hints?: Int8Array }>((resolve, reject) => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      const done = () => {
        worker.terminate()
        clearTimeout(timer)
        this.cancel = undefined
      }
      const timer = setTimeout(() => {
        done()
        reject(Error('乐谱解析超时，请检查文件'))
      }, 30000)
      this.cancel = () => {
        done()
        reject(new DOMException('取消加载', 'AbortError'))
      }
      worker.onmessage = ({ data }) => {
        done()
        if (data.error) reject(Error(data.error))
        else resolve(data)
      }
      worker.onerror = () => {
        done()
        reject(Error('无法解析这份乐谱'))
      }
      worker.postMessage({ buffer, format, local, options }, [buffer])
    })
  }
}
