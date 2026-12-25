<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { NModal, NSpin, NDropdown } from 'naive-ui'
import { VueCropper } from 'vue-cropper'
import 'vue-cropper/dist/index.css'
import { t } from '@/locales'

const props = defineProps<{
  show: boolean
  src: string
  title?: string
  mode?: 'crop' | 'expand'
  expandQualities?: string[]
  expandRatios?: string[]
}>()

const emit = defineEmits<{
  (e: 'update:show', v: boolean): void
  (e: 'confirm', payload: { blob: Blob; info: Record<string, any> }): void
}>()

const cropperRef = ref<any>(null)
const loading = ref(false)
const ratioMode = ref('1:1')
const outputType = ref<'png'|'jpeg'>('png')
const outputQuality = ref(0.9)
const innerSrc = ref('')
const imageAspect = ref(1)
const imageSize = ref<{ width: number; height: number }>({ width: 0, height: 0 })
const isExpand = computed(() => props.mode === 'expand')

const cropRatios = ['1:1', '4:3', '3:4', '16:9', '9:16', '2:3', '3:2', 'free']
const ratios = computed(() => isExpand.value ? props.expandRatios || [] : cropRatios)
const ratioDropdownOptions = computed(() => ratios.value.map(key => ({ key, label: key === 'free' ? t('canvas.cropper.free') : key })))
const qualityOptions = computed(() => (props.expandQualities || []).map(key => ({ key, label: key })))
const expandQuality = ref('')
const fixed = ref(false)
const fixedNumber = ref<[number, number]>([1, 1])
const ratioNumber = computed<[number, number]>(() => {
  const parts = String(ratioMode.value).split(':')
  if (parts.length === 2) {
    return [Number(parts[0]) || 1, Number(parts[1]) || 1]
  }
  return [1, 1]
})

const autoCropWidth = computed(() => {
  const wModal = modalWidth.value || 0
  const hModal = modalHeight.value || 0
  if (ratioMode.value === 'free' || !wModal || !hModal) {
    const base = Math.max(120, Math.round(Math.min(wModal, hModal) * 0.6)) || 320
    return base
  }
  const [rw, rh] = ratioNumber.value
  const maxW = Math.max(120, Math.round(wModal * 0.7))
  const maxH = Math.max(120, Math.round(hModal * 0.7))
  let width = maxW
  let height = Math.round(width * (rh / Math.max(1, rw)))
  if (height > maxH) {
    height = maxH
    width = Math.round(height * (rw / Math.max(1, rh)))
  }
  return Math.max(120, width)
})

const autoCropHeight = computed(() => {
  const wModal = modalWidth.value || 0
  const hModal = modalHeight.value || 0
  if (ratioMode.value === 'free' || !wModal || !hModal) {
    const base = Math.max(120, Math.round(Math.min(wModal, hModal) * 0.6)) || 320
    return base
  }
  const [rw, rh] = ratioNumber.value
  const maxW = Math.max(120, Math.round(wModal * 0.7))
  const maxH = Math.max(120, Math.round(hModal * 0.7))
  let width = maxW
  let height = Math.round(width * (rh / Math.max(1, rw)))
  if (height > maxH) {
    height = maxH
    width = Math.round(height * (rw / Math.max(1, rh)))
  }
  return Math.max(120, height)
})

const canConfirm = computed(() => !!innerSrc.value && ratios.value.includes(ratioMode.value)
  && (!isExpand.value || props.expandQualities?.includes(expandQuality.value)))

watch(() => props.show, (v) => {
  if (v) {
    innerSrc.value = props.src || ''
    loading.value = false
    if (!ratios.value.includes(ratioMode.value)) ratioMode.value = ratios.value[0] || ''
    if (isExpand.value) {
      fixedNumber.value = ratioNumber.value
      fixed.value = true
      expandQuality.value = props.expandQualities?.[0] || ''
    } else {
      fixed.value = false
    }
    if (innerSrc.value) {
      const img = new Image()
      img.onload = () => {
        const w = img.naturalWidth || img.width || 1
        const h = img.naturalHeight || img.height || 1
        imageAspect.value = w / h
        imageSize.value = { width: w, height: h }
      }
      img.onerror = () => {
        imageAspect.value = 1
        imageSize.value = { width: 0, height: 0 }
      }
      img.src = innerSrc.value
    } else {
      imageAspect.value = 1
      imageSize.value = { width: 0, height: 0 }
    }
    nextTick(() => {
      try { cropperRef.value?.refresh?.() } catch {}
    })
    applyExpandRatio()
  }
})

