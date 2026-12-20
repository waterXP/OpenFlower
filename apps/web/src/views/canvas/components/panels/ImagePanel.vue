<script setup lang="ts">
import ModelsellSupplierSelect from '@/components/creation/ModelsellSupplierSelect.vue'
import { ref, computed, watch, h, onMounted, onBeforeUnmount } from 'vue'
import { NInput, NSelect, NButton, NPopover, NInputNumber, NSlider } from 'naive-ui'
import PromptPresetSelect from '@/components/prompt/PromptPresetSelect.vue'
import FocusPromptInput from './../prompt/FocusPromptInput.vue'
import { useAuthStore } from '@/store'
import { t } from '@/locales'
import { useFocusEdit, type FocusChip } from '../../composables/useFocusEdit'
import { fetchModelDisplayConfig, type ModelDisplayConfig } from '@/api/modelDisplayConfig'
import { pastePlainText } from '../../utils/pastePlainText'
import { resolveLobeIconUrl } from '@/utils/lobeIcon'
import { createSeedreamImageOptions, isDolaSeedreamModel, isNanoBananaImageModel, isSeedream55, isSeedreamImageModel, SEEDREAM_55_MODEL, type SeedreamImageOptions } from '@/views/image/imageModelCatalog'

import GptImage26OptionsPanel from '@/views/image/GptImage26Options.vue'
import { createGptImage26Options, isGptImage26Model, type GptImage26Options } from '@/views/image/gptImage26Options'

import SeedreamAdvancedOptions from '@/views/image/SeedreamAdvancedOptions.vue'

type ModelOption = { label: string; value: string; icon?: string; desc?: string; deduct?: number; eta?: string; priceLabel?: string; capabilities?: Record<string, any> }
type MediaMentionOption = { token: string; label: string; mediaType: 'image' | 'video' | 'audio'; url: string; index: number; sourceNodeId?: string; title?: string }

const props = defineProps<{ activeId: string | null; pos: { x: number; y: number } | null; prompt: string; mode: string; scale: string; size: string; background?: string; quantity?: number; seedreamOptions?: Partial<SeedreamImageOptions>; gptImage26Options?: Partial<GptImage26Options>; modelOptions?: ModelOption[]; refImages: string[]; styleRefImages?: string[]; charRefImages?: string[]; omniRefImages?: string[]; refWeightIw?: number; styleWeightSw?: number; charWeightCw?: number; omniWeightOw?: number; textRefs?: Array<{ id: string; label: string; content: string }>; isLoading: boolean; readonly?: boolean; embedded?: boolean; focusRefs?: FocusChip[]; mediaMentionOptions?: MediaMentionOption[]; referencedImageIndices?: number[]; canvasId?: string; refreshBalance?: () => void | Promise<void> }>()
const emit = defineEmits<{ (e: 'update:gptImage26Options', v: GptImage26Options): void; (e: 'update:seedreamOptions', v: SeedreamImageOptions): void; (e: 'update:prompt', v: string): void; (e: 'update:mode', v: string): void; (e: 'update:scale', v: string): void; (e: 'update:size', v: string): void; (e: 'update:background', v: string): void; (e: 'update:quantity', v: number): void; (e: 'update:refWeightIw', v: number): void; (e: 'update:styleWeightSw', v: number): void; (e: 'update:charWeightCw', v: number): void; (e: 'update:omniWeightOw', v: number): void; (e: 'send'): void; (e: 'stop'): void; (e: 'drag-start', payload: { group: 'ref'|'style'|'char'|'omni'; index: number; url: string }): void; (e: 'drop', payload: { group: 'ref'|'style'|'char'|'omni'; index?: number }): void; (e: 'reorder-ref', payload: { group: 'ref'; urls: string[] }): void; (e: 'remove-ref', payload: { group: 'ref'|'style'|'char'|'omni'; url: string }): void; (e: 'preview', url: string): void; (e: 'prompt-blur'): void; (e: 'text-drag-start', i: number): void; (e: 'text-drop', i: number): void; (e: 'enter-focus-pick'): void; (e: 'enter-inpaint-pick'): void; (e: 'update:focusRefs', val: FocusChip[]): void; (e: 'media-mention', option: MediaMentionOption): void }>()

// ── 焦点编辑 ──
const { isPickingMode, removeChip, exitPickingMode } = useFocusEdit()

// ── 局部重绘 ──
import { useInpaintEdit } from '@/views/canvas/composables/useInpaintEdit'
const inpaintEdit = useInpaintEdit()

// 支持「图 + 文 → 图编辑」的模型白名单。
// 排除：MJ/Niji（走代理）、flux/flux-dev/flux-pro（纯文生图，body.image 报错）、gpt-image/gpt-image-1.5（老版本，参考图支持不稳）
const INPAINT_CAPABLE_MODELS = [
  'flux-kontext-pro', 'flux-kontext-max',
  'qwen-image-edit',
  'nano-banana', 'nano-banana-pro',
  'gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst',
] as const
const isInpaintCapableModel = computed(() => {
  const m = String(props.mode || '').toLowerCase()
  if (isGptImage26Model(m)) return true
  if ((INPAINT_CAPABLE_MODELS as readonly string[]).includes(m)) return true
  if (m.startsWith('qwen-image-2.0')) return true
  if (m.startsWith('seedream') || isSeedreamImageModel(m) || isNanoBananaImageModel(m)) return true
  return false
})
const inpaintBtnTitle = computed(() => {
  if (!isInpaintCapableModel.value) return '当前模型不支持图编辑，请切换到 Kontext / Qwen Image / Nano-banana / Seedream / GPT Image 2 等'
  if (isPickingMode.value) return '焦点编辑进行中，无法同时开启局部重绘'
  if (inpaintEdit.isPickingMode.value) return '点击退出局部重绘框选'
  if (inpaintEdit.area.value) return '点击重新框选'
  return '点击在图片上框选要重绘的区域'
})
const focusBtnTitle = computed(() => {
  if (inpaintEdit.isPickingMode.value) return '局部重绘进行中，无法同时开启焦点编辑'
  return isPickingMode.value ? '点击退出焦点编辑' : '点击开启焦点编辑'
})
function onClickInpaint() {
  if (inpaintEdit.isPickingMode.value) {
    inpaintEdit.exitPickingMode()
    return
  }
  emit('enter-inpaint-pick')
}

/** 清空局部重绘选区(同时触发 useInpaintEdit.clearArea -> 持久层 inpaintState 也会被清) */
function onClearInpaint() {
  inpaintEdit.clearArea()
}

/** 缩略图样式：用 CSS background 直接显示源图选区局部，绕开 CORS 限制 */
const inpaintThumbStyle = computed(() => {
  const a = inpaintEdit.area.value
  const url = inpaintEdit.selectedSourceUrl.value
  const W = inpaintEdit.sourceImageWidth.value
  const H = inpaintEdit.sourceImageHeight.value
  if (!a || !url || !W || !H || !a.w || !a.h) return null
  // 让选区按 cover 模式铺满 thumb（按较大比例放大，保持纵横比）
  const thumbSize = 34
  const scale = Math.max(thumbSize / a.w, thumbSize / a.h)
  return {
    backgroundImage: `url("${url}")`,
    backgroundRepeat: 'no-repeat',
    backgroundSize: `${W * scale}px ${H * scale}px`,
    backgroundPosition: `-${a.x * scale}px -${a.y * scale}px`,
  } as Record<string, string>
})


// 稳定空数组引用：防止 focusRefs 为空时每次渲染创建新 [] 导致 FocusPromptInput watch 死循环
const EMPTY_CHIPS: FocusChip[] = []

// ref 转发：允许外部通过 ImagePanel 命令式调用 FocusPromptInput 的方法
const focusPromptInputRef = ref<InstanceType<typeof FocusPromptInput> | null>(null)


const authStore = useAuthStore()
const globalConfig = computed<Readonly<Record<string, unknown>>>(() => authStore.globalConfig || {})
function toNum(v: unknown, d = 0) { const n = Number(v); return isNaN(n) ? d : n }

