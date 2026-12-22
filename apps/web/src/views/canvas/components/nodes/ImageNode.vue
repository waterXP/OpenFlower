<script setup lang="ts">
import { NodeResizer } from '@vue-flow/node-resizer'
import { Handle, Position } from '@vue-flow/core'
import { ref, computed, watch, inject, type Ref } from 'vue'
import { NPopover, NTooltip } from 'naive-ui'
import { t } from '@/locales'
import { useAuthStore } from '@/store'
import { uploadFileDirect } from '@/api/directUpload'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { downloadCanvasImage } from '@/views/canvas/utils/downloadMedia'

const props = defineProps<{ id: string; data: any; selected: boolean; selectedCount?: number; editable: boolean; hidden?: boolean; registerNodeEl?: (id: string, el: Element | null) => void }>()
const emit = defineEmits<{
  (e: 'start-edit-title'): void
  (e: 'commit-edit-title', ev: FocusEvent): void
  (e: 'upload-image', ev: Event): void
  (e: 'click', ev: MouseEvent): void
  (e: 'media-loaded'): void
  (e: 'preview-image', url: string | string[]): void
  (e: 'node-patch', patch: any): void
  (e: 'connect-start'): void
  (e: 'connect-start-left'): void
  (e: 'segment'): void
  (e: 'upscale', factor: 2 | 4): void
  (e: 'add-to-assets'): void
  (e: 'crop'): void
  (e: 'expand'): void
  (e: 'split'): void
  (e: 'multi-angle'): void
  (e: 'collage'): void
  (e: 'remove-watermark'): void
  (e: 'delete-node'): void
}>()
import { useFocusEdit } from '@/views/canvas/composables/useFocusEdit'
import { useInpaintEdit } from '@/views/canvas/composables/useInpaintEdit'
const showGallery = ref(false)
const hoverGallery = ref(false)
const animClose = ref(false)
const localUploading = ref(false)
const localProgress = ref(0)
const authStore = useAuthStore()

const focusEdit = useFocusEdit()
const inpaintEdit = useInpaintEdit()
const mySessions = computed(() => focusEdit.activeSessions.value.filter(s => s.nodeId === props.id))
const myChips = computed(() => focusEdit.selectedChips.value.filter(s => s.sourceNodeId === props.id))

// 计算图片在容器中的实际渲染位置（通过 getBoundingClientRect 直接获取）
// img 使用 w-full h-auto + flex items-center 居中，偏移来自 flex 对齐而非 object-contain
const imgLayoutRef = ref<{ offsetXPct: number; offsetYPct: number; renderWPct: number; renderHPct: number } | null>(null)
function updateImgLayout() {
  // 不依赖组件根 ref，直接通过 data-id 查找 DOM 节点
  const nodeEl = document.querySelector(`.vue-flow__node[data-id="${props.id}"]`) as HTMLElement | null
  const imgEl = nodeEl?.querySelector('.node-content.image img.z-10') as HTMLImageElement | null
  if (!imgEl) { imgLayoutRef.value = null; return }
  const container = imgEl.closest('.node-content.image') as HTMLElement | null
  if (!container) { imgLayoutRef.value = null; return }
  const imgRect = imgEl.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  const cw = containerRect.width, ch = containerRect.height
  if (!cw || !ch || !imgRect.width || !imgRect.height) { imgLayoutRef.value = null; return }
  const offsetX = imgRect.left - containerRect.left
  const offsetY = imgRect.top - containerRect.top
  imgLayoutRef.value = {
    offsetXPct: (offsetX / cw) * 100,
    offsetYPct: (offsetY / ch) * 100,
    renderWPct: (imgRect.width / cw) * 100,
    renderHPct: (imgRect.height / ch) * 100,
  }

}
// bbox千分位 → 容器内百分比（考虑 img 在容器中的实际位置偏移）
function bboxToContainerStyle(bbox: [number, number, number, number]) {
  const layout = imgLayoutRef.value
  if (!layout) {

    return { left: `${bbox[0] / 10}%`, top: `${bbox[1] / 10}%`, width: `${(bbox[2] - bbox[0]) / 10}%`, height: `${(bbox[3] - bbox[1]) / 10}%` }
  }
  const left = layout.offsetXPct + (bbox[0] / 1000) * layout.renderWPct
  const top = layout.offsetYPct + (bbox[1] / 1000) * layout.renderHPct
  const right = layout.offsetXPct + (bbox[2] / 1000) * layout.renderWPct
  const bottom = layout.offsetYPct + (bbox[3] / 1000) * layout.renderHPct
  const result = { left: `${left}%`, top: `${top}%`, width: `${right - left}%`, height: `${bottom - top}%` }

  return result
}
// 点坐标（归一化 [0,1]）→ 容器内百分比
function pointToContainerStyle(px: number, py: number) {
  const layout = imgLayoutRef.value
  if (!layout) return { left: `${px * 100}%`, top: `${py * 100}%` }
  return { left: `${layout.offsetXPct + px * layout.renderWPct}%`, top: `${layout.offsetYPct + py * layout.renderHPct}%` }
}