function close() {
  emit('update:show', false)
}

function handleRatioSelect(key: string | number) {
  if (ratios.value.includes(String(key))) ratioMode.value = String(key)
}

function handleQualitySelect(key: string | number) {
  if (props.expandQualities?.includes(String(key))) expandQuality.value = String(key)
}

function applyExpandRatio() {
  if (!isExpand.value) return
  fixedNumber.value = ratioNumber.value
  fixed.value = true
  nextTick(() => {
    try { cropperRef.value?.goAutoCrop?.(autoCropWidth.value, autoCropHeight.value) } catch {}
  })
}

watch(() => ratioMode.value, () => {
  if (!props.show) return
  applyExpandRatio()
})

function getHandleTypeFromEventTarget(target: EventTarget | null) {
  if (!target || !(target instanceof HTMLElement)) return null
  const point = target.closest('.crop-point') as HTMLElement | null
  if (point) {
    if (point.classList.contains('point1') || point.classList.contains('point3') || point.classList.contains('point6') || point.classList.contains('point8')) {
      return 'corner'
    }
    return 'edge'
  }
  const line = target.closest('.crop-line')
  if (line) return 'edge'
  return null
}

function setFixedByCurrentCrop() {
  const cropper = cropperRef.value
  let w = Number(cropper?.cropW || 0)
  let h = Number(cropper?.cropH || 0)
  if (!(w > 0 && h > 0)) {
    const [rw, rh] = ratioNumber.value
    w = rw
    h = rh
  }
  fixedNumber.value = [Math.max(1, w), Math.max(1, h)]
  fixed.value = true
}

function clearFixed() {
  fixed.value = false
}

function onCropperPointerDown(e: MouseEvent | TouchEvent) {
  if (isExpand.value) return
  const type = getHandleTypeFromEventTarget(e.target)
  if (!type) return
  if (type === 'corner') setFixedByCurrentCrop()
  else clearFixed()
  window.addEventListener('mouseup', clearFixed, { once: true })
  window.addEventListener('touchend', clearFixed, { once: true })
  window.addEventListener('touchcancel', clearFixed, { once: true })
}

const modalStyle = computed(() => {
  const maxW = Math.min(window.innerWidth * 0.96, 1100)
  const maxH = Math.min(window.innerHeight * 0.82, 760)
  const aspect = Math.max(0.1, Number(imageAspect.value || 1))
  if (isExpand.value) {
    let width = Math.min(maxW, 720)
    let height = Math.min(maxH, 520)
    const scale = Math.min(1, maxW / Math.max(1, width), maxH / Math.max(1, height))
    width = Math.max(200, width * scale)
    height = Math.max(200, height * scale)
    return { width: `${Math.round(width)}px`, height: `${Math.round(height)}px` }
  }
  let width = imageSize.value.width || 0
  let height = imageSize.value.height || 0
  if (!(width > 0 && height > 0)) {
    width = maxW
    height = width / aspect
  }
  if (width > maxW || height > maxH) {
    const scale = Math.min(maxW / Math.max(1, width), maxH / Math.max(1, height))
    width = width * scale
    height = height * scale
  }
  return { width: `${Math.round(width)}px`, height: `${Math.round(height)}px` }
})

const modalWidth = computed(() => Number(String(modalStyle.value.width || '0').replace('px', '')) || 0)
const modalHeight = computed(() => Number(String(modalStyle.value.height || '0').replace('px', '')) || 0)

function readImageSize(blob: Blob) {
  return new Promise<{ width: number; height: number }>((resolve) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      const width = img.naturalWidth || img.width || 0
      const height = img.naturalHeight || img.height || 0
      URL.revokeObjectURL(url)
      resolve({ width, height })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve({ width: 0, height: 0 })
    }
    img.src = url
  })
}

