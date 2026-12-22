<script setup lang="ts">
import { ref } from 'vue'
import { SvgIcon } from '@/components/common'
import { t } from '@/locales'
import { previewMediaUrl } from '@/utils/previewMediaUrl'

const props = defineProps<{
  visible: boolean
  url: string
  controls: boolean
  sourceId?: string | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'toggle-controls', value: boolean): void
  (e: 'snapshot', payload: { sourceId?: string | null; timeMs: number }): void
}>()

const videoRef = ref<HTMLVideoElement | null>(null)

function handleSnapshot() {
  const time = Math.max(0, Math.floor((videoRef.value?.currentTime || 0) * 1000))
  emit('snapshot', { sourceId: props.sourceId || null, timeMs: time })
}
</script>

<template>
  <div v-if="props.visible" class="fixed inset-0 z-[10003] bg-black/70 backdrop-blur-sm flex items-center justify-center" @click.self="emit('close')">
    <div class="relative inline-block">
      <video
        :src="previewMediaUrl(props.url)"
        :controls="props.controls"
        autoplay
        playsinline
        class="object-contain rounded-xl"
        :style="{ maxWidth: 'calc(100vw - 80px)', maxHeight: 'calc(100vh - 160px)' }"
        ref="videoRef"
        @mouseenter="emit('toggle-controls', true)"
        @mouseleave="emit('toggle-controls', false)"
        @contextmenu.stop
      />
      <div class="mt-3 flex items-center justify-center">
        <button
          class="px-4 h-9 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] text-white text-sm flex items-center gap-2 shadow-md"
          @click="handleSnapshot"
        >
          <SvgIcon icon="tabler:camera" class="w-4 h-4" />
          <span>{{ t('canvas.nodes.snapshot') }}</span>
        </button>
      </div>
      <button
        class="absolute -top-8 -right-8 w-9 h-9 flex items-center justify-center rounded-full bg-white/95 dark:bg-[#181818]/95 border border-[#e5e7eb] dark:border-[#333] text-gray-700 dark:text-gray-200 shadow"
        @click="emit('close')"
      >
        <SvgIcon icon="mingcute:close-line" class="w-5 h-5" />
      </button>
    </div>
  </div>
</template>
