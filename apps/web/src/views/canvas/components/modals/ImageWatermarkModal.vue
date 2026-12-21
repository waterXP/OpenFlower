<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { NModal, NSpin } from 'naive-ui'
import { t } from '@/locales'

const props = defineProps<{
  show: boolean
  src: string
  nodeId: string
}>()

const emit = defineEmits<{
  (e: 'update:show', v: boolean): void
  (e: 'confirm', payload: { areas: Array<{ x: number; y: number; w: number; h: number }>; nodeId: string; imageWidth: number; imageHeight: number }): void
}>()

const loading = ref(false)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const imageLoaded = ref(false)
const imageLoading = ref(false)
const imageError = ref(false)
const imageSize = ref<{ width: number; height: number }>({ width: 0, height: 0 })
const displaySize = ref<{ width: number; height: number }>({ width: 0, height: 0 })
const cachedImage = ref<HTMLImageElement | null>(null)  // 缓存图片对象，避免重复加载导致闪烁

// Selection state
const isDrawing = ref(false)
const startPoint = ref<{ x: number; y: number } | null>(null)
const currentRect = ref<{ x: number; y: number; w: number; h: number } | null>(null)
const selectedAreas = ref<Array<{ x: number; y: number; w: number; h: number }>>([])
let rafId: number | null = null  // requestAnimationFrame ID for performance

const canConfirm = computed(() => selectedAreas.value.length > 0 && imageLoaded.value)

watch(() => props.show, (v) => {
  if (v) {
    loading.value = false
    imageLoaded.value = false
    selectedAreas.value = []
    currentRect.value = null
    loadImage()
  }
})

function loadImage() {
  if (!props.src) return
  imageLoading.value = true
  imageError.value = false
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    cachedImage.value = img  // 缓存图片对象
    imageSize.value = { width: img.naturalWidth, height: img.naturalHeight }
    imageLoaded.value = true
    imageLoading.value = false
    nextTick(() => {
      calculateDisplaySize()
      drawCanvas()
    })
  }
  img.onerror = () => {
    imageLoaded.value = false
    imageLoading.value = false
    imageError.value = true
    cachedImage.value = null
  }
  img.src = props.src
}

function calculateDisplaySize() {
  const maxW = Math.min(window.innerWidth * 0.9, 1200)
  const maxH = Math.min(window.innerHeight * 0.85, 900)
  const { width, height } = imageSize.value
  if (!width || !height) return

  const scale = Math.min(maxW / width, maxH / height, 1)
  displaySize.value = {
    width: Math.round(width * scale),
    height: Math.round(height * scale)
  }
}

function drawCanvas() {
  const canvas = canvasRef.value
  const img = cachedImage.value
  if (!canvas || !imageLoaded.value || !img) return

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // 只在尺寸变化时重设画布大小，避免频繁清空导致闪烁
  if (canvas.width !== displaySize.value.width || canvas.height !== displaySize.value.height) {
    canvas.width = displaySize.value.width
    canvas.height = displaySize.value.height
  }

  // 同步绘制缓存的图片，无需等待异步加载
  ctx.drawImage(img, 0, 0, displaySize.value.width, displaySize.value.height)
  drawSelections(ctx)
}

function drawSelections(ctx: CanvasRenderingContext2D) {
  // Draw existing selections
  ctx.strokeStyle = '#edcf83'
  ctx.lineWidth = 2
  ctx.setLineDash([5, 3])

  for (const area of selectedAreas.value) {
    const displayArea = toDisplayCoords(area)
    ctx.strokeRect(displayArea.x, displayArea.y, displayArea.w, displayArea.h)
    ctx.fillStyle = 'rgba(237,207,131, 0.2)'
    ctx.fillRect(displayArea.x, displayArea.y, displayArea.w, displayArea.h)
  }

  // Draw current selection (currentRect 已经是 canvas 坐标，不需要转换)
  if (currentRect.value) {
    ctx.strokeStyle = '#edcf83'
    ctx.strokeRect(currentRect.value.x, currentRect.value.y, currentRect.value.w, currentRect.value.h)
    ctx.fillStyle = 'rgba(237,207,131, 0.3)'
    ctx.fillRect(currentRect.value.x, currentRect.value.y, currentRect.value.w, currentRect.value.h)
  }

  ctx.setLineDash([])
}

