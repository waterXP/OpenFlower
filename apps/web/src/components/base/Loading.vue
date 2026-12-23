<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useAuthStore } from '@/store'
import { useIsDark } from '@/hooks/useIsDark'

declare global {
  interface Window {
    startOpenFlowerLoading?: (element: HTMLElement) => () => void
  }
}

const isDark = useIsDark()
const authStore = useAuthStore()

const props = withDefaults(defineProps<{
  gap?: number
  progress?: number
  tips?: string
  bgColor?: string
  words?: string[]
}>(), {
  gap: 10,
  progress: 0,
  tips: '',
})

const showFeatures = computed(() => !props.tips && !props.progress && !props.words?.length)
const featureElement = ref<HTMLElement | null>(null)
let stopFeatureRotation: (() => void) | undefined

function startFeatureRotation() {
  stopFeatureRotation?.()
  stopFeatureRotation = featureElement.value
    ? window.startOpenFlowerLoading?.(featureElement.value)
    : undefined
}

onMounted(startFeatureRotation)
watch(showFeatures, startFeatureRotation, { flush: 'post' })
onBeforeUnmount(() => stopFeatureRotation?.())
</script>

<template>
  <div
    class="openflower-loading-overlay"
    :class="{ 'openflower-loading-overlay--features': showFeatures }"
    :style="{
      backgroundColor: bgColor || (isDark ? '#050505' : '#f7f7fa'),
      color: isDark ? '#fafafa' : '#18181b',
    }"
    role="status"
    aria-live="polite"
    aria-busy="true"
  >
    <img
      class="openflower-logo-spinner"
      src="/logo-dark.svg"
      width="96"
      height="96"
      :alt="`${authStore.siteName} 正在加载`"
    >
    <template v-if="showFeatures">
      <h2 class="openflower-loading-title">{{ authStore.siteName }}</h2>
      <p ref="featureElement" class="openflower-loading-feature" aria-hidden="true">
        让灵感，自由生长。AI 对话、图像、视频与更多创作工具，在这里相遇。
      </p>
    </template>
    <p v-else class="loading-caption">
      {{ tips || (progress ? `绘制进度：${progress}%` : words?.join('')) }}
    </p>
  </div>
</template>

<style scoped>
.openflower-loading-overlay {
  position: absolute;
  inset: 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  user-select: none;
}

.openflower-loading-overlay--features {
  gap: 16px;
  padding: 24px;
}

.loading-caption {
  margin: 0;
  color: inherit;
  font-size: 14px;
}
</style>
