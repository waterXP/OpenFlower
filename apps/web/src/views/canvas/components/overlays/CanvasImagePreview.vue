<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SvgIcon } from '@/components/common'
import { t } from '@/locales'
import { previewMediaUrl } from '@/utils/previewMediaUrl'

const props = defineProps<{
  visible: boolean
  urls: string[]
  initialIndex?: number
  filenameMeta?: { title?: string; prompt?: string }
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'download', payload: { url: string; index: number }): void
}>()

const currentIndex = ref(0)
const scale = ref(1)
const loading = ref(false)
const failed = ref(false)

const cleanUrls = computed(() => (Array.isArray(props.urls) ? props.urls : []).filter(Boolean))
const currentUrl = computed(() => cleanUrls.value[currentIndex.value] || '')
const hasMultiple = computed(() => cleanUrls.value.length > 1)
const frameSizeStyle = computed(() => {
  const height = hasMultiple.value ? 'calc(100vh - 232px)' : 'calc(100vh - 148px)'
  return { width: 'calc(100vw - 112px)', height }
})
const imageSizeStyle = computed(() => {
  const maxHeight = hasMultiple.value ? 'calc(100vh - 232px)' : 'calc(100vh - 148px)'
  return {
    maxWidth: 'calc(100vw - 112px)',
    maxHeight,
    transform: `scale(${scale.value})`,
  }
})

function clampIndex(index: number) {
  if (!cleanUrls.value.length) return 0
  return Math.max(0, Math.min(cleanUrls.value.length - 1, index))
}

function resetScale() {
  scale.value = 1
}

function prepareCurrentImage() {
  loading.value = !!currentUrl.value
  failed.value = false
}

function setInitialIndex() {
  currentIndex.value = clampIndex(Number(props.initialIndex || 0))
}

function close() {
  emit('close')
}

function go(delta: number) {
  if (!hasMultiple.value) return
  currentIndex.value = clampIndex(currentIndex.value + delta)
  resetScale()
}

function selectIndex(index: number) {
  currentIndex.value = clampIndex(index)
  resetScale()
}

function zoom(delta: number) {
  const next = scale.value + delta
  scale.value = Math.max(0.4, Math.min(4, Number(next.toFixed(2))))
}

function download() {
  if (!currentUrl.value) return
  emit('download', { url: currentUrl.value, index: currentIndex.value })
}

function onKeydown(event: KeyboardEvent) {
  if (!props.visible) return
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    go(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    go(1)
  }
}

watch(() => props.visible, (visible) => {
  if (!visible) return
  setInitialIndex()
  resetScale()
  prepareCurrentImage()
})

watch(currentUrl, () => {
  prepareCurrentImage()
}, { immediate: true })

watch(() => props.initialIndex, () => {
  if (props.visible) setInitialIndex()
})