function toDisplayCoords(rect: { x: number; y: number; w: number; h: number }) {
  const scaleX = displaySize.value.width / imageSize.value.width
  const scaleY = displaySize.value.height / imageSize.value.height
  return {
    x: rect.x * scaleX,
    y: rect.y * scaleY,
    w: rect.w * scaleX,
    h: rect.h * scaleY
  }
}

function toImageCoords(rect: { x: number; y: number; w: number; h: number }) {
  const scaleX = imageSize.value.width / displaySize.value.width
  const scaleY = imageSize.value.height / displaySize.value.height
  return {
    x: Math.round(rect.x * scaleX),
    y: Math.round(rect.y * scaleY),
    w: Math.round(rect.w * scaleX),
    h: Math.round(rect.h * scaleY)
  }
}

function getEventPos(e: MouseEvent | TouchEvent) {
  const canvas = canvasRef.value
  if (!canvas) return { x: 0, y: 0 }

  const rect = canvas.getBoundingClientRect()
  const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
  const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY

  // 考虑 canvas 实际尺寸与 CSS 显示尺寸的缩放比例
  const scaleX = canvas.width / rect.width
  const scaleY = canvas.height / rect.height

  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY
  }
}

function onPointerDown(e: MouseEvent | TouchEvent) {
  if (loading.value) return
  isDrawing.value = true
  startPoint.value = getEventPos(e)
  currentRect.value = null
}

function onPointerMove(e: MouseEvent | TouchEvent) {
  if (!isDrawing.value || !startPoint.value) return

  // 使用 requestAnimationFrame 节流，避免每次 mousemove 都重绘导致卡顿
  if (rafId) return

  const pos = getEventPos(e)
  rafId = requestAnimationFrame(() => {
    if (!startPoint.value) { rafId = null; return }
    const x = Math.min(startPoint.value.x, pos.x)
    const y = Math.min(startPoint.value.y, pos.y)
    const w = Math.abs(pos.x - startPoint.value.x)
    const h = Math.abs(pos.y - startPoint.value.y)

    currentRect.value = { x, y, w, h }
    drawCanvas()
    rafId = null
  })
}

function onPointerUp() {
  if (!isDrawing.value || !currentRect.value) {
    isDrawing.value = false
    startPoint.value = null
    return
  }

  // Only add if area is meaningful
  if (currentRect.value.w > 10 && currentRect.value.h > 10) {
    const imageCoords = toImageCoords(currentRect.value)
    selectedAreas.value.push(imageCoords)
  }

  isDrawing.value = false
  startPoint.value = null
  currentRect.value = null
  drawCanvas()
}

function clearSelections() {
  selectedAreas.value = []
  currentRect.value = null
  drawCanvas()
}

function close() {
  emit('update:show', false)
}

function confirm() {
  if (!canConfirm.value || loading.value) return
  loading.value = true
  emit('confirm', {
    areas: selectedAreas.value,
    nodeId: props.nodeId,
    imageWidth: imageSize.value.width,
    imageHeight: imageSize.value.height
  })
}

