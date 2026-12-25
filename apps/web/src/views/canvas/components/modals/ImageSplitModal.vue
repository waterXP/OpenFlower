<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NModal, NSlider, NSpin } from 'naive-ui'
import { t } from '@/locales'

const props = defineProps<{
  show: boolean
  src: string
  title?: string
}>()

export type ImageSplitConfirmPayload = {
  rows: number
  cols: number
  outerInset: number
  tileInset: number
  outputType: 'png' | 'jpeg'
  outputQuality: number
}

const emit = defineEmits<{
  (e: 'update:show', v: boolean): void
  (e: 'confirm', payload: ImageSplitConfirmPayload): void
}>()

const mode = ref<'auto' | 'manual'>('auto')
const rowsInput = ref<number>(2)
const colsInput = ref<number>(2)
const outerInset = ref(0)
const tileInset = ref(0)
const outputType = ref<'png' | 'jpeg'>('png')
const outputQuality = ref(0.9)
const imgRef = ref<HTMLImageElement | null>(null)
const naturalSize = ref({ w: 0, h: 0 })
const zoomScale = ref(1)
const maskId = `split_mask_${Math.random().toString(36).slice(2, 10)}`
const showAdvanced = ref(false)
const autoDetecting = ref(false)

const rows = computed(() => Math.max(1, Math.min(20, Math.round(Number(rowsInput.value || 1)))))
const cols = computed(() => Math.max(1, Math.min(20, Math.round(Number(colsInput.value || 1)))))

function clampNum(v: any, min: number, max: number) {
  const n = Number(v)
  if (!Number.isFinite(n)) return min
  return Math.max(min, Math.min(max, n))
}

function onPreviewLoad() {
  const el = imgRef.value
  if (!el) return
  naturalSize.value = { w: el.naturalWidth, h: el.naturalHeight }
  if (mode.value === 'auto') void runAutoDetect()
}

watch(() => props.src, () => {
  naturalSize.value = { w: 0, h: 0 }
})

watch(
  () => props.show,
  (v) => {
    if (!v) return
    mode.value = 'auto'
    rowsInput.value = 2
    colsInput.value = 2
    outerInset.value = 0
    tileInset.value = 0
    outputType.value = 'png'
    outputQuality.value = 0.9
    zoomScale.value = 1
  },
  { immediate: true }
)

function close() {
  emit('update:show', false)
}

function confirm() {
  emit('confirm', {
    rows: rows.value,
    cols: cols.value,
    outerInset: Math.max(0, Math.round(Number(outerInset.value || 0))),
    tileInset: Math.max(0, Math.round(Number(tileInset.value || 0))),
    outputType: outputType.value,
    outputQuality: Math.max(0.1, Math.min(1, Number(outputQuality.value || 0.9))),
  })
}

function setMode(v: 'auto' | 'manual') {
  mode.value = v
  if (v === 'auto') {
    void runAutoDetect()
  }
}

function zoomIn() { zoomScale.value = Math.min(2, Number(zoomScale.value || 1) + 0.25) }
function zoomOut() { zoomScale.value = Math.max(1, Number(zoomScale.value || 1) - 0.25) }
function zoomReset() { zoomScale.value = 1 }

const maxOuterInset = computed(() => {
  const nw = naturalSize.value.w
  const nh = naturalSize.value.h
  const n = Math.min(nw, nh)
  if (!(n > 0)) return 200
  return Math.max(0, Math.min(400, Math.floor(n / 2) - 2))
})

const maxTileInset = computed(() => {
  const nw = naturalSize.value.w
  const nh = naturalSize.value.h
  if (!(nw > 0 && nh > 0)) return 120
  const out = clampNum(outerInset.value, 0, Math.min(nw, nh) / 2)
  const innerW = Math.max(0, nw - out * 2)
  const innerH = Math.max(0, nh - out * 2)
  const tw = innerW / Math.max(1, cols.value)
  const th = innerH / Math.max(1, rows.value)
  const tileMin = Math.min(tw, th)
  return Math.max(0, Math.min(200, Math.floor(tileMin / 2) - 2))
})

