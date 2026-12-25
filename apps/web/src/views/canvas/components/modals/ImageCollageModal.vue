<script setup lang="ts">
import { ref, computed, watch, shallowReactive } from 'vue'
import { NModal, NButton, NSelect } from 'naive-ui'
import { t } from '@/locales'
import { uploadFileDirect } from '@/api/directUpload'
import { SvgIcon } from '@/components/common'
import { previewMediaUrl } from '@/utils/previewMediaUrl'

interface CollageItem {
  id: string
  url: string
  x: number // percentage 0-100
  y: number // percentage 0-100
  width: number // percentage 0-100
  height: number // percentage 0-100
  rotation: number // degrees
  zIndex: number
  aspect: number // original aspect ratio
}

interface CollageState {
  items: CollageItem[]
  ratio: string
}

// Props
const props = defineProps<{
  show: boolean
  images: string[] // upstream image URLs
  initialState?: CollageState | null
}>()

const emit = defineEmits<{
  (e: 'update:show', v: boolean): void
  (e: 'confirm', payload: { url: string; state: CollageState }): void
}>()


// Ratio options
const ratioOptions = [
  { label: '1:1', value: '1:1' },
  { label: '4:3', value: '4:3' },
  { label: '3:4', value: '3:4' },
  { label: '16:9', value: '16:9' },
  { label: '9:16', value: '9:16' },
]
const ratioMode = ref('1:1')

// Items state
const items = ref<CollageItem[]>([])
// 预览和导出共用已加载的图片。未加载完成时没有记录，失败时记为 null。
const previews = shallowReactive(new Map<string, HTMLImageElement | null>())
const ready = computed(() => items.value.length > 0 && items.value.every(item => previews.get(item.id)))
const activeItemId = ref<string | null>(null)
const loading = ref(false)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const boardRef = ref<HTMLElement | null>(null)
const snapLines = ref<{ x?: number; y?: number }[]>([])

// Resize/Rotate state
const isDragging = ref(false)
const transformType = ref<'move' | 'transform' | null>(null)
let startX = 0
let startY = 0
let startItemX = 0
let startItemY = 0
let startItemW = 0
let startItemRotation = 0
let startAngle = 0
let startDistance = 0
let startCenterX = 0 // %
let startCenterY = 0 // %

function parseRatio(r: string): [number, number] {
  const parts = r.split(':')
  return parts.length === 2 ? [Number(parts[0]) || 1, Number(parts[1]) || 1] : [1, 1]
}

const boardSize = computed(() => {
  const [rw, rh] = parseRatio(ratioMode.value)
  const maxW = 760 // Increased to match 800px modal minus padding
  const maxH = 500 // Reduced slightly to minimize vertical gap
  let w = maxW
  let h = w * (rh / rw)
  if (h > maxH) {
    h = maxH
    w = h * (rw / rh)
  }
  return { w, h }
})

const boardStyle = computed(() => {
  const { w, h } = boardSize.value
  return {
    width: `${w}px`,
    maxWidth: '100%',
    aspectRatio: `${w} / ${h}`,
    backgroundColor: '#ffffff',
    position: 'relative' as const,
    overflow: 'hidden' as const,
    boxShadow: '0 0 10px rgba(0,0,0,0.1)',
  }
})

function initItems() {
  previews.clear()
  activeItemId.value = null
  ratioMode.value = '1:1'
  const count = props.images.length
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)))
  const cellW = 100 / cols
  const cellH = 100 / Math.max(1, Math.ceil(count / cols))
  items.value = props.images.map((url, i) => ({
    id: `item-${Date.now()}-${i}`,
    url,
    x: (i % cols + 0.1) * cellW,
    y: (Math.floor(i / cols) + 0.1) * cellH,
    width: cellW * 0.8,
    height: cellH * 0.8,
    rotation: 0,
    zIndex: i + 1,
    aspect: 1,
  }))
}

function onImageLoad(item: CollageItem, event: Event) {
  const image = event.currentTarget as HTMLImageElement
  item.aspect = image.naturalWidth / image.naturalHeight
  const width = Math.min(item.width, item.height * item.aspect)
  const height = width / item.aspect
  item.x += (item.width - width) / 2
  item.y += (item.height - height) / 2
  item.width = width
  item.height = height
  previews.set(item.id, image)
}

// Auto-sync: Remove collage items when their URLs are deleted from external images
watch(() => props.images, (currentImages) => {
  if (!props.show) return
  const imageSet = new Set(currentImages)
  items.value = items.value.filter(it => imageSet.has(it.url))
  // Clear selection if active item was removed
  if (activeItemId.value && !items.value.find(it => it.id === activeItemId.value)) {
    activeItemId.value = null
  }
}, { deep: true })