const modalStyle = computed(() => ({
  width: displaySize.value.width ? `${displaySize.value.width + 40}px` : '500px',
  height: displaySize.value.height ? `${displaySize.value.height + 40}px` : '300px'
}))
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :mask-closable="true"
    :show-close="false"
    class="watermark-modal"
    :style="modalStyle"
    :content-style="{ padding: '0', overflow: 'visible' }"
    :header-style="{ display: 'none' }"
    @update:show="(v: boolean) => emit('update:show', v)"
  >
    <div class="relative h-full">
      <div class="relative h-full overflow-hidden rounded-xl bg-black flex items-center justify-center p-4 watermark-container">
        <!-- 加载中状态 -->
        <div v-if="imageLoading" class="flex flex-col items-center gap-3">
          <NSpin size="medium" />
          <span class="text-gray-400 text-sm">图片加载中...</span>
        </div>
        <!-- 加载失败状态 -->
        <div v-else-if="imageError" class="flex flex-col items-center gap-3">
          <SvgIcon icon="tabler:photo-off" class="w-12 h-12 text-gray-500" />
          <span class="text-gray-400 text-sm">图片加载失败</span>
          <button class="px-4 py-1.5 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] text-white text-sm transition-colors" @click="loadImage">重试</button>
        </div>
        <!-- 无图片状态 -->
        <div v-else-if="!imageLoaded" class="text-gray-400 text-sm">{{ t('canvas.cropper.noImage') }}</div>
        <div v-else class="relative">
          <canvas
            ref="canvasRef"
            class="cursor-crosshair"
            :style="{ width: displaySize.width + 'px', height: displaySize.height + 'px' }"
            @mousedown="onPointerDown"
            @mousemove="onPointerMove"
            @mouseup="onPointerUp"
            @mouseleave="onPointerUp"
            @touchstart="onPointerDown"
            @touchmove="onPointerMove"
            @touchend="onPointerUp"
          />
          <!-- 提示文字固定左上角，始终显示 -->
          <div class="absolute top-2 left-2 text-xs text-white bg-black/50 px-2 py-1 rounded pointer-events-none">
            <template v-if="selectedAreas.length > 0">
              已选择 {{ selectedAreas.length }} 个区域
            </template>
            <template v-else>
              请框选需要去除的水印区域
            </template>
          </div>
        </div>
        <div v-if="loading" class="absolute inset-0 bg-black/60 flex items-center justify-center">
          <NSpin size="large" />
        </div>
      </div>

      <!-- Bottom toolbar -->
      <div class="absolute left-1/2 top-full mt-3 -translate-x-1/2 flex items-center gap-2">
        <button
          class="w-[100px] h-9 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] transition-colors flex items-center justify-center gap-1 shadow-md text-sm text-white"
          @click="close"
        >
          <SvgIcon icon="tabler:x" class="text-white text-base" />
          <span>{{ t('canvas.nodes.cancel') }}</span>
        </button>

        <button
          v-if="selectedAreas.length > 0"
          class="w-[100px] h-9 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] transition-colors flex items-center justify-center gap-1 shadow-md text-sm text-white"
          @click="clearSelections"
        >
          <SvgIcon icon="tabler:trash" class="text-white text-base" />
          <span>清除选区</span>
        </button>

        <button
          class="w-[120px] h-9 rounded-full bg-[#edcf83] hover:bg-[#edcf83]/80 flex items-center justify-center gap-1 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-lg text-sm text-black"
          :disabled="!canConfirm || loading"
          @click="confirm"
        >
          <SvgIcon icon="tabler:check" class="text-black text-base" />
          <span>确认去水印</span>
        </button>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
:deep(.watermark-modal .n-card) {
  border: none;
  box-shadow: none;
  background: transparent;
}
:deep(.watermark-modal .n-card-header) {
  display: none;
}
:deep(.watermark-modal .n-card__content) {
  overflow: visible;
}

/* 发光边框 + 半透明遮罩效果 */
.watermark-container {
  border: 1px solid rgba(255, 255, 255, 0.15);
  box-shadow:
    0 0 40px rgba(237,207,131, 0.25),
    0 0 80px rgba(0, 0, 0, 0.6),
    inset 0 0 0 1px rgba(255, 255, 255, 0.05);
}
</style>