watch([maxOuterInset], () => {
  const v = clampNum(outerInset.value, 0, maxOuterInset.value)
  if (v !== Number(outerInset.value)) outerInset.value = v
})

watch([maxTileInset], () => {
  const v = clampNum(tileInset.value, 0, maxTileInset.value)
  if (v !== Number(tileInset.value)) tileInset.value = v
})

function luminance(r: number, g: number, b: number) {
  // perceptual luminance approx
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function isDarkLum(l: number, threshold: number) {
  return l <= threshold
}

async function runAutoDetect() {
  if (!props.show || !props.src) return
  if (autoDetecting.value) return
  autoDetecting.value = true
  try {
    const imgEl = imgRef.value
    if (!imgEl) { autoDetecting.value = false; return }
    const nw = naturalSize.value.w
    const nh = naturalSize.value.h
    if (!(nw > 10 && nh > 10)) { autoDetecting.value = false; return }

    const canvas = document.createElement('canvas')
    canvas.width = nw
    canvas.height = nh
    const ctx = canvas.getContext('2d', { willReadFrequently: true } as any) as CanvasRenderingContext2D | null
    if (!ctx) { autoDetecting.value = false; return }

    try {
      ctx.drawImage(imgEl, 0, 0, nw, nh)
    } catch {
      autoDetecting.value = false
      return
    }

    let imageData: ImageData
    try {
      imageData = ctx.getImageData(0, 0, nw, nh)
    } catch {
      // tainted canvas / CORS
      try { (window as any).$message?.warning?.(t('canvas.split.autoFailed')) } catch {}
      return
    }
    const data = imageData.data

    const sampleStep = Math.max(4, Math.floor(Math.min(nw, nh) / 220))
    const edgeThreshold = 28
    const lineThreshold = 36

    const rowMean = (y: number, x0: number, x1: number) => {
      let sum = 0
      let cnt = 0
      for (let x = x0; x < x1; x += sampleStep) {
        const i = (y * nw + x) * 4
        sum += luminance(data[i], data[i + 1], data[i + 2])
        cnt++
      }
      return cnt ? sum / cnt : 255
    }
    const colMean = (x: number, y0: number, y1: number) => {
      let sum = 0
      let cnt = 0
      for (let y = y0; y < y1; y += sampleStep) {
        const i = (y * nw + x) * 4
        sum += luminance(data[i], data[i + 1], data[i + 2])
        cnt++
      }
      return cnt ? sum / cnt : 255
    }

    const maxEdgeScan = Math.min(300, Math.floor(Math.min(nw, nh) / 3))
    let top = 0
    for (let y = 0; y < maxEdgeScan; y += 1) {
      if (!isDarkLum(rowMean(y, 0, nw), edgeThreshold)) { top = y; break }
    }
    let bottom = 0
    for (let y = nh - 1; y >= nh - maxEdgeScan; y -= 1) {
      if (!isDarkLum(rowMean(y, 0, nw), edgeThreshold)) { bottom = (nh - 1) - y; break }
    }
    let left = 0
    for (let x = 0; x < maxEdgeScan; x += 1) {
      if (!isDarkLum(colMean(x, 0, nh), edgeThreshold)) { left = x; break }
    }
    let right = 0
    for (let x = nw - 1; x >= nw - maxEdgeScan; x -= 1) {
      if (!isDarkLum(colMean(x, 0, nh), edgeThreshold)) { right = (nw - 1) - x; break }
    }

    // single outerInset: choose a conservative max, but clamp to maxOuterInset
    const outer = Math.max(top, bottom, left, right)
    outerInset.value = Math.min(maxOuterInset.value, Math.max(0, outer))

    // detect internal lines near expected grid divisions
    const innerX0 = outerInset.value
    const innerY0 = outerInset.value
    const innerW = Math.max(0, nw - outerInset.value * 2)
    const innerH = Math.max(0, nh - outerInset.value * 2)
    if (!(innerW > 20 && innerH > 20)) { tileInset.value = 0; return }

    const search = 24
    const y0 = innerY0
    const y1 = innerY0 + innerH
    const x0 = innerX0
    const x1 = innerX0 + innerW

    const estimateLineWidthAtX = (approxX: number) => {
      let bestX = approxX
      let bestVal = 999
      for (let dx = -search; dx <= search; dx++) {
        const xx = Math.max(1, Math.min(nw - 2, approxX + dx))
        const v = colMean(xx, y0, y1)
        if (v < bestVal) { bestVal = v; bestX = xx }
      }
      if (bestVal > lineThreshold) return 0
      let l = bestX
      let r = bestX
      while (l > 0 && colMean(l, y0, y1) <= lineThreshold) l--
      while (r < nw - 1 && colMean(r, y0, y1) <= lineThreshold) r++
      return Math.max(0, r - l - 1)
    }
    const estimateLineWidthAtY = (approxY: number) => {
      let bestY = approxY
      let bestVal = 999
      for (let dy = -search; dy <= search; dy++) {
        const yy = Math.max(1, Math.min(nh - 2, approxY + dy))
        const v = rowMean(yy, x0, x1)
        if (v < bestVal) { bestVal = v; bestY = yy }
      }
      if (bestVal > lineThreshold) return 0
      let tY = bestY
      let bY = bestY
      while (tY > 0 && rowMean(tY, x0, x1) <= lineThreshold) tY--
      while (bY < nh - 1 && rowMean(bY, x0, x1) <= lineThreshold) bY++
      return Math.max(0, bY - tY - 1)
    }

    const vWidths: number[] = []
    for (let c = 1; c < cols.value; c++) {
      const ax = Math.round(innerX0 + (innerW * c) / cols.value)
      vWidths.push(estimateLineWidthAtX(ax))
    }
    const hWidths: number[] = []
    for (let r = 1; r < rows.value; r++) {
      const ay = Math.round(innerY0 + (innerH * r) / rows.value)
      hWidths.push(estimateLineWidthAtY(ay))
    }
    const maxW = Math.max(0, ...vWidths, ...hWidths)
    const suggested = Math.ceil(maxW / 2)
    tileInset.value = Math.min(maxTileInset.value, Math.max(0, suggested))
  } finally {
    autoDetecting.value = false
  }
}

// SVG 与实际切图使用相同的原图像素坐标和取整方式，缩放时由 viewBox 保持对齐。
const tiles = computed(() => {
  const { w, h } = naturalSize.value
  const outer = outerInset.value
  const inset = tileInset.value
  const tileW = (w - 2 * outer) / cols.value
  const tileH = (h - 2 * outer) / rows.value
  const rects: Array<{ x: number; y: number; width: number; height: number }> = []
  for (let r = 0; r < rows.value; r++) {
    for (let c = 0; c < cols.value; c++) {
      const x = outer + Math.round(c * tileW) + inset
      const y = outer + Math.round(r * tileH) + inset
      const width = outer + Math.round((c + 1) * tileW) - inset - x
      const height = outer + Math.round((r + 1) * tileH) - inset - y
      if (width > 2 && height > 2) rects.push({ x, y, width, height })
    }
  }
  return rects
})
</script>

<template>
  <NModal
    :show="props.show"
    :mask-closable="true"
    :closable="false"
    :auto-focus="false"
    :trap-focus="true"
    @update:show="(v:boolean)=>emit('update:show', v)"
  >
    <div
      class="relative w-[min(900px,92vw)] h-[min(650px,82vh)] rounded-3xl overflow-hidden border border-white/10 shadow-[0_40px_100px_-20px_rgba(0,0,0,0.8)]"
      style="background: rgba(20, 20, 20, 0.6); backdrop-filter: blur(40px); -webkit-backdrop-filter: blur(40px);"
    >
      <!-- global mask for advanced settings -->
      <div v-if="showAdvanced" class="absolute inset-0 z-[28] bg-transparent cursor-default" @click="showAdvanced = false"></div>

      <!-- top bar -->
      <div class="absolute top-0 left-0 right-0 flex items-center justify-between z-20 px-[30px] py-[20px] pointer-events-none">
        <div class="flex items-center gap-3 text-white/90">
          <SvgIcon icon="tabler:layout-grid" class="w-[18px] h-[18px] opacity-70" />
          <div class="text-[16px] font-semibold text-white/90">{{ t('canvas.split.title') }}</div>
        </div>
        <button class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 flex items-center justify-center text-white/90 pointer-events-auto" @click="close">
          <SvgIcon icon="tabler:x" class="w-4 h-4" />
        </button>
      </div>

      <!-- top mode toggle (segmented) -->
      <div class="absolute top-[24px] left-1/2 -translate-x-1/2 z-30 pointer-events-auto">
        <div class="flex gap-1 p-1 rounded-full border border-white/10" style="background: rgba(0,0,0,0.6); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);">
          <button
            class="px-4 py-1.5 rounded-[20px] border-0 bg-transparent text-[13px] font-semibold flex items-center gap-2 transition-all duration-200"
            :class="mode === 'auto' ? 'bg-white/15 text-white shadow-[0_2px_8px_rgba(0,0,0,0.2)]' : 'text-[#888] hover:text-[#ccc]'"
            @click="setMode('auto')"
          >
            {{ t('canvas.split.auto') }}
          </button>
          <button
            class="px-4 py-1.5 rounded-[20px] border-0 bg-transparent text-[13px] font-semibold flex items-center gap-2 transition-all duration-200"
            :class="mode === 'manual' ? 'bg-white/15 text-white shadow-[0_2px_8px_rgba(0,0,0,0.2)]' : 'text-[#888] hover:text-[#ccc]'"
            @click="setMode('manual')"
          >
            {{ t('canvas.split.manual') }}
          </button>
        </div>
      </div>

      <!-- preview -->
      <div class="absolute inset-0 pt-[64px] pb-[110px] px-5">
        <div class="relative w-full h-full flex items-center justify-center overflow-hidden">
          <div v-if="props.src" class="relative inline-block origin-center" :style="{ transform: `scale(${zoomScale})` }">
            <div class="relative max-w-full max-h-full shadow-[0_20px_60px_rgba(0,0,0,0.5)] rounded-[4px] overflow-hidden">
              <img :key="props.src" ref="imgRef" crossorigin="anonymous" :src="props.src" class="block max-w-full max-h-[400px] object-contain" @load="onPreviewLoad" />
              <svg
                v-if="naturalSize.w && naturalSize.h"
                class="absolute inset-0 w-full h-full pointer-events-none"
                :viewBox="`0 0 ${naturalSize.w} ${naturalSize.h}`"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <mask :id="maskId">
                    <rect width="100%" height="100%" fill="white" />
                    <rect v-for="(tile, i) in tiles" :key="i" v-bind="tile" fill="black" />
                  </mask>
                </defs>
                <rect width="100%" height="100%" fill="rgba(10,10,15,0.65)" :mask="`url(#${maskId})`" />
                <g v-for="(tile, i) in tiles" :key="i" fill="none" shape-rendering="crispEdges">
                  <rect v-bind="tile" stroke="black" stroke-opacity="0.75" stroke-width="3" vector-effect="non-scaling-stroke" />
                  <rect v-bind="tile" stroke="white" stroke-width="1" stroke-dasharray="5 4" vector-effect="non-scaling-stroke" />
                </g>
              </svg>
            </div>
            <div v-if="autoDetecting" class="absolute inset-0 flex items-center justify-center bg-black/30 backdrop-blur-[2px]">
              <div class="px-3 py-2 rounded-xl bg-black/70 border border-white/10 flex items-center gap-2">
                <NSpin size="small" />
                <div class="text-xs text-white/80">{{ t('canvas.split.autoDetecting') }}</div>
              </div>
            </div>
          </div>
          <div v-else class="text-sm text-white/60 flex items-center justify-center w-full h-full">{{ t('canvas.nodes.noImage') }}</div>
        </div>
      </div>

      <!-- floating zoom bar -->
      <div class="absolute bottom-[130px] left-1/2 -translate-x-1/2 z-30 flex items-center justify-center pointer-events-none">
         <div class="flex items-center gap-1 p-1 rounded-full border border-white/10 shadow-[0_4px_12px_rgba(0,0,0,0.3)] pointer-events-auto transition-opacity duration-200 opacity-0 group-hover:opacity-100"
              :class="{'!opacity-100': zoomScale !== 1}"
              style="background: rgba(0,0,0,0.6); backdrop-filter: blur(8px);">
            <button class="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/70 hover:text-white transition-colors" @click="zoomOut">
              <SvgIcon icon="tabler:minus" class="w-3.5 h-3.5" />
            </button>
            <button class="px-2 min-w-[48px] text-[12px] font-medium text-white/90 cursor-pointer tabular-nums text-center hover:text-[#edcf83] transition-colors" @click="zoomReset">
              {{ Math.round(zoomScale * 100) }}%
            </button>
            <button class="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/70 hover:text-white transition-colors" @click="zoomIn">
              <SvgIcon icon="tabler:plus" class="w-3.5 h-3.5" />
            </button>
         </div>
      </div>

      <!-- bottom control bar -->
      <div class="absolute bottom-[32px] left-[32px] right-[32px] h-[88px] z-30 flex justify-center">
        <div
          class="relative h-[88px] rounded-2xl border border-white/10 shadow-[0_20px_40px_-10px_rgba(0,0,0,0.5)] flex items-center transition-all duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)]"
          style="background: rgba(20, 20, 20, 0.85); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);"
          :class="mode === 'manual' ? 'min-w-[680px]' : 'min-w-[340px]'"
        >
          <!-- grid config -->
          <div class="flex items-center gap-5 px-[24px] pr-[32px] border-r border-white/10 shrink-0 h-full">
            <!-- Rows Controller -->
            <div class="flex flex-col items-center justify-center gap-1 group">
              <div class="flex items-center gap-2 bg-black/20 rounded-full p-1 border border-white/5 group-hover:border-white/10 transition-colors">
                <button
                  class="w-6 h-6 rounded-full bg-white/5 hover:bg-white/15 text-white/50 hover:text-white flex items-center justify-center transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                  :disabled="rowsInput <= 1"
                  @click="rowsInput = Math.max(1, rowsInput - 1)"
                >
                  <SvgIcon icon="tabler:minus" class="w-3.5 h-3.5" />
                </button>
                <div class="text-[16px] font-bold text-white tabular-nums min-w-[20px] text-center select-none">{{ rowsInput }}</div>
                <button
                  class="w-6 h-6 rounded-full bg-white/5 hover:bg-white/15 text-white/50 hover:text-white flex items-center justify-center transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                  :disabled="rowsInput >= 20"
                  @click="rowsInput = Math.min(20, rowsInput + 1)"
                >
                  <SvgIcon icon="tabler:plus" class="w-3.5 h-3.5" />
                </button>
              </div>
              <div class="text-[9px] text-white/40 font-bold tracking-[1px] select-none">{{ t('canvas.split.rows') }}</div>
            </div>

            <!-- Divider -->
            <div class="text-white/20 text-[14px] pb-4">×</div>

            <!-- Cols Controller -->
            <div class="flex flex-col items-center justify-center gap-1 group">
              <div class="flex items-center gap-2 bg-black/20 rounded-full p-1 border border-white/5 group-hover:border-white/10 transition-colors">
                <button
                  class="w-6 h-6 rounded-full bg-white/5 hover:bg-white/15 text-white/50 hover:text-white flex items-center justify-center transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                  :disabled="colsInput <= 1"
                  @click="colsInput = Math.max(1, colsInput - 1)"
                >
                  <SvgIcon icon="tabler:minus" class="w-3.5 h-3.5" />
                </button>
                <div class="text-[16px] font-bold text-white tabular-nums min-w-[20px] text-center select-none">{{ colsInput }}</div>
                <button
                  class="w-6 h-6 rounded-full bg-white/5 hover:bg-white/15 text-white/50 hover:text-white flex items-center justify-center transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                  :disabled="colsInput >= 20"
                  @click="colsInput = Math.min(20, colsInput + 1)"
                >
                  <SvgIcon icon="tabler:plus" class="w-3.5 h-3.5" />
                </button>
              </div>
              <div class="text-[9px] text-white/40 font-bold tracking-[1px] select-none">{{ t('canvas.split.cols') }}</div>
            </div>
          </div>

          <!-- adjust area -->
          <div
            class="flex flex-col justify-center gap-3 overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] shrink-0"
            :class="mode === 'manual' ? 'w-[320px] px-[32px] border-r border-white/10 opacity-100' : 'w-0 px-0 border-r-0 border-transparent opacity-0'"
          >
            <div class="flex items-center gap-3 w-[256px]">
              <div class="text-[12px] text-[#888] w-[80px] shrink-0">{{ t('canvas.split.outerInset') }}</div>
              <div class="flex-1 min-w-0">
                <NSlider v-model:value="outerInset" :disabled="mode==='auto' || autoDetecting" :min="0" :max="maxOuterInset" :step="1" />
              </div>
              <div class="text-[12px] text-white tabular-nums w-[40px] text-right shrink-0">{{ Math.round(Number(outerInset || 0)) }}</div>
            </div>
            <div class="flex items-center gap-3 w-[256px]">
              <div class="text-[12px] text-[#888] w-[80px] shrink-0">{{ t('canvas.split.tileInset') }}</div>
              <div class="flex-1 min-w-0">
                <NSlider v-model:value="tileInset" :disabled="mode==='auto' || autoDetecting" :min="0" :max="maxTileInset" :step="1" />
              </div>
              <div class="text-[12px] text-white tabular-nums w-[40px] text-right shrink-0">{{ Math.round(Number(tileInset || 0)) }}</div>
            </div>
          </div>

          <!-- action area -->
          <div class="px-[24px] pl-[32px] flex items-center gap-3 shrink-0">
            <button
              class="w-10 h-10 rounded-full bg-transparent hover:bg-white/10 text-[#666] hover:text-white flex items-center justify-center transition-colors relative"
              :class="showAdvanced ? 'text-white bg-white/10' : ''"
              @click="showAdvanced = !showAdvanced"
            >
              <SvgIcon icon="tabler:settings" class="w-[22px] h-[22px]" />
            </button>

            <button
              class="h-[44px] px-6 rounded-[10px] font-bold text-[14px] text-black border-0 cursor-pointer transition-all duration-200 whitespace-nowrap"
              style="background: #edcf83;"
              @click="confirm"
            >
              {{ t('canvas.split.confirm') }}
            </button>
          </div>


          <!-- advanced floating panel -->
          <template v-if="showAdvanced">
            <div
              class="absolute right-0 bottom-[100px] w-[320px] rounded-2xl border border-white/10 p-5 shadow-[0_20px_60px_-10px_rgba(0,0,0,0.6)] flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-2 duration-200 z-[40]"
              style="background: rgb(20, 20, 20);"
              @click.stop
            >
              <!-- Content -->
              <div class="flex flex-col gap-4">
                <!-- Format -->
                <div class="flex flex-col gap-2">
                   <div class="text-[11px] font-bold text-white/40 uppercase tracking-wider">{{ t('canvas.split.outputType') }}</div>
                   <div class="flex bg-black/20 p-1 rounded-lg border border-white/5">
                      <button
                        class="flex-1 py-1.5 rounded-md text-[12px] font-medium transition-all duration-200"
                        :class="outputType === 'png' ? 'bg-white/10 text-white shadow-sm' : 'text-white/40 hover:text-white/70'"
                        @click="outputType = 'png'"
                      >PNG</button>
                      <button
                        class="flex-1 py-1.5 rounded-md text-[12px] font-medium transition-all duration-200"
                        :class="outputType === 'jpeg' ? 'bg-white/10 text-white shadow-sm' : 'text-white/40 hover:text-white/70'"
                        @click="outputType = 'jpeg'"
                      >JPEG</button>
                   </div>
                </div>

                <!-- Quality -->
                <div class="flex flex-col gap-2 transition-opacity duration-200" :class="outputType === 'png' ? 'opacity-40 grayscale pointer-events-none' : 'opacity-100'">
                   <div class="flex items-center justify-between">
                      <div class="text-[11px] font-bold text-white/40 uppercase tracking-wider">{{ t('canvas.split.outputQuality') }}</div>
                      <div class="text-[11px] font-mono text-white/90">{{ Number(outputQuality).toFixed(2) }}</div>
                   </div>
                   <NSlider v-model:value="outputQuality" :min="0.1" :max="1" :step="0.05" class="accent-slider" />
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </NModal>
</template>
