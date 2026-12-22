<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { useStudio } from '../studio'
import { palette } from '../music/model'
import { palettes } from '../music/ensemble'
import type { ColorStyle } from '../data/profile'
import Slider from './Slider.vue'
import KeyboardSettings from './KeyboardSettings.vue'
import SettingsGroup from './SettingsGroup.vue'
const { settings: s, group, setGroup, score, mix, openSettings, view } = useStudio()
const scenes = [
  ['aurora', '星夜'],
  ['dusk', '晚霞'],
  ['ink', '青岚'],
  ['plain', '纯色'],
] as const
const effects = { hybrid: '流光', fluid: '流体', sparks: '火花', none: '关闭' }
const pairs = [
  [palette.left, palette.right, '湖蓝与杏橙'],
  ['#71e0ae', '#ffc578', '青绿与暖金'],
  ['#ffa4c6', '#88baff', '粉红与天蓝'],
  ['#f7c66a', '#f97969', '琥珀与珊瑚'],
]
const free = computed(() => view.value.mode === 'free')
const waterfall = computed({
  get: () => s.value.waterfall,
  set: (on: boolean) => {
    if (!on && s.value.sheet === 'off') s.value.sheet = 'staff'
    s.value.waterfall = on
  },
})
const theme = computed({
  get: () => group.value.palette,
  set: (palette: ColorStyle) => setGroup({ palette }),
})
const swatches = computed(() => score.value?.tracks.slice(0, 10).map((id) => mix(id).color) ?? [])
function applyColors(left: string, right: string) {
  Object.assign(s.value, { left, right })
}
function editTrackColors() {
  openSettings('tracks')
}
</script>
<template>
  <div class="section-heading scene-heading">
    <h3>舞台背景</h3>
    <label v-if="!free">显示瀑布<input type="checkbox" v-model="waterfall" /></label>
  </div>
  <div class="scenes" v-if="waterfall || free">
    <button
      v-for="[key, title] of scenes"
      :key="key"
      :class="key"
      :aria-pressed="s.scene === key"
      @click="s.scene = key"
    >
      {{ title }}
    </button>
  </div>
  <p v-else>当前为看谱演示。打开瀑布可设置舞台背景和落键动效。</p>
  <label class="option scheme" v-if="!free"
    >音符配色
    <select aria-label="音符配色" v-model="theme">
      <option v-for="(title, k) of palettes" :key="k" :value="k">{{ title }}</option>
    </select>
  </label>
  <div class="swatches" v-if="theme === 'hands' || free">
    <label>左手<input type="color" v-model="s.left" /></label>
    <label>右手<input type="color" v-model="s.right" /></label>
    <div class="spacer"></div>
    <button
      v-for="[l, r, name] of pairs"
      :key="l"
      :aria-label="name"
      :title="name"
      :aria-pressed="s.left === l && s.right === r"
      @click="applyColors(l, r)"
    >
      <i :style="{ background: 'linear-gradient(130deg,' + l + ' 50%,' + r + ' 50%)' }"></i>
    </button>
  </div>
  <button v-else class="track-preview" @click="editTrackColors" aria-label="自定音轨颜色">
    <span class="palette" aria-hidden="true"
      ><i v-for="(color, i) of swatches" :key="i" :style="{ background: color }"></i
    ></span>
    <span>{{ theme === 'tracks' ? '自定音轨颜色' : '按音轨配色' }}</span><ChevronRight />
  </button>
  <KeyboardSettings />
  <div class="option hand-choice" v-if="!free">
    <label>实时双手<input type="checkbox" aria-label="琴键上显示双手" v-model="s.showHands" /></label>
    <select v-if="s.showHands" v-model="s.handStyle" aria-label="手部材质">
      <option value="glass">双色玻璃</option>
      <option value="crystal">白水晶</option>
      <option value="minimal">极简剪影</option>
    </select>
  </div>
  <template v-if="waterfall || free">
    <Slider
      v-if="!free"
      label="下落时长"
      v-model="s.horizon"
      :min="1.5"
      :max="10"
      :step="0.5"
      unit=" 秒"
    />
    <h3>落键动效</h3>
    <div class="option-buttons">
      <button
        v-for="(name, key) of effects"
        :key="key"
        @click="s.effect = key"
        :aria-pressed="s.effect === key"
      >
        {{ name }}
      </button>
    </div>
    <template v-if="s.effect !== 'none'">
      <Slider label="粒子数量" v-model="s.particles" />
      <Slider label="效果高度" v-model="s.effectHeight" :min="0.12" :max="0.48" />
    </template>
  </template>
  <SettingsGroup
    name="effects"
    label="光影与性能"
    :summary="s.quality === 'auto' ? '自动适应' : s.quality === 'high' ? '高画质' : '流畅优先'"
  >
    <template v-if="waterfall || free">
      <template v-if="s.effect === 'fluid' || s.effect === 'hybrid'">
        <Slider label="流体旋涡" v-model="s.swirl" />
        <label class="option">流体渐变色<input type="checkbox" v-model="s.prism" /></label>
        <p>流体在瀑布下层，设备不支持时自动使用火花。</p>
      </template>
      <Slider label="发光强度" v-model="s.glow" />
      <Slider label="音符不透明度" v-model="s.opacity" :min="0.2" />
    </template>
    <Slider v-if="s.showHands && !free" label="手部不透明度" v-model="s.handsOpacity" :min="0.25" />
    <label class="option"
      >渲染质量<select v-model="s.quality">
        <option value="auto">自动适应</option>
        <option value="high">高画质</option>
        <option value="low">流畅优先</option>
      </select></label
    >
  </SettingsGroup>
</template>
<style scoped>
.scene-heading {
  align-items: center;
  margin: 0 0 6px;
}
.scene-heading label,
.hand-choice label {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: #c6cbe2;
}
.scheme {
  margin-top: 6px;
}
.track-preview {
  justify-content: flex-start;
  width: 100%;
  gap: 5px;
  min-height: 37px;
  padding-inline: 0;
  font-size: 12px;
}
.track-preview svg {
  width: 15px;
}
.palette {
  display: flex;
  align-items: center;
  margin-right: auto;
  gap: 5px;
}
.palette i {
  width: 13px;
  height: 13px;
  border-radius: 50%;
}
.swatches {
  margin: 7px 0 0;
}
.swatches button[aria-pressed='true'] {
  box-shadow: inset 0 0 0 1px #bfb2ff;
}
@media (max-width: 380px) {
  .palette {
    gap: 3px;
  }
  .palette i {
    width: 10px;
    height: 10px;
  }
  .swatches label {
    gap: 4px;
    margin-right: 0;
  }
}
</style>