function handleMouseDown(e: MouseEvent, item: CollageItem, type: 'move' | 'transform') {
  if (!previews.get(item.id)) return
  activeItemId.value = item.id
  isDragging.value = true
  transformType.value = type
  startX = e.clientX
  startY = e.clientY
  startItemX = item.x
  startItemY = item.y
  startItemW = item.width
  startItemRotation = item.rotation

  if (type === 'transform') {
    const board = boardRef.value
    if (board) {
      const rect = board.getBoundingClientRect()
      startCenterX = item.x + item.width / 2
      startCenterY = item.y + item.height / 2
      const centerX = rect.left + (startCenterX) * rect.width / 100
      const centerY = rect.top + (startCenterY) * rect.height / 100
      startAngle = Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180 / Math.PI
      startDistance = Math.sqrt(Math.pow(e.clientX - centerX, 2) + Math.pow(e.clientY - centerY, 2))
    }
  }

  window.addEventListener('mousemove', handleMouseMove)
  window.addEventListener('mouseup', handleMouseUp)
}

function handleMouseMove(e: MouseEvent) {
  if (!isDragging.value || !activeItemId.value) return
  const item = items.value.find(it => it.id === activeItemId.value)
  if (!item) return

  const board = boardRef.value
  if (!board) return
  const rect = board.getBoundingClientRect()

  if (transformType.value === 'move') {
    const dx = ((e.clientX - startX) / rect.width) * 100
    const dy = ((e.clientY - startY) / rect.height) * 100
    let nx = startItemX + dx
    let ny = startItemY + dy

    // Snapping logic
    const snapThreshold = 2 // %
    const nextSnapLines: { x?: number; y?: number }[] = []

    const snapPoints = [0, 50 - item.width / 2, 100 - item.width]
    for (const p of snapPoints) {
      if (Math.abs(nx - p) < snapThreshold) {
        nx = p
        nextSnapLines.push({ x: p + item.width / 2 })
        break
      }
    }
    const snapPointsY = [0, 50 - item.height / 2, 100 - item.height]
    for (const p of snapPointsY) {
      if (Math.abs(ny - p) < snapThreshold) {
        ny = p
        nextSnapLines.push({ y: p + item.height / 2 })
        break
      }
    }

    snapLines.value = nextSnapLines
    item.x = nx
    item.y = ny
  } else if (transformType.value === 'transform') {
    // 1. Calculate current state relative to fixed anchor
    const centerX = rect.left + (startCenterX) * rect.width / 100
    const centerY = rect.top + (startCenterY) * rect.height / 100
    const currentDistance = Math.sqrt(Math.pow(e.clientX - centerX, 2) + Math.pow(e.clientY - centerY, 2))

    // 2. Scale logic: Based on distance ratio
    if (startDistance > 5) { // Small threshold to avoid division by zero/jitter
      const scaleFactor = currentDistance / startDistance
      const newWidth = Math.max(5, startItemW * scaleFactor)
      // CRITICAL: Preserve visual aspect ratio by accounting for board dimensions
      // Formula: height% = (width% * boardWidth) / (aspect * boardHeight)
      const newHeight = (newWidth * rect.width) / (item.aspect * rect.height)

      // Keep centered: adjust x/y
      item.x = startCenterX - newWidth / 2
      item.y = startCenterY - newHeight / 2
      item.width = newWidth
      item.height = newHeight
    }


    // 3. Rotate logic: Angular movement
    const currentAngle = Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180 / Math.PI
    item.rotation = startItemRotation + (currentAngle - startAngle)
  }
}

function handleMouseUp() {
  isDragging.value = false
  transformType.value = null
  snapLines.value = []
  window.removeEventListener('mousemove', handleMouseMove)
  window.removeEventListener('mouseup', handleMouseUp)
}

function moveLayer(direction: 'up' | 'down') {
  if (!activeItemId.value) return

  // Sort items by zIndex to find logical stack order
  const sorted = [...items.value].sort((a, b) => a.zIndex - b.zIndex)
  const idx = sorted.findIndex(it => it.id === activeItemId.value)
  if (idx === -1) return

  const currentItem = items.value.find(it => it.id === activeItemId.value)!

  if (direction === 'up' && idx < sorted.length - 1) {
    const targetItem = sorted[idx + 1]
    // Swap z-index with the item directly above
    const tempZ = targetItem.zIndex
    targetItem.zIndex = currentItem.zIndex
    currentItem.zIndex = tempZ
  } else if (direction === 'down' && idx > 0) {
    const targetItem = sorted[idx - 1]
    // Swap z-index with the item directly below
    const tempZ = targetItem.zIndex
    targetItem.zIndex = currentItem.zIndex
    currentItem.zIndex = tempZ
  }
}


