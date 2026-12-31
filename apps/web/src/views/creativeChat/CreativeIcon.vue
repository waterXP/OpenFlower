<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ icon: string }>()
// Local outlines keep core controls visible without an external icon service.
const paths: Record<string, string> = {
  person: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2zM16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  document: 'M13 2H5v20h14V8zM13 2v6h6M9 12h6m-6 4h4',
  wave: 'M2 10v4m5-9v14M12 2v20m5-15v10m5-7v4',
  sliders: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
  'chevron-right': 'm9 6 6 6-6 6',
  'arrow-right': 'M4 12h16m-6-6 6 6-6 6',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  folder: 'M3 5h7l2 3h9v12H3z',
  play: 'M7 4l12 8-12 8z',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  plus: 'M12 5v14M5 12h14',
  x: 'm6 6 12 12M6 18 18 6',
  'arrow-up': 'M12 19V5m-6 6 6-6 6 6',
  'arrow-down': 'M12 5v14m-6-6 6 6 6-6',
  'arrow-up-right': 'M7 17 17 7M7 7h10v10',
  'external-link': 'M14 3h7v7m0-7L10 14M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  photo: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M8 8h.01',
  'photo-spark': 'M3 5h11M21 12v7H3V5M3 16l5-5 4 4 3-3 6 6M18 2v6m-3-3h6M8 8h.01',
  movie: 'M3 3h18v18H3zM7 3v18M17 3v18M3 8h4m-4 8h4M17 8h4m-4 8h4',
  microphone: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-4 0h8',
  camera: 'M14 4h-4L8 7H3v13h18V7h-5zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  layout: 'M3 3h18v18H3zM3 9h18M9 9v12',
  'square-pen': 'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M16 3l5 5M9 15l1-5 9-9 5 5-9 9z',
  'message-plus': 'M21 11V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16l4-4h5M18 15v6m-3-3h6',
  'device-laptop': 'M5 3h14v13H5zM2 20h20l-3-4H5z',
  'layout-sidebar-left-expand': 'M3 3h18v18H3zM9 3v18m4-12 3 3-3 3',
  'circle-check': 'M22 11.1V12a10 10 0 1 1-6-9.15M22 4l-10 10-3-3',
  'alert-circle': 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 8v4m0 4h.01',
  'loader-2': 'M22 12a10 10 0 1 1-10-10',
  'aspect-ratio': 'M3 5h18v14H3zM7 12V9h3m4 6h3v-3',
  'focus-centered': 'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  refresh: 'M20 7a9 9 0 1 0 1 8M20 2v5h-5',
  flower: 'M12 8C6-2 0 6 8 12c-10 6-2 12 4 4 6 8 14 2 4-4 8-6 2-14-4-4ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
}
const path = computed(() => paths[props.icon.replace('tabler:', '')] || paths.flower)
</script>
<template>
  <svg
    class="svg-icon"
    viewBox="0 0 24 24"
    width="1em"
    height="1em"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="path" />
  </svg>
</template>
