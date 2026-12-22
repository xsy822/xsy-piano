import { importFile, readBinary } from './codec'
import type { Arrangement } from './fingering'
import { prepare } from './score'

self.onmessage = (
  event: MessageEvent<{ buffer: ArrayBuffer; format: string; local: boolean; options: Arrangement }>,
) => {
  try {
    const { buffer, format, local } = event.data
    let hints: Int8Array<ArrayBuffer> | undefined
    const data = importFile(buffer, format, (digits) => {
      hints = new Int8Array(digits)
    })
    const score = prepare(readBinary(data), event.data.options)
    const transfers = Object.values(score)
      .filter(ArrayBuffer.isView)
      .map((a) => a.buffer as ArrayBuffer)
    if (local) transfers.push(data)
    if (hints) transfers.push(hints.buffer)
    self.postMessage(
      { score, hints, data: local ? data : undefined },
      { transfer: [...new Set(transfers)] },
    )
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'MIDI 数据损坏或格式不支持' })
  }
}