watch(cleanUrls, () => {
  currentIndex.value = clampIndex(currentIndex.value)
})

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    v-if="props.visible"
    class="fixed inset-0 z-[10003] bg-black/75 backdrop-blur-sm flex items-center justify-center text-white"
    @click.self="close"
    @wheel.stop.prevent
    @mousedown.stop
    @mouseup.stop
    @mousemove.stop
    @dblclick.stop
    @contextmenu.stop
  >
    <div class="absolute top-4 right-4 flex items-center gap-2">
      <button
        class="h-9 min-w-9 px-3 rounded-full bg-[#1f1f1f]/95 hover:bg-[#2a2a2a] border border-white/10 text-sm flex items-center justify-center gap-2 shadow-md transition-colors"
        :title="t('canvas.nodes.download')"
        @click.stop="download"
      >
        <SvgIcon icon="solar:download-linear" class="w-4 h-4" />
        <span class="hidden sm:inline">{{ t('canvas.nodes.download') }}</span>
      </button>
      <button
        class="h-9 w-9 rounded-full bg-white/95 dark:bg-[#181818]/95 border border-[#e5e7eb] dark:border-[#333] text-gray-700 dark:text-gray-200 shadow flex items-center justify-center transition-colors hover:bg-white"
        title="Close"
        @click.stop="close"
      >
        <SvgIcon icon="mingcute:close-line" class="w-5 h-5" />
      </button>
    </div>

    <button
      v-if="hasMultiple"
      class="absolute left-4 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-[#1f1f1f]/90 hover:bg-[#2a2a2a] border border-white/10 flex items-center justify-center shadow-md transition-colors"
      title="Previous"
      @click.stop="go(-1)"
    >
      <SvgIcon icon="tabler:chevron-left" class="w-6 h-6" />
    </button>

    <div class="relative flex items-center justify-center overflow-hidden" :style="frameSizeStyle" @click.self="close">
      <div v-if="loading" class="absolute inset-0 flex items-center justify-center text-sm text-white/70">
        {{ t('common.loading') || 'Loading...' }}
      </div>
      <div v-if="failed" class="px-5 py-4 rounded-lg bg-[#1f1f1f]/95 border border-white/10 text-sm text-white/80">
        图片加载失败
      </div>
      <img
        v-if="currentUrl && !failed"
        :key="currentUrl"
        :src="previewMediaUrl(currentUrl)"
        class="object-contain rounded-xl select-none transition-transform duration-150"
        :class="loading ? 'opacity-0' : 'opacity-100'"
        :style="imageSizeStyle"
        draggable="false"
        @load="loading = false"
        @error="() => { loading = false; failed = true }"
      />
    </div>

    <button
      v-if="hasMultiple"
      class="absolute right-4 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-[#1f1f1f]/90 hover:bg-[#2a2a2a] border border-white/10 flex items-center justify-center shadow-md transition-colors"
      title="Next"
      @click.stop="go(1)"
    >
      <SvgIcon icon="tabler:chevron-right" class="w-6 h-6" />
    </button>

    <div
      v-if="hasMultiple"
      class="absolute bottom-20 left-1/2 -translate-x-1/2 max-w-[calc(100vw-48px)] overflow-x-auto rounded-2xl bg-[#1f1f1f]/90 border border-white/10 px-2 py-2 shadow-lg"
      @click.stop
    >
      <div class="flex items-center gap-2">
        <button
          v-for="(url, index) in cleanUrls"
          :key="url + index"
          class="h-14 w-14 shrink-0 rounded-lg overflow-hidden border transition-all bg-black/30"
          :class="index === currentIndex ? 'border-white opacity-100' : 'border-white/15 opacity-60 hover:opacity-100'"
          @click="selectIndex(index)"
        >
          <img :src="previewMediaUrl(url)" class="w-full h-full object-cover" draggable="false" />
        </button>
      </div>
    </div>

    <div class="absolute bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-full bg-[#1f1f1f]/95 border border-white/10 px-3 py-2 shadow-lg">
      <button
        class="h-8 w-8 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors"
        title="Zoom out"
        @click.stop="zoom(-0.25)"
      >
        <SvgIcon icon="tabler:minus" class="w-4 h-4" />
      </button>
      <button
        class="h-8 min-w-12 px-2 rounded-full hover:bg-white/10 text-xs tabular-nums transition-colors"
        title="Reset"
        @click.stop="resetScale"
      >
        {{ Math.round(scale * 100) }}%
      </button>
      <button
        class="h-8 w-8 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors"
        title="Zoom in"
        @click.stop="zoom(0.25)"
      >
        <SvgIcon icon="tabler:plus" class="w-4 h-4" />
      </button>
      <span v-if="hasMultiple" class="ml-1 border-l border-white/15 pl-3 text-xs text-white/70 tabular-nums">
        {{ currentIndex + 1 }} / {{ cleanUrls.length }}
      </span>
    </div>
  </div>
</template>
