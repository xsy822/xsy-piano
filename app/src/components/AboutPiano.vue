<script setup lang="ts">
import { onMounted } from 'vue'
import notices from '../../../docs/第三方许可.txt?raw'
import { RefreshCw } from '@lucide/vue'
import { checkRelease, release, version, update, refreshApp } from '../data/release'
import { useStudio } from '../studio'
const { view } = useStudio()
onMounted(() => checkRelease())
</script>
<template>
  <section class="about-piano">
    <div class="release">
      <strong>小世炎钢琴</strong>
      <span>v{{ version }}{{ release ? ' · ' + release.slice(-6) : ' · 本机版' }}</span>
      <button
        v-if="release && update !== 'available'"
        class="text-button"
        :disabled="update === 'loading'"
        @click="checkRelease(true)"
      >
        <RefreshCw />{{
          update === 'loading'
            ? '检查中'
            : update === 'current'
              ? '已是最新版'
              : update === 'offline'
                ? '重试检查'
                : '检查更新'
        }}
      </button>
      <button
        v-else-if="update === 'available'"
        class="text-button"
        @click="refreshApp"
        :disabled="view.playing"
      >
        {{ view.playing ? '暂停后更新' : '刷新到新版' }}
      </button>
    </div>
    <h3>曲谱与指法说明</h3>
    <p>
      本版附原创演示曲《潮生》。可导入自己的 MIDI 或 PNO 乐谱，在浏览器本地播放。音色由 Web Audio 合成。
    </p>
    <p>
      简谱、五线谱、主旋律、分手与指法由算法生成，未经逐首人工校订。缺少拍号时会估算，复杂段落会取舍音符。指法和手型仅供参考，可能与原谱或规范演奏有出入，请结合自己的手型调整。
    </p>
    <p>可在「乐谱 → 原谱分轨」核对原始音符。</p>
    <div class="links">
      <details>
        <summary>第三方许可</summary>
        <pre>{{ notices }}</pre>
      </details>
    </div>
  </section>
</template>
<style scoped>
.release,
.links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.release {
  margin-bottom: 12px;
}
.release strong {
  font-size: 16px;
}
.release span,
p,
details {
  font-size: 13px;
  line-height: 1.7;
  color: #c7b9ff;
}
details {
  min-width: 0;
}
summary {
  cursor: pointer;
}
pre {
  font-size: 11px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