async function renderToCanvas(): Promise<Blob> {
  const canvas = canvasRef.value
  if (!canvas) throw new Error('Canvas not found')
  const [rw, rh] = parseRatio(ratioMode.value)

  // 需求3：计算导出尺寸，确保宽高均不超过 3000px
  const MAX_DIMENSION = 3000
  const baseSize = 1024
  let width = baseSize * rw
  let height = baseSize * rh

  // 检查宽度限制
  if (width > MAX_DIMENSION) {
    const scale = MAX_DIMENSION / width
    width = MAX_DIMENSION
    height = Math.round(height * scale)
  }
  // 检查高度限制
  if (height > MAX_DIMENSION) {
    const scale = MAX_DIMENSION / height
    height = Math.round(height * scale)
    width = Math.round(width * scale)
  }

  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas context not found')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  const sortedItems = [...items.value].sort((a, b) => a.zIndex - b.zIndex)
  for (const item of sortedItems) {
    const img = previews.get(item.id)
    if (!img) throw new Error(t('canvas.collage.loadFailed'))

    ctx.save()
    const dx = (item.x / 100) * canvas.width
    const dy = (item.y / 100) * canvas.height
    const dw = (item.width / 100) * canvas.width
    const dh = (item.height / 100) * canvas.height

    ctx.translate(dx + dw / 2, dy + dh / 2)
    ctx.rotate(item.rotation * Math.PI / 180)
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
    ctx.restore()
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Canvas toBlob failed'))
    }, 'image/png')
  })
}

async function confirm() {
  if (!ready.value || loading.value) return
  loading.value = true
  try {
    const blob = await renderToCanvas()
    const file = new File([blob], 'collage.png', { type: 'image/png' })

    const response = await uploadFileDirect(file, { dir: 'canvas/collage_feature' })
    const finalUrl = response.data
    emit('confirm', { url: finalUrl, state: { items: items.value, ratio: ratioMode.value } })
  } catch (e: any) {
    console.error(e)
    window.$message?.error(String(e?.message || '操作失败'))
  } finally {
    loading.value = false
  }
}

watch(ratioMode, (newVal, oldVal) => {
  if (!ready.value || isDragging.value) return
  const [nw, nh] = parseRatio(newVal)
  const [ow, oh] = parseRatio(oldVal)

  // Maintain absolute visual size and position relative to top-left
  // Board dimensions are based on a bounding box (maxW x maxH)
  // We need to calculate the actual pixel sizes of the old and new boards
  const maxW = 760
  const maxH = 500

  let owPx = maxW, ohPx = maxW * (oh / ow)
  if (ohPx > maxH) { ohPx = maxH; owPx = ohPx * (ow / oh) }

  let nwPx = maxW, nhPx = maxW * (nh / nw)
  if (nhPx > maxH) { nhPx = maxH; nwPx = nhPx * (nw / nh) }

  items.value.forEach(item => {
    // Current pixel dimensions on old board
    const pxX = (item.x / 100) * owPx
    const pxY = (item.y / 100) * ohPx
    const pxW = (item.width / 100) * owPx

    // New percentages on new board
    item.x = (pxX / nwPx) * 100
    item.y = (pxY / nhPx) * 100
    item.width = (pxW / nwPx) * 100
    // CRITICAL: Preserve visual aspect ratio by accounting for board dimensions
    // Formula: (width% * boardWidth) / (height% * boardHeight) = aspect
    // Solving for height%: height% = (width% * boardWidth) / (aspect * boardHeight)
    item.height = (item.width * nwPx) / (item.aspect * nhPx)
  })
})



watch(() => props.show, (show) => {
  if (show) initItems()
}, { immediate: true })

// Exposed method for parent to directly remove an image by URL
function removeImageByUrl(url: string) {
  const idx = items.value.findIndex(it => it.url === url)
  if (idx !== -1) {
    items.value.splice(idx, 1)
    // Clear selection if the removed item was active
    if (activeItemId.value && !items.value.find(it => it.id === activeItemId.value)) {
      activeItemId.value = null
    }
  }
}

function close() {
  emit('update:show', false)
}

// Expose method for parent component to call
defineExpose({ removeImageByUrl })
</script>

