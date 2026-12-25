<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ReferenceUpload } from '../../composables/utils/canvasImageReferences'

const props = defineProps<{
  target: ReferenceUpload['slot']
  limit: number
  count?: number
  disabled?: boolean
  busy?: boolean
}>()
const emit = defineEmits<{ (e: 'upload', selection: ReferenceUpload): void }>()
const accept = computed(() => {
  if (props.target === 'video') return 'video/mp4,video/quicktime,.mp4,.mov'
  if (props.target === 'audio') return 'audio/mpeg,audio/wav,audio/x-wav,.mp3,.wav'
  return 'image/*'
})
const input = ref<HTMLInputElement>()
const label = computed(() => ({ ref: '上传参考图', head: '上传首帧', tail: '上传尾帧', video: '上传参考视频', audio: '上传参考音频' })[props.target])

function selectFiles(event: Event) {
  const el = event.target as HTMLInputElement
  const files = Array.from(el.files || [])
  el.value = ''
  if (!files.length || props.disabled || props.busy) return
  emit('upload', { files, slot: props.target, limit: props.limit })
}
</script>

<template>
  <div class="shrink-0 nodrag nopan">
    <button
      type="button"
      class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center text-gray-400 transition-colors enabled:hover:bg-white/10 enabled:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
      :aria-label="label" :title="busy ? '上传中…' : label" :aria-busy="!!busy"
      :disabled="disabled || busy" @click.stop="input?.click()"
    >
      <svg viewBox="0 0 24 24" class="w-5 h-5" :class="{ 'animate-spin': busy }" fill="none"
        stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path v-if="busy" d="M21 12a9 9 0 1 1-9-9" />
        <path v-else-if="count" d="M12 5v14M5 12h14" />
        <g v-else-if="target === 'video'">
          <rect x="2" y="5" width="13" height="14" rx="3" />
          <path d="m15 10 7-4v12l-7-4" />
        </g>
        <g v-else-if="target === 'audio'">
          <path d="M9 18V6l11-3v12M9 10l11-3" />
          <ellipse cx="6" cy="18" rx="3" ry="2.5" />
          <ellipse cx="17" cy="15" rx="3" ry="2.5" />
        </g>
        <g v-else>
          <rect x="3" y="3" width="18" height="18" rx="4" />
          <circle cx="9" cy="9" r="1.6" />
          <path d="m4 18 4-4 3 3 5-6 5 5" />
        </g>
      </svg>
    </button>
    <input ref="input" type="file" :accept="accept" hidden :multiple="limit - (count || 0) > 1"
      :disabled="disabled || busy" @change="selectFiles" />
  </div>
</template>
