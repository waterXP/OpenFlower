<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ label: string }>()
const variant = computed(() => {
  const name = props.label || ''
  if (name.includes('小何')) return 1
  if (name.includes('悬疑')) return 3
  return name.includes('男声') ? 2 : 0
})
</script>

<template>
  <svg class="voice-avatar" viewBox="0 0 48 48" aria-hidden="true">
    <rect width="48" height="48" :fill="['#f1c488', '#cfb9ec', '#9dcfca', '#a8b7d4'][variant]" />
    <path v-if="variant < 2" fill="#473038" d="M9 40C9 29 6 21 11 13 16 3 31 2 36 14c4 9 1 15 5 23L25 42Z" />
    <circle v-if="variant === 1" cx="17" cy="9" r="8" fill="#473038" />
    <path :fill="['#fff4dd', '#645287', '#25434b', '#2c3449'][variant]" d="M4 49Q7 36 23 35t21 14" />
    <path fill="#ebac88" d="M20 29h8v8q-4 5-8 0Z" />
    <path fill="#ffdab5" d="M13 18Q13 9 24 9t11 11v4Q34 34 24 34T13 24Z" />
    <path v-if="variant === 0" fill="#473038" d="M11 25Q8 8 23 7q15 0 14 17-7-3-10-10-5 7-16 11" />
    <path v-else-if="variant === 1" fill="#473038" d="M11 23Q9 7 24 7t13 16l-4-5-7 1-1-4-1 4-9 1Z" />
    <path v-else fill="#272636" d="M13 25Q8 15 13 11q-2 0-2-4c7 2 14-5 21 1 6 2 6 11 3 17l-3-9Q24 20 16 16Z" />
    <g stroke="#49302e" stroke-width="1.8" stroke-linecap="round" fill="none">
      <path d="M19 23v1m10-1v1" />
      <path d="M22 29q2 1.8 4 0" stroke-width="1.2" />
      <g v-if="variant === 2" stroke-width="1.1">
        <circle cx="19" cy="24" r="4" /><circle cx="29" cy="24" r="4" /><path d="M23 24h2" />
      </g>
    </g>
    <path v-if="variant === 3" fill="#47343a" d="m13 24 6 6q5-4 10 0l6-6q-2 11-11 11T13 24" />
    <path v-if="variant === 0" d="M9 24v-3a15 15 0 1 1 30 0v4M7 23v5m34-5v5" fill="none" stroke="#fff2d6" stroke-width="3.5" stroke-linecap="round" />
  </svg>
</template>

<style scoped>
.voice-avatar { width: 32px; height: 32px; border-radius: 50%; flex-shrink: 0; }
</style>
