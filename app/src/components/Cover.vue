<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ id: string }>()
const colors = [
  ['#182655', '#6878cc', '#fbb8c3', '#33457b', '#1b2447'],
  ['#183761', '#219ddd', '#abedee', '#266c91', '#132d4d'],
  ['#431c47', '#bd5262', '#ffbf77', '#8c3746', '#441c35'],
  ['#112641', '#2d777e', '#edd8a1', '#295564', '#0f2634'],
  ['#292159', '#9661cb', '#efa1cf', '#593883', '#251c45'],
  ['#282d57', '#6c93ca', '#fdf1df', '#3a507c', '#172843'],
  ['#302046', '#ab696c', '#ffcc8d', '#703c5a', '#361f37'],
  ['#103b4b', '#3f9a91', '#d5edaa', '#276569', '#142e43'],
]
const seed = computed(() => [...props.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 5))
const palette = computed(() => colors[seed.value % colors.length])
const gradient = computed(() => 'cover-' + props.id)
</script>
<template>
  <svg class="cover" viewBox="0 0 48 48" aria-hidden="true">
    <defs>
      <linearGradient :id="gradient" x2="0" y2="1">
        <stop :stop-color="palette[0]" />
        <stop offset=".43" :stop-color="palette[1]" />
        <stop offset=".69" :stop-color="palette[2]" />
        <stop offset="1" :stop-color="palette[3]" />
      </linearGradient>
    </defs>
    <path :fill="'url(#' + gradient + ')'" d="M0 0H48V48H0Z" />
    <circle
      v-for="i in 11"
      :key="i"
      :cx="(i * 37 + seed) % 47"
      :cy="(i * 53 + seed) % 17"
      r=".5"
      fill="white"
      opacity=".7"
    />
    <g :transform="seed % 2 ? 'translate(48) scale(-1 1)' : ''">
      <circle
        :cx="13 + (seed % 16)"
        :cy="13 + (seed % 7)"
        :r="3 + (seed % 6)"
        fill="#ffedd5"
        opacity=".9"
      />
      <path
        :fill="palette[3]"
        opacity=".76"
        d="M0 22 6 19 10 24 15 21 20 25 25 26 35 18 40 21 48 12V31H0Z"
      />
      <path :fill="palette[4]" d="M0 19 5 22 9 24 11 27 14 25 24 32 35 27 41 28 48 24V33H0Z" />
      <path
        stroke="#ffeace"
        opacity=".7"
        stroke-width=".8"
        :transform="'translate(' + (seed % 16) + ' 0)'"
        d="M8 34H18M12 36H16M6 38H14M13 40H20"
      />
      <path :fill="palette[4]" d="M0 33 8 38 12 42 24 46 33 44 37 39 48 34V48H0Z" />
      <path
        v-if="seed % 3 !== 1"
        :fill="palette[4]"
        d="M3 39 6 30H5L7 22 9 30H8L11 39ZM38 43 41 35H40L42 24 44 35H43L46 43Z"
      />
      <path v-else :fill="palette[4]" d="M23 37H33L31 39H25ZM28 36V26L23 36ZM29 29V36H32Z" />
    </g>
  </svg>
</template>