async function confirmCrop() {
  if (!canConfirm.value || loading.value) return
  loading.value = true
  try {
    const cropper = cropperRef.value
    if (!cropper?.getCropBlob) throw new Error('cropper-not-ready')
    cropper.getCropBlob(async (blob: Blob | null) => {
      if (!blob) {
        try { (window as any).$message?.error?.(t('canvas.cropper.cropFailed')) } catch {}
        loading.value = false
        return
      }
      const size = await readImageSize(blob)
      const ratio = ratioMode.value
      emit('confirm', {
        blob,
        info: {
          ratio,
          ratioMode: ratioMode.value,
          outputType: outputType.value,
          outputQuality: outputQuality.value,
          width: size.width,
          height: size.height,
          sourceTitle: props.title || '',
          mode: props.mode || 'crop',
          expandQuality: expandQuality.value,
        },
      })
      loading.value = false
    })
  } catch {
    loading.value = false
  }
}
</script>

<template>
  <NModal :show="show" preset="card" :mask-closable="true" :show-close="false" class="cropper-modal" :style="modalStyle" :content-style="{ padding: '0', overflow: 'visible' }" :header-style="{ display: 'none' }" @update:show="(v:boolean)=>emit('update:show', v)">
    <div class="relative h-full" @mousedown.capture="onCropperPointerDown" @touchstart.capture="onCropperPointerDown">
      <div class="relative h-full overflow-hidden rounded-xl bg-black flex items-center justify-center">
        <div v-if="!innerSrc" class="text-gray-400 text-sm">{{ t('canvas.cropper.noImage') }}</div>
        <VueCropper
          v-else
          ref="cropperRef"
          :img="innerSrc"
          :auto-crop="true"
          :auto-crop-width="autoCropWidth"
          :auto-crop-height="autoCropHeight"
          :fixed="fixed"
          :fixed-number="fixedNumber"
          :output-type="outputType"
          :output-size="outputQuality"
          :can-move="isExpand"
          :can-scale="isExpand"
          :center-box="!isExpand"
          :fill-color="isExpand ? '#fff' : ''"
          :mode="isExpand ? '50%' : 'contain'"
          :info="!isExpand"
          class="w-full h-full"
        />
        <div v-if="loading" class="absolute inset-0 bg-black flex items-center justify-center">
          <NSpin size="large" />
        </div>
      </div>
      <div class="absolute left-1/2 top-full mt-3 -translate-x-1/2 flex items-center gap-2">
        <button class="w-[120px] h-9 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] transition-colors flex items-center justify-center gap-1 shadow-md text-sm text-white" @click="close">
          <SvgIcon icon="tabler:x" class="text-white text-base" />
          <span>{{ t('canvas.nodes.cancel') }}</span>
        </button>
        <NDropdown trigger="click" :options="ratioDropdownOptions" @select="handleRatioSelect">
          <button class="w-[120px] h-9 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] transition-colors flex items-center justify-center gap-1 shadow-md text-sm text-white">
            <SvgIcon icon="tabler:aspect-ratio" class="text-white text-base" />
            <span>{{ isExpand ? ratioMode : t('canvas.cropper.ratio') }}</span>
          </button>
        </NDropdown>
        <NDropdown v-if="isExpand" trigger="click" :options="qualityOptions" @select="handleQualitySelect">
          <button class="w-[90px] h-9 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] transition-colors flex items-center justify-center gap-1 shadow-md text-sm text-white">
            <SvgIcon icon="tabler:sparkles" class="text-white text-base" />
            <span>{{ expandQuality }}</span>
          </button>
        </NDropdown>
        <button
          class="w-[120px] h-9 rounded-full bg-[#edcf83] hover:bg-[#edcf83]/80 flex items-center justify-center gap-1 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-lg text-sm text-black"
          :disabled="!canConfirm || loading"
          @click="confirmCrop"
        >
          <SvgIcon icon="tabler:check" class="text-black text-base" />
          <span>{{ isExpand ? t('canvas.cropper.confirmExpand') : t('canvas.cropper.confirmCrop') }}</span>
        </button>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
:deep(.cropper-modal .n-card) {
  border: none;
  box-shadow: none;
  background: transparent;
}
:deep(.cropper-modal .n-card-header) {
  display: none;
}
:deep(.cropper-modal .n-card__content) {
  overflow: visible;
}
</style>
