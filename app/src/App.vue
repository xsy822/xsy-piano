<script setup lang="ts">
import { onMounted, onBeforeUnmount } from 'vue'
import { checkRelease, refreshApp } from './data/release'
import { TriangleAlert, RefreshCw } from '@lucide/vue'
import Library from './components/Library.vue'
import StageView from './components/StageView.vue'
import Panels from './components/Panels.vue'
import OriginalScore from './components/OriginalScore.vue'
import { provideStudio } from './studio'
const { sidebar, opened, mobile, focus, toast, banks, ready, error, panel, init, persistence } =
  provideStudio()
const { warning } = persistence
function check() {
  if (!document.hidden) void checkRelease()
}
onMounted(() => {
  document.addEventListener('visibilitychange', check)
  check()
})
onBeforeUnmount(() => document.removeEventListener('visibilitychange', check))
</script>
<template>
  <div class="shell" :class="{ focus }">
    <div v-if="warning" role="alert" class="warning">
      <TriangleAlert />{{ warning }}<button @click="persistence.backup">导出备份</button>
    </div>
    <div class="workspace">
      <div class="shade" v-if="mobile && opened" @click="opened = false"></div>
      <Library v-if="banks.length" v-show="sidebar && !focus" />
      <main>
        <StageView />
        <div v-if="!ready" class="initial">
          <template v-if="error"
            ><TriangleAlert /><b>未能打开曲库</b>
            <p>{{ error }}</p>
            <button class="primary" @click="init"><RefreshCw />重试</button></template
          >
          <template v-else
            ><img src="/icon.svg" width="46" alt="" /><span>正在准备钢琴…</span
            ><button class="late-retry secondary" @click="refreshApp">重新加载</button></template
          >
        </div>
      </main>
    </div>
    <OriginalScore v-if="panel === 'source'" />
    <Panels v-else-if="panel" />
    <Transition name="toast"
      ><div v-if="toast && !panel" class="toast" role="status">{{ toast }}</div></Transition
    >
  </div>
</template>