// Inject temporary watermark pending state from parent canvas
const watermarkPendingNodeIds = inject<Ref<Set<string>>>('watermarkPendingNodeIds', ref(new Set()))
const isWatermarkPending = computed(() => watermarkPendingNodeIds.value.has(props.id))

function isOssLikeUrl(url: string) {
  if (!url || typeof url !== 'string') return false
  if (url.includes('x-oss-process=')) return true
  if (url.startsWith('blob:') || url.startsWith('data:')) return false
  try {
    const u = new URL(url)
    const host = String(u.hostname || '').toLowerCase()
    const accel = String((authStore.globalConfig as any)?.aliOssAcceleratedDomain || '').toLowerCase()
    const accelHost = accel.replace(/^https?:\/\//, '').split('/')[0]
    if (accelHost && host === accelHost) return true
    if (host.includes('aliyuncs.com') || host.includes('oss-')) return true
    if (host.endsWith('aiznt.com') || host.endsWith('aiggc.com')) return true
  } catch {}
  return false
}
function withOssProcess(url: string, process: string) {
  if (!url || typeof url !== 'string') return url
  if (!isOssLikeUrl(url)) return url
  if (url.includes('x-oss-process=')) return url
  const hashIndex = url.indexOf('#')
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : ''
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url
  const sep = base.includes('?') ? '&' : '?'
  return `${base}${sep}${process}${hash}`
}
function toThumb(url: string, width: number) {
  if (!url || typeof url !== 'string') return url
  if (/(?:\.gif|\.svg)(?:[?#]|$)/i.test(url) || /^data:image\/(?:gif|svg\+xml)/i.test(url)) return url
  const w = Math.max(120, Math.min(1920, Math.round(Number(width) || 480)))
  const process = `x-oss-process=image/resize,w_${w}/quality,q_80`
  return withOssProcess(url, process)
}
async function directUploadToConfiguredStorage(file: File) {
  localUploading.value = true
  localProgress.value = 0
  try {
    const canvasIdRaw = (props.data || {}).canvasId ?? (props.data || {}).canvas_id ?? (props.data || {}).groupId ?? props.id
    const canvasId = String(canvasIdRaw || 'unknown').replace(/[^a-zA-Z0-9-_]/g, '_')
    const response = await uploadFileDirect(file, {
      dir: `canvas/${canvasId}`,
      onProgress: percent => { localProgress.value = percent },
    })
    emit('node-patch', buildImagePatch(response.data, file.name))
  } catch (err: any) {
    window.$message && window.$message.error(String(err?.message || '上传失败'))
  } finally {
    localUploading.value = false
  }
}
const images = computed<string[]>(() => Array.isArray((props.data||{}).contentImages) ? (props.data||{}).contentImages : [])
const otherImages = computed<string[]>(() => images.value.filter(u => u !== (props.data||{}).content).slice(0, 3))
const originalSrc = computed(() => previewMediaUrl(props.data?.content) || '')
const mainThumb = computed(() => toThumb(originalSrc.value, 480))
const otherThumbs = computed(() => otherImages.value.map(u => toThumb(previewMediaUrl(u) || '', 240)))
const mainSrc = ref('')
const showSelectedToolbar = computed(() => props.selectedCount == null || props.selectedCount <= 1)
const progressPercent = computed(() => {
  const p = (props.data||{}).progress
  if (typeof p === 'number') {
    if (!isFinite(p) || p <= 0) return null
    return Math.max(0, Math.min(100, Math.floor(p)))
  }
  const s = String(p||'').replace('%','')
  const n = parseInt(s)
  if (isNaN(n) || n <= 0) return null
  return Math.max(0, Math.min(100, n))
})
const progressLabel = computed(() => {
  if ((props.data||{}).uploading) return t('canvas.nodes.uploading')
  return typeof progressPercent.value === 'number' ? t('canvas.nodes.generatingPercent', { n: progressPercent.value }) : t('canvas.nodes.generating')
})
function openGrid() { showGallery.value = true }
function closeGrid() { animClose.value = true; setTimeout(() => { showGallery.value = false; animClose.value = false }, 250) }
function buildImagePatch(url: string, name?: string) {
  const d: any = props.data || {}
  const imgs: string[] = Array.isArray(d.contentImages) ? d.contentImages : []
  const payload: any = { content: url, isObjectUrl: false }
  if (name) {
    payload.title = name
    payload.primaryIndex = 0
    return payload
  }
  const newImgs = [url, ...imgs.filter((u: string) => u !== url)]
  payload.contentImages = newImgs
  payload.primaryIndex = 0
  return payload
}
function applyImageSwitch(url: string, name?: string) {
  emit('node-patch', buildImagePatch(url, name))
}
function triggerImageUpload() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = async (e: any) => {
    try {
      const file = e?.target?.files?.[0]
      if (!file) return
      await directUploadToConfiguredStorage(file)
    } finally {
      try { e.target.value = '' } catch {}
    }
  }
  input.click()
}
async function downloadImage() {
  const data = props.data || {}
  await downloadCanvasImage(data.content, {
    isObjectUrl: !!data.isObjectUrl,
    prompt: String((data.imgGenInfo || {}).prompt || ''),
    title: String(data.title || ''),
  })
}
watch(mainThumb, src => { mainSrc.value = src }, { immediate: true })

function onMainError() {
  const fallback = originalSrc.value
  if (!fallback) return
  // Fall back from an OSS thumbnail to the original, then retry the original only once.
  if (mainSrc.value === fallback) {
    const hash = fallback.indexOf('#')
    const base = hash < 0 ? fallback : fallback.slice(0, hash)
    mainSrc.value = `${base}${base.includes('?') ? '&' : '?'}t=${Date.now()}${fallback.slice(base.length)}`
  } else if (mainSrc.value === mainThumb.value) {
    mainSrc.value = fallback
  }
}

// ============================================================
// 局部重绘 — 拖拽框选 overlay
// ============================================================

interface InpaintDragRect { x: number; y: number; w: number; h: number }
const inpaintDragRect = ref<InpaintDragRect | null>(null)
let inpaintStartPoint: { x: number; y: number } | null = null
let inpaintRafId: number | null = null

function getInpaintImgEl(): HTMLImageElement | null {
  const nodeEl = document.querySelector(`.vue-flow__node[data-id="${props.id}"]`) as HTMLElement | null
  return nodeEl?.querySelector('img.z-10') as HTMLImageElement | null
}
function getInpaintContainerEl(): HTMLElement | null {
  const nodeEl = document.querySelector(`.vue-flow__node[data-id="${props.id}"]`) as HTMLElement | null
  return nodeEl?.querySelector('.node-content.image') as HTMLElement | null
}

/** 从 vue-flow viewport DOM 的 CSS transform matrix 反推当前 zoom。
 *  不同 vue-flow 版本 selector 不同 —— 依次 fallback。 */
function getCanvasZoom(): number {
  const selectors = [
    '.vue-flow__transformationpane',
    '.vue-flow__viewport',
    '.vue-flow__container > div[style*="transform"]',
  ]
  for (const sel of selectors) {
    const el = document.querySelector(sel) as HTMLElement | null
    if (!el) continue
    const t = getComputedStyle(el).transform
    if (!t || t === 'none' || !t.includes('matrix')) continue
    const m = t.match(/matrix\(([^)]+)\)/)
    if (m) {
      const a = parseFloat(m[1].split(',')[0].trim())
      if (Number.isFinite(a) && a > 0) return a
    }
    const m3 = t.match(/matrix3d\(([^)]+)\)/)
    if (m3) {
      const a = parseFloat(m3[1].split(',')[0].trim())
      if (Number.isFinite(a) && a > 0) return a
    }
  }
  return 1
}

/** 事件位置 → 相对 overlay/node-content 容器的 display 坐标
 *  注意：vue-flow 通过 CSS transform: scale() 缩放整个画布，e.clientX/Y 与 getBoundingClientRect()
 *  都是屏幕像素（已缩放）。容器内部的 left/top/width/height 是未缩放的逻辑像素，
 *  所以这里需要把屏幕像素差除以 zoom，否则缩放 ≠ 100% 时拖出的矩形会与鼠标位置错位。
 */
function eventToContainerCoords(e: PointerEvent): { x: number; y: number } | null {
  const container = getInpaintContainerEl()
  if (!container) return null
  const r = container.getBoundingClientRect()
  const zoom = Math.max(0.01, getCanvasZoom())
  const xLogical = (e.clientX - r.left) / zoom
  const yLogical = (e.clientY - r.top) / zoom
  const wLogical = r.width / zoom
  const hLogical = r.height / zoom
  return {
    x: Math.max(0, Math.min(wLogical, xLogical)),
    y: Math.max(0, Math.min(hLogical, yLogical)),
  }
}

/**
 * 计算 <img> 元素内,图像内容因 object-contain 实际渲染的矩形(屏幕像素)。
 *
 * 关键点：img 元素的 getBoundingClientRect() 返回 CSS 盒模型尺寸,
 * 但当 object-contain + 图像比例 ≠ 元素比例 时,图像内容只渲染在元素中间一块,
 * 元素盒的两侧/上下是透明 letterbox。坐标映射必须用「图像内容实际渲染区域」,
 * 否则会出现红框漂移到 letterbox 区(本 bug 的根因)。
 */
function getImageContentRect(img: HTMLImageElement): { left: number; top: number; width: number; height: number } {
  const elem = img.getBoundingClientRect()
  const naturalW = img.naturalWidth || elem.width
  const naturalH = img.naturalHeight || elem.height
  if (!naturalW || !naturalH || !elem.width || !elem.height) {
    return { left: elem.left, top: elem.top, width: elem.width, height: elem.height }
  }
  const naturalAspect = naturalW / naturalH
  const elemAspect = elem.width / elem.height
  let contentW: number, contentH: number, offsetX: number, offsetY: number
  if (naturalAspect > elemAspect) {
    // 图比元素宽（横图）：宽填满，高 letterbox 居中
    contentW = elem.width
    contentH = elem.width / naturalAspect
    offsetX = 0
    offsetY = (elem.height - contentH) / 2
  } else {
    // 图比元素高（竖图）：高填满，宽 letterbox 居中
    contentH = elem.height
    contentW = elem.height * naturalAspect
    offsetX = (elem.width - contentW) / 2
    offsetY = 0
  }
  return {
    left: elem.left + offsetX,
    top: elem.top + offsetY,
    width: contentW,
    height: contentH,
  }
}

function onInpaintPointerDown(e: PointerEvent) {
  const p = eventToContainerCoords(e)
  if (!p) return
  inpaintStartPoint = p
  inpaintDragRect.value = null
  try { (e.target as HTMLElement)?.setPointerCapture?.(e.pointerId) } catch {}
}

function onInpaintPointerMove(e: PointerEvent) {
  if (!inpaintStartPoint || inpaintRafId) return
  const p = eventToContainerCoords(e)
  if (!p) return
  inpaintRafId = requestAnimationFrame(() => {
    if (!inpaintStartPoint) { inpaintRafId = null; return }
    inpaintDragRect.value = {
      x: Math.min(inpaintStartPoint.x, p.x),
      y: Math.min(inpaintStartPoint.y, p.y),
      w: Math.abs(p.x - inpaintStartPoint.x),
      h: Math.abs(p.y - inpaintStartPoint.y),
    }
    inpaintRafId = null
  })
}

function onInpaintPointerUp() {
  if (!inpaintStartPoint || !inpaintDragRect.value) {
    inpaintStartPoint = null
    inpaintDragRect.value = null
    return
  }
  const img = getInpaintImgEl()
  const container = getInpaintContainerEl()
  const rect = inpaintDragRect.value
  // 选区过小直接丢弃
  if (!img || !container || rect.w < 10 || rect.h < 10) {
    inpaintDragRect.value = null
    inpaintStartPoint = null
    return
  }
  // 容器坐标 → 图片元素 display 坐标 → 图片原始像素坐标
  const cR = container.getBoundingClientRect()
  // ★ 用图像内容实际渲染区(已扣除 object-contain letterbox),不能用 img.getBoundingClientRect()
  //   否则用户在 letterbox 区拖框会被映射到错误的图像原始坐标
  const contentR = getImageContentRect(img)
  const zoom = Math.max(0.01, getCanvasZoom())
  // 把图像内容矩形(屏幕像素)换算到容器内部逻辑像素,与 rect 同一坐标系
  const offX = (contentR.left - cR.left) / zoom
  const offY = (contentR.top - cR.top) / zoom
  const imgDispW = contentR.width / zoom
  const imgDispH = contentR.height / zoom
  // 选区在图片元素内的相对坐标
  const rx = rect.x - offX
  const ry = rect.y - offY
  // Clamp 到图片元素范围
  const x0 = Math.max(0, rx)
  const y0 = Math.max(0, ry)
  const x1 = Math.min(imgDispW, rx + rect.w)
  const y1 = Math.min(imgDispH, ry + rect.h)
  const dispW = x1 - x0
  const dispH = y1 - y0
  if (dispW < 10 || dispH < 10) {
    inpaintDragRect.value = null
    inpaintStartPoint = null
    return
  }
  const naturalW = img.naturalWidth || 0
  const naturalH = img.naturalHeight || 0
  if (!naturalW || !naturalH) {
    inpaintDragRect.value = null
    inpaintStartPoint = null
    return
  }
  const sx = naturalW / imgDispW
  const sy = naturalH / imgDispH
  const area = {
    x: Math.max(0, Math.round(x0 * sx)),
    y: Math.max(0, Math.round(y0 * sy)),
    w: Math.min(naturalW, Math.round(dispW * sx)),
    h: Math.min(naturalH, Math.round(dispH * sy)),
  }
  const thumb = buildInpaintThumbnail(img, area)
  const sourceUrl = String((props.data || {}).content || '')
  inpaintEdit.setSource(props.id, sourceUrl, area, thumb, naturalW, naturalH)
  // 框完不自动退出 picking —— 用户可继续在同节点或其他节点覆盖框选，
  // 直到主动 ESC / 再点按钮 / 提交 prompt 才退出

  inpaintDragRect.value = null
  inpaintStartPoint = null
}

function buildInpaintThumbnail(srcImg: HTMLImageElement, a: InpaintDragRect, size = 56, lineW = 2): string {
  try {
    const c = document.createElement('canvas')
    c.width = size; c.height = size
    const ctx = c.getContext('2d')
    if (!ctx) return ''
    ctx.imageSmoothingEnabled = true
    ;(ctx as any).imageSmoothingQuality = 'high'
    ctx.drawImage(srcImg, a.x, a.y, a.w, a.h, 0, 0, size, size)
    ctx.strokeStyle = '#FF3B30'
    ctx.lineWidth = lineW
    ctx.strokeRect(lineW / 2, lineW / 2, size - lineW, size - lineW)
    return c.toDataURL('image/png')
  } catch {
    return ''
  }
}

/** 已确认选区反算回 display 容器坐标，用于持久化显示 */
const inpaintConfirmedDisplayRect = computed<InpaintDragRect | null>(() => {
  const a = inpaintEdit.area.value
  if (!a) return null
  const img = getInpaintImgEl()
  const container = getInpaintContainerEl()
  if (!img || !container) return null
  const naturalW = img.naturalWidth || 0
  const naturalH = img.naturalHeight || 0
  if (!naturalW || !naturalH) return null
  const cR = container.getBoundingClientRect()
  // ★ 同样用图像内容实际渲染区,不要用元素盒
  const contentR = getImageContentRect(img)
  if (!contentR.width || !contentR.height) return null
  const zoom = Math.max(0.01, getCanvasZoom())
  const offX = (contentR.left - cR.left) / zoom
  const offY = (contentR.top - cR.top) / zoom
  const imgDispW = contentR.width / zoom
  const imgDispH = contentR.height / zoom
  const sx = imgDispW / naturalW
  const sy = imgDispH / naturalH
  return {
    x: offX + a.x * sx,
    y: offY + a.y * sy,
    w: a.w * sx,
    h: a.h * sy,
  }
})
</script>

<template>
  <div class="group node-card relative w-full min-h-[60px] h-full box-border bg-white dark:bg-[#181818] border rounded-lg shadow-md hover:shadow-lg p-0 flex flex-col gap-0 transition-shadow duration-200"
    :class="[selected ? 'border-[#666666] shadow-[0_0_10px_rgba(102,102,102,0.3)]' : 'border-[#e5e7eb] dark:border-[#333]']"
    :ref="el => registerNodeEl && registerNodeEl(id, el as any)">
    <div v-if="selected && showSelectedToolbar" class="absolute -top-16 left-0 w-full flex items-center justify-center pointer-events-none z-50">
      <div class="pointer-events-auto flex flex-nowrap items-center gap-1 px-2 py-1 bg-white dark:bg-[#181818] text-gray-700 dark:text-gray-200 border border-[#e5e7eb] dark:border-[#333] rounded-lg shadow-xl whitespace-nowrap animate-slide-up">
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors cursor-pointer flex items-center gap-1" @click.stop="emit('preview-image', (images.length ? images : [ (data||{}).content ]))">
              <SvgIcon icon="tabler:arrows-maximize" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.fullscreenPreview') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer" @click.stop="downloadImage">
              <SvgIcon icon="solar:download-linear" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.download') }}
        </NTooltip>
        <div class="w-[1px] h-4 bg-gray-200 dark:bg-gray-700 mx-0.5"></div>
        <NPopover trigger="hover" placement="bottom" :show-arrow="false" style="padding: 0; background: transparent; border: none; box-shadow: none;">
          <template #trigger>
            <NTooltip trigger="hover" placement="bottom">
              <template #trigger>
                <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1">
                  <SvgIcon icon="mdi:hd" class="w-4 h-4" />
                  <span class="text-xs">{{ t('canvas.nodes.hd') }}</span>
                </button>
              </template>
              {{ t('canvas.nodes.hd') }}
            </NTooltip>
          </template>
          <div class="flex flex-col p-1 bg-white dark:bg-[#1f2430] border border-[#e5e7eb] dark:border-[#353944] rounded-lg shadow-xl">
            <button class="px-3 py-1.5 text-xs text-gray-700 dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="emit('upscale', 2)">{{ t('canvas.nodes.upscale2x') }}</button>
            <button class="px-3 py-1.5 text-xs text-gray-700 dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="emit('upscale', 4)">{{ t('canvas.nodes.upscale4x') }}</button>
          </div>
        </NPopover>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1" @click.stop="emit('segment')">
              <SvgIcon icon="solar:scissors-square-linear" class="w-4 h-4" />
              <span class="text-xs">{{ t('canvas.nodes.segment') }}</span>
            </button>
          </template>
          {{ t('canvas.nodes.segment') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1" @click.stop="emit('crop')">
              <SvgIcon icon="tabler:crop" class="w-4 h-4" />
              <span class="text-xs">{{ t('canvas.nodes.crop') }}</span>
            </button>
          </template>
          {{ t('canvas.nodes.crop') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1" @click.stop="emit('expand')">
              <SvgIcon icon="tabler:arrows-diagonal-2" class="w-4 h-4" />
              <span class="text-xs">{{ t('canvas.nodes.expand') }}</span>
            </button>
          </template>
          {{ t('canvas.nodes.expand') }}
        </NTooltip>


        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1" @click.stop="emit('multi-angle')">
              <SvgIcon icon="tabler:cube" class="w-4 h-4" />
              <span class="text-xs">{{ t('canvas.nodes.multiAngleAdjust') }}</span>
            </button>
          </template>
          {{ t('canvas.nodes.multiAngleAdjust') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1" @click.stop="emit('remove-watermark')">
              <SvgIcon icon="tabler:droplet-off" class="w-4 h-4" />
              <span class="text-xs">{{ t('canvas.nodes.removeWatermark') }}</span>
            </button>
          </template>
          {{ t('canvas.nodes.removeWatermark') }}
        </NTooltip>
        <div class="w-[1px] h-4 bg-gray-200 dark:bg-gray-700 mx-0.5"></div>
        <NPopover trigger="hover" placement="bottom" :show-arrow="false" style="padding: 0; background: transparent; border: none; box-shadow: none;">
          <template #trigger>
            <NTooltip trigger="hover" placement="bottom">
              <template #trigger>
                <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1">
                  <SvgIcon icon="tabler:dots" class="w-4 h-4" />
                </button>
              </template>
              ...
            </NTooltip>
          </template>
          <div class="flex flex-col p-1 bg-white dark:bg-[#1f2430] border border-[#e5e7eb] dark:border-[#353944] rounded-lg shadow-xl">
            <button class="px-3 py-1.5 text-xs text-gray-700 dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="emit('split')">
              {{ t('canvas.nodes.split') }}
            </button>
            <button class="px-3 py-1.5 text-xs text-gray-700 dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="emit('collage')">
              {{ t('canvas.nodes.collage') }}
            </button>
            <button class="px-3 py-1.5 text-xs text-gray-700 dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="triggerImageUpload">
              {{ t('canvas.nodes.upload') }}
            </button>
            <button class="px-3 py-1.5 text-xs text-gray-700 dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="emit('add-to-assets')">
              {{ t('canvas.nodes.asset') }}
            </button>
            <button class="px-3 py-1.5 text-xs text-red-500 hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="emit('delete-node')">
              {{ t('canvas.nodes.delete') }}
            </button>
          </div>
        </NPopover>
      </div>
    </div>
    <NodeResizer v-if="selected" class="node-resizer" :min-width="160" :min-height="60" />
    <Handle type="target" :position="Position.Left" @mousedown="emit('connect-start-left')" />
    <div
      class="node-title-gray absolute -top-5 left-[5px] text-gray-400 dark:text-gray-300 text-[12px] outline-none cursor-text"
      :contenteditable="editable"
      @mousedown.stop
      @click="emit('start-edit-title')"
      @blur="(e)=>emit('commit-edit-title', e)"
    >{{ (data || {}).title || '' }}</div>
    <div class="node-content image w-full h-full flex items-center justify-center relative overflow-hidden node-media-fade node-media-visible" @click.stop="(e)=>{ emit('click', e); showGallery && closeGrid() }" @dblclick="!((data||{}).content) && triggerImageUpload()">
      <div v-if="(data || {}).content" class="relative w-full h-full flex items-center justify-center">
        <img v-for="(u,i) in otherThumbs" :key="u+i" :src="u" loading="lazy" class="absolute w-2/3 h-auto max-w-full object-contain opacity-70" :style="{ transform: `rotate(${(i%2===0? -4:3)}deg) translate(${(i+1)*6}px, ${(i+1)*4}px)` }" />
        <img :src="mainSrc" loading="eager" decoding="async" class="relative w-full h-full max-w-full max-h-full object-contain block z-10" @load="()=>{ updateImgLayout(); emit('media-loaded') }" @error="onMainError" @dblclick="emit('preview-image', (images.length ? images : [ (data||{}).content ]))" />
      </div>
      <div v-else class="flex items-center justify-center w-full h-[160px]">
        <SvgIcon icon="tabler:photo" class="w-16 h-16 opacity-20 text-gray-400 dark:text-gray-300" />
      </div>

      <!-- 焦点拾取模式：源节点保护蒙层 -->
      <div
        v-if="focusEdit.isPickingMode.value && props.id === focusEdit.pickingSourceNodeId.value"
        class="absolute inset-0 z-40 flex items-center justify-center bg-black/60 rounded-xl cursor-default"
        @click.stop @mousedown.stop @dblclick.stop
      >
        <span class="text-white/70 text-sm select-none">点击焦点按钮退出模式</span>
      </div>

      <!-- 局部重绘拾取模式：在「非 target 且有图片」的节点上展示框选层 -->
      <div
        v-if="inpaintEdit.isPickingMode.value && props.id !== inpaintEdit.pickingTargetNodeId.value && !!(data || {}).content"
        class="absolute inset-0 z-40 cursor-crosshair inpaint-overlay"
        @pointerdown.stop="onInpaintPointerDown"
        @pointermove.stop="onInpaintPointerMove"
        @pointerup.stop="onInpaintPointerUp"
        @pointerleave="onInpaintPointerUp"
        @mousedown.stop
        @click.stop
        @dblclick.stop
        @dragstart.prevent
      >
        <!-- 拖拽中实时矩形（相对 overlay/node-content 容器） -->
        <div
          v-if="inpaintDragRect"
          class="absolute pointer-events-none inpaint-selection-rect"
          :style="{
            left: inpaintDragRect.x + 'px',
            top: inpaintDragRect.y + 'px',
            width: inpaintDragRect.w + 'px',
            height: inpaintDragRect.h + 'px',
          }"
        >
          <span class="inpaint-anchor inpaint-anchor-nw" />
          <span class="inpaint-anchor inpaint-anchor-ne" />
          <span class="inpaint-anchor inpaint-anchor-sw" />
          <span class="inpaint-anchor inpaint-anchor-se" />
          <span class="inpaint-anchor inpaint-anchor-n" />
          <span class="inpaint-anchor inpaint-anchor-s" />
          <span class="inpaint-anchor inpaint-anchor-w" />
          <span class="inpaint-anchor inpaint-anchor-e" />
        </div>

        <!-- 已确认选区（仅 picking 模式 + 当前节点是被选中的 source 节点时展示） -->
        <div
          v-else-if="inpaintEdit.area.value && props.id === inpaintEdit.selectedSourceNodeId.value && inpaintConfirmedDisplayRect"
          class="absolute pointer-events-none inpaint-selection-rect"
          :style="{
            left: inpaintConfirmedDisplayRect.x + 'px',
            top: inpaintConfirmedDisplayRect.y + 'px',
            width: inpaintConfirmedDisplayRect.w + 'px',
            height: inpaintConfirmedDisplayRect.h + 'px',
          }"
        >
          <span class="inpaint-anchor inpaint-anchor-nw" />
          <span class="inpaint-anchor inpaint-anchor-ne" />
          <span class="inpaint-anchor inpaint-anchor-sw" />
          <span class="inpaint-anchor inpaint-anchor-se" />
        </div>
      </div>


      <div v-if="(data || {}).isLoading || isWatermarkPending" class="glass-gradient">
        <div class="absolute inset-0 flex items-center justify-center">
          <div class="text-white text-[18px] font-semibold">{{ progressLabel }}</div>
        </div>
        <div class="beam-loading"></div>
      </div>
      <div v-else-if="(data || {}).error && !(data || {}).isLoading && !(data || {}).content" class="glass-gradient">
        <div class="absolute inset-0 flex items-center justify-center p-4">
          <div class="text-white text-[12px] font-medium text-center break-all whitespace-pre-wrap leading-tight max-h-full overflow-hidden">{{ (data || {}).error.message || '生成失败，请重试' }}</div>
        </div>
      </div>
      <div v-if="localUploading" class="glass-gradient">
        <div class="absolute inset-0 flex items-center justify-center">
          <div class="text-white text-[18px] font-semibold">{{ t('canvas.nodes.uploading') }} {{ localProgress }}%</div>
        </div>
        <div class="beam-loading"></div>
      </div>
      <button v-if="images.length >= 4 && !(data||{}).isLoading" class="absolute top-2 right-2 z-10 cursor-pointer" @mouseenter="hoverGallery=true" @mouseleave="hoverGallery=false" @click.stop="showGallery ? closeGrid() : openGrid()">
        <div class="flex items-center gap-1 px-3 h-7 rounded-full bg-black/40 text-white backdrop-blur-[2px] transition-colors transform transition-transform duration-200" :class="(hoverGallery || showGallery) ? 'bg-black/60 scale-110' : 'bg-black/40 scale-100'">
          <span class="text-[12px] font-semibold">{{ images.length }}{{ t('canvas.nodes.images') }}</span>
        </div>
      </button>
      <div v-if="showGallery || animClose" class="absolute z-20" :style="{ left: '0', bottom: '0', width: 'calc(200% + 12px)', height: 'calc(200% + 12px)' }" @click.self="closeGrid()">
        <div class="w-full h-full bg-transparent overflow-visible transition-all duration-300" :class="(showGallery && !animClose) ? 'opacity-100 scale-100' : 'opacity-0 scale-75'">
          <div class="grid grid-cols-2 grid-rows-2 gap-3 w-full h-full">
            <div v-if="otherImages[0]" class="relative rounded-lg overflow-hidden cursor-pointer bg-white/90 dark:bg-[#24272e]/90 border border-[#e5e7eb] dark:border-[#353944] shadow-md col-start-1 row-start-1 transition-all duration-300" :class="(showGallery && !animClose) ? 'translate-x-0 translate-y-0' : 'translate-x-4 translate-y-4'" @click="applyImageSwitch(otherImages[0]); closeGrid()">
              <img :src="otherThumbs[0]" class="w-full h-full object-cover" />
            </div>
            <div v-if="otherImages[1]" class="relative rounded-lg overflow-hidden cursor-pointer bg-white/90 dark:bg-[#24272e]/90 border border-[#e5e7eb] dark:border-[#353944] shadow-md col-start-2 row-start-1 transition-all duration-300" :class="(showGallery && !animClose) ? 'translate-x-0 translate-y-0' : 'translate-x-2 translate-y-4'" @click="applyImageSwitch(otherImages[1]); closeGrid()">
              <img :src="otherThumbs[1]" class="w-full h-full object-cover" />
            </div>
            <div v-if="otherImages[2]" class="relative rounded-lg overflow-hidden cursor-pointer bg-white/90 dark:bg-[#24272e]/90 border border-[#e5e7eb] dark:border-[#353944] shadow-md col-start-2 row-start-2 transition-all duration-300" :class="(showGallery && !animClose) ? 'translate-x-0 translate-y-0' : 'translate-x-2 translate-y-2'" @click="applyImageSwitch(otherImages[2]); closeGrid()">
              <img :src="otherThumbs[2]" class="w-full h-full object-cover" />
            </div>
          </div>
        </div>
      </div>

      <!-- 焦点标记渲染（仅焦点模式期间） -->
      <div v-if="focusEdit.isPickingMode.value && (mySessions.length > 0 || myChips.length > 0)" class="absolute inset-0 pointer-events-none z-50 overflow-visible">
        <!-- 已选 chip 的 bbox 高亮框 -->
        <template v-for="chip in myChips" :key="chip.id + '_bbox'">
          <div
            v-if="chip.bbox"
            class="absolute pointer-events-none transition-all duration-300"
            :style="bboxToContainerStyle(chip.bbox)"
          >
            <!-- 优化：四个准星角（代替原本的全包围实线边框） -->
            <div class="absolute inset-0 pointer-events-none">
              <div class="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-[#edcf83] rounded-tl-sm opacity-90"></div>
              <div class="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-[#edcf83] rounded-tr-sm opacity-90"></div>
              <div class="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-[#edcf83] rounded-bl-sm opacity-90"></div>
              <div class="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-[#edcf83] rounded-br-sm opacity-90"></div>
              <!-- 微弱的内部发光（可选项，增强科幻感） -->
              <div class="absolute inset-0 bg-[#edcf83]/[0.03] shadow-[inset_0_0_12px_rgba(237,207,131,0.1)]"></div>
            </div>

            <!-- 优化：毛玻璃胶囊标签 -->
            <div
              class="absolute -top-7 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full text-[12px] font-medium whitespace-nowrap select-none pointer-events-none flex items-center gap-1.5 shadow-lg backdrop-blur-md border border-white/10"
              style="
                background: rgba(15, 23, 42, 0.6);
                color: #fff;
                max-width: 140px;
              "
            >
              <div class="w-1.5 h-1.5 rounded-full bg-[#edcf83] shadow-[0_0_6px_#edcf83]"></div>
              <span class="truncate">{{ chip.label }}</span>
            </div>
          </div>

          <!-- 优化：中心拾取点（取代原本突兀的红点） -->
          <div
            v-if="chip.bbox"
            class="absolute pointer-events-none z-[60] flex items-center justify-center -translate-x-1/2 -translate-y-1/2"
            :style="pointToContainerStyle(chip.point.x, chip.point.y)"
          >
            <!-- 呼吸光晕 -->
            <div class="absolute w-6 h-6 rounded-full bg-[#edcf83]/20 animate-ping" style="animation-duration: 2s;"></div>
            <!-- 中心实点 -->
            <div class="w-2 h-2 rounded-full bg-[#edcf83] shadow-[0_0_8px_rgba(237,207,131,0.8)] border border-white/40"></div>
            <!-- 十字准星线 -->
            <div class="absolute w-4 h-[1px] bg-white/40 mix-blend-overlay"></div>
            <div class="absolute h-4 w-[1px] bg-white/40 mix-blend-overlay"></div>
          </div>
        </template>

        <!-- 历史 chip 对应的点标记（无 bbox 时显示） -->
        <div
          v-for="chip in myChips.filter(c => !c.bbox)"
          :key="chip.id"
          class="absolute -ml-3 -mt-3 pointer-events-none transition-all z-10"
          :style="{ ...pointToContainerStyle(chip.point.x, chip.point.y), width: '24px', height: '24px' }"
        >
          <div class="w-full h-full rounded border-[1.5px] border-[#edcf83] bg-[#edcf83]/10" style="box-shadow: 0 0 10px rgba(237,207,131,0.4)"></div>
        </div>

        <!-- 活动中的 session（加载中，提取完成后隐藏） -->
        <div
          v-for="session in mySessions.filter(s => s.isExtracting)"
          :key="session.id"
          class="absolute -ml-4 -mt-4 pointer-events-auto cursor-pointer z-50 flex items-center justify-center transition-all"
          :style="{ ...pointToContainerStyle(session.point.x, session.point.y), width: '32px', height: '32px' }"
        >
          <!-- 雷达波纹多层扩散 -->
          <div class="absolute inset-0 rounded-full border border-[#edcf83] opacity-0 animate-[ping_1.5s_cubic-bezier(0,0,0.2,1)_infinite]"></div>
          <div class="absolute inset-2 rounded-full border border-[#edcf83] opacity-0 animate-[ping_1.5s_cubic-bezier(0,0,0.2,1)_infinite_0.3s]"></div>
          <!-- 中心呼吸点 -->
          <div class="w-3 h-3 rounded-full bg-[#edcf83] shadow-[0_0_12px_#edcf83] animate-pulse"></div>
        </div>
      </div>
    </div>
    <Handle type="source" :position="Position.Right" @mousedown="emit('connect-start')" />
  </div>
</template>

<style scoped>
.node-media-fade {
  transition: opacity 0.2s ease;
  will-change: opacity;
}
.node-media-visible {
  opacity: 1;
}

/* 局部重绘选区 */
.inpaint-selection-rect {
  border: 1px solid #FF3B30;
  box-shadow: 0 0 6px rgba(255, 59, 48, 0.35);
}
.inpaint-anchor {
  position: absolute;
  width: 6px;
  height: 6px;
  background: #ffffff;
  border: 1px solid #FF3B30;
  border-radius: 1px;
  box-shadow: 0 0 2px rgba(0, 0, 0, 0.4);
}
.inpaint-anchor-nw { top: -4px; left: -4px; }
.inpaint-anchor-ne { top: -4px; right: -4px; }
.inpaint-anchor-sw { bottom: -4px; left: -4px; }
.inpaint-anchor-se { bottom: -4px; right: -4px; }
.inpaint-anchor-n  { top: -4px; left: 50%; transform: translateX(-50%); }
.inpaint-anchor-s  { bottom: -4px; left: 50%; transform: translateX(-50%); }
.inpaint-anchor-w  { left: -4px; top: 50%; transform: translateY(-50%); }
.inpaint-anchor-e  { right: -4px; top: 50%; transform: translateY(-50%); }
</style>