// 5 个 flux 系列模型不展示尺寸/比例控件，提交时也不传 size/scale
const FLUX_FAMILY = ['flux', 'flux-dev', 'flux-pro', 'flux-kontext-max', 'flux-kontext-pro'] as const
const isGptImage26 = computed(() => isGptImage26Model(props.mode))
const gptImage26OptionsResolved = computed(() => createGptImage26Options(props.gptImage26Options))
const isGptImage2Family = computed(() => ['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst'].includes(props.mode))
const isFluxFamily = computed(() => FLUX_FAMILY.includes(props.mode as any))
const isSeedreamFamily = computed(() => isSeedreamImageModel(props.mode))
const seedream55Sizes = ['1K', '1.5K', '2K']
const isNanoBananaFamily = computed(() => isNanoBananaImageModel(props.mode))
const latestImageEditCapabilities = { supportsStyleRef: false, supportsCharacterRef: false, supportsOmniRef: false }
const seedream50Capabilities = {
  ...latestImageEditCapabilities,
  ratios: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'],
  sizes: ['2K', '1.5K', '1K'], maxRefImages: 10,
}
const nanoBanana21Capabilities = {
  ...latestImageEditCapabilities,
  ratios: ['1:1', '1:4', '1:8', '2:3', '3:2', '3:4', '4:1', '4:3', '4:5', '5:4', '8:1', '9:16', '16:9', '21:9'],
  sizes: ['1K', '2K', '4K'], maxRefImages: 14,
}
const defaultModelOptions = computed<ModelOption[]>(() => [
  ...(['sunburst', 'flare'] as const).map(name => ({ label: `GPT Image 2.6 ${name === 'sunburst' ? 'Sunburst' : 'Flare'}`, value: `gpt-image-2.6-${name}`, desc: '支持图片生成、编辑、GIF 与 SVG。', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/openai.png', deduct: toNum(globalConfig.value.imgGptImage2Price, 2), capabilities: { ...latestImageEditCapabilities, hideRatio: true, hideSize: true, maxRefImages: 16 } })),
  { label: 'Midjourney V7', value: 'midjourney', desc: '适合宏大场景，真实感强', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/midjourney.png', deduct: toNum(globalConfig.value.fastDrawingMjPrice, 2), eta: '2min' },
  { label: 'Niji V7', value: 'niji', desc: '擅长卡通风格的模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/midjourney.png', deduct: toNum(globalConfig.value.fastDrawingMjPrice, 1), eta: '1min' },
  { label: 'Nano Banana 2.1', value: 'gemini-nano-banana-2.1', desc: 'Google 图像生成与编辑模型，支持多图参考。', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/google-color.png', deduct: toNum(globalConfig.value.imgNanoBanana21Price, 1), eta: '1min', capabilities: nanoBanana21Capabilities },
  { label: 'Seedream 5.5', value: SEEDREAM_55_MODEL, desc: '文生图、10 张参考图编辑与透明 PNG，最高 2K', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.imgSeedream55Price, 1), eta: '2min', capabilities: seedream50Capabilities },
  { label: 'Seedream 5.0 Flash', value: 'dola-seedream-5-0-flash-260915', desc: '即梦 5.0 Flash，支持图像生成与编辑。', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.imgSeedream50FlashPrice, 2), eta: '1min', capabilities: seedream50Capabilities },
  { label: 'Seedream 5.0 Pro', value: 'dola-seedream-5-0-pro-260628', desc: '即梦 5.0 Pro，支持多图参考与图像编辑。', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.imgSeedream50ProPrice, 2), eta: '2min', capabilities: seedream50Capabilities },
  { label: '即梦5.0-Seedream', value: 'doubao-seedream-5-0', desc: '即梦最新旗舰图像模型，画质与语义理解全面升级。', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.imgSeedream50Price, 2), eta: '2min' },
  { label: '即梦4.5-Seedream', value: 'doubao-seedream-4-5-251128', desc: '编辑更加可控，并使概念艺术和设计更具创造力。', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.imgSeedream45Price, 2), eta: '2min' },
  { label: '即梦4.0-Seedream', value: 'seedream', desc: '字节旗下最强图片编辑模型，支持中文', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.imgSeedream40Price, 2), eta: '2min' },
  { label: 'Nano Banana 2', value: 'nano-banana', desc: '最新版的gemini-3.1-flash-image版本', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/google-color.png', deduct: toNum(globalConfig.value.imgNanoBananaPrice, 1), eta: '1min' },
  { label: 'Nano Banana Pro', value: 'nano-banana-pro', desc: 'Nano-banana Pro 高清/专业版', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/google-color.png', deduct: toNum(globalConfig.value.imgNanoBananaProPrice, 2), eta: '1min' },
  { label: 'Qwen Image', value: 'qwen-image', desc: '阿里最强大的图片编辑模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/qwen-color.png', deduct: toNum(globalConfig.value.imgQwenImagePrice, 1), eta: '1min' },
  { label: 'Qwen Image 2.0', value: 'qwen-image-2.0', desc: '阿里 Qwen Image 2.0 生图模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/qwen-color.png', deduct: toNum(globalConfig.value.imgQwenImage2Price, 1), eta: '1min' },
  { label: 'Qwen Image 2.0 Pro', value: 'qwen-image-2.0-pro', desc: '阿里 Qwen Image 2.0 Pro 专业版', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/qwen-color.png', deduct: toNum(globalConfig.value.imgQwenImage2ProPrice, 1), eta: '1min' },
  { label: 'GPT Image 1.5', value: 'gpt-image-1.5', desc: 'OpenAI 最先进的图象生成模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/openai.png', deduct: toNum(globalConfig.value.imgGptImagePrice, 2), eta: '2min' },
  { label: 'GPT Image 2.0', value: 'gpt-image-2', desc: 'OpenAI 最新一代图象模型，支持参考图', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/openai.png', deduct: toNum(globalConfig.value.imgGptImage2Price, 2), eta: '2min' },
  { label: 'Flux', value: 'flux', desc: '文本生成精美图像', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/flux.png', deduct: toNum(globalConfig.value.imgFluxPrice, 1), eta: '1min' },
  { label: 'Flux Dev', value: 'flux-dev', desc: '多样化风格，支持文字生成', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/flux.png', deduct: toNum(globalConfig.value.imgFluxDev11Price, 1), eta: '1min' },
  { label: 'Flux Pro', value: 'flux-pro', desc: '专业级人物与面孔生成', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/flux.png', deduct: toNum(globalConfig.value.imgFluxPro11Price, 2), eta: '2min' },
  { label: 'Flux Kontext Max', value: 'flux-kontext-max', desc: '最强大的图片编辑模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/flux.png', deduct: toNum(globalConfig.value.imgFluxKontextMaxPrice, 3), eta: '3min' },
  { label: 'Flux Kontext Pro', value: 'flux-kontext-pro', desc: '最强大的图片编辑模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/flux.png', deduct: toNum(globalConfig.value.imgFluxKontextProPrice, 2), eta: '2min' },
])
const remoteModelConfigs = ref<ModelDisplayConfig[]>([])
const modelOptionsFromConfig = computed<ModelOption[]>(() => {
  const base = props.modelOptions && props.modelOptions.length ? props.modelOptions : defaultModelOptions.value
  if (!remoteModelConfigs.value.length) return authStore.userInfo.km ? [] : base
  const byValue = new Map(base.map((item) => [item.value, item]))
  return remoteModelConfigs.value
    .map((cfg) => {
      const old = byValue.get(cfg.model)
      return {
        ...old,
        label: cfg.displayName || old?.label || cfg.model,
        value: cfg.model,
        icon: resolveLobeIconUrl(cfg.icon) || old?.icon,
        desc: cfg.description || old?.desc,
        capabilities: cfg.capabilities || old?.capabilities,
      }
    })
    .filter(Boolean) as ModelOption[]
})
const modelOptionsResolved = computed<ModelOption[]>(() => authStore.userInfo.km || modelOptionsFromConfig.value.length ? modelOptionsFromConfig.value : (props.modelOptions && props.modelOptions.length ? props.modelOptions : defaultModelOptions.value))
const selectedModel = computed<ModelOption | null>(() => modelOptionsResolved.value.find((option) => option.value === props.mode) || null)
const kmMissing = computed(() => !!authStore.userInfo.km && !selectedModel.value)
const kmModelHint = computed(() => authStore.userInfo.km?.unavailable ? '模型目录暂不可查' : modelOptionsResolved.value.length ? '请选择可用模型' : '暂无可用模型')
const selectedCapabilities = computed<Record<string, any>>(() => selectedModel.value?.capabilities || {})
const seedreamOptionsResolved = computed(() => createSeedreamImageOptions(props.mode, props.seedreamOptions))
const isLayerDecomposition = computed(() => isDolaSeedreamModel(props.mode) && seedreamOptionsResolved.value.layerDecomposition)
const hideRatio = computed(() => isGptImage26.value || selectedCapabilities.value.hideRatio === true || isLayerDecomposition.value)
const hideSize = computed(() => isGptImage26.value || selectedCapabilities.value.hideSize === true)

const finalPrice = computed(() => {
  const base = selectedModel.value?.deduct || 0
  const qty = isGptImage26.value ? gptImage26OptionsResolved.value.n : (props.quantity || 1)
  return base * qty
})

const showModelList = ref(false)
// const selectedModelMeta = computed<ModelMeta[]>(() => {
//   const current = selectedModel.value
//   if (!current) {
//     return []
//   }
//   const meta: ModelMeta[] = []
//   if (current.desc) {
//     meta.push({ label: t('canvas.nodes.description'), value: current.desc })
//   }
//   if (typeof current.deduct === 'number') {
//     meta.push({ label: t('canvas.nodes.consume'), value: current.deduct === 0 ? t('canvas.nodes.free') : `x${current.deduct}` })
//   }
//   if (current.eta) {
//     meta.push({ label: t('canvas.nodes.duration'), value: current.eta })
//   }
//   return meta
// })

// const isMidjourney = computed(() => props.mode === 'Midjourney')
// const isNiji = computed(() => props.mode === 'niji')
const styleRefs = computed(() => props.styleRefImages || [])
const charRefs = computed(() => props.charRefImages || [])
const omniRefs = computed(() => props.omniRefImages || [])
const showMjRefSections = computed(() => !!(props.refImages.length || styleRefs.value.length || charRefs.value.length || omniRefs.value.length))
const maxRefImages = computed(() => Math.max(0, Number(selectedCapabilities.value.maxRefImages ?? 5)))
const supportsStyleRef = computed(() => selectedCapabilities.value.supportsStyleRef !== false)
const supportsCharacterRef = computed(() => selectedCapabilities.value.supportsCharacterRef !== false)
const supportsOmniRef = computed(() => selectedCapabilities.value.supportsOmniRef !== false)
const refWeightIwVal = computed(() => typeof props.refWeightIw === 'number' ? props.refWeightIw : 1)
const styleWeightSwVal = computed(() => typeof props.styleWeightSw === 'number' ? props.styleWeightSw : 0)
const charWeightCwVal = computed(() => typeof props.charWeightCw === 'number' ? props.charWeightCw : 0)
const omniWeightOwVal = computed(() => typeof props.omniWeightOw === 'number' ? props.omniWeightOw : 0)
const showRefWeight = ref(false)
const showStyleWeight = ref(false)
const showCharWeight = ref(false)
const showOmniWeight = ref(false)
const refWeightActive = computed(() => refWeightIwVal.value !== 1)
const styleWeightActive = computed(() => styleWeightSwVal.value !== 0)
const charWeightActive = computed(() => charWeightCwVal.value !== 0)
const omniWeightActive = computed(() => omniWeightOwVal.value !== 0)
const referencedImageSet = computed(() => new Set((props.referencedImageIndices || []).map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)))
const imageProtectedPromptTokens = computed(() => {
  const tokens = (props.mediaMentionOptions || [])
    .map((it) => `@${String(it?.token || '').trim()}`)
    .filter((token) => token.length > 1)
  return Array.from(new Set(tokens))
})
function refThumbClass(index: number) {
  return referencedImageSet.value.has(index + 1)
    ? '!border-[#edcf83] ring-2 ring-[#edcf83]/60 shadow-[0_0_10px_rgba(237,207,131,0.35)]'
    : 'border-white/20'
}
function refTitle(index: number) {
  return `图${index + 1} · 拖拽排序 · 双击预览`
}

type RefPointerSortState = {
  pointerId: number
  url: string
  startX: number
  moved: boolean
  urls: string[]
  container: HTMLElement | null
}
const refSortOrder = ref<string[] | null>(null)
const refPointerSort = ref<RefPointerSortState | null>(null)
const isRefSortEditing = computed(() => !!refPointerSort.value)
const activeRefSortUrl = computed(() => refPointerSort.value?.url || '')
const sortedRefImages = computed(() => refSortOrder.value || props.refImages || [])
const sortedRefImagesLimited = computed(() => sortedRefImages.value)

function moveItem(list: string[], from: number, to: number) {
  const next = [...list]
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

function getPointerTargetIndex(container: HTMLElement | null, clientX: number, count: number) {
  if (!container || count <= 1) return 0
  const items = Array.from(container.querySelectorAll<HTMLElement>('[data-ref-sort-item="true"]'))
  if (!items.length) return 0
  for (let i = 0; i < items.length; i++) {
    const rect = items[i].getBoundingClientRect()
    if (clientX < rect.left + rect.width / 2) return i
  }
  return Math.min(count - 1, items.length - 1)
}

function cleanupRefPointerSort(commit = false) {
  const state = refPointerSort.value
  window.removeEventListener('pointermove', onRefPointerMove)
  window.removeEventListener('pointerup', onRefPointerUp)
  window.removeEventListener('pointercancel', onRefPointerCancel)
  refPointerSort.value = null
  if (commit && state && state.moved && refSortOrder.value) {
    const next = [...refSortOrder.value]
    const prev = props.refImages || []
    if (JSON.stringify(next) !== JSON.stringify(prev)) {
      emit('reorder-ref', { group: 'ref', urls: next })
    }
  }
  window.setTimeout(() => { refSortOrder.value = null }, 0)
}

function onRefPointerMove(e: PointerEvent) {
  const state = refPointerSort.value
  if (!state || e.pointerId !== state.pointerId) return
  const dx = Math.abs(e.clientX - state.startX)
  if (dx > 3) state.moved = true
  if (!state.moved) return
  e.preventDefault()
  const current = refSortOrder.value || state.urls
  const from = current.indexOf(state.url)
  const to = getPointerTargetIndex(state.container, e.clientX, current.length)
  if (from >= 0 && to >= 0 && from !== to) {
    const next = moveItem(current, from, to)
    refSortOrder.value = next
    state.urls = next
  }
}

function onRefPointerUp(e: PointerEvent) {
  const state = refPointerSort.value
  if (!state || e.pointerId !== state.pointerId) return
  cleanupRefPointerSort(true)
}

function onRefPointerCancel() {
  cleanupRefPointerSort(false)
}

function onRefItemPointerDown(e: PointerEvent, index: number, url: string) {
  if (props.readonly || e.button !== 0) return
  const target = e.target as HTMLElement | null
  if (target?.closest('button')) return
  const container = (e.currentTarget as HTMLElement | null)?.closest('[data-ref-sort-list="image-ref"]') as HTMLElement | null
  const urls = [...(props.refImages || [])]
  if (urls.length <= 1 || urls[index] !== url) return
  e.stopPropagation()
  refSortOrder.value = urls
  refPointerSort.value = { pointerId: e.pointerId, url, startX: e.clientX, moved: false, urls, container }
  try { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId) } catch {}
  window.addEventListener('pointermove', onRefPointerMove, { passive: false })
  window.addEventListener('pointerup', onRefPointerUp)
  window.addEventListener('pointercancel', onRefPointerCancel)
}

onBeforeUnmount(() => cleanupRefPointerSort(false))

function appendPromptPreset(v: string, mode?: 'append' | 'replace') {
  if (mode === 'replace') {
    emit('update:prompt', v)
    return
  }
  const current = String(props.prompt || '').trim()
  emit('update:prompt', `${current ? `${current} ` : ''}${v}`)
}

function selectModel(value: string) {
  if (props.readonly) { showModelList.value = false; return }
  if (value === props.mode) {
    showModelList.value = false
    return
  }
  emit('update:mode', value)
  showModelList.value = false
}

const bananaBaseScale = [
  { label: '1:1', value: '1:1' },
  { label: '3:2', value: '3:2' },
  { label: '2:3', value: '2:3' },
  { label: '3:4', value: '3:4' },
  { label: '4:3', value: '4:3' },
  { label: '9:16', value: '9:16' },
  { label: '16:9', value: '16:9' },
  { label: '21:9', value: '21:9' },
]
const bananaScaleOptions = computed(() => {
  if (Array.isArray(selectedCapabilities.value.ratios) && selectedCapabilities.value.ratios.length) {
    return selectedCapabilities.value.ratios.map((value: string) => ({ label: value, value }))
  }
  if (props.mode === 'qwen-image-2.0' || props.mode === 'qwen-image-2.0-pro') {
    return bananaBaseScale.filter(o => o.value !== '3:2' && o.value !== '21:9' && o.value !== '2:3')
  }
  return bananaBaseScale
})
const bananaSizeOptions = computed(() => {
  const base = [
    { label: '1K', value: '1K' },
    { label: '2K', value: '2K' },
    { label: '4K', value: '4K' },
  ]
  if (Array.isArray(selectedCapabilities.value.sizes) && selectedCapabilities.value.sizes.length) {
    return selectedCapabilities.value.sizes.map((value: string) => ({ label: value, value }))
  }
  return base
})

const SEEDREAM_RES_MAP: Record<string, Record<string, string>> = {
  '1K': {
    '1:1': '1024x1024',
    '4:3': '1152x864',
    '3:2': '1248x832',
    '16:9': '1280x720',
    '21:9': '1512x648',
    '3:4': '864x1152',
    '2:3': '832x1248',
    '9:16': '720x1280',
  },
  '2K': {
    '1:1': '2048x2048',
    '4:3': '2304x1728',
    '3:2': '2496x1664',
    '16:9': '2560x1440',
    '21:9': '3024x1296',
    '3:4': '1728x2304',
    '2:3': '1664x2496',
    '9:16': '1440x2560',
  },
  '3K': {
    '1:1': '3072x3072',
    '4:3': '3456x2592',
    '3:2': '3744x2496',
    '16:9': '3840x2160',
    '21:9': '4536x1944',
    '3:4': '2592x3456',
    '2:3': '2496x3744',
    '9:16': '2160x3840',
  },
  '4K': {
    '1:1': '4096x4096',
    '4:3': '4694x3520',
    '3:2': '4992x3328',
    '16:9': '5404x3040',
    '21:9': '6198x2656',
    '3:4': '3520x4694',
    '2:3': '3328x4992',
    '9:16': '3040x5404',
  },
}
const seedreamQuality = ref<string>('2K')
const seedreamAspect = ref<'21:9'|'16:9'|'3:2'|'4:3'|'1:1'|'3:4'|'2:3'|'9:16'>('16:9')
function computeSeedreamSize(q: string, a: string) {
  if (isDolaSeedreamModel(props.mode) || isSeedream55(props.mode)) return q
  const qm = SEEDREAM_RES_MAP[q] || SEEDREAM_RES_MAP['2K']
  return qm[a] || qm['16:9']
}

watch(() => props.mode, (m) => {
  const ratios = selectedCapabilities.value.ratios || (isDolaSeedreamModel(m) || isSeedream55(m) ? seedream50Capabilities.ratios : bananaScaleOptions.value.map(option => option.value))
  if ((isSeedreamImageModel(m) || isNanoBananaImageModel(m)) && Array.isArray(ratios) && ratios.length && !ratios.includes(props.scale)) emit('update:scale', ratios[0])
  if (m === 'nano-banana-pro') {
    // 仅在当前 size 不在合法选项中时才纠正，避免覆盖用户已选择的合法值
    const validBananaSizes = bananaSizeOptions.value.map(o => o.value)
    if (!validBananaSizes.includes(props.size)) emit('update:size', '2K')
  }
  if (m === 'nano-banana' || m === 'gemini-nano-banana-2.1') {
    const validBananaSizes = bananaSizeOptions.value.map(o => o.value)
    if (!validBananaSizes.includes(props.size)) emit('update:size', '1K')
  }
  if (m === 'qwen-image-2.0' || m === 'qwen-image-2.0-pro') {
    if (props.scale === '3:2' || props.scale === '21:9' || props.scale === '2:3') {
      emit('update:scale', '1:1')
    }
  }
  if (isSeedream55(m)) {
    seedreamQuality.value = seedream55Sizes.includes(props.size) ? props.size : '2K'
    if (props.size !== seedreamQuality.value) emit('update:size', seedreamQuality.value)
    return
  }
  if (isSeedreamImageModel(m)) {
    if (isDolaSeedreamModel(m)) {
      const validSizes = isLayerDecomposition.value ? ['auto', '1K', '1.5K', '2K'] : ['1K', '1.5K', '2K']
      seedreamQuality.value = validSizes.includes(props.size) ? props.size : (isLayerDecomposition.value ? 'auto' : '2K')
      if (!validSizes.includes(props.size)) emit('update:size', seedreamQuality.value)
      return
    }
    const qualities = selectedCapabilities.value.sizes || (m === 'doubao-seedream-5-0' ? ['2K', '3K'] : m === 'doubao-seedream-4-5-251128' ? ['2K', '4K'] : ['1K', '2K', '4K'])
    if (!qualities.includes(seedreamQuality.value)) seedreamQuality.value = qualities.includes('2K') ? '2K' : qualities[0]
    // 仅在当前 size 不是合法的 seedream 像素尺寸时才纠正
    const allSeedreamSizes = Object.values(SEEDREAM_RES_MAP).flatMap(qm => Object.values(qm))
    if (!allSeedreamSizes.includes(props.size)) {
      emit('update:size', computeSeedreamSize(seedreamQuality.value, seedreamAspect.value))
    }
    // 如果切换到5.0且当前是1K或4K，自动切换到2K
    if (m === 'doubao-seedream-5-0' && (seedreamQuality.value === '1K' || seedreamQuality.value === '4K')) {
      seedreamQuality.value = '2K'
      emit('update:size', computeSeedreamSize('2K', seedreamAspect.value))
    }
    // 如果切换到4.5且当前是1K，自动切换到2K
    if (m === 'doubao-seedream-4-5-251128' && seedreamQuality.value === '1K') {
      seedreamQuality.value = '2K'
      emit('update:size', computeSeedreamSize('2K', seedreamAspect.value))
    }
  }
}, { immediate: true })

const promptExtraEl = ref<HTMLElement | null>(null)
const promptExtraElOld = ref<HTMLElement | null>(null)
const isEditingExtra = ref(false)
const baseMerged = computed(() => (props.textRefs || []).map((t) => String(t.content || '').trim()).filter(Boolean).join(' '))
function getExtraFromPrompt(prompt: string) {
  const base = String(baseMerged.value || '')
  if (!base) return String(prompt || '')
  if (String(prompt || '').startsWith(base)) return String(prompt || '').slice(base.length).trimStart()
  return String(prompt || '')
}
function syncExtraText() {
  if (isEditingExtra.value) return
  const extra = getExtraFromPrompt(String(props.prompt || ''))
  if (promptExtraEl.value) promptExtraEl.value.textContent = extra
  if (promptExtraElOld.value) promptExtraElOld.value.textContent = extra
}
function onExtraInput() {
  const extra = String(promptExtraEl.value?.textContent || '').trim()
  const merged = [String(baseMerged.value || '').trim(), extra].filter((v) => v).join(' ')
  emit('update:prompt', merged)
}
function onExtraInputOld() {
  const extra = String(promptExtraElOld.value?.textContent || '').trim()
  const merged = [String(baseMerged.value || '').trim(), extra].filter((v) => v).join(' ')
  emit('update:prompt', merged)
}

watch([() => props.prompt, () => props.textRefs], () => { syncExtraText() }, { deep: true, flush: 'post', immediate: true })

onMounted(() => {
  syncExtraText()
  fetchModelDisplayConfig('image')
    .then((res: any) => {
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : [])
      remoteModelConfigs.value = list
    })
    .catch(() => {})
})

// Seedream: quality + aspect → resolution
// base 只含 4.0/4.5 公共选项，3K 是 5.0 专属
const seedreamQualityOptionsBase = [
  { label: '1K', value: '1K' },
  { label: '2K', value: '2K' },
  { label: '4K', value: '4K' },
]
const seedreamQualityOptions = computed(() => {
  if (isSeedream55(props.mode)) return seedream55Sizes.map(value => ({ label: value, value }))
  if (isLayerDecomposition.value) {
    return [{ label: '原图尺寸', value: 'auto' }, ...(selectedCapabilities.value.sizes || seedream50Capabilities.sizes).map((value: string) => ({ label: value, value }))]
  }
  if (Array.isArray(selectedCapabilities.value.sizes) && selectedCapabilities.value.sizes.length) {
    return selectedCapabilities.value.sizes.map((value: string) => ({ label: value, value }))
  }
  if (isDolaSeedreamModel(props.mode)) {
    return ['2K', '1.5K', '1K'].map(value => ({ label: value, value }))
  }
  // 即梦5.0只支持2K和3K
  if (props.mode === 'doubao-seedream-5-0') {
    return [{ label: '2K', value: '2K' }, { label: '3K', value: '3K' }]
  }
  // 即梦4.5支持2K和4K，不显示1K选项
  if (props.mode === 'doubao-seedream-4-5-251128') {
    return seedreamQualityOptionsBase.filter(opt => opt.value !== '1K')
  }
  // 即梦4.0支持 1K/2K/4K
  return seedreamQualityOptionsBase
})
const seedreamAspectOptions = [
  { label: '21:9', value: '21:9' },
  { label: '16:9', value: '16:9' },
  { label: '3:2', value: '3:2' },
  { label: '4:3', value: '4:3' },
  { label: '1:1', value: '1:1' },
  { label: '3:4', value: '3:4' },
  { label: '2:3', value: '2:3' },
  { label: '9:16', value: '9:16' },
]
const seedreamAspectOptionsResolved = computed(() => {
  if (Array.isArray(selectedCapabilities.value.ratios) && selectedCapabilities.value.ratios.length) {
    return selectedCapabilities.value.ratios.map((value: string) => ({ label: value, value }))
  }
  return seedreamAspectOptions
})

function deriveSeedreamFromSize(size: string) {
  const val = String(size || '')
  // 优先匹配标签值 (2K, 3K 等)
  const validLabels = seedreamQualityOptions.value.map(option => option.value)
  if (validLabels.includes(val)) { seedreamQuality.value = val as any; return }
  // 兼容旧数据：匹配像素值
  const lower = val.toLowerCase()
  for (const q of Object.keys(SEEDREAM_RES_MAP)) {
    if (!validLabels.includes(q)) continue
    const mp = SEEDREAM_RES_MAP[q]
    for (const a of Object.keys(mp)) {
      if (mp[a].toLowerCase() === lower) { seedreamQuality.value = q as any; seedreamAspect.value = a as any; return }
    }
  }
}
// init seedream selects from incoming props
watch(() => props.size, (s) => { if (isSeedreamFamily.value) deriveSeedreamFromSize(String(s || '')) }, { immediate: true })
watch(() => props.scale, (sc) => { if (isSeedreamFamily.value) { const a = String(sc || ''); if (a) seedreamAspect.value = a as any } }, { immediate: true })

function updateSeedreamOptions(options: SeedreamImageOptions) {
  if (options.layerDecomposition !== seedreamOptionsResolved.value.layerDecomposition) emit('update:size', options.layerDecomposition ? 'auto' : '2K')
  emit('update:seedreamOptions', options)
}

function setSeedreamQuality(v: string) {
  seedreamQuality.value = v as any
  emit('update:size', computeSeedreamSize(String(seedreamQuality.value), String(seedreamAspect.value)))
  emit('update:scale', String(seedreamAspect.value))
}
function setSeedreamAspect(v: string) {
  seedreamAspect.value = v as any
  emit('update:size', computeSeedreamSize(String(seedreamQuality.value), String(seedreamAspect.value)))
  emit('update:scale', String(seedreamAspect.value))
}

const renderAspectLabel = (option: { label: string; value: string }) => {
  const [w, h_ratio] = String(option.value).split(':').map(Number)
  if (!w || !h_ratio) return option.label

  const maxDim = 12
  let width = maxDim
  let height = maxDim

  if (w > h_ratio) {
    height = (h_ratio / w) * maxDim
  } else {
    width = (w / h_ratio) * maxDim
  }

  return h('div', { class: 'flex items-center gap-2' }, [
    h('div', {
      style: {
        width: `${width}px`,
        height: `${height}px`,
        border: '1px solid currentColor',
        borderRadius: '1px',
        opacity: 0.8
      }
    }),
    h('span', option.label)
  ])
}

const backgroundOptions = computed(() => ['auto', 'transparent', 'opaque'].map(value => ({
  label: t(`creation.form.background_${value}`), value,
})))

const quantityOptions = [
  { label: 'x1', value: 1 },
  { label: 'x2', value: 2 },
  { label: 'x4', value: 4 },
]
const isMjOrNiji = computed(() => props.mode === 'midjourney' || props.mode === 'Midjourney' || props.mode === 'niji')
const displayQuantity = computed(() => isMjOrNiji.value ? 4 : (props.quantity || 1))
const isPromptExpanded = ref(false)
function onUpdateQuantity(v: number) {
  if (isMjOrNiji.value) return
  emit('update:quantity', v)
}

// 暴露给父组件（index.vue）的命令式接口
defineExpose({
  insertChip: (chip: FocusChip) => focusPromptInputRef.value?.insertChip(chip),
  removeChipById: (chipId: string) => focusPromptInputRef.value?.removeChipById(chipId),
})
</script>

<template>
  <!-- New Embedded Mode -->
  <div
    v-if="embedded && activeId"
    class="prompt-panel-root relative w-[600px] flex flex-col gap-3 p-1"
    :class="{ 'prompt-panel-root--expanded': isPromptExpanded }"
    :data-prompt-expanded="isPromptExpanded ? 'true' : 'false'"
  >
    <button
      class="prompt-expand-toggle"
      :class="{ active: isPromptExpanded }"
      :title="isPromptExpanded ? '收起提示词编辑区' : '展开提示词编辑区'"
      @click.stop="isPromptExpanded = !isPromptExpanded"
    >
      <SvgIcon :icon="isPromptExpanded ? 'tabler:arrows-diagonal-minimize-2' : 'tabler:arrows-diagonal'" class="w-4 h-4" />
    </button>

    <div v-if="isMjOrNiji && showMjRefSections" class="flex items-start justify-start gap-4 overflow-x-auto">
      <div class="flex flex-col gap-1 min-w-[120px]">
        <div class="flex items-center justify-between">
          <span class="text-[10px] text-gray-400">参考图</span>
        </div>
        <div class="flex items-center gap-1 nodrag nopan" data-ref-sort-list="image-ref" @dragover.prevent.stop @drop.prevent.stop="emit('drop', { group: 'ref' })">
          <div v-if="!sortedRefImages.length" class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden">
            <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <div v-for="(u,i) in sortedRefImagesLimited" :key="u" class="ref-sort-item relative group w-10 h-10 nodrag nopan" :class="{ 'ref-sort-item--editing': isRefSortEditing, 'ref-sort-item--active': activeRefSortUrl === u }" :title="refTitle(i)" data-ref-sort-item="true" @pointerdown="(e:PointerEvent)=>onRefItemPointerDown(e, i, u)" @dragstart.prevent @dblclick.stop="emit('preview',u)">
            <img :src="u" class="w-10 h-10 object-cover rounded-lg border pointer-events-none transition-all" :class="refThumbClass(i)" draggable="false" />
            <span class="absolute left-0 bottom-0 rounded-tr bg-black/70 px-1 text-[9px] leading-4 text-white pointer-events-none">图{{ i + 1 }}</span>
            <button class="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10" title="移除参考" @mousedown.stop @click.stop.prevent="emit('remove-ref', { group: 'ref', url: u })">
              <SvgIcon icon="mingcute:close-line" class="w-3 h-3" />
            </button>
          </div>
        </div>

        <NPopover trigger="click" placement="bottom-start" :show="showRefWeight" @update:show="(v:boolean)=>showRefWeight=v">
          <template #trigger>
            <div class="text-[10px] cursor-pointer select-none" :class="refWeightActive ? 'text-[#edcf83]' : 'text-gray-400'">权重{{ refWeightActive ? ` --iw ${refWeightIwVal}` : '' }}</div>
          </template>
          <div class="flex flex-col gap-1 w-[220px] p-2">
            <div class="flex items-center gap-2 text-[10px] text-gray-400">
              <span>--iw</span>
              <NInputNumber :value="refWeightIwVal" :disabled="readonly" :min="0" :max="3" :step="0.1" size="small" class="w-[90px]" @update:value="(v:any)=>emit('update:refWeightIw', Number(v))" />
              <NButton size="tiny" :disabled="readonly" @click="emit('update:refWeightIw', 1)">清空</NButton>
            </div>
            <NSlider :disabled="readonly" :min="0" :max="3" :step="0.1" :value="refWeightIwVal" @update:value="(v:number)=>emit('update:refWeightIw', v)" />
          </div>
        </NPopover>
      </div>

      <div v-if="supportsStyleRef" class="flex flex-col gap-1 min-w-[120px]">
        <div class="flex items-center justify-between">
          <span class="text-[10px] text-gray-400">风格参考</span>
        </div>
        <div class="flex items-center gap-1" @dragover.prevent @drop="emit('drop', { group: 'style' })">
          <div v-if="!styleRefs.length" class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden">
            <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <div v-for="(u,i) in styleRefs.slice(0,maxRefImages)" :key="u" class="relative group">
            <img :src="u" class="w-10 h-10 object-cover rounded-lg border border-white/20 cursor-move" draggable="true" @dragstart="emit('drag-start', { group: 'style', index: i, url: u })" @dragover.prevent @drop="emit('drop', { group: 'style', index: i })" @dblclick="emit('preview',u)" />
            <button class="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10" @click.stop.prevent="emit('remove-ref', { group: 'style', url: u })">
              <SvgIcon icon="mingcute:close-line" class="w-3 h-3" />
            </button>
          </div>
        </div>
        <NPopover trigger="click" placement="bottom-start" :show="showStyleWeight" @update:show="(v:boolean)=>showStyleWeight=v">
          <template #trigger>
            <div class="text-[10px] cursor-pointer select-none" :class="styleWeightActive ? 'text-[#edcf83]' : 'text-gray-400'">权重{{ styleWeightActive ? ` --sw ${styleWeightSwVal}` : '' }}</div>
          </template>
          <div class="flex flex-col gap-1 w-[220px] p-2">
            <div class="flex items-center gap-2 text-[10px] text-gray-400">
              <span>--sw</span>
              <NInputNumber :value="styleWeightSwVal" :disabled="readonly" :min="0" :max="1000" :step="1" size="small" class="w-[90px]" @update:value="(v:any)=>emit('update:styleWeightSw', Number(v))" />
              <NButton size="tiny" :disabled="readonly" @click="emit('update:styleWeightSw', 0)">清空</NButton>
            </div>
            <NSlider :disabled="readonly" :min="0" :max="1000" :step="1" :value="styleWeightSwVal" @update:value="(v:number)=>emit('update:styleWeightSw', v)" />
          </div>
        </NPopover>
      </div>

      <div v-if="supportsCharacterRef" class="flex flex-col gap-1 min-w-[120px]">
        <div class="flex items-center justify-between">
          <span class="text-[10px] text-gray-400">角色参考</span>
        </div>
        <div class="flex items-center gap-1" @dragover.prevent @drop="emit('drop', { group: 'char' })">
          <div v-if="!charRefs.length" class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden">
            <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <div v-for="(u,i) in charRefs.slice(0,maxRefImages)" :key="u" class="relative group">
            <img :src="u" class="w-10 h-10 object-cover rounded-lg border border-white/20 cursor-move" draggable="true" @dragstart="emit('drag-start', { group: 'char', index: i, url: u })" @dragover.prevent @drop="emit('drop', { group: 'char', index: i })" @dblclick="emit('preview',u)" />
            <button class="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10" @click.stop.prevent="emit('remove-ref', { group: 'char', url: u })">
              <SvgIcon icon="mingcute:close-line" class="w-3 h-3" />
            </button>
          </div>
        </div>
        <NPopover trigger="click" placement="bottom-start" :show="showCharWeight" @update:show="(v:boolean)=>showCharWeight=v">
          <template #trigger>
            <div class="text-[10px] cursor-pointer select-none" :class="charWeightActive ? 'text-[#edcf83]' : 'text-gray-400'">权重{{ charWeightActive ? ` --cw ${charWeightCwVal}` : '' }}</div>
          </template>
          <div class="flex flex-col gap-1 w-[220px] p-2">
            <div class="flex items-center gap-2 text-[10px] text-gray-400">
              <span>--cw</span>
              <NInputNumber :value="charWeightCwVal" :disabled="readonly" :min="0" :max="100" :step="1" size="small" class="w-[90px]" @update:value="(v:any)=>emit('update:charWeightCw', Number(v))" />
              <NButton size="tiny" :disabled="readonly" @click="emit('update:charWeightCw', 0)">清空</NButton>
            </div>
            <NSlider :disabled="readonly" :min="0" :max="100" :step="1" :value="charWeightCwVal" @update:value="(v:number)=>emit('update:charWeightCw', v)" />
          </div>
        </NPopover>
      </div>
      <div v-if="supportsOmniRef" class="flex flex-col gap-1 min-w-[120px]">
        <span class="text-[10px] text-gray-400">全能参考</span>
        <div class="flex items-center gap-1" @dragover.prevent @drop="emit('drop', { group: 'omni' })">
          <button
            v-if="omniRefs.length > 0"
            class="focus-pick-btn shrink-0 relative"
            :class="{ active: isPickingMode, disabled: inpaintEdit.isPickingMode.value }"
            :disabled="readonly || inpaintEdit.isPickingMode.value"
            :title="focusBtnTitle"
            @click.stop="isPickingMode ? exitPickingMode() : emit('enter-focus-pick')"
          >
            <div v-if="isPickingMode" class="absolute inset-0 bg-[#edcf83]/20 rounded-lg animate-ping" style="animation-duration: 2s; transform-origin: center;"></div>
            <svg class="relative z-10" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path class="icon-path" d="M2 7V2h5M17 2h5v5M22 17v5h-5M7 22H2v-5"/>
            </svg>
            <span class="btn-label">聚焦</span>
          </button>
          <div v-if="!omniRefs.length" class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden">
            <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <div v-for="(u,i) in omniRefs.slice(0,1)" :key="u" class="relative group">
            <img :src="u" class="w-10 h-10 object-cover rounded-lg border border-white/20 cursor-move" draggable="true" @dragstart="emit('drag-start', { group: 'omni', index: i, url: u })" @dragover.prevent @drop="emit('drop', { group: 'omni', index: i })" @dblclick="emit('preview', u)" />
          </div>
        </div>
        <NPopover trigger="click" placement="bottom-start" :show="showOmniWeight" @update:show="(v:boolean)=>showOmniWeight=v">
          <template #trigger>
            <div class="text-[10px] cursor-pointer select-none" :class="omniWeightActive ? 'text-[#edcf83]' : 'text-gray-400'">权重{{ omniWeightActive ? ` --ow ${omniWeightOwVal}` : '' }}</div>
          </template>
          <div class="flex flex-col gap-1 w-[220px] p-2">
            <div class="flex items-center gap-2 text-[10px] text-gray-400">
              <span>--ow</span>
              <NInputNumber :value="omniWeightOwVal" :disabled="readonly" :min="0" :max="1000" :step="1" size="small" class="w-[90px]" @update:value="(v:any)=>emit('update:omniWeightOw', Number(v))" />
              <NButton size="tiny" :disabled="readonly" @click="emit('update:omniWeightOw', 0)">清空</NButton>
            </div>
            <NSlider :disabled="readonly" :min="0" :max="1000" :step="1" :value="omniWeightOwVal" @update:value="(v:number)=>emit('update:omniWeightOw', v)" />
          </div>
        </NPopover>
      </div>
    </div>
    <div v-else-if="!omniRefs.length" class="flex flex-col items-start gap-1">
        <div class="flex items-end gap-1">
          <button
            class="focus-pick-btn shrink-0"
            :class="{ active: isPickingMode, disabled: inpaintEdit.isPickingMode.value }"
            :disabled="readonly || inpaintEdit.isPickingMode.value"
            :title="focusBtnTitle"
            @click.stop="isPickingMode ? exitPickingMode() : emit('enter-focus-pick')"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 7V2h5M17 2h5v5M22 17v5h-5M7 22H2v-5"/>
            </svg>
            <span class="btn-label">聚焦</span>
          </button>
          <button
            class="focus-pick-btn shrink-0 relative"
            :class="{ active: inpaintEdit.isPickingMode.value, disabled: !isInpaintCapableModel || isPickingMode }"
            :disabled="readonly || !isInpaintCapableModel || isPickingMode"
            :title="inpaintBtnTitle"
            @click.stop="onClickInpaint"
          >
            <template v-if="inpaintThumbStyle">
              <div class="absolute inset-[3px] rounded overflow-hidden" :style="inpaintThumbStyle" />
              <span class="inpaint-clear-btn" :title="t('canvas.nodes.delete') || '清空选区'" @click.stop="onClearInpaint">×</span>
            </template>
            <template v-else>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" stroke-dasharray="3 2" />
              </svg>
              <span class="btn-label">重绘</span>
            </template>
          </button>
          <!-- 参考图 label + 缩略图 垂直组合,与按钮对齐 -->
          <div class="flex flex-col items-start gap-1">
            <span class="text-[10px] text-gray-400">{{ t('canvas.imagePanel.refImage') }}</span>
            <div class="flex items-center gap-1" data-ref-sort-list="image-ref">
              <div
                  v-if="!sortedRefImages.length"
                  class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-white/10 transition-colors"
                  @dragover.prevent.stop @drop.prevent.stop="emit('drop', { group: 'ref' })"
              >
                  <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
              </div>
              <div v-for="(u,i) in sortedRefImages" :key="u" class="ref-sort-item relative group w-10 h-10 nodrag nopan" :class="{ 'ref-sort-item--editing': isRefSortEditing, 'ref-sort-item--active': activeRefSortUrl === u }" :title="refTitle(i)" data-ref-sort-item="true" @pointerdown="(e:PointerEvent)=>onRefItemPointerDown(e, i, u)" @dragstart.prevent @dblclick.stop="emit('preview',u)">
                <img :src="u" class="w-10 h-10 object-cover rounded-lg border pointer-events-none transition-all" :class="refThumbClass(i)" draggable="false" />
                <span class="absolute left-0 bottom-0 rounded-tr bg-black/70 px-1 text-[9px] leading-4 text-white pointer-events-none">图{{ i + 1 }}</span>
                <button class="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10" title="移除参考" @mousedown.stop @click.stop.prevent="emit('remove-ref', { group: 'ref', url: u })">
                  <SvgIcon icon="mingcute:close-line" class="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
    </div>

    <div v-if="textRefs && textRefs.length > 1" class="w-full min-h-[72px] text-base text-white/90 bg-transparent" @click="promptExtraEl?.focus?.()">
      <div class="flex flex-wrap items-center gap-1 leading-[1.6]">
        <NPopover v-for="(it,i) in textRefs" :key="it.id" trigger="hover" placement="top">
          <template #trigger>
            <span
              class="text-[12px] px-2 py-1 rounded-full bg-white/10 text-white/90 cursor-move select-none"
              contenteditable="false"
              draggable="true"
              @dragstart="emit('text-drag-start', i)"
              @dragover.prevent
              @drop="emit('text-drop', i)"
            >{{ it.label }}</span>
          </template>
          <div class="max-w-[360px] whitespace-pre-wrap text-xs">{{ it.content }}</div>
        </NPopover>
        <span
          ref="promptExtraEl"
          class="min-w-[80px] text-base text-white/90 outline-none"
          contenteditable="true"
          @focus="isEditingExtra = true"
          @blur="isEditingExtra = false"
          @input="onExtraInput"
          @paste="pastePlainText"
        ></span>
      </div>
    </div>

    <div v-if="!(textRefs && textRefs.length > 1)" class="relative w-full preset-input mr-[5px]">
      <!-- 纯粹替代原有 NInput -->
      <FocusPromptInput
        ref="focusPromptInputRef"
        class="prompt-input-control w-full !bg-transparent !text-white text-lg border-none focus:!border-none no-ring"
        :class="{ 'prompt-input-control--expanded': isPromptExpanded }"
        :value="prompt"
        @update:value="(v:string)=>emit('update:prompt', v)"
        :chips="props.focusRefs || EMPTY_CHIPS"
        :activeMode="isPickingMode"
        :mediaMentionOptions="props.mediaMentionOptions || []"
        @update:chips="(v:FocusChip[])=>{
          const keepIds = new Set(v.map(c => c.id))
          const allRefs = props.focusRefs || EMPTY_CHIPS
          allRefs.forEach(sc => {
            if (!keepIds.has(sc.id)) { removeChip(sc.id) }
          })
          emit('update:focusRefs', v)
        }"
        @media-mention="(option:MediaMentionOption)=>emit('media-mention', option)"
        @blur="()=>emit('prompt-blur')"
        placeholder="您现在可以通过@来指定素材。"
        id="focus-prompt-input-instance"
      />

    </div>

    <p v-if="refImages.length > maxRefImages" class="text-xs text-red-400">当前有 {{ refImages.length }} 张参考图，最多支持 {{ maxRefImages }} 张。请移除多余素材后再生成。</p>
    <details v-if="isGptImage26" class="gpt-image-settings">
      <summary>GPT Image 2.6 设置 · {{ gptImage26OptionsResolved.outputFormat.toUpperCase() }} · {{ gptImage26OptionsResolved.n }} 张</summary>
      <GptImage26OptionsPanel :options="gptImage26OptionsResolved" :reference-count="refImages.length" :disabled="readonly" @update:options="value => emit('update:gptImage26Options', value)" />
    </details>
    <p v-if="isGptImage26 && inpaintEdit.area.value" class="text-xs text-gray-400">选区重绘仅支持 PNG、JPEG、WebP，且一次一张。GIF 和多图编辑请清除选区后生成。</p>
    <SeedreamAdvancedOptions v-if="isDolaSeedreamModel(mode)" :model="mode" :options="seedreamOptionsResolved" :reference-count="refImages.length" :disabled="readonly" @update:options="updateSeedreamOptions" />
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-1.5">
         <!-- Model Selector -->
         <NPopover trigger="click" placement="top-start" :show="showModelList && !readonly" @update:show="(v:boolean)=>showModelList=(v && !readonly)" style="padding: 0; background: transparent;">
            <template #trigger>
               <div class="flex h-[28px] min-w-[150px] max-w-[192px] items-center justify-between gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-sm font-medium transition-colors hover:bg-white/20 cursor-pointer box-border">
                  <div class="flex min-w-0 items-center gap-1.5">
                    <img v-if="selectedModel?.icon" :src="String(selectedModel?.icon || '').replace(/`/g, '')" class="w-4 h-4 rounded" />
                    <SvgIcon v-else icon="heroicons:photo" class="w-4 h-4 text-[#edcf83]" />
                    <span class="truncate text-white/90">{{ kmMissing ? kmModelHint : selectedModel?.label || mode || t('canvas.imagePanel.imageGeneration') }}</span>
                  </div>
                  <SvgIcon icon="lets-icons:chevron-down" class="w-3 h-3 shrink-0 text-white/50" />
               </div>
            </template>
            <div class="flex flex-col gap-2 bg-[#181818] border border-[#333] rounded-xl p-2 w-[450px] max-h-[300px] overflow-y-auto shadow-2xl">
                <div
                  v-for="option in modelOptionsResolved"
                  :key="option.value"
                  class="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/5 px-3 py-3 cursor-pointer hover:bg-white/10 transition-colors"
                  :class="option.value === mode ? 'border-[#edcf83]/50 bg-[#edcf83]/10' : ''"
                  @click="selectModel(option.value)"
                >
                  <div class="flex items-center gap-3">
                    <div class="w-5 h-5 flex items-center justify-center text-[10px] font-semibold text-gray-600 overflow-hidden rounded">
                      <img v-if="option.icon" :src="String(option.icon || '').replace(/`/g, '')" class="w-full h-full object-cover" alt="" />
                      <span v-else>{{ option.label?.charAt(0)?.toUpperCase() }}</span>
                    </div>
                    <div class="flex flex-col">
                      <span class="text-sm font-semibold text-gray-200">{{ option.label }}</span>
                      <span v-if="option.desc" class="text-xs text-gray-500">{{ option.desc }}</span>
                    </div>
                  </div>
                  <div class="flex flex-col items-end gap-1 text-xs text-gray-500">
                    <div v-if="option.priceLabel" class="text-xs text-gray-500">
                       {{ option.priceLabel }} {{ t('canvas.imagePanel.power') }}
                    </div>
                    <div v-else-if="typeof option.deduct === 'number'" class="flex items-center gap-1">
                      <span>{{ option.deduct === 0 ? t('canvas.imagePanel.free') : `x${option.deduct}` }}</span>
                    </div>
                    <div v-if="option.eta" class="text-[10px] opacity-80">{{ option.eta }}</div>
                  </div>
                </div>
            </div>
         </NPopover>

         <!-- Params -->
        <div v-if="mode !== 'gpt-image-1.5' && !isFluxFamily && (!hideRatio || !hideSize)" class="flex h-[28px] items-center gap-1.5 rounded-lg bg-white/10 px-2 py-0 text-sm text-white/90 transition-colors hover:bg-white/20 cursor-pointer box-border">
             <template v-if="isSeedreamFamily">
                <NSelect v-if="!hideSize" :disabled="readonly" :consistent-menu-width="false" :value="seedreamQuality" @update:value="setSeedreamQuality" :options="seedreamQualityOptions" size="small" class="w-[72px] transparent-select" />
                <div v-if="!hideSize && !hideRatio" class="w-px h-3 bg-white/20"></div>
                <NSelect v-if="!hideRatio" :disabled="readonly" :render-label="renderAspectLabel" :consistent-menu-width="false" :value="seedreamAspect" @update:value="setSeedreamAspect" :options="seedreamAspectOptionsResolved" size="small" class="w-[86px] transparent-select" />
                <NSelect v-if="isSeedream55(mode)" :disabled="readonly" :value="background || 'auto'" @update:value="(v:string)=>emit('update:background', v)" :options="backgroundOptions" size="small" class="w-[110px] transparent-select" />
             </template>
             <template v-else-if="isNanoBananaFamily">
                <NSelect v-if="!hideRatio" :disabled="readonly" :render-label="renderAspectLabel" :consistent-menu-width="false" :value="scale" @update:value="(v:string)=>emit('update:scale', v)" :options="bananaScaleOptions" size="small" class="w-[86px] transparent-select" />
                <div v-if="!hideRatio && !hideSize" class="w-px h-3 bg-white/20"></div>
                <NSelect v-if="!hideSize" :disabled="readonly" :consistent-menu-width="false" :value="size" @update:value="(v:string)=>emit('update:size', v)" :options="bananaSizeOptions" size="small" class="w-[72px] transparent-select" />
             </template>
             <template v-else-if="mode === 'qwen-image-2.0' || mode === 'qwen-image-2.0-pro'">
                <NSelect v-if="!hideRatio" :disabled="readonly" :render-label="renderAspectLabel" :consistent-menu-width="false" :value="scale" @update:value="(v:string)=>emit('update:scale', v)" :options="bananaScaleOptions" size="small" class="w-[96px] transparent-select" />
             </template>
             <template v-else>
                <NSelect v-if="!hideRatio" :disabled="readonly" :render-label="renderAspectLabel" :consistent-menu-width="false" :value="scale" @update:value="(v:string)=>emit('update:scale', v)" :options="bananaScaleOptions" size="small" class="w-[96px] transparent-select" />
             </template>
         </div>

         <!-- Quantity -->
          <div v-if="!isGptImage2Family && !isGptImage26" class="flex h-[28px] items-center gap-1.5 rounded-lg bg-white/10 px-2 py-0 text-sm text-white/90 transition-colors hover:bg-white/20 cursor-pointer box-border">
              <NSelect v-if="!isGptImage26" :disabled="readonly || isMjOrNiji" :consistent-menu-width="false" :value="displayQuantity" @update:value="onUpdateQuantity" :options="quantityOptions" size="small" class="w-[52px] transparent-select" />
          </div>

          <PromptPresetSelect :prompt="prompt" node-type="image" :canvas-id="canvasId" :readonly="readonly" :refresh-balance="refreshBalance" :protected-prompt-tokens="imageProtectedPromptTokens" @select="appendPromptPreset" />
      </div>

      <!-- Right: Send Button -->
      <div class="flex shrink-0 items-center gap-2.5">
          <div class="text-xs text-gray-400 font-mono">
              {{ finalPrice }} {{ t('canvas.imagePanel.power') }}
          </div>
          <button
              class="w-8 h-8 rounded-full bg-[#edcf83] hover:bg-[#edcf83]/80 flex items-center justify-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
              :disabled="readonly || (!isLoading && kmMissing)"
              @click="isLoading ? emit('stop') : emit('send')"
          >
              <SvgIcon v-if="!isLoading" icon="line-md:arrow-small-up" class="text-black text-xl" />
              <SvgIcon v-else icon="mingcute:stop-line" class="text-red-500" />
          </button>
      </div>
    </div>
    <ModelsellSupplierSelect v-if="!authStore.userInfo.km" :model="mode" :disabled="readonly || isLoading" dark />
  </div>

  <!-- Old Mode (kept for compatibility if needed, though we plan to use embedded) -->
  <div v-else-if="activeId && pos" class="image-panel fixed z-[60] bg-white dark:bg-[#181818] border border-[#e5e7eb] dark:border-[#333] text-gray-700 dark:text-gray-200 rounded-xl shadow-xl p-3 w-[420px]" :style="{ left: pos.x + 'px', top: pos.y + 'px' }">
    <div v-if="isMjOrNiji && showMjRefSections" class="flex items-start justify-start gap-4 overflow-x-auto pb-1">
      <div class="flex flex-col gap-1 min-w-[120px]">
        <div class="flex items-center justify-between text-xs">
          <span>参考图</span>
        </div>
        <div class="flex items-center gap-2 overflow-x-auto" @dragover.prevent @drop="emit('drop', { group: 'ref' })">
          <div v-if="!refImages.length" class="w-10 h-10 rounded border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden">
            <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <img v-for="(u,i) in refImages" :key="u" :src="u" class="w-10 h-10 object-cover rounded cursor-move" draggable="true" @dragstart="emit('drag-start', { group: 'ref', index: i, url: u })" @dragover.prevent @drop="emit('drop', { group: 'ref', index: i })" @dblclick="emit('preview', u)" />
        </div>
        <NPopover trigger="click" placement="bottom-start" :show="showRefWeight" @update:show="(v:boolean)=>showRefWeight=v">
          <template #trigger>
            <div class="text-[10px] cursor-pointer select-none" :class="refWeightActive ? 'text-[#edcf83]' : 'text-gray-400'">权重{{ refWeightActive ? ` --iw ${refWeightIwVal}` : '' }}</div>
          </template>
          <div class="flex flex-col gap-1 w-[220px] p-2">
            <div class="flex items-center gap-2 text-[10px] text-gray-400">
              <span>--iw</span>
              <NInputNumber :value="refWeightIwVal" :disabled="readonly" :min="0" :max="3" :step="0.1" size="small" class="w-[90px]" @update:value="(v:any)=>emit('update:refWeightIw', Number(v))" />
              <NButton size="tiny" :disabled="readonly" @click="emit('update:refWeightIw', 1)">清空</NButton>
            </div>
            <NSlider :disabled="readonly" :min="0" :max="3" :step="0.1" :value="refWeightIwVal" @update:value="(v:number)=>emit('update:refWeightIw', v)" />
          </div>
        </NPopover>
      </div>
      <div v-if="supportsStyleRef" class="flex flex-col gap-1 min-w-[120px]">
        <div class="flex items-center justify-between text-xs">
          <span>风格参考</span>
        </div>
        <div class="flex items-center gap-2 overflow-x-auto" @dragover.prevent @drop="emit('drop', { group: 'style' })">
          <div v-if="!styleRefs.length" class="w-10 h-10 rounded border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden">
            <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <img v-for="(u,i) in styleRefs.slice(0,maxRefImages)" :key="u" :src="u" class="w-10 h-10 object-cover rounded cursor-move" draggable="true" @dragstart="emit('drag-start', { group: 'style', index: i, url: u })" @dragover.prevent @drop="emit('drop', { group: 'style', index: i })" @dblclick="emit('preview', u)" />
        </div>
        <NPopover trigger="click" placement="bottom-start" :show="showStyleWeight" @update:show="(v:boolean)=>showStyleWeight=v">
          <template #trigger>
            <div class="text-[10px] cursor-pointer select-none" :class="styleWeightActive ? 'text-[#edcf83]' : 'text-gray-400'">权重{{ styleWeightActive ? ` --sw ${styleWeightSwVal}` : '' }}</div>
          </template>
          <div class="flex flex-col gap-1 w-[220px] p-2">
            <div class="flex items-center gap-2 text-[10px] text-gray-400">
              <span>--sw</span>
              <NInputNumber :value="styleWeightSwVal" :disabled="readonly" :min="0" :max="1000" :step="1" size="small" class="w-[90px]" @update:value="(v:any)=>emit('update:styleWeightSw', Number(v))" />
              <NButton size="tiny" :disabled="readonly" @click="emit('update:styleWeightSw', 0)">清空</NButton>
            </div>
            <NSlider :disabled="readonly" :min="0" :max="1000" :step="1" :value="styleWeightSwVal" @update:value="(v:number)=>emit('update:styleWeightSw', v)" />
          </div>
        </NPopover>
      </div>
      <div v-if="supportsCharacterRef" class="flex flex-col gap-1 min-w-[120px]">
        <div class="flex items-center justify-between text-xs">
          <span>角色参考</span>
        </div>
        <div class="flex items-center gap-2 overflow-x-auto" @dragover.prevent @drop="emit('drop', { group: 'char' })">
          <div v-if="!charRefs.length" class="w-10 h-10 rounded border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden">
            <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <img v-for="(u,i) in charRefs.slice(0,maxRefImages)" :key="u" :src="u" class="w-10 h-10 object-cover rounded cursor-move" draggable="true" @dragstart="emit('drag-start', { group: 'char', index: i, url: u })" @dragover.prevent @drop="emit('drop', { group: 'char', index: i })" @dblclick="emit('preview', u)" />
        </div>
        <NPopover trigger="click" placement="bottom-start" :show="showCharWeight" @update:show="(v:boolean)=>showCharWeight=v">
          <template #trigger>
            <div class="text-[10px] cursor-pointer select-none" :class="charWeightActive ? 'text-[#edcf83]' : 'text-gray-400'">权重{{ charWeightActive ? ` --cw ${charWeightCwVal}` : '' }}</div>
          </template>
          <div class="flex flex-col gap-1 w-[220px] p-2">
            <div class="flex items-center gap-2 text-[10px] text-gray-400">
              <span>--cw</span>
              <NInputNumber :value="charWeightCwVal" :disabled="readonly" :min="0" :max="100" :step="1" size="small" class="w-[90px]" @update:value="(v:any)=>emit('update:charWeightCw', Number(v))" />
              <NButton size="tiny" :disabled="readonly" @click="emit('update:charWeightCw', 0)">清空</NButton>
            </div>
            <NSlider :disabled="readonly" :min="0" :max="100" :step="1" :value="charWeightCwVal" @update:value="(v:number)=>emit('update:charWeightCw', v)" />
          </div>
        </NPopover>
      </div>
      <div v-if="supportsOmniRef" class="flex flex-col gap-1 min-w-[120px]">
        <div class="flex items-center justify-between text-xs">
          <span>全能参考</span>
        </div>
        <div class="flex items-center gap-2 overflow-x-auto" @dragover.prevent @drop="emit('drop', { group: 'omni' })">
          <div v-if="!omniRefs.length" class="w-10 h-10 rounded border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden">
            <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <img v-for="(u,i) in omniRefs.slice(0,1)" :key="u" :src="u" class="w-10 h-10 object-cover rounded cursor-move" draggable="true" @dragstart="emit('drag-start', { group: 'omni', index: i, url: u })" @dragover.prevent @drop="emit('drop', { group: 'omni', index: i })" @dblclick="emit('preview', u)" />
        </div>
        <NPopover trigger="click" placement="bottom-start" :show="showOmniWeight" @update:show="(v:boolean)=>showOmniWeight=v">
          <template #trigger>
            <div class="text-[10px] cursor-pointer select-none" :class="omniWeightActive ? 'text-[#edcf83]' : 'text-gray-400'">权重{{ omniWeightActive ? ` --ow ${omniWeightOwVal}` : '' }}</div>
          </template>
          <div class="flex flex-col gap-1 w-[220px] p-2">
            <div class="flex items-center gap-2 text-[10px] text-gray-400">
              <span>--ow</span>
              <NInputNumber :value="omniWeightOwVal" :disabled="readonly" :min="0" :max="1000" :step="1" size="small" class="w-[90px]" @update:value="(v:any)=>emit('update:omniWeightOw', Number(v))" />
              <NButton size="tiny" :disabled="readonly" @click="emit('update:omniWeightOw', 0)">清空</NButton>
            </div>
            <NSlider :disabled="readonly" :min="0" :max="1000" :step="1" :value="omniWeightOwVal" @update:value="(v:number)=>emit('update:omniWeightOw', v)" />
          </div>
        </NPopover>
      </div>
    </div>
    <div v-else class="flex items-center gap-2 overflow-x-auto pb-1">
      <img v-for="(u,i) in refImages" :key="u" :src="u" class="w-10 h-10 object-cover rounded cursor-move" draggable="true" @dragstart="emit('drag-start', { group: 'ref', index: i, url: u })" @dragover.prevent @drop="emit('drop', { group: 'ref', index: i })" @dblclick="emit('preview', u)" />
    </div>
    <div v-if="textRefs && textRefs.length > 1" class="w-full min-h-[52px] text-sm text-gray-900 dark:text-gray-200 bg-white dark:bg-[#181818] border border-[#e5e7eb] dark:border-[#333] rounded-md px-2 py-1" @click="promptExtraElOld?.focus?.()">
      <div class="flex flex-wrap items-center gap-1 leading-[1.6]">
        <NPopover v-for="(it,i) in textRefs" :key="it.id" trigger="hover" placement="top">
          <template #trigger>
            <span
              class="text-[12px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-200 cursor-move select-none"
              contenteditable="false"
              draggable="true"
              @dragstart="emit('text-drag-start', i)"
              @dragover.prevent
              @drop="emit('text-drop', i)"
            >{{ it.label }}</span>
          </template>
          <div class="max-w-[360px] whitespace-pre-wrap text-xs">{{ it.content }}</div>
        </NPopover>
        <span
          ref="promptExtraElOld"
          class="min-w-[80px] text-inherit outline-none"
          contenteditable="true"
          @focus="isEditingExtra = true"
          @blur="isEditingExtra = false"
          @input="onExtraInputOld"
          @paste="pastePlainText"
        ></span>
      </div>
    </div>
    <p v-if="refImages.length > maxRefImages" class="text-xs text-red-400">当前有 {{ refImages.length }} 张参考图，最多支持 {{ maxRefImages }} 张。请移除多余素材后再生成。</p>
    <details v-if="isGptImage26" class="gpt-image-settings">
      <summary>GPT Image 2.6 设置 · {{ gptImage26OptionsResolved.outputFormat.toUpperCase() }} · {{ gptImage26OptionsResolved.n }} 张</summary>
      <GptImage26OptionsPanel :options="gptImage26OptionsResolved" :reference-count="refImages.length" :disabled="readonly" @update:options="value => emit('update:gptImage26Options', value)" />
    </details>
    <p v-if="isGptImage26 && inpaintEdit.area.value" class="text-xs text-gray-400">选区重绘仅支持 PNG、JPEG、WebP，且一次一张。GIF 和多图编辑请清除选区后生成。</p>
    <SeedreamAdvancedOptions v-if="isDolaSeedreamModel(mode)" :model="mode" :options="seedreamOptionsResolved" :reference-count="refImages.length" :disabled="readonly" @update:options="updateSeedreamOptions" />
    <div v-if="!(textRefs && textRefs.length > 1)" class="flex items-center gap-2 mt-1.5">
      <NInput type="textarea" :value="prompt" @update:value="(v:string)=>emit('update:prompt', v)" @blur="()=>emit('prompt-blur')" :placeholder="t('canvas.imagePanel.promptPlaceholderOld')" size="small" :autosize="{ minRows: 1, maxRows: 3 }" />
      <div class="ml-auto">
        <PromptPresetSelect :prompt="prompt" node-type="image" :canvas-id="canvasId" :readonly="readonly" :refresh-balance="refreshBalance" :protected-prompt-tokens="imageProtectedPromptTokens" @select="appendPromptPreset" />
      </div>
    </div>
    <div class="flex items-center gap-2 mt-1.5">
      <NPopover trigger="click" placement="bottom-start" :show="showModelList && !readonly" @update:show="(v:boolean)=>showModelList=(v && !readonly)">
        <template #trigger>
          <button :disabled="readonly" class="flex items-center gap-2 rounded-xl border border-[#e5e7eb] dark:border-[#333] bg-white dark:bg-[#181818] text-gray-900 dark:text-gray-50 px-3 py-1 cursor-pointer whitespace-nowrap" :class="readonly ? 'opacity-60 cursor-not-allowed' : ''">
            <img v-if="selectedModel?.icon" :src="String(selectedModel?.icon || '').replace(/`/g, '')" class="w-4 h-4 rounded" />
            <span class="text-sm">{{ kmMissing ? kmModelHint : selectedModel?.label || mode || t('canvas.imagePanel.selectModel') }}</span>
            <SvgIcon :icon="showModelList ? 'lets-icons:chevron-up' : 'lets-icons:chevron-down'" class="w-4 h-4" />
          </button>
        </template>
        <div class="flex flex-col gap-2 max-h-[240px] overflow-y-auto pr-1 w-[360px] min-w-[360px]">
          <div
            v-for="option in modelOptionsResolved"
            :key="option.value"
            class="flex items-center justify-between gap-3 rounded-xl border border-[#e5e7eb] dark:border-[#333] bg-white dark:bg-[#181818] px-3 py-3 cursor-pointer transition-all duration-150"
            :class="option.value === mode ? 'border-[#edcf83] bg-[#edcf83]/10 dark:bg-[#edcf83]/10 shadow-[0_4px_20px_rgba(237,207,131,0.12)]' : 'hover:border-gray-300 dark:hover:border-[#4c5162]'"
            @click="selectModel(option.value)"
          >
            <div class="flex items-center gap-3">
              <div class="w-5 h-5 flex items-center justify-center text-[10px] font-semibold text-gray-600 overflow-hidden">
                <img v-if="option.icon" :src="String(option.icon || '').replace(/`/g, '')" class="w-full h-full object-cover" alt="" />
                <span v-else>{{ option.label?.charAt(0)?.toUpperCase() }}</span>
              </div>
              <div class="flex flex-col">
                <span class="text-sm font-semibold text-gray-900 dark:text-[#f8fafc]">{{ option.label }}</span>
                <span v-if="option.desc" class="text-xs text-gray-400 dark:text-gray-400">{{ option.desc }}</span>
              </div>
            </div>
            <div class="flex flex-col items-end gap-1 text-xs text-gray-400 dark:text-gray-400">
              <div v-if="typeof option.deduct === 'number'" class="flex items-center gap-1 text-gray-400">
               <svg v-if="option.deduct > 0" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" aria-hidden="true" role="img" class="text-[12px] iconify iconify--lets-icons inline align-middle" width="1em" height="1em" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2S2 6.477 2 12s4.477 10 10 10m-1.87-8.2h1.37c.236 0 .354 0 .427.073s.073.191.073.427v4.43c0 .89 0 1.336.196 1.38c.197.042.383-.362.758-1.17l2.731-5.9c.592-1.278.888-1.917.593-2.378s-1-.462-2.408-.462H12.5c-.236 0-.354 0-.427-.073S12 9.936 12 9.7V5.27c0-.89 0-1.336-.196-1.38c-.197-.042-.383.362-.758 1.17l-2.731 5.9c-.592 1.278-.888 1.917-.593 2.378s1 .462 2.408.462" clip-rule="evenodd"></path></svg>
                <span class="align-middle">{{ option.deduct === 0 ? t('canvas.imagePanel.free') : `x${option.deduct}` }}</span>
              </div>
              <div v-if="option.eta">{{ option.eta }}</div>
            </div>
          </div>
        </div>
      </NPopover>
      <template v-if="isSeedreamFamily">
        <NSelect v-if="!hideSize" :disabled="readonly" :value="seedreamQuality" @update:value="setSeedreamQuality" :options="seedreamQualityOptions" size="small" class="w-auto max-w-[100px] size-select" />
        <NSelect v-if="!hideRatio" :disabled="readonly" :render-label="renderAspectLabel" :value="seedreamAspect" @update:value="setSeedreamAspect" :options="seedreamAspectOptionsResolved" size="small" class="w-auto max-w-[100px] size-select" />
        <NSelect v-if="isSeedream55(mode)" :disabled="readonly" :value="background || 'auto'" @update:value="(v:string)=>emit('update:background', v)" :options="backgroundOptions" size="small" class="w-[110px] transparent-select" />
      </template>
      <template v-else-if="isNanoBananaFamily">
        <NSelect v-if="!hideRatio" :disabled="readonly" :render-label="renderAspectLabel" :value="scale" @update:value="(v:string)=>emit('update:scale', v)" :options="bananaScaleOptions" size="small" class="w-auto max-w-[100px] size-select" />
        <NSelect v-if="!hideSize" :disabled="readonly" :value="size" @update:value="(v:string)=>emit('update:size', v)" :options="bananaSizeOptions" size="small" class="w-auto max-w-[80px] size-select" />
      </template>
      <template v-else-if="mode === 'gpt-image-1.5'">
      </template>
      <template v-else-if="isFluxFamily">
      </template>
      <template v-else-if="mode === 'qwen-image-2.0' || mode === 'qwen-image-2.0-pro'">
        <NSelect v-if="!hideRatio" :disabled="readonly" :render-label="renderAspectLabel" :value="scale" @update:value="(v:string)=>emit('update:scale', v)" :options="bananaScaleOptions" size="small" class="w-auto max-w-[140px] size-select" />
      </template>
      <template v-else>
        <NSelect v-if="!hideRatio" :disabled="readonly" :render-label="renderAspectLabel" :value="scale" @update:value="(v:string)=>emit('update:scale', v)" :options="bananaScaleOptions" size="small" class="w-auto max-w-[140px] size-select" />
      </template>
      <template v-if="!isLoading">
        <NButton type="primary" size="small" text-color="#000" class="ml-auto" :disabled="readonly || kmMissing" @click="emit('send')">
          <SvgIcon icon="line-md:arrow-small-up" class="text-[22px]" />
        </NButton>
      </template>
      <template v-else>
        <NButton type="error" size="small" class="ml-auto" @click="emit('stop')">
          <SvgIcon icon="mingcute:stop-line" />
        </NButton>
      </template>
    </div>
    <ModelsellSupplierSelect v-if="!authStore.userInfo.km" :model="mode" :disabled="readonly || isLoading" />
  </div>
</template>

<style scoped>
.gpt-image-settings { font-size: 11px; color: #aaa; }
.gpt-image-settings summary { cursor: pointer; padding: 5px 0; }
.gpt-image-settings > :deep(.gpt-image-options) { max-height: min(50vh, 380px); overflow-y: auto; padding: 8px 4px 8px 0; }
.size-select :deep(.n-base-selection-label) {
  font-size: 12px;
}
.size-select :deep(.n-base-selection) {
  height: 28px;
}

.no-ring :deep(.n-input__border),
.no-ring :deep(.n-input__state-border) {
  display: none !important;
  border: none !important;
  box-shadow: none !important;
}
.no-ring :deep(.n-input-wrapper) {
  padding: 0 !important;
}

.transparent-select :deep(.n-base-selection) {
  background-color: transparent !important;
  border: none !important;
}
.transparent-select :deep(.n-base-selection-label) {
  background-color: transparent !important;
}
.transparent-select :deep(.n-base-selection__border),
.transparent-select :deep(.n-base-selection__state-border) {
  display: none !important;
  box-shadow: none !important;
}
.transparent-select :deep(.n-base-selection-label__render-label) {
  color: rgba(255, 255, 255, 0.9) !important;
}

.prompt-expand-toggle {
  position: absolute;
  top: 12px;
  right: 14px;
  z-index: 20;
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.48);
  cursor: pointer;
  transition: color 0.15s, transform 0.15s;
}
.prompt-expand-toggle:hover,
.prompt-expand-toggle.active {
  color: rgba(255, 255, 255, 0.86);
  transform: scale(1.06);
}

.prompt-panel-root--expanded {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.prompt-panel-root--expanded > .preset-input {
  flex: 1;
  min-height: 0;
}

.prompt-input-control :deep(.focus-prompt-editor) {
  transition: min-height 0.18s ease, max-height 0.18s ease, padding 0.18s ease;
}
.prompt-input-control--expanded :deep(.focus-prompt-editor) {
  min-height: 180px;
  max-height: 320px;
  padding-right: 32px;
}
.prompt-panel-root--expanded .prompt-input-control {
  height: 100%;
}
.prompt-panel-root--expanded .prompt-input-control :deep(.focus-prompt-wrapper),
.prompt-panel-root--expanded .prompt-input-control :deep(.focus-prompt-editor) {
  height: 100%;
}
.prompt-panel-root--expanded .prompt-input-control :deep(.focus-prompt-editor) {
  min-height: 100%;
  max-height: none;
}

/* ── 焦点编辑按钮 ── */
.focus-pick-btn {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 44px;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.05);
  color: #9ca3af; /* gray-400 */
  cursor: pointer;
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  flex-shrink: 0;
  backdrop-filter: blur(4px);
}
.focus-pick-btn .btn-label {
  font-size: 10px;
  line-height: 1;
  letter-spacing: 0.5px;
  user-select: none;
}
.focus-pick-btn:hover {
  background: rgba(237,207,131, 0.08);
  border-color: rgba(237,207,131, 0.3);
  color: #e5e7eb;
}
.focus-pick-btn.active {
  background: rgba(237,207,131, 0.15);
  border-color: #edcf83;
  color: #edcf83;
  box-shadow: 0 0 10px rgba(237,207,131, 0.2), inset 0 0 8px rgba(237,207,131, 0.1);
}
.focus-pick-btn.active .icon-path {
  filter: url(#neonGlow);
}
.focus-pick-btn.disabled,
.focus-pick-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  pointer-events: auto;
}

/* 局部重绘按钮左上角清空键 */
.inpaint-clear-btn {
  position: absolute;
  top: -6px;
  left: -6px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.8);
  color: #fff;
  border: 1px solid rgba(255, 255, 255, 0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  line-height: 1;
  font-weight: 600;
  cursor: pointer;
  z-index: 20;
  user-select: none;
  transition: background 0.15s, transform 0.15s;
}
.inpaint-clear-btn:hover {
  background: rgba(220, 38, 38, 0.9);
  transform: scale(1.1);
}

.ref-sort-item {
  cursor: grab;
  touch-action: none;
  user-select: none;
  transition: transform 0.14s ease, filter 0.14s ease;
}
.ref-sort-item:active,
.ref-sort-item--active {
  cursor: grabbing;
  z-index: 20;
  filter: brightness(1.08);
  transform: scale(1.08);
}
.ref-sort-item--editing:not(.ref-sort-item--active) {
  animation: ref-sort-wiggle 0.32s ease-in-out infinite alternate;
}
.ref-sort-item--editing:nth-child(2n) {
  animation-delay: -0.12s;
}
@keyframes ref-sort-wiggle {
  0% { transform: translateX(-1.5px) rotate(-1.2deg); }
  100% { transform: translateX(1.5px) rotate(1.2deg); }
}

/* ── 焦点 Chip ── */
.focus-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px 2px 3px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 500;
  background: rgba(99, 102, 241, 0.15);
  border: 1px solid rgba(99, 102, 241, 0.35);
  color: #c7d2fe;
  white-space: nowrap;
}
.focus-chip-thumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}
.focus-chip-x {
  background: none;
  border: none;
  color: #818cf8;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
  transition: color 0.15s;
}
.focus-chip-x:hover {
  color: #fff;
}
</style>