<template>
  <NModal :show="props.show" preset="card" :mask-closable="true" :show-close="false" class="collage-modal" :style="{ width: '800px' }" @update:show="(v) => emit('update:show', v)" @after-leave="previews.clear()">
    <div class="p-2 flex flex-col gap-2">
      <div class="flex items-center justify-between px-2">
        <div class="flex items-center gap-2">
          <span class="text-sm font-medium">{{ t('canvas.collage.ratio') }}</span>
          <NSelect v-model:value="ratioMode" :options="ratioOptions" :disabled="!ready" style="width: 100px" size="small" />
        </div>
        <div class="flex items-center gap-2" v-if="activeItemId">
          <NButton size="tiny" secondary @click="moveLayer('up')">
            <template #icon><SvgIcon icon="tabler:chevron-up" /></template>
            {{ t('canvas.nodes.layerUp') }}
          </NButton>
          <NButton size="tiny" secondary @click="moveLayer('down')">
            <template #icon><SvgIcon icon="tabler:chevron-down" /></template>
             {{ t('canvas.nodes.layerDown') }}
          </NButton>
        </div>
      </div>

      <div class="board-container flex items-center justify-center bg-gray-50 dark:bg-gray-900/50 rounded-lg min-h-[500px]">
        <div ref="boardRef" :style="boardStyle" @mousedown.self="activeItemId = null" class="board-inner">
          <div v-if="!items.length" class="flex h-full items-center justify-center px-4 text-center text-gray-500">
            {{ t('canvas.collage.addHint') }}
          </div>
          <div
            v-for="item in items"
            :key="item.id"
            class="collage-item"
            :class="{ active: activeItemId === item.id }"
            :style="{
              left: `${item.x}%`,
              top: `${item.y}%`,
              width: `${item.width}%`,
              height: `${item.height}%`,
              transform: `rotate(${item.rotation}deg)`,
              zIndex: item.zIndex,
              position: 'absolute'
            }"
            @mousedown.stop="handleMouseDown($event, item, 'move')"
          >
            <img
              v-if="previews.get(item.id) !== null"
              crossorigin="anonymous"
              :src="previewMediaUrl(item.url)"
              alt=""
              draggable="false"
              @load="onImageLoad(item, $event)"
              @error="previews.set(item.id, null)"
            />
            <div v-else role="alert" class="flex h-full items-center justify-center bg-gray-100 px-2 text-center text-gray-600">
              {{ t('canvas.collage.loadFailed') }}
            </div>
            <div v-if="activeItemId === item.id" class="transform-handles">
              <!-- Bottom Right: Transform (Rotate + Scale) -->
              <div class="handle unified-handle" @mousedown.stop="handleMouseDown($event, item, 'transform')">
                <SvgIcon icon="tabler:rotate" class="w-5 h-5 text-white" />
              </div>
            </div>
          </div>
          <!-- Snap Lines -->
          <div v-for="(line, idx) in snapLines" :key="idx" class="snap-line"
            :style="{
              position: 'absolute',
              backgroundColor: '#18a058',
              zIndex: 9999,
              pointerEvents: 'none',
              left: line.x != null ? `${line.x}%` : '0',
              top: line.y != null ? `${line.y}%` : '0',
              width: line.x != null ? '1px' : '100%',
              height: line.y != null ? '1px' : '100%',
              borderStyle: 'dotted',
              borderWidth: line.x != null ? '0 0 0 1px' : '1px 0 0 0',
              borderColor: '#18a058'
            }"
          ></div>
        </div>
      </div>

      <canvas ref="canvasRef" style="display: none" />

      <div class="flex items-center justify-end gap-2 px-2">
        <span v-if="items.length" class="mr-auto text-xs opacity-75">{{ t('canvas.collage.addHint') }}</span>
        <NButton @click="close" size="small">{{ t('canvas.nodes.cancel') }}</NButton>
        <NButton type="primary" :disabled="!ready" :loading="loading" @click="confirm" size="small">{{ t('canvas.nodes.confirm') }}</NButton>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
.collage-modal :deep(.n-card-header) {
  display: none;
}

.collage-modal :deep(.n-card__content) {
  padding: 8px !important;
}

.p-2 {
  padding: 4px !important;
}

.collage-item {
  cursor: move;
  box-sizing: border-box;
  outline: 1px solid rgba(0, 0, 0, 0.18);
  transition: outline 0.1s;
}

.collage-item > img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 0;
  pointer-events: none;
  user-select: none;
}

.collage-item.active {
  outline: 2px solid #ff3b66; /* Bold brand red/pink border for selection */
  box-shadow: 0 0 15px rgba(255, 59, 102, 0.4);
}

.transform-handles {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.handle {
  position: absolute;
  pointer-events: auto;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  background: white;
  border-radius: 50%;
  box-shadow: 0 2px 4px rgba(0,0,0,0.2);
  z-index: 100;
}

.unified-handle {
  /* Position strictly outside the image area */
  bottom: -22px;
  right: -22px;
  width: 36px;
  height: 36px;
  background: #ff3b66;
  border: 2px solid white;
  box-shadow: 0 4px 12px rgba(255, 59, 102, 0.3);
  transition: all 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);
  cursor: pointer;
}

.unified-handle:hover {
  transform: scale(1.15);
  background: #ff5c81;
  box-shadow: 0 6px 16px rgba(255, 59, 102, 0.4);
}

.board-container::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.board-container::-webkit-scrollbar-thumb {
  background: #ccc;
  border-radius: 3px;
}
</style>
