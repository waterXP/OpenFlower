<script setup lang="ts">
import ModelsellSupplierSelect from '@/components/creation/ModelsellSupplierSelect.vue'
import { ref, computed, watch, h, onMounted, nextTick, onBeforeUnmount } from 'vue'
import { NInput, NSelect, NButton, NPopover, NInputNumber, NSwitch, NTooltip } from 'naive-ui'
import PromptPresetSelect from '@/components/prompt/PromptPresetSelect.vue'
import FocusPromptInput from './../prompt/FocusPromptInput.vue'
import { useAuthStore } from '@/store'
import { t } from '@/locales'
import { useFocusEdit, type FocusChip } from '../../composables/useFocusEdit'
import { fetchModelDisplayConfig, type ModelDisplayConfig } from '@/api/modelDisplayConfig'
import { pastePlainText } from '../../utils/pastePlainText'
import { formatAudioDuration, formatAudioSize, normalizeSeedanceReferenceAudioMetas, type SeedanceReferenceAudioMeta } from '../../composables/utils/seedanceReferenceAudio'
import { resolveLobeIconUrl } from '@/utils/lobeIcon'
import GenericVideoPanel from '@/views/video/components/GenericVideoPanel.vue'
import { buildGenericVideoPayload, createGenericVideoForm, normalizeGenericVideoCapabilities, seedance25VideoCapabilities, validateGenericVideoForm } from '@/views/video/genericVideoPanel'
import { isSeedance25CanvasMode, normalizeSeedance25Options, type Seedance25CanvasOptions } from '../../composables/utils/seedance25Canvas'

type ModelOption = { label: string; value: string; icon?: string; desc?: string; deduct?: number; eta?: string; priceLabel?: string; capabilities?: Record<string, any> }
type SubjectOption = { id: string; name: string; desc?: string; voice_id?: string; images: string[]; scope: 'mine' | 'team'; assetId: string }
type MediaMentionOption = { token: string; label: string; mediaType: 'image' | 'video' | 'audio'; url: string; index: number; sourceNodeId?: string; title?: string }

const props = defineProps<{ activeId: string | null; pos: { x: number; y: number } | null; headImage: string | null; tailImage: string | null; refImages: string[]; refVideos?: string[]; referenceAudioMetas?: SeedanceReferenceAudioMeta[]; textRefs?: Array<{ id: string; label: string; content: string }>; prompt: string; mode: string; aspect: string; seconds: number; resolution?: string; wanShotType?: 'single'|'multi'; wanPromptExtend?: boolean; wanAudioUrl?: string; seedanceDeduct?: number; wanDeduct?: number; viduDeduct?: number; modelOptions?: ModelOption[]; isLoading: boolean; soraVersion?: 'sora-2'|'sora-2-pro'; soraHd?: boolean; readonly?: boolean; embedded?: boolean; subjectOptions?: SubjectOption[]; focusRefs?: FocusChip[]; videoInputType?: 'head-tail' | 'reference'; seedanceGenerateAudio?: boolean; seedanceOptions?: Seedance25CanvasOptions; seedanceAdvancedEnabled?: boolean; mediaMentionOptions?: MediaMentionOption[]; referencedImageIndices?: number[]; referencedVideoIndices?: number[]; canvasId?: string; refreshBalance?: () => void | Promise<void> }>()
const emit = defineEmits<{ (e: 'drop-head'): void; (e: 'drop-tail'): void; (e: 'drop-refs', i?: number): void; (e: 'drag-start', type: 'head'|'tail'|'refs', i: number | null, url: string): void; (e: 'reorder-refs', urls: string[]): void; (e: 'remove-ref', payload: { type: 'image' | 'video'; url: string }): void; (e: 'refs-reordered', mediaType: 'image' | 'video' | 'audio'): void; (e: 'update:prompt', v: string): void; (e: 'update:mode', v: string): void; (e: 'update:aspect', v: string): void; (e: 'update:seconds', v: number): void; (e: 'update:resolution', v: string): void; (e: 'update:wanShotType', v: 'single'|'multi'): void; (e: 'update:wanPromptExtend', v: boolean): void; (e: 'update:wanAudioUrl', v: string): void; (e: 'update:refVideos', v: string[]): void; (e: 'update:referenceAudioMetas', v: SeedanceReferenceAudioMeta[]): void; (e: 'update:soraVersion', v: 'sora-2'|'sora-2-pro'): void; (e: 'update:soraHd', v: boolean): void; (e: 'send', payload?: any): void; (e: 'stop'): void; (e: 'preview', url: string): void; (e: 'prompt-blur'): void; (e: 'text-drag-start', i: number): void; (e: 'text-drop', i: number): void; (e: 'update:focusRefs', v: FocusChip[]): void; (e: 'enter-focus-pick'): void; (e: 'update:videoInputType', v: 'head-tail' | 'reference'): void; (e: 'update:seedanceGenerateAudio', v: boolean): void; (e: 'update:seedanceOptions', v: Seedance25CanvasOptions): void; (e: 'update:seedanceAdvancedEnabled', v: boolean): void; (e: 'media-mention', option: MediaMentionOption): void }>()

// ── 焦点编辑 ──
const { isPickingMode, removeChip, exitPickingMode } = useFocusEdit()
const EMPTY_CHIPS: FocusChip[] = []
const focusPromptInputRef = ref<InstanceType<typeof FocusPromptInput> | null>(null)

// ── 输入模式：首尾帧 vs 参考图 ──
const inputType = ref<'head-tail' | 'reference'>(props.videoInputType || 'reference')
const isSeedance25Mode = computed(() => isSeedance25CanvasMode(props.mode))

// 当前模型是否同时支持首尾帧和参考图
const isDualSupport = computed(() => !!ui.value.supportHead && !!ui.value.supportRefs)
// 当前模型仅支持首尾帧（无参考图能力）
const isHeadTailOnly = computed(() => !!ui.value.supportHead && !ui.value.supportRefs)
// 当前模型仅支持参考图（无首尾帧能力）
const isRefOnly = computed(() => !ui.value.supportHead && !!ui.value.supportRefs)
// 当前模型不支持任何图片输入
const isNoImageSupport = computed(() => !ui.value.supportHead && !ui.value.supportRefs)

// 生效的输入模式（结合模型能力自动锁定）
const effectiveInputType = computed(() => {
  // Seedance 2.0 / Fast 开启全能模式时，生成方式高亮"全能模式"
  if (['seedance-2.0', 'seedance-2.0-fast'].includes(String(props.mode || '')) && !!props.seedanceAdvancedEnabled) return 'advanced'
  if (isHeadTailOnly.value) return 'head-tail'
  if (isRefOnly.value || isNoImageSupport.value) return 'reference'
  return inputType.value
})

// 焦点编辑按钮是否禁用：首尾帧模式下禁用
const focusDisabled = computed(() => effectiveInputType.value === 'head-tail')
const isPromptExpanded = ref(false)
function applyPromptSelect(v: string, mode?: 'append' | 'replace') {
  if (mode === 'replace') {
    emit('update:prompt', v)
    return
  }
  emit('update:prompt', `${String(props.prompt || '').trim() ? `${String(props.prompt || '').trim()} ` : ''}${v}`)
}

// 外部 prop 同步到内部 ref
watch(() => props.videoInputType, (v) => {
  if (v && v !== inputType.value) inputType.value = v
})

// 模型切换时自动降级 inputType 及纠正不支持的配置项
watch(() => props.mode, () => {
  nextTick(() => {
    if (isHeadTailOnly.value && inputType.value === 'reference') {
      inputType.value = 'head-tail'
      emit('update:videoInputType', 'head-tail')
    } else if (isRefOnly.value && inputType.value === 'head-tail') {
      inputType.value = 'reference'
      emit('update:videoInputType', 'reference')
    }
    // 比例自动纠正：当前值不在新模型的可选列表中时，重置为第一个有效值
    const validAspects = aspectOptions.value.map(o => o.value)
    if (showAspect.value && props.aspect && !validAspects.includes(props.aspect)) {
      emit('update:aspect', validAspects[0] || '16:9')
    }
    // 时长自动纠正：当前值超出新模型的可选范围时 clamp 到最大合法值
    const durOpts = durationOptions.value
    if (durOpts.length) {
      const maxVal = Math.max(...durOpts.filter(o => !o.disabled).map(o => Number(o.value)))
      if (!durOpts.some(o => Number(o.value) === props.seconds && !o.disabled)) emit('update:seconds', props.seconds > maxVal ? maxVal : Number(durOpts[0].value))
    }
    // 分辨率自动纠正：wan2.7 / happyhorse 默认 1080P
    const resOpts = resolutionOptions.value
    if (resOpts.length) {
      const curRes = String(props.resolution || '').toLowerCase()
      const validRes = resOpts.map(o => String(o.value || '').toLowerCase())
      if (!validRes.includes(curRes)) {
        const defRes = (props.mode === 'wan2.7' || props.mode === 'happyhorse') ? '1080P' : resOpts[0].value
        emit('update:resolution', defRes)
      }
    }
  })
})

// 输入模式选项：根据模型能力动态置灰不支持的选项
const inputTypeOptions = computed(() => {
  const opts: Array<{ label: string; value: string; disabled: boolean }> = [
    { label: '首尾帧', value: 'head-tail', disabled: !ui.value.supportHead },
    { label: isSeedance25Mode.value ? '参考素材' : '参考图', value: 'reference', disabled: !ui.value.supportRefs },
  ]
  // Seedance 2.0 / Fast 额外提供"全能模式"（多参考图/视频/音频）
  if (['seedance-2.0', 'seedance-2.0-fast'].includes(String(props.mode || ''))) {
    opts.push({ label: '全能模式', value: 'advanced', disabled: false })
  }
  return opts
})

function switchInputType(type: 'head-tail' | 'reference' | 'advanced') {
  if (props.readonly) return
  // 全能模式：开启 seedanceAdvancedEnabled，底层输入走参考图
  if (type === 'advanced') {
    if (!props.seedanceAdvancedEnabled) emit('update:seedanceAdvancedEnabled', true)
    if (inputType.value !== 'reference') {
      inputType.value = 'reference'
      emit('update:videoInputType', 'reference')
    }
    return
  }
  // 选择首尾帧/参考图时关闭全能模式
  if (props.seedanceAdvancedEnabled) emit('update:seedanceAdvancedEnabled', false)
  if (isSeedance25Mode.value && type === 'head-tail' && seedanceForm.value.taskType !== 'auto') { seedanceForm.value.taskType = 'auto' }
  inputType.value = type
  emit('update:videoInputType', type)
  // 切换输入模式后，如果当前 duration 超出新模式的上限则自动 clamp
  nextTick(() => {
    const opts = durationOptions.value
    if (opts.length) {
      const maxVal = Math.max(...opts.filter(o => !o.disabled).map(o => Number(o.value)))
      if (props.seconds > maxVal) emit('update:seconds', maxVal)
    }
  })
}

// ── 配置面板 ──
const showSettingsPanel = ref(false)

// 配置摘要文本：底栏按钮上的简明状态展示
const configSummary = computed(() => {
  const parts: string[] = []
  // 输入模式
  if (ui.value.supportHead || ui.value.supportRefs) {
    parts.push(effectiveInputType.value === 'advanced' ? '全能模式' : effectiveInputType.value === 'head-tail' ? '首尾帧' : isSeedance25Mode.value ? '参考素材' : '参考图')
  }
  // 比例
  if (ui.value.showAspect) parts.push(props.aspect === 'adaptive' ? '自适应' : props.aspect || '16:9')
  // 分辨率
  if (ui.value.resolutionKind !== 'none' && props.resolution) parts.push(props.resolution.toUpperCase())
  // 时长
  if (ui.value.durationControl !== 'none') parts.push(props.seconds === -1 ? '自动时长' : `${props.seconds}s`)
  // Kling 品质
  if (props.mode && String(props.mode).startsWith('kling-')) parts.push(klingMode.value === 'pro' ? '高品质' : '标准')
  return parts.join(' · ') || '配置'
})

// 分辨率选项（按模型动态生成）
function filterResolutionOptionsForMode(options: {label:string;value:string;disabled?:boolean}[]) {
  if (isSeedance25Mode.value && props.seedanceOptions?.draft) return [{ label: '480p', value: '480p' }]
  if (props.mode === 'seedance-2.0-fast') {
    return options.filter((option) => String(option.value || '').toLowerCase() !== '1080p')
  }
  return options
}
const resolutionOptions = computed(() => {
  if (Array.isArray(selectedCapabilities.value.resolutions) && selectedCapabilities.value.resolutions.length) {
    return filterResolutionOptionsForMode(selectedCapabilities.value.resolutions.map((value: string) => ({ label: value, value })))
  }
  const pk = ui.value.priceKind
  const rk = ui.value.resolutionKind
  if (rk === 'none') return [] as {label:string;value:string;disabled?:boolean}[]
  if (pk === 'vidu') return [{label:'540p',value:'540p'},{label:'720p',value:'720p'},{label:'1080p',value:'1080p'}]
  if (pk === 'wan') {
    if (props.mode === 'wan2.7' || props.mode === 'wan2.6') return [{label:'720P',value:'720P'},{label:'1080P',value:'1080P'}]
    if (props.mode === 'happyhorse') return [{label:'720P',value:'720P'},{label:'1080P',value:'1080P'}]
    return [{label:'480P',value:'480P'},{label:'720P',value:'720P'},{label:'1080P',value:'1080P'}]
  }
  if (pk === 'seedance') {
    return filterResolutionOptionsForMode([{label:'480p',value:'480p'},{label:'720p',value:'720p'},{label:'1080p',value:'1080p'}])
  }
  if (pk === 'minimax') return [
    {label:'768P',value:'768P'},
    {label:'1080P',value:'1080P',disabled: props.seconds === 10}
  ]
  if (rk === 'veo') return [{label:'720p',value:'720p'},{label:'1080p',value:'1080p'},{label:'4k',value:'4k'}]
  return [] as {label:string;value:string;disabled?:boolean}[]
})

// Vidu 各模型最大时长（根据 API 文档）
function getViduMaxDuration(mode: string, isStartEnd: boolean, isReference: boolean): number {
  const m = String(mode || '').toLowerCase()
  if (m === 'viduq3-pro' || m === 'viduq3-turbo') return 10
  // viduq2 系列：参考图模式 1-10，首尾帧/文生视频 1-8
  if (m === 'viduq2-pro' || m === 'viduq2-turbo' || m === 'viduq2' || m === 'viduq2-pro-fast') {
    return isReference ? 10 : 8
  }
  return 10 // 其他 fallback
}

// 时长选项（按模型动态生成）
const durationOptions = computed<Array<{ label: string; value: string; disabled?: boolean }>>(() => {
  // Omni accepts every integer from 4 to 30, so use the numeric input.
  if (String(props.mode).startsWith('veo3.1')) return [] as {label:string;value:string;disabled?:boolean}[]
  if (Array.isArray(selectedCapabilities.value.durations) && selectedCapabilities.value.durations.length) {
    return selectedCapabilities.value.durations.map((value: number | string) => ({ label: Number(value) === -1 ? '自动' : `${value}s`, value: String(value) }))
  }
  const pk = ui.value.priceKind
  const dc = ui.value.durationControl
  if (dc === 'none') return [] as {label:string;value:string;disabled?:boolean}[]
  if (dc === 'input') return [] as {label:string;value:string;disabled?:boolean}[] // 用 NInputNumber
  if (pk === 'vidu') {
    // 首尾帧模式：有首帧+尾帧两张图时走 start-end2video 端点，duration 上限不同
    const isStartEnd = effectiveInputType.value === 'head-tail' && ui.value.supportHead && ui.value.supportTail
    const isReference = effectiveInputType.value === 'reference'
    const max = getViduMaxDuration(props.mode, isStartEnd, isReference)
    return Array.from({ length: max }, (_, i) => i + 1).map(n => ({ label: `${n}s`, value: String(n) }))
  }
  if (pk === 'wan') {
    if (props.mode === 'wan2.7') return Array.from({ length: 14 }, (_, i) => ({ label: `${i + 2}s`, value: String(i + 2) }))
    if (props.mode === 'happyhorse') return Array.from({ length: 14 }, (_, i) => ({ label: `${i + 2}s`, value: String(i + 2) }))
    if (props.mode === 'wan2.6') return [{label:'5s',value:'5'}]
    return [{label:'5s',value:'5'},{label:'10s',value:'10'}]
  }
  if (pk === 'seedance') {
    // Seedance 2.0: 支持 4~15s
    if (props.mode === 'seedance-2.0' || props.mode === 'seedance-2.0-fast') return Array.from({ length: 12 }, (_, i) => ({ label: `${i + 4}s`, value: String(i + 4) }))
    return [{label:'5s',value:'5'},{label:'10s',value:'10'}]
  }
  if (pk === 'minimax') return [
    {label:'6s',value:'6'},
    {label:'10s',value:'10',disabled: (props.resolution || '').toUpperCase() === '1080P'}
  ]
  if (props.mode === 'sora2') return [{label:'10s',value:'10'},{label:'15s',value:'15'}]
  if (String(props.mode).startsWith('kling-')) return [{label:'5s',value:'5'},{label:'10s',value:'10'}]
  if (dc === 'select') return [{label:'5s',value:'5'},{label:'10s',value:'10'}]
  return [] as {label:string;value:string;disabled?:boolean}[]
})

function onDurationChange(s: number) {
  emit('update:seconds', s)
  if (ui.value.priceKind === 'minimax' && s === 10) emit('update:resolution', '768P')
}
function onResolutionChange(v: string) {
  emit('update:resolution', v)
  if (ui.value.priceKind === 'minimax' && v === '1080P') emit('update:seconds', 6)
}

const authStore = useAuthStore()
const globalConfig = computed<Readonly<Record<string, unknown>>>(() => authStore.globalConfig || {})
function toNum(v: unknown, d = 0) { const n = Number(v); return isNaN(n) ? d : n }

const promptExtraEl = ref<HTMLElement | null>(null)
const promptExtraElOld = ref<HTMLElement | null>(null)
const promptRichEl = ref<HTMLElement | null>(null)
const promptRichElOld = ref<HTMLElement | null>(null)
const subjectQuery = ref('')
const subjectMenuOpen = ref(false)
const isEditingExtra = ref(false)
const isEditingRich = ref(false)
const baseMerged = computed(() => (props.textRefs || []).map((t) => String(t.content || '').trim()).filter(Boolean).join(' '))
function getExtraFromPrompt(prompt: string) {
  const base = String(baseMerged.value || '')
  if (!base) return String(prompt || '')
  if (String(prompt || '').startsWith(base)) return String(prompt || '').slice(base.length).trimStart()
  return String(prompt || '')
}
function escapeHtml(input: string) {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
function buildPromptHtml(prompt: string) {
  const src = String(prompt || '')
  const subjects = subjectOptionsResolved.value
  if (!subjects.length) return escapeHtml(src)
  const ids = subjects
    .map((s) => String(s?.id || '').trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
  if (!ids.length) return escapeHtml(src)
  const nameMap = new Map<string, string>()
  for (const s of subjects) {
    const id = String(s?.id || '').trim()
    if (!id) continue
    nameMap.set(id, String(s?.name || id))
  }
  let out = ''
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (ch !== '@') {
      out += escapeHtml(ch)
      i += 1
      continue
    }
    const after = src.slice(i + 1)
    const match = ids.find((id) => after.startsWith(id))
    if (!match) {
      out += escapeHtml(ch)
      i += 1
      continue
    }
    const label = nameMap.get(match) || match
    out += `<span class="subject-tag" data-subject-id="${escapeHtml(match)}" contenteditable="false">@${escapeHtml(label)}</span>`
    i += 1 + match.length
  }
  return out
}
function setRichPrompt(el: HTMLElement | null, prompt: string) {
  if (!el) return
  el.innerHTML = buildPromptHtml(prompt)
}
function placeCaretAtEnd(el: HTMLElement | null) {
  if (!el) return
  try {
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    const selection = window.getSelection()
    if (!selection) return
    selection.removeAllRanges()
    selection.addRange(range)
  } catch {}
}
function extractPromptFromRich(el: HTMLElement | null) {
  if (!el) return ''
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent || '')
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const elNode = node as HTMLElement
    if (elNode.dataset && elNode.dataset.subjectId) {
      parts.push(`@${elNode.dataset.subjectId}`)
      return
    }
    if (elNode.tagName === 'BR') {
      parts.push('\n')
      return
    }
    if (elNode.tagName === 'DIV' || elNode.tagName === 'P') {
      if (parts.length) parts.push('\n')
    }
    for (const child of Array.from(elNode.childNodes)) walk(child)
  }
  for (const child of Array.from(el.childNodes)) walk(child)
  return parts.join('')
}
function syncExtraText() {
  if (isEditingExtra.value) return
  const extra = getExtraFromPrompt(String(props.prompt || ''))
  if (subjectOptionsResolved.value.length) {
    setRichPrompt(promptExtraEl.value, extra)
    setRichPrompt(promptExtraElOld.value, extra)
  } else {
    if (promptExtraEl.value) promptExtraEl.value.textContent = extra
    if (promptExtraElOld.value) promptExtraElOld.value.textContent = extra
  }
}
function syncRichPrompt() {
  if (isEditingRich.value) return
  setRichPrompt(promptRichEl.value, String(props.prompt || ''))
  setRichPrompt(promptRichElOld.value, String(props.prompt || ''))
}
function onExtraInput() {
  const extra = String(extractPromptFromRich(promptExtraEl.value)).trim()
  const merged = [String(baseMerged.value || '').trim(), extra].filter((v) => v).join(' ')
  emit('update:prompt', merged)
}
function onExtraInputOld() {
  const extra = String(extractPromptFromRich(promptExtraElOld.value)).trim()
  const merged = [String(baseMerged.value || '').trim(), extra].filter((v) => v).join(' ')
  emit('update:prompt', merged)
}

const subjectOptionsResolved = computed<SubjectOption[]>(() => Array.isArray(props.subjectOptions) ? props.subjectOptions : [])
const videoProtectedPromptTokens = computed(() => {
  const mediaTokens = (props.mediaMentionOptions || [])
    .map((it) => `@${String(it?.token || '').trim()}`)
    .filter((token) => token.length > 1)
  const subjectTokens = subjectOptionsResolved.value
    .map((it) => `@${String(it?.id || '').trim()}`)
    .filter((token) => token.length > 1)
  return Array.from(new Set([...mediaTokens, ...subjectTokens]))
})
const subjectImages = computed(() => {
  const prompt = String(props.prompt || '')
  const out: Array<{ id: string; name: string; url: string }> = []
  const seen = new Set<string>()
  for (const s of subjectOptionsResolved.value) {
    const id = String(s?.id || '').trim()
    if (!id || !prompt.includes(`@${id}`)) continue
    const imgs = Array.isArray(s.images) ? s.images : []
    const url = String(imgs[0] || '').trim()
    if (!url || seen.has(url)) continue
    seen.add(url)
    out.push({ id, name: String(s?.name || id), url })
  }
  return out
})
const showEmbeddedMediaArea = computed(() =>
  ((ui.value.supportHead || ui.value.supportTail || ui.value.supportRefs || subjectImages.value.length) &&
    (!!effectiveHeadImage.value || !!effectiveTailImage.value || props.refImages.length > 0 || subjectImages.value.length > 0 || isDualSupport.value || isHeadTailOnly.value || isRefOnly.value)) ||
  (supportsRefVideo.value && !!props.refVideos?.length)
)
const filteredSubjectOptions = computed(() => {
  const q = String(subjectQuery.value || '').trim().toLowerCase()
  if (!q) return subjectOptionsResolved.value
  return subjectOptionsResolved.value.filter((s) =>
    String(s.id || '').toLowerCase().includes(q) ||
    String(s.name || '').toLowerCase().includes(q)
  )
})
const subjectList = computed(() => {
  const seen = new Set<string>()
  const unique: SubjectOption[] = []
  for (const item of filteredSubjectOptions.value) {
    const key = String(item?.id || '').trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    unique.push(item)
  }
  return unique
})

function getSubjectQueryFromText(text: string) {
  const idx = text.lastIndexOf('@')
  if (idx < 0) return null
  const after = text.slice(idx + 1)
  if (after.length && /[\s\n]/.test(after)) return null
  return { idx, query: after }
}

function updateSubjectMenuFromText(text: string) {
  const hit = getSubjectQueryFromText(String(text || ''))
  if (!hit) {
    subjectMenuOpen.value = false
    subjectQuery.value = ''
    return
  }
  subjectQuery.value = hit.query
  subjectMenuOpen.value = true
}

function replaceLastMention(text: string, query: string, id: string) {
  const needle = `@${String(query || '').trim()}`
  const idx = text.lastIndexOf(needle)
  if (idx >= 0) {
    return `${text.slice(0, idx)}@${id} ${text.slice(idx + needle.length)}`
  }
  return `${text}${text && !/\s$/.test(text) ? ' ' : ''}@${id} `
}

function insertSubjectMention(subject: SubjectOption) {
  const id = String(subject?.id || '').trim()
  if (!id) return
  const base = String(props.prompt || '')
  const next = replaceLastMention(base, subjectQuery.value, id)
  emit('update:prompt', next)
  if (subjectOptionsResolved.value.length) {
    setRichPrompt(promptRichEl.value, next)
    setRichPrompt(promptRichElOld.value, next)
    nextTick(() => {
      const target = (props.embedded ? promptRichEl.value : promptRichElOld.value) || promptRichEl.value || promptRichElOld.value
      if (!target) return
      target.focus()
      placeCaretAtEnd(target)
    })
  }
  subjectMenuOpen.value = false
  subjectQuery.value = ''
}

function onPromptRichInputOld() {
  const next = extractPromptFromRich(promptRichElOld.value)
  emit('update:prompt', next)
  updateSubjectMenuFromText(String(next || ''))
}

watch([() => props.prompt, () => props.textRefs, () => props.subjectOptions], () => {
  syncExtraText()
  syncRichPrompt()
}, { deep: true, flush: 'post', immediate: true })

onMounted(() => {
  syncExtraText()
  syncRichPrompt()
  fetchModelDisplayConfig('video')
    .then((res: any) => {
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : [])
      remoteModelConfigs.value = list
    })
    .catch(() => {})
})

// Price calculation helpers
function getPriceRange(baseKey: string, modelType: 'vidu' | 'kling' | 'wan' | 'seedance' | 'minimax' = 'vidu'): string {
  const base = toNum(globalConfig.value[baseKey], 0)

  if (modelType === 'vidu') {
    let prefix = ''
    if (baseKey === 'videoViduPrice') prefix = 'viduQ2Price'
    if (baseKey === 'videoViduProPrice') prefix = 'viduQ2ProPrice'
    if (baseKey === 'videoViduTurboPrice') prefix = 'viduQ2TurboPrice'
    if (baseKey === 'videoViduQ3ProPrice') prefix = 'viduQ3ProPrice'
    if (baseKey === 'videoViduQ3TurboPrice') prefix = 'viduQ3TurboPrice'

    if (prefix) {
       const p5_540 = globalConfig.value[`${prefix}_5_540p`] || base
       const p10_1080 = globalConfig.value[`${prefix}_10_1080p`]
       if (p10_1080 && Number(p10_1080) > Number(p5_540)) {
         return `${p5_540}~${p10_1080}`
       }
    }
  }

  if (modelType === 'kling') {
    // Kling keys: kelingStdPrice5, kelingStdPrice10, kelingProPrice5, kelingProPrice10, etc.
    // Determine prefix based on baseKey
    // Kling 1.6: kelingV16...
    // Kling 2.1: kelingV21...
    // Kling 2.5: kelingV25Turbo...
    // Default fallback to base keling...

    let prefix = 'keling'
    if (baseKey === 'videoKling16Price') prefix = 'kelingV16'
    if (baseKey === 'videoKling21Price') prefix = 'kelingV21'
    if (baseKey === 'videoKling25Price') prefix = 'kelingV25Turbo' // Assuming 2.5 maps to V25Turbo based on config
    if (baseKey === 'videoKling26Price') prefix = 'kelingV26'
    if (baseKey === 'videoKlingO1Price') prefix = 'kelingO1'

    // Check Std 5s vs Pro 10s (max range)
    const p5 = globalConfig.value[`${prefix}StdPrice5`] || globalConfig.value[`${prefix}Price5`] || base
    const p10 = globalConfig.value[`${prefix}ProPrice10`] || globalConfig.value[`${prefix}Price10`]

    // If we can't find specific V16/V21 keys, try generic kelingStdPrice5
    const minP = p5
    const maxP = p10 || globalConfig.value[`${prefix}StdPrice10`]

    if (maxP && Number(maxP) > Number(minP)) {
      return `${minP}~${maxP}`
    }
  }

  if (modelType === 'wan') {
    // Wan keys: wan25Price_5_480P (Note Uppercase P)
    let prefix = 'wan25Price'
    if (baseKey === 'videoWan21Price') prefix = 'wan22Price' // If we had a separate key
    if (baseKey === 'wan26Price') prefix = 'wan26Price'

    if (prefix === 'wan26Price') {
       const p5_720 = globalConfig.value[`${prefix}_5_720P`] || base
       const p15_1080 = globalConfig.value[`${prefix}_15_1080P`]
       if (p15_1080 && Number(p15_1080) > Number(p5_720)) {
         return `${p5_720}~${p15_1080}`
       }
    } else {
        const p5_480 = globalConfig.value[`${prefix}_5_480P`] || base
        const p10_1080 = globalConfig.value[`${prefix}_10_1080P`]

        if (p10_1080 && Number(p10_1080) > Number(p5_480)) {
          return `${p5_480}~${p10_1080}`
        }
    }
  }

  if (modelType === 'seedance') {
    // Seedance keys: seedanceLitePrice_5_480p
    let prefix = 'seedanceLitePrice'
    if (baseKey === 'videoSeedanceProPrice') prefix = 'seedanceProPrice'
    if (baseKey === 'videoSeedance20Price') prefix = 'seedance20Price'

    const p5_480 = globalConfig.value[`${prefix}_5_480p`] || base
    const p10_1080 = globalConfig.value[`${prefix}_10_1080p`]

    if (p10_1080 && Number(p10_1080) > Number(p5_480)) {
      return `${p5_480}~${p10_1080}`
    }
  }

  if (modelType === 'minimax') {
    // Hailuo keys: minimaxHailuo23Price768P6
    // Hailuo-Fast keys: minimaxHailuo23FastPrice768P6
    let prefix = 'minimaxHailuo23Price'
    if (baseKey === 'minimaxHailuo23FastPrice') prefix = 'minimaxHailuo23FastPrice'

    const p6_768 = globalConfig.value[`${prefix}768P6`] || base
    const p10_1080 = globalConfig.value[`${prefix}1080P10`]

    if (p10_1080 && Number(p10_1080) > Number(p6_768)) {
      return `${p6_768}~${p10_1080}`
    }
  }

  return ''
}

const defaultModelOptions = computed<ModelOption[]>(() => {
  const opts: ModelOption[] = [
    { label: 'Seedance 2.5', value: 'seedance-2.5', desc: '多模态视频生成、编辑与延长', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/jimeng-color.png', deduct: toNum(Reflect.get(globalConfig.value, 'videoSeedance20Price'), 5), eta: '3min', capabilities: seedance25VideoCapabilities },
    { label: 'Seedance 2.0', value: 'seedance-2.0', desc: '即梦 多模态视频生成', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.videoSeedance20Price, 5), priceLabel: getPriceRange('videoSeedance20Price', 'seedance'), eta: '3min' },
    { label: 'Seedance 2.0 Fast', value: 'seedance-2.0-fast', desc: '即梦 2.0 极速版', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.videoSeedance20Price, 5), priceLabel: getPriceRange('videoSeedance20Price', 'seedance'), eta: '2min' },
    { label: 'HappyHorse 1.0', value: 'happyhorse', desc: '阿里 HappyHorse 1.0 文生/图生视频，720P/1080P 高质量，按秒计费', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/bailian-color.png', deduct: toNum(globalConfig.value.happyhorseRate720P, 9), priceLabel: '', eta: '2min' },
    { label: 'Sora 2.0', value: 'sora2', desc: 'OpenAI 发布的视频生成模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/openai.png', deduct: toNum(globalConfig.value.sora2Price, 5), eta: '5min' },
    { label: 'Veo 3.1', value: 'veo3.1', desc: 'Google Veo 3.1 文生视频', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/google-color.png', deduct: toNum(globalConfig.value.veo31Price, 2), eta: '1-3min' },
    { label: 'Veo 3.1 Pro', value: 'veo3.1-pro', desc: 'Veo 3.1 Pro 高质量', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/google-color.png', deduct: toNum(globalConfig.value.veo31ProPrice, 3), eta: '1-3min' },
    { label: 'Veo 3.1 Components', value: 'veo3.1-components', desc: 'Veo 3.1 多图参考', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/google-color.png', deduct: toNum(globalConfig.value.veo31ComponentsPrice, 2), eta: '1-3min' },
    { label: 'Hailuo 2.3', value: 'minimax-hailuo-2.3', desc: 'MiniMax Hailuo 2.3 视频生成', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/minimax-color.png', deduct: toNum(globalConfig.value.minimaxHailuo23Price768P6, 4), priceLabel: getPriceRange('minimaxHailuo23Price', 'minimax'), eta: '2min' },
    { label: 'Hailuo 2.3 Fast', value: 'minimax-hailuo-2.3-fast', desc: 'MiniMax Hailuo 2.3 Fast 极速版', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/minimax-color.png', deduct: toNum(globalConfig.value.minimaxHailuo23FastPrice768P6, 4), priceLabel: getPriceRange('minimaxHailuo23FastPrice', 'minimax'), eta: '1min' },
    { label: 'Hailuo S2V-01', value: 'minimax-s2v-01', desc: 'MiniMax S2V-01 视频生成', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/minimax-color.png', deduct: toNum(globalConfig.value.minimaxS2V01Price, 4), eta: '2min' },
    { label: 'Kling 2.6', value: 'kling-video-v2-6', desc: '打通“音”“画”两个世界：音画同出，高度协调节奏、情绪与叙事表达', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/kling-color.png', deduct: toNum(globalConfig.value.videoKlingPrice, 5), priceLabel: getPriceRange('videoKling26Price', 'kling'), eta: '3min' },
    // { label: 'Kling O1', value: 'kling-video-o1', desc: '输入任何内容，支持多模态视频生成 · 统一创作与修改 · 解决视频一致性问题 · 强大组合，创意更多', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/kling-color.png', deduct: toNum(globalConfig.value.videoKlingPrice, 5), priceLabel: getPriceRange('videoKlingO1Price', 'kling'), eta: '3min' },
    { label: 'Kling 2.5', value: 'kling-2.5', desc: '快手发布的视频生成模型 2.5', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/kling-color.png', deduct: toNum(globalConfig.value.videoKlingPrice, 5), priceLabel: getPriceRange('videoKling25Price', 'kling'), eta: '3min' },
    { label: 'Kling 2.1', value: 'kling-2.1', desc: '快手发布的视频生成模型 2.1', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/kling-color.png', deduct: toNum(globalConfig.value.videoKlingPrice, 5), priceLabel: getPriceRange('videoKling21Price', 'kling'), eta: '3min' },
    { label: 'Kling 1.6', value: 'kling-v1-6', desc: '快手发布的视频生成模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/kling-color.png', deduct: toNum(globalConfig.value.videoKlingPrice, 5), priceLabel: getPriceRange('videoKling16Price', 'kling'), eta: '3min' },
    { label: 'Seedance Lite', value: 'seedance-lite', desc: '即梦 Lite', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.videoSeedanceLitePrice, 4), priceLabel: getPriceRange('videoSeedanceLitePrice', 'seedance'), eta: '2min' },
    { label: 'Seedance Pro', value: 'seedance-pro', desc: '即梦 Pro', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/jimeng-color.png', deduct: toNum(globalConfig.value.videoSeedanceProPrice, 6), priceLabel: getPriceRange('videoSeedanceProPrice', 'seedance'), eta: '3min' },
    { label: 'Luma Ray 2', value: 'ray-2', desc: 'Luma 发布的视频生成模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/luma.png', deduct: toNum(globalConfig.value.videoLumaPrice, 4), eta: '3min' },
    { label: 'Pika 2.0', value: 'pika-2.0', desc: 'Pika 发布的视频生成模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/pika.png', deduct: toNum(globalConfig.value.videoPikaPrice, 4), eta: '2min' },
    { label: 'Runway Gen-3', value: 'gen3a_turbo', desc: 'Runway 发布的视频生成模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/runway.png', deduct: toNum(globalConfig.value.videoRunwayPrice, 5), eta: '3min' },
    { label: 'Vidu Q3 Pro', value: 'viduq3-pro', desc: '高效生成优质音视频内容，让视频内容更生动、更形象、更立体，效果更好', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/vidu-color.png', deduct: toNum(globalConfig.value.videoViduQ3ProPrice, 6), priceLabel: getPriceRange('videoViduQ3ProPrice', 'vidu'), eta: '3min' },
    { label: 'Vidu Q3 Turbo', value: 'viduq3-turbo', desc: '对比viduq3-pro，生成速度更快', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/vidu-color.png', deduct: toNum(globalConfig.value.videoViduQ3TurboPrice, 3), priceLabel: getPriceRange('videoViduQ3TurboPrice', 'vidu'), eta: '1min' },
    { label: 'Vidu Q2 Pro', value: 'viduq2-pro', desc: 'Vidu 2.0 高清版', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/vidu-color.png', deduct: toNum(globalConfig.value.videoViduProPrice, 6), priceLabel: getPriceRange('videoViduProPrice', 'vidu'), eta: '3min' },
    { label: 'Vidu Q2 Turbo', value: 'viduq2-turbo', desc: 'Vidu 2.0 极速版', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/vidu-color.png', deduct: toNum(globalConfig.value.videoViduTurboPrice, 3), priceLabel: getPriceRange('videoViduTurboPrice', 'vidu'), eta: '1min' },
    { label: 'Vidu Q2', value: 'viduq2', desc: '生数科技发布的视频生成模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/vidu-color.png', deduct: toNum(globalConfig.value.videoViduPrice, 4), priceLabel: getPriceRange('videoViduPrice', 'vidu'), eta: '2min' },
    { label: 'Wan 2.7', value: 'wan2.7', desc: '阿里万相 2.7，支持文生/图生/参考生/视频编辑，2~15秒灵活时长', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/bailian-color.png', deduct: 12, priceLabel: '12~150', eta: '2min' },
    { label: 'Wan 2.6', value: 'wan2.6', desc: '阿里万相实验室发布的视频生成模型，支持文生/首尾帧生视频与参考音频/视频', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/bailian-color.png', deduct: toNum(globalConfig.value.videoWanPrice, 4), priceLabel: getPriceRange('wan26Price', 'wan'), eta: '2min' },
    { label: 'Wan 2.5', value: 'wan2.5', desc: '阿里万相实验室发布的视频生成模型', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/1.75.0/files/dark/bailian-color.png', deduct: toNum(globalConfig.value.videoWanPrice, 4), priceLabel: getPriceRange('videoWanPrice', 'wan'), eta: '2min' },
  ]
  const cfg = globalConfig.value
  const statusMap: Record<string, unknown> = {
    'sora2': cfg['sora2Status'],
    'ray-2': cfg['lumaStatus'],
    'pika-2.0': cfg['lumaPikaModelStatus'],
    'gen3a_turbo': cfg['lumaRunwayModelStatus'],
    'viduq2': cfg['viduStatus'],
    'viduq2-pro': cfg['viduStatus'],
    'viduq2-turbo': cfg['viduStatus'],
    'viduq3-pro': cfg['viduStatus'],
    'viduq3-turbo': cfg['viduStatus'],
    'kling-video-v2-6': cfg['kelingStatus'],
    'kling-video-o1': cfg['kelingStatus'],
    'kling-2.5': cfg['kelingStatus'],
    'kling-2.1': cfg['kelingStatus'],
    'kling-v1-6': cfg['kelingStatus'],
    'veo3.1': cfg['veoStatus'],
    'seedance-2.5': Reflect.get(cfg, 'seedanceStatus'),
    'seedance-2.0': cfg['seedanceStatus'],
    'seedance-2.0-fast': cfg['seedanceStatus'],
    'seedance-lite': cfg['seedanceStatus'],
    'seedance-pro': cfg['seedanceStatus'],
    'wan2.7': cfg['wanStatus'],
    'happyhorse': cfg['wanStatus'],
    'wan2.6': cfg['wanStatus'],
    'wan2.5': cfg['wanStatus'],
    'minimax-hailuo-2.3': cfg['minimaxStatus'],
    'minimax-hailuo-2.3-fast': cfg['minimaxStatus'],
    'minimax-s2v-01': cfg['minimaxStatus']
  }
  const enabled = (v: string) => {
    // 前端隐藏 Sora 2.0（保留代码，不删除，后续如需恢复移除此行即可）
    if (v === 'sora2') return false
    const s = statusMap[v]
    if (s === undefined) return true
    return s === '1' || s === 1 || s === true
  }
  return opts.filter(o => enabled(o.value))
})
const remoteModelConfigs = ref<ModelDisplayConfig[]>([])
const modelOptionsFromConfig = computed<ModelOption[]>(() => {
  const base = props.modelOptions && props.modelOptions.length ? props.modelOptions : defaultModelOptions.value
  if (!remoteModelConfigs.value.length) return authStore.userInfo.km ? [] : base
  const byValue = new Map(base.map((item) => [item.value, item]))
  return remoteModelConfigs.value.map((cfg) => {
      const old = byValue.get(cfg.model)
      return {
        ...old,
        label: cfg.displayName || old?.label || cfg.model,
        value: cfg.model,
        icon: resolveLobeIconUrl(cfg.icon) || old?.icon,
        desc: cfg.description || old?.desc,
        capabilities: cfg.capabilities || old?.capabilities,
      }
    }) as ModelOption[]
})
const modelOptionsResolved = computed<ModelOption[]>(() => authStore.userInfo.km || modelOptionsFromConfig.value.length ? modelOptionsFromConfig.value : (props.modelOptions && props.modelOptions.length ? props.modelOptions : defaultModelOptions.value))
const selectedModel = computed<ModelOption | null>(() => modelOptionsResolved.value.find((option) => option.value === props.mode) || null)
const kmMissing = computed(() => !!authStore.userInfo.km && !selectedModel.value)
const kmModelHint = computed(() => authStore.userInfo.km?.unavailable ? '模型目录暂不可查' : modelOptionsResolved.value.length ? '请选择可用模型' : '暂无可用模型')
const selectedCapabilities = computed<Record<string, any>>(() => ({ ...(isSeedance25Mode.value ? seedance25VideoCapabilities : {}), ...selectedModel.value?.capabilities }))
const supportsRefVideo = computed(() => selectedCapabilities.value.supportsRefVideo === true)
const maxRefVideos = computed(() => Math.max(1, Number(selectedCapabilities.value.maxRefVideos || 1)))
const showModelList = ref(false)
function selectModel(value: string) { if (props.readonly) { showModelList.value = false; return } ; if (value === props.mode) { showModelList.value = false; return } ; emit('update:mode', value); showModelList.value = false }

const hasDefaultedModel = ref(false)
watch([modelOptionsResolved, () => props.mode, () => props.readonly], ([opts, mode, ro]) => {
  if (hasDefaultedModel.value) return
  const inList = !!opts.find(o => o.value === mode)
  if (!ro && (!mode || !inList) && opts.length) {
    emit('update:mode', opts[0].value)
    hasDefaultedModel.value = true
  }
}, { immediate: true })

const klingMode = ref<'std'|'pro'>(props.mode === 'kling-2.5' ? 'pro' : 'std')
const klingSound = ref(false)
watch(() => props.mode, (m) => {
  if (m === 'kling-video-v2-6' || m === 'kling-video-o1' || m === 'kling-2.5') klingMode.value = 'pro'
  else if (m && String(m).startsWith('kling-')) klingMode.value = 'std'
  klingSound.value = false
}, { immediate: true })

const isKling26 = computed(() => props.mode === 'kling-video-v2-6')
const isKlingAudioCapable = computed(() => isKling26.value)

const MODEL_UI: Record<string, { showAspect: boolean; durationControl: 'none'|'select'|'buttons'|'input'; resolutionKind: 'none'|'seedance'|'wan'|'vidu'|'minimax'|'veo'; supportHead: boolean; supportTail: boolean; supportRefs: boolean; refsLimit: number; priceKind: 'seedance'|'wan'|'vidu'|'kling'|'minimax'|'minimax-s2v'|null }> = {
  'seedance-2.0': { showAspect: true, durationControl: 'select', resolutionKind: 'seedance', supportHead: true, supportTail: true, supportRefs: true, refsLimit: 9, priceKind: 'seedance' },
  'seedance-2.0-fast': { showAspect: true, durationControl: 'select', resolutionKind: 'seedance', supportHead: true, supportTail: true, supportRefs: true, refsLimit: 9, priceKind: 'seedance' },
  'seedance-lite': { showAspect: true, durationControl: 'select', resolutionKind: 'seedance', supportHead: true, supportTail: true, supportRefs: true, refsLimit: 4, priceKind: 'seedance' },
  'seedance-pro': { showAspect: true, durationControl: 'select', resolutionKind: 'seedance', supportHead: true, supportTail: true, supportRefs: false, refsLimit: 0, priceKind: 'seedance' },
  'wan2.7': { showAspect: true, durationControl: 'select', resolutionKind: 'wan', supportHead: true, supportTail: true, supportRefs: true, refsLimit: 3, priceKind: 'wan' },
  'happyhorse': { showAspect: true, durationControl: 'select', resolutionKind: 'wan', supportHead: true, supportTail: false, supportRefs: false, refsLimit: 0, priceKind: 'wan' },
  'wan2.6': { showAspect: true, durationControl: 'select', resolutionKind: 'wan', supportHead: true, supportTail: false, supportRefs: true, refsLimit: 1, priceKind: 'wan' },
  'wan2.5': { showAspect: false, durationControl: 'select', resolutionKind: 'wan', supportHead: true, supportTail: true, supportRefs: false, refsLimit: 0, priceKind: 'wan' },
  'sora2': { showAspect: true, durationControl: 'buttons', resolutionKind: 'none', supportHead: false, supportTail: false, supportRefs: true, refsLimit: 1, priceKind: null },
  'veo3.1': { showAspect: true, durationControl: 'input', resolutionKind: 'veo', supportHead: false, supportTail: false, supportRefs: true, refsLimit: 5, priceKind: null },
  'veo3.1-pro': { showAspect: true, durationControl: 'input', resolutionKind: 'veo', supportHead: false, supportTail: false, supportRefs: true, refsLimit: 5, priceKind: null },
  'veo3.1-components': { showAspect: true, durationControl: 'input', resolutionKind: 'veo', supportHead: false, supportTail: false, supportRefs: true, refsLimit: 5, priceKind: null },
  'viduq3-pro': { showAspect: true, durationControl: 'select', resolutionKind: 'vidu', supportHead: true, supportTail: true, supportRefs: false, refsLimit: 0, priceKind: 'vidu' },
  'viduq3-turbo': { showAspect: true, durationControl: 'select', resolutionKind: 'vidu', supportHead: true, supportTail: true, supportRefs: true, refsLimit: 7, priceKind: 'vidu' },
  'viduq2-pro': { showAspect: true, durationControl: 'select', resolutionKind: 'vidu', supportHead: true, supportTail: true, supportRefs: false, refsLimit: 0, priceKind: 'vidu' },
  'viduq2-turbo': { showAspect: true, durationControl: 'select', resolutionKind: 'vidu', supportHead: true, supportTail: true, supportRefs: true, refsLimit: 7, priceKind: 'vidu' },
  'viduq2': { showAspect: true, durationControl: 'select', resolutionKind: 'vidu', supportHead: false, supportTail: false, supportRefs: true, refsLimit: 7, priceKind: 'vidu' },
  'kling-video-v2-6': { showAspect: true, durationControl: 'select', resolutionKind: 'none', supportHead: true, supportTail: true, supportRefs: false, refsLimit: 0, priceKind: null },
  'kling-video-o1': { showAspect: true, durationControl: 'select', resolutionKind: 'none', supportHead: true, supportTail: true, supportRefs: true, refsLimit: 4, priceKind: null },
  'kling-2.5': { showAspect: true, durationControl: 'select', resolutionKind: 'none', supportHead: true, supportTail: true, supportRefs: false, refsLimit: 0, priceKind: null },
  'kling-2.1': { showAspect: true, durationControl: 'select', resolutionKind: 'none', supportHead: true, supportTail: true, supportRefs: false, refsLimit: 0, priceKind: null },
  'kling-v1-6': { showAspect: true, durationControl: 'select', resolutionKind: 'none', supportHead: true, supportTail: true, supportRefs: true, refsLimit: 4, priceKind: null },
  'minimax-hailuo-2.3': { showAspect: false, durationControl: 'select', resolutionKind: 'minimax', supportHead: true, supportTail: false, supportRefs: false, refsLimit: 0, priceKind: 'minimax' },
  'minimax-hailuo-2.3-fast': { showAspect: false, durationControl: 'select', resolutionKind: 'minimax', supportHead: true, supportTail: false, supportRefs: false, refsLimit: 0, priceKind: 'minimax' },
  'minimax-s2v-01': { showAspect: true, durationControl: 'none', resolutionKind: 'none', supportHead: false, supportTail: false, supportRefs: true, refsLimit: 1, priceKind: 'minimax-s2v' },
}
const ui = computed(() => {
  const base = (isSeedance25Mode.value ? { showAspect: true, durationControl: 'select' as const, resolutionKind: 'seedance' as const, supportHead: true, supportTail: true, supportRefs: true, refsLimit: 30, priceKind: null } : MODEL_UI[props.mode]) || { showAspect: true, durationControl: 'input' as const, resolutionKind: 'none' as const, supportHead: false, supportTail: false, supportRefs: true, refsLimit: 5, priceKind: null }
  const caps = selectedCapabilities.value || {}
  return {
    ...base,
    showAspect: Array.isArray(caps.ratios) && caps.ratios.length ? true : base.showAspect,
    supportHead: caps.supportsHeadImage !== undefined ? !!caps.supportsHeadImage : base.supportHead,
    supportTail: caps.supportsTailImage !== undefined ? !!caps.supportsTailImage : base.supportTail,
    supportRefs: caps.supportsRefImages !== undefined ? !!caps.supportsRefImages : base.supportRefs,
    refsLimit: caps.maxRefImages !== undefined ? Number(caps.maxRefImages || 0) : base.refsLimit,
  }
})

const isViduMode = computed(() => String(props.mode || '').startsWith('viduq2') || String(props.mode || '').startsWith('viduq3'))
const allowSubjectWithRefs = computed(() => isViduMode.value)
const viduAudio = ref(true)
watch(() => props.mode, (m) => {
  viduAudio.value = (m === 'viduq3-pro' || m === 'viduq3-turbo')
}, { immediate: true })
const isSeedance20Mode = computed(() => ['seedance-2.0', 'seedance-2.0-fast'].includes(String(props.mode || '')))
const seedance20GenerateAudio = computed(() => props.seedanceGenerateAudio !== undefined ? props.seedanceGenerateAudio : true)
const seedance20AdvancedEnabled = computed(() => !!props.seedanceAdvancedEnabled)
const showAspect = computed(() => ui.value.showAspect)

const aspectOptions = computed(() => {
  if (Array.isArray(selectedCapabilities.value.ratios) && selectedCapabilities.value.ratios.length) {
    return selectedCapabilities.value.ratios.map((value: string) => ({ label: value === 'adaptive' ? '自适应' : value, value }))
  }
  const m = props.mode
  if (m === 'sora2' || String(m || '').startsWith('veo3')) {
    return [{ label: '16:9', value: '16:9' }, { label: '9:16', value: '9:16' }]
  }
  // Kling 系列：仅支持 16:9、9:16、1:1
  if (String(m || '').startsWith('kling-')) {
    return [{ label: '16:9', value: '16:9' }, { label: '9:16', value: '9:16' }, { label: '1:1', value: '1:1' }]
  }
  // Seedance 系列（2.0 / Lite / Pro）：支持含 21:9 电影画幅在内的六种比例
  if (m === 'seedance-2.0' || m === 'seedance-2.0-fast' || m === 'seedance-lite' || m === 'seedance-pro') {
    return [{ label: '3:4', value: '3:4' }, { label: '4:3', value: '4:3' }, { label: '16:9', value: '16:9' }, { label: '9:16', value: '9:16' }, { label: '1:1', value: '1:1' }, { label: '21:9', value: '21:9' }]
  }
  // Wan2.7：支持五种比例（不含 21:9）
  if (m === 'wan2.7') {
    return [{ label: '16:9', value: '16:9' }, { label: '9:16', value: '9:16' }, { label: '1:1', value: '1:1' }, { label: '4:3', value: '4:3' }, { label: '3:4', value: '3:4' }]
  }
  // HappyHorse-1.0：与 wan2.7 一致，支持五种比例
  if (m === 'happyhorse') {
    return [{ label: '16:9', value: '16:9' }, { label: '9:16', value: '9:16' }, { label: '1:1', value: '1:1' }, { label: '4:3', value: '4:3' }, { label: '3:4', value: '3:4' }]
  }
  return [{ label: '3:4', value: '3:4' }, { label: '4:3', value: '4:3' }, { label: '16:9', value: '16:9' }, { label: '9:16', value: '9:16' }, { label: '1:1', value: '1:1' }]
})

// 返回在 12x9 viewBox 内的等比矩形参数（居中）
function aspectIconSize(a: string) {
  const map: Record<string, { rw: number; rh: number }> = {
    '16:9':  { rw: 12, rh: 6.75 },
    '9:16':  { rw: 5.0625, rh: 9 },
    '4:3':   { rw: 10, rh: 7.5 },
    '3:4':   { rw: 6.75, rh: 9 },
    '1:1':   { rw: 8, rh: 8 },
    '21:9':  { rw: 12, rh: 5.14 },
  }
  const { rw, rh } = map[a] || { rw: 8, rh: 8 }
  const svgW = Math.max(12, rw + 1)
  const svgH = Math.max(9, rh + 1)
  return { w: svgW, h: svgH, x: (svgW - rw) / 2, y: (svgH - rh) / 2, rw, rh }
}

const refsLimitLabel = computed(() => {
  const limit = ui.value.refsLimit
  if (limit && limit > 0) return t('canvas.videoPanel.refImageWithLimit', { limit })
  return t('canvas.videoPanel.refImage')
})

const images = computed(() => props.refImages || [])
const referencedImageSet = computed(() => new Set((props.referencedImageIndices || []).map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)))
const referencedVideoSet = computed(() => new Set((props.referencedVideoIndices || []).map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)))
function refImageThumbClass(index: number) {
  return referencedImageSet.value.has(index + 1)
    ? '!border-[#edcf83] ring-2 ring-[#edcf83]/60 shadow-[0_0_10px_rgba(237,207,131,0.35)]'
    : 'border-white/20'
}
function refVideoThumbClass(index: number) {
  return referencedVideoSet.value.has(index + 1)
    ? '!border-[#edcf83] ring-2 ring-[#edcf83]/60 shadow-[0_0_10px_rgba(237,207,131,0.35)]'
    : 'border-white/20'
}

type SortMediaType = 'image' | 'video' | 'audio'
type RefPointerSortState = {
  pointerId: number
  mediaType: SortMediaType
  url: string
  startX: number
  moved: boolean
  urls: string[]
  container: HTMLElement | null
}
const refImageSortOrder = ref<string[] | null>(null)
const refVideoSortOrder = ref<string[] | null>(null)
const refAudioSortOrder = ref<string[] | null>(null)
const refPointerSort = ref<RefPointerSortState | null>(null)
const activeSortUrl = computed(() => refPointerSort.value?.url || '')
const sortingMediaType = computed(() => refPointerSort.value?.mediaType || null)
const sortedRefImages = computed(() => refImageSortOrder.value || props.refImages || [])
const sortedRefVideos = computed(() => refVideoSortOrder.value || props.refVideos || [])
const referenceAudioMetas = computed(() => normalizeSeedanceReferenceAudioMetas(props.referenceAudioMetas || [], isSeedance25Mode.value ? 10 : 3))
const sortedReferenceAudioMetas = computed(() => {
  const metas = referenceAudioMetas.value
  const order = refAudioSortOrder.value
  if (!order) return metas
  const byUrl = new Map(metas.map((item) => [item.url, item]))
  return order.map((url) => byUrl.get(url)).filter(Boolean) as SeedanceReferenceAudioMeta[]
})

function moveSortItem(list: string[], from: number, to: number) {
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
  if (commit && state && state.moved) {
    if (state.mediaType === 'image' && refImageSortOrder.value) {
      const next = [...refImageSortOrder.value]
      if (JSON.stringify(next) !== JSON.stringify(props.refImages || [])) {
        emit('reorder-refs', next)
        emit('refs-reordered', 'image')
      }
    }
    if (state.mediaType === 'video' && refVideoSortOrder.value) {
      const next = [...refVideoSortOrder.value]
      if (JSON.stringify(next) !== JSON.stringify(props.refVideos || [])) {
        emit('update:refVideos', next)
        emit('refs-reordered', 'video')
      }
    }
    if (state.mediaType === 'audio' && refAudioSortOrder.value) {
      const byUrl = new Map(referenceAudioMetas.value.map((item) => [item.url, item]))
      const next = refAudioSortOrder.value.map((url) => byUrl.get(url)).filter(Boolean) as SeedanceReferenceAudioMeta[]
      if (JSON.stringify(next.map((item) => item.url)) !== JSON.stringify(referenceAudioMetas.value.map((item) => item.url))) {
        emit('update:referenceAudioMetas', next)
        emit('refs-reordered', 'audio')
      }
    }
  }
  window.setTimeout(() => {
    refImageSortOrder.value = null
    refVideoSortOrder.value = null
    refAudioSortOrder.value = null
  }, 0)
}

function onRefPointerMove(e: PointerEvent) {
  const state = refPointerSort.value
  if (!state || e.pointerId !== state.pointerId) return
  const dx = Math.abs(e.clientX - state.startX)
  if (dx > 3) state.moved = true
  if (!state.moved) return
  e.preventDefault()
  const current = state.mediaType === 'video'
    ? (refVideoSortOrder.value || state.urls)
    : state.mediaType === 'audio'
      ? (refAudioSortOrder.value || state.urls)
      : (refImageSortOrder.value || state.urls)
  const from = current.indexOf(state.url)
  const to = getPointerTargetIndex(state.container, e.clientX, current.length)
  if (from >= 0 && to >= 0 && from !== to) {
    const next = moveSortItem(current, from, to)
    if (state.mediaType === 'video') refVideoSortOrder.value = next
    else if (state.mediaType === 'audio') refAudioSortOrder.value = next
    else refImageSortOrder.value = next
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

function onRefItemPointerDown(e: PointerEvent, mediaType: SortMediaType, index: number, url: string) {
  if (props.readonly || e.button !== 0) return
  const target = e.target as HTMLElement | null
  if (target?.closest('button')) return
  const urls = mediaType === 'video' ? [...(props.refVideos || [])] : mediaType === 'audio' ? referenceAudioMetas.value.map((item) => item.url) : [...(props.refImages || [])]
  if (urls.length <= 1 || urls[index] !== url) return
  const container = (e.currentTarget as HTMLElement | null)?.closest(`[data-ref-sort-list="video-${mediaType}"]`) as HTMLElement | null
  e.stopPropagation()
  if (mediaType === 'video') refVideoSortOrder.value = urls
  else if (mediaType === 'audio') refAudioSortOrder.value = urls
  else refImageSortOrder.value = urls
  refPointerSort.value = { pointerId: e.pointerId, mediaType, url, startX: e.clientX, moved: false, urls, container }
  try { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId) } catch {}
  window.addEventListener('pointermove', onRefPointerMove, { passive: false })
  window.addEventListener('pointerup', onRefPointerUp)
  window.addEventListener('pointercancel', onRefPointerCancel)
}

onBeforeUnmount(() => cleanupRefPointerSort(false))

function removeReferenceAudio(url: string) {
  const target = String(url || '').trim()
  if (!target) return
  emit('update:referenceAudioMetas', referenceAudioMetas.value.filter((item) => item.url !== target))
}
const resolutionWan = computed(() => props.resolution)
const wanShotType = computed(() => (props.wanShotType || 'single') as 'single'|'multi')
const wanPromptExtend = computed(() => typeof props.wanPromptExtend === 'boolean' ? props.wanPromptExtend : false)

const showWanMore = ref(false)
watch(() => props.mode, (m) => {
  if (m !== 'wan2.6') showWanMore.value = false
})

function onWanPromptOptimizeChange(v: boolean) {
  emit('update:wanPromptExtend', v)
  if (!v) emit('update:wanShotType', 'single')
}
function onWanSmartMultiChange(v: boolean) {
  if (!wanPromptExtend.value || props.readonly) return
  emit('update:wanShotType', v ? 'multi' : 'single')
}
const effectiveHeadImage = computed(() => {
  const imgs = images.value
  if (effectiveInputType.value === 'head-tail' && ui.value.supportHead) return (props.headImage || (imgs[0] || ''))
  if (!ui.value.supportRefs && ui.value.supportHead) return (props.headImage || (imgs[0] || ''))
  return props.headImage || ''
})
const effectiveTailImage = computed(() => {
  const imgs = images.value
  if (effectiveInputType.value === 'head-tail' && ui.value.supportTail) return (props.tailImage || (imgs[1] || ''))
  if (!ui.value.supportRefs && ui.value.supportTail) return (props.tailImage || (imgs[1] || ''))
  return props.tailImage || ''
})


const genericCapabilities = computed(() => normalizeGenericVideoCapabilities(selectedCapabilities.value))
const seedanceForm = ref(createGenericVideoForm(genericCapabilities.value))
watch([() => props.activeId, () => props.mode, () => props.seedanceOptions], () => {
  const options = normalizeSeedance25Options(props.seedanceOptions)
  Object.assign(seedanceForm.value, options)
}, { immediate: true, deep: true })
watch(seedanceForm, value => {
  if (!isSeedance25Mode.value) return
  const options = normalizeSeedance25Options({ ...value, taskType: value.taskType as Seedance25CanvasOptions['taskType'], outputFormat: value.outputFormat as Seedance25CanvasOptions['outputFormat'] })
  if (JSON.stringify(options) !== JSON.stringify(normalizeSeedance25Options(props.seedanceOptions))) emit('update:seedanceOptions', options)
  if (['edit', 'extend'].includes(value.taskType)) {
    if (inputType.value !== 'reference') switchInputType('reference')
    if (props.aspect !== 'adaptive') emit('update:aspect', 'adaptive')
  }
  if (value.taskType === 'edit' && props.seconds !== -1) emit('update:seconds', -1)
  if (value.draft && String(props.resolution || '').toLowerCase() !== '480p') emit('update:resolution', '480p')
  if (value.generateAudio !== seedance20GenerateAudio.value) emit('update:seedanceGenerateAudio', value.generateAudio)
}, { deep: true })
watch(() => props.seedanceGenerateAudio, value => { seedanceForm.value.generateAudio = value !== false }, { immediate: true })
watch([isSeedance25Mode, () => seedanceForm.value.draft, () => props.resolution], ([seedance25, draft]) => {
  if (seedance25 && draft && String(props.resolution || '').toLowerCase() !== '480p') emit('update:resolution', '480p')
}, { immediate: true })
watch(effectiveInputType, value => { seedanceForm.value.inputType = value === 'head-tail' ? 'head-tail' : 'reference' }, { immediate: true })
const seedanceNeedsAdaptive = computed(() => isSeedance25Mode.value && (['edit', 'extend'].includes(seedanceForm.value.taskType) || (effectiveInputType.value === 'head-tail' && Boolean(effectiveHeadImage.value || effectiveTailImage.value))))
watch(seedanceNeedsAdaptive, value => { if (value && props.aspect !== 'adaptive') emit('update:aspect', 'adaptive') }, { immediate: true })
watch(() => seedanceForm.value.taskType, value => { if (isSeedance25Mode.value && value === 'edit' && props.seconds !== -1) emit('update:seconds', -1) }, { immediate: true })
function currentGenericVideoForm() {
  return {
    ...seedanceForm.value,
    ratio: props.aspect, duration: props.seconds, resolution: isSeedance25Mode.value && seedanceForm.value.draft ? '480p' : props.resolution || genericCapabilities.value.resolutions[0] || '720p',
    inputType: effectiveInputType.value === 'head-tail' ? 'head-tail' as const : 'reference' as const,
    headImage: String(effectiveHeadImage.value || ''), tailImage: String(effectiveTailImage.value || ''),
    referenceImages: sortedRefImages.value,
    referenceVideoUrls: sortedRefVideos.value,
    referenceAudioUrls: sortedReferenceAudioMetas.value.map(item => item.url),
    generateAudio: seedance20GenerateAudio.value,
  }
}

const finalPrice = computed(() => {
  const m = props.mode
  const s = props.seconds
  const r = props.resolution

  if (selectedCapabilities.value.runtimeMode === 'grokModel' || String(m).startsWith('grok-imagine-video')) {
    return toNum(globalConfig.value[s === 10 ? 'grokPrice10' : 'grokPrice6'], 1)
  }

  // Vidu Pricing Logic
  if (ui.value.priceKind === 'vidu') {
    let prefix = ''
    if (m === 'viduq2') prefix = 'viduQ2Price'
    else if (m === 'viduq2-pro') prefix = 'viduQ2ProPrice'
    else if (m === 'viduq2-turbo') prefix = 'viduQ2TurboPrice'
    else if (m === 'viduq3-pro') prefix = 'viduQ3ProPrice'
    else if (m === 'viduq3-turbo') prefix = 'viduQ3TurboPrice'

    if (prefix) {
      // Bucket seconds: 1-5 -> 5, 6-10 -> 10
      const bucketS = s >= 1 && s <= 5 ? 5 : (s >= 6 && s <= 10 ? 10 : s)
      const key = `${prefix}_${bucketS}_${r}`
      const val = globalConfig.value[key]
      if (val !== undefined && val !== null && val !== '') return toNum(val)
    }
  }

  // Kling Pricing Logic
  if (ui.value.priceKind === 'kling') {
    let prefix = 'keling'
    if (m === 'kling-v1-6') prefix = 'kelingV16'
    else if (m === 'kling-2.1') prefix = 'kelingV21'
    else if (m === 'kling-2.5') prefix = 'kelingV25Turbo'

    // Kling keys format: prefix + Mode + Price + Seconds (e.g. kelingV16StdPrice5)
    // Mode is 'Std' or 'Pro'.
    // Assuming 'std' is default if klingMode not set, but we have klingMode ref.
    const modeStr = klingMode.value === 'pro' ? 'Pro' : 'Std'
    const bucketS = s >= 1 && s <= 5 ? 5 : 10

    const key = `${prefix}${modeStr}Price${bucketS}`
    const val = globalConfig.value[key]
    if (val !== undefined && val !== null && val !== '') return toNum(val)

    // Fallback to generic keling keys if specific version keys fail
    if (prefix !== 'keling') {
       const genericKey = `keling${modeStr}Price${bucketS}`
       const gVal = globalConfig.value[genericKey]
       if (gVal !== undefined && gVal !== null && gVal !== '') return toNum(gVal)
    }
  }

  // Wan Pricing Logic
  if (ui.value.priceKind === 'wan') {
    if (m === 'happyhorse') {
      // HappyHorse 按秒计费：price = ceil(duration * rate)
      const cfg = globalConfig.value
      const rUpper = r ? r.replace('p', 'P') : '720P'
      if (rUpper === '1080P') {
        const rate = toNum(cfg.happyhorseRate1080P, 16)
        return Math.ceil(s * rate)
      } else {
        const rate = toNum(cfg.happyhorseRate720P, 9)
        return Math.ceil(s * rate)
      }
    }
    if (m === 'wan2.7') {
      // Wan2.7 动态公式计费：从配置读取 base 和 step
      const cfg = globalConfig.value
      const rUpper = r ? r.replace('p', 'P') : '1080P'
      if (rUpper === '1080P') {
        const base = toNum(cfg.wan27Base1080P, 20)
        const step = toNum(cfg.wan27Step1080P, 10)
        return base + Math.max(0, s - 2) * step
      } else {
        const base = toNum(cfg.wan27Base720P, 12)
        const step = toNum(cfg.wan27Step720P, 6)
        return base + Math.max(0, s - 2) * step
      }
    }
    // Wan keys: wan25Price_5_480P
    // Assume wan2.5 uses wan25Price prefix
    let prefix = 'wan25Price'
    if (m === 'wan2.6') prefix = 'wan26Price'

    let bucketS = 5
    if (prefix === 'wan26Price') {
       bucketS = s >= 1 && s <= 5 ? 5 : (s >= 6 && s <= 10 ? 10 : 15)
    } else {
       bucketS = s >= 1 && s <= 5 ? 5 : 10
    }

    // Resolution: Wan config uses Uppercase P (480P), but r might be lowercase (480p)
    // We should try both or force one. Config showed Uppercase P.
    const rUpper = r ? r.replace('p', 'P') : (prefix === 'wan26Price' ? '720P' : '480P')

    const key = `${prefix}_${bucketS}_${rUpper}`
    const val = globalConfig.value[key]
    if (val !== undefined && val !== null && val !== '') return toNum(val)
  }

  // Seedream (Jimeng) Pricing Logic
  if (ui.value.priceKind === 'seedance') {
    const prefix = (m === 'seedance-2.0' || m === 'seedance-2.0-fast') ? 'seedance20Price' : m === 'seedance-pro' ? 'seedanceProPrice' : 'seedanceLitePrice'
    // Seedance 2.0 / 2.0 Fast: 4~15s 连续时长，按实际秒数查价（后端为 Token 后结算兜底）
    const bucketS = (m === 'seedance-2.0' || m === 'seedance-2.0-fast') ? s : (s >= 1 && s <= 5 ? 5 : 10)
    // Seedance config uses lowercase p (480p)
    const key = `${prefix}_${bucketS}_${r}`
    const val = globalConfig.value[key]
    if (val !== undefined && val !== null && val !== '') return toNum(val)
    // 兜底：若当前组合未配置价格，取该前缀下所有已配置价格的最大值
    const cfg = globalConfig.value
    const maxConfigured = Object.keys(cfg)
      .filter(k => k.startsWith(`${prefix}_`))
      .map(k => toNum(cfg[k]))
      .filter(v => v > 0)
      .reduce((mx, v) => Math.max(mx, v), 0)
    if (maxConfigured > 0) return maxConfigured
  }

  // MiniMax Pricing Logic
  if (ui.value.priceKind === 'minimax') {
    let prefix = 'minimaxHailuo23Price'
    if (m === 'minimax-hailuo-2.3-fast') prefix = 'minimaxHailuo23FastPrice'

    // Config keys: minimaxHailuo23Price768P6
    const r = props.resolution || '1080P'
    const s = props.seconds || 6

    const key = `${prefix}${r}${s}`
    const val = globalConfig.value[key]
    if (val !== undefined && val !== null && val !== '') return toNum(val)
  }

  // MiniMax S2V-01 Pricing Logic
  if (ui.value.priceKind === 'minimax-s2v') {
    const key = 'minimaxS2V01Price'
    const val = globalConfig.value[key]
    if (val !== undefined && val !== null && val !== '') return toNum(val)
  }

  return selectedModel.value?.deduct || 0
})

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

function buildRequest() {
  const prompt = String(props.prompt || '').trim()
  const aspect = props.aspect
  const seconds = props.seconds
  const refImgs = Array.isArray(images.value) ? images.value : []

  if (isSeedance25Mode.value || selectedCapabilities.value.inputSchema === 'generic-video') {
    const form = currentGenericVideoForm()
    const mode = String(selectedCapabilities.value.runtimeMode || (isSeedance25Mode.value ? 'seedanceModel' : 'lumaOther'))
    const body: any = { ...buildGenericVideoPayload(genericCapabilities.value, form), user_prompt: prompt, cnPrompt: prompt, enPrompt: prompt, model: String(selectedCapabilities.value.runtimeModel || props.mode), mode }
    if (form.inputType === 'reference' && sortedReferenceAudioMetas.value.length) body.reference_audio_metas = sortedReferenceAudioMetas.value
    return { mode, body }
  }

  if (selectedCapabilities.value.runtimeMode === 'grokModel' || String(props.mode).startsWith('grok-imagine-video')) {
    const grokRefs = refImgs.length
      ? refImgs
      : effectiveHeadImage.value
        ? [String(effectiveHeadImage.value)]
        : []
    const body: any = {
      user_prompt: prompt,
      cnPrompt: prompt,
      enPrompt: prompt,
      model: String(selectedCapabilities.value.runtimeModel || props.mode),
      aspect_ratio: aspect,
      seconds,
      resolution: props.resolution || '480p',
      mode: 'grokModel',
    }
    if (grokRefs.length) body.images = grokRefs.slice(0, Number(selectedCapabilities.value.maxRefImages || 1))
    const grokVideos = Array.isArray(props.refVideos) ? props.refVideos.map(url => String(url || '').trim()).filter(Boolean) : []
    if (grokVideos.length) body.reference_video_urls = grokVideos.slice(0, maxRefVideos.value)
    return { mode: 'grokModel', body }
  }

  if (props.mode === 'viduq2' || props.mode === 'viduq2-pro' || props.mode === 'viduq2-turbo' || props.mode === 'viduq3-pro' || props.mode === 'viduq3-turbo') {
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: props.mode }
    body.aspect_ratio = aspect
    if (typeof seconds === 'number') { body.duration = seconds; body.seconds = seconds }
    if (props.resolution) body.resolution = props.resolution
    const imgs: string[] = []
    if (ui.value.supportHead && effectiveHeadImage.value) imgs.push(String(effectiveHeadImage.value || '').trim())
    if (ui.value.supportTail && effectiveTailImage.value) imgs.push(String(effectiveTailImage.value || '').trim())
    if (ui.value.supportRefs && refImgs.length) imgs.push(...refImgs.slice(0, ui.value.refsLimit))
    if (imgs.length) body.images = imgs
    if (viduAudio.value) body.audio = true
    body.mode = 'viduModule'
    return { mode: 'viduModule', body }
  }
  if (props.mode === 'seedance-2.0' || props.mode === 'seedance-2.0-fast') {
    const modelValue = props.mode === 'seedance-2.0-fast' ? 'starvideo2.0-fast' : 'starvideo2.0'
    const clean = (u: any) => String(u || '').replace(/`/g, '').trim()
    const resolution = props.mode === 'seedance-2.0-fast' && String(props.resolution || '').toLowerCase() === '1080p' ? '720p' : (props.resolution || '720p')
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: modelValue, ratio: aspect, aspect_ratio: aspect, duration: seconds, seconds, resolution, generate_audio: !!seedance20GenerateAudio.value }
    if (seedance20AdvancedEnabled.value) {
      const audioMetas = normalizeSeedanceReferenceAudioMetas(props.referenceAudioMetas || [], isSeedance25Mode.value ? 10 : 3)
      if (audioMetas.length) {
        body.reference_audio_urls = audioMetas.map((item) => item.url)
        body.reference_audio_metas = audioMetas
        body.seedance_advanced_enabled = true
      }
    } else {
      const seedanceAudioUrl = String(props.wanAudioUrl || '').trim()
      if (seedanceAudioUrl) body.audio_url = seedanceAudioUrl
    }
    // 首尾帧模式：单独传递 head_image / tail_image
    if (effectiveInputType.value === 'head-tail') {
      if (effectiveHeadImage.value) body.head_image = clean(effectiveHeadImage.value)
      if (effectiveTailImage.value) body.tail_image = clean(effectiveTailImage.value)
    } else {
      // 参考图模式
      const seedanceImages: string[] = []
      if (ui.value.supportRefs && refImgs.length) seedanceImages.push(...refImgs.slice(0, ui.value.refsLimit))
      if (seedanceImages.length) body.images = seedanceImages
    }
    // 参考视频（仅 Seedance 2.0 / 2.0 Fast 支持，最多 3 个）
    const refVids = Array.isArray(props.refVideos) ? props.refVideos.map(clean).filter(Boolean).slice(0, 3) : []
    if (refVids.length) body.reference_video_urls = refVids
    body.mode = 'seedanceModel'
    return { mode: 'seedanceModel', body }
  }
  if (props.mode === 'seedance-lite' || props.mode === 'seedance-pro') {
    const isLite = props.mode === 'seedance-lite'
    // 首尾帧模式判断（effectiveInputType 已综合模型能力自动锁定）
    const isHeadTailMode = effectiveInputType.value === 'head-tail'
    const hasImage = !!effectiveHeadImage.value || !!effectiveTailImage.value || refImgs.length > 0
    const liteModel = hasImage ? 'doubao-seedance-1-0-lite-i2v-250428' : 'doubao-seedance-1-0-lite-t2v-250428'
    const model = isLite ? liteModel : 'doubao-seedance-1-0-pro-250528'
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model, ratio: aspect, aspect_ratio: aspect, duration: seconds, seconds, resolution: (props.resolution || '720p') }
    if (isHeadTailMode) {
      // 首尾帧模式：单独传递 head_image / tail_image（Pro 只支持此模式）
      if (effectiveHeadImage.value) body.head_image = String(effectiveHeadImage.value || '').trim()
      if (effectiveTailImage.value) body.tail_image = String(effectiveTailImage.value || '').trim()
    } else {
      // 参考图模式（仅 Lite 支持，Pro 因 supportRefs=false 不会进入此分支）
      const seedanceImages: string[] = []
      if (ui.value.supportRefs && refImgs.length) seedanceImages.push(...refImgs.slice(0, ui.value.refsLimit))
      if (seedanceImages.length) body.images = seedanceImages
    }
    body.mode = 'seedanceModel'
    return { mode: 'seedanceModel', body }
  }
  if (String(props.mode || '').startsWith('kling-')) {
    const klingModelMap: Record<string, string> = {
      'kling-2.5': 'kling-video-v2-5-turbo',
      'kling-2.1': 'kling-video-v2-1',
      'kling-v1-6': 'kling-v1-6',
      'kling-video-v2-6': 'kling-video-v2-6',
      'kling-video-o1': 'kling-video-o1'
    }
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: klingModelMap[props.mode] || props.mode, aspect_ratio: aspect }
    body.seconds = seconds === 5 ? 5 : 10
    const clean = (u: any) => String(u || '').replace(/`/g, '').trim()
    const h = ui.value.supportHead && effectiveHeadImage.value ? clean(effectiveHeadImage.value) : ''
    const t = ui.value.supportTail && effectiveTailImage.value ? clean(effectiveTailImage.value) : ''
    const refs = ui.value.supportRefs && refImgs.length ? refImgs.slice(0, ui.value.refsLimit).map(clean) : []
    if (h || t) {
      if (h) body.image_url = h
      if (t) { body.image_tail = t; body.seconds = 5 }
    } else if (refs.length && ui.value.supportRefs) {
      body.images = refs
    }
    body.kelingMode = props.mode === 'kling-video-v2-6' ? 'pro' : klingMode.value
    if (props.mode === 'kling-video-v2-6') body.sound = !!klingSound.value
    if (props.mode === 'kling-video-o1' && refs.length) delete body.image_url
    body.mode = 'keling'
    return { mode: 'keling', body }
  }
  if (props.mode === 'veo3.1' || props.mode === 'veo3.1-pro' || props.mode === 'veo3.1-components') {
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: props.mode, aspect_ratio: aspect, seconds, resolution: props.resolution || '720p' }
    const veoImages = ui.value.supportRefs ? refImgs.slice(0, ui.value.refsLimit) : []
    if (veoImages.length) body.images = veoImages
    const veoVideos = Array.isArray(props.refVideos) ? props.refVideos.map(url => String(url || '').trim()).filter(Boolean).slice(0, 1) : []
    if (veoVideos.length) body.reference_video_urls = veoVideos
    body.mode = 'veoModel'
    return { mode: 'veoModel', body }
  }
  if (props.mode === 'happyhorse') {
    const clean = (u: any) => String(u || '').replace(/`/g, '').trim()
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: 'happyhorse-1.0-t2v', aspect_ratio: aspect, ratio: aspect }
    if (typeof seconds === 'number') { body.duration = seconds; body.seconds = seconds }
    const hasHead = !!effectiveHeadImage.value
    if (hasHead) {
      body.model = 'happyhorse-1.0-i2v'
      body.first_frame_url = clean(effectiveHeadImage.value)
    }
    body.resolution = resolutionWan.value || '1080P'
    body.mode = 'wanModel'
    return { mode: 'wanModel', body }
  }
  if (props.mode === 'wan2.7') {
    const clean = (u: any) => String(u || '').replace(/`/g, '').trim()
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: 'wan2.7', aspect_ratio: aspect, ratio: aspect }
    if (typeof seconds === 'number') { body.duration = seconds; body.seconds = seconds }
    if (resolutionWan.value) body.resolution = resolutionWan.value
    const promptExtendVal = wanPromptExtend.value
    if (typeof promptExtendVal !== 'undefined') body.prompt_extend = promptExtendVal

    const hasHead = !!effectiveHeadImage.value
    const hasTail = !!effectiveTailImage.value
    const hasRefImages = refImgs.length > 0
    const refVideos = Array.isArray(props.refVideos) ? props.refVideos.map(clean).filter(Boolean) : []
    const hasRefVideos = refVideos.length > 0

    if (hasRefVideos && !hasRefImages && refVideos.length === 1) {
      // 视频编辑 (videoedit)：仅 1 个参考视频 + 无参考图
      body.model = 'wan2.7-videoedit'
      body.reference_video_urls = refVideos
    } else if (hasRefVideos || (hasRefImages && !hasHead)) {
      // 参考生视频 (r2v)：有参考视频或仅有参考图（无首帧）
      body.model = 'wan2.7-r2v'
      if (hasRefVideos) body.reference_video_urls = refVideos
      if (hasRefImages) body.images = refImgs.slice(0, ui.value.refsLimit).map(clean)
      if (hasHead) body.first_frame_url = clean(effectiveHeadImage.value)
    } else if (hasHead) {
      // 图生视频 (i2v)：有首帧
      body.model = 'wan2.7-i2v'
      body.first_frame_url = clean(effectiveHeadImage.value)
      if (hasTail) body.last_frame_url = clean(effectiveTailImage.value)
    } else {
      // 文生视频 (t2v)
      body.model = 'wan2.7-t2v'
    }
    body.mode = 'wanModel'
    return { mode: 'wanModel', body }
  }
  if (props.mode === 'wan2.5' || props.mode === 'wan2.6') {
    const isWan26 = props.mode === 'wan2.6'
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: props.mode, aspect_ratio: aspect }
    if (typeof seconds === 'number') { body.duration = seconds; body.seconds = seconds }
    if (resolutionWan.value) body.resolution = resolutionWan.value
    if (isWan26) {
      const clean = (u: any) => String(u || '').replace(/`/g, '').trim()
      const shotType = wanShotType.value
      const promptExtendVal = wanPromptExtend.value
      const wanAudioUrl = String(props.wanAudioUrl || '').trim()
      const refVideos = Array.isArray(props.refVideos) ? props.refVideos.map(clean).filter(Boolean) : []

      if (shotType) body.shot_type = shotType
      if (typeof promptExtendVal !== 'undefined') body.prompt_extend = promptExtendVal
      if (wanAudioUrl) body.audio_url = wanAudioUrl

      const hasHead = !!effectiveHeadImage.value
      const hasRefImages = refImgs.length > 0
      const hasRefVideos = refVideos.length > 0

      if (hasRefVideos) {
        body.model = 'wan2.6-r2v'
        body.reference_video_urls = refVideos
      } else if (hasHead) {
        body.model = 'wan2.6-i2v'
        body.first_frame_url = clean(effectiveHeadImage.value)
      } else if (hasRefImages) {
        body.model = 'wan2.6-i2v'
        body.img_url = clean(refImgs[0])
      } else {
        body.model = 'wan2.6-t2v'
      }
    } else {
      const wanImages: string[] = []
      if (ui.value.supportHead && effectiveHeadImage.value) wanImages.push(String(effectiveHeadImage.value || '').trim())
      if (ui.value.supportTail && effectiveTailImage.value) wanImages.push(String(effectiveTailImage.value || '').trim())
      if (wanImages.length) body.images = wanImages
    }
    body.mode = 'wanModel'
    return { mode: 'wanModel', body }
  }
  if (props.mode === 'sora2') {
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: (props.soraVersion || 'sora-2'), aspect_ratio: aspect, seconds }
    const clean = (u: any) => String(u || '').replace(/`/g, '').trim()
    if (refImgs.length) body.image_url = clean(refImgs[0])
    body.mode = 'sora2Model'
    return { mode: 'sora2Model', body }
  }
  if (props.mode.startsWith('minimax-')) {
    const minimaxModelMap: Record<string, string> = {
      'minimax-hailuo-2.3': 'MiniMax-Hailuo-2.3',
      'minimax-hailuo-2.3-fast': 'MiniMax-Hailuo-2.3-Fast',
      'minimax-s2v-01': 'S2V-01'
    }
    const model = minimaxModelMap[props.mode] || props.mode
    const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model }

    // Resolution & Duration (Hailuo)
    if (props.mode.includes('hailuo')) {
       if (props.resolution) body.resolution = props.resolution
       if (typeof seconds === 'number') body.seconds = seconds
    }

    // Aspect Ratio (S2V)
    if (props.mode.includes('s2v')) {
       body.aspect_ratio = aspect
       // S2V might take duration too if we want to pass it
       if (typeof seconds === 'number') body.seconds = seconds
    }

    // Images
    const clean = (u: any) => String(u || '').replace(/`/g, '').trim()

    if (ui.value.supportHead && effectiveHeadImage.value) {
       body.image_url = clean(effectiveHeadImage.value) // Head frame usually maps to image_url
    }
    if (ui.value.supportTail && effectiveTailImage.value) {
       body.image_tail = clean(effectiveTailImage.value)
    }
    if (ui.value.supportRefs && refImgs.length) {
       // S2V might use image_url for ref? Or images array?
       // Usually baseRequest handles image_url.
       // Let's assume S2V uses image_url for single ref.
       body.image_url = clean(refImgs[0])
    }

    body.mode = 'minimaxModel'
    return { mode: 'minimaxModel', body }
  }
  const body: any = { user_prompt: `${prompt}`, cnPrompt: prompt, enPrompt: prompt, model: props.mode, aspect_ratio: aspect, seconds }
  const clean = (u: any) => String(u || '').replace(/`/g, '').trim()
  if (ui.value.supportHead && effectiveHeadImage.value) {
    body.image_url = clean(effectiveHeadImage.value)
  } else if (ui.value.supportRefs && refImgs.length) {
    body.image_url = clean(refImgs[0])
  }
  body.mode = 'lumaOther'
  return { mode: 'lumaOther', body }
}

function sendIfValid() {
  if (kmMissing.value) return
  const p = String(props.prompt || '').trim()
  if (isSeedance25Mode.value || selectedCapabilities.value.inputSchema === 'generic-video') {
    const error = validateGenericVideoForm(genericCapabilities.value, currentGenericVideoForm(), p)
    if (error) { (window as any).$message?.warning(error); return }
  } else if (!p) { try { (window as any).$message.warning(t('canvas.videoPanel.fillPrompt')) } catch {} ; return }
  const req = buildRequest()
  if (req?.body && !req.body.catalogModel) req.body.catalogModel = props.mode
  emit('send', req)
}

// 暴露给父组件（index.vue）的命令式接口
defineExpose({
  buildRequest: () => {
    if (isSeedance25Mode.value || selectedCapabilities.value.inputSchema === 'generic-video') {
      const error = validateGenericVideoForm(genericCapabilities.value, currentGenericVideoForm(), String(props.prompt || ''))
      if (error) { (window as any).$message?.warning(error); return null }
    }
    const request = buildRequest()
    request.body.catalogModel = props.mode
    return request
  },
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

    <!-- Image Upload Area (Above Input) -->
    <div v-if="showEmbeddedMediaArea" class="flex items-start gap-3 min-h-[40px] flex-wrap">
        <!-- 焦点编辑按钮：固定首位展示 -->
        <div class="flex flex-col items-center gap-1 justify-end">
          <span class="text-[10px] text-transparent select-none">占位</span>
          <template v-if="focusDisabled">
            <NTooltip trigger="hover" placement="top">
              <template #trigger>
                <button
                  class="focus-pick-btn shrink-0 opacity-40 cursor-not-allowed"
                  disabled
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M2 7V2h5M17 2h5v5M22 17v5h-5M7 22H2v-5"/>
                  </svg>
                </button>
              </template>
              首尾帧模式下不可使用焦点编辑，请切换至参考图模式
            </NTooltip>
          </template>
          <template v-else>
            <button
              class="focus-pick-btn shrink-0"
              :class="{ active: isPickingMode }"
              :title="isPickingMode ? '焦点编辑' : '点击开启焦点编辑'"
              @click.stop="isPickingMode ? exitPickingMode() : emit('enter-focus-pick')"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 7V2h5M17 2h5v5M22 17v5h-5M7 22H2v-5"/>
              </svg>
            </button>
          </template>
        </div>
        <!-- ── 首尾帧模式：仅显示首帧/尾帧槽 ── -->
        <template v-if="effectiveInputType === 'head-tail'">
          <div v-if="ui.supportHead" class="flex flex-col items-center gap-1 group">
              <span class="text-[10px] text-gray-400">{{ t('canvas.videoPanel.headFrame') }}</span>
              <div
                  class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-white/10 transition-colors"
                  @dragover.prevent @drop="emit('drop-head')"
              >
                  <img v-if="effectiveHeadImage" :src="effectiveHeadImage as any" class="w-full h-full object-cover" draggable="true" @dragstart="emit('drag-start','head',0,effectiveHeadImage as any)" @dblclick="emit('preview',effectiveHeadImage as any)" />
                  <SvgIcon v-else icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
              </div>
          </div>
          <div v-if="ui.supportTail" class="flex flex-col items-center gap-1 group">
              <span class="text-[10px] text-gray-400">{{ t('canvas.videoPanel.tailFrame') }}</span>
               <div
                  class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-white/10 transition-colors"
                  @dragover.prevent @drop="emit('drop-tail')"
              >
                  <img v-if="effectiveTailImage" :src="effectiveTailImage as any" class="w-full h-full object-cover" draggable="true" @dragstart="emit('drag-start','tail',0,effectiveTailImage as any)" @dblclick="emit('preview',effectiveTailImage as any)" />
                  <SvgIcon v-else icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
              </div>
          </div>
        </template>
        <!-- ── 参考图模式：仅显示参考图槽 ── -->
        <template v-else>
          <div v-if="ui.supportRefs && (!subjectImages.length || allowSubjectWithRefs)" class="flex flex-col items-start gap-1">
              <span class="text-[10px] text-gray-400">{{ refsLimitLabel }}</span>
              <div class="flex items-center gap-1 flex-wrap" data-ref-sort-list="video-image">
                <div
                    v-if="!sortedRefImages.length"
                    class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-white/10 transition-colors"
                    @dragover.prevent.stop @drop.prevent.stop="()=>emit('drop-refs')"
                >
                    <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
                </div>
                <div v-for="(u,i) in sortedRefImages.slice(0, ui.refsLimit)" :key="u" class="ref-sort-item relative group w-10 h-10 nodrag nopan" :class="{ 'ref-sort-item--editing': sortingMediaType === 'image', 'ref-sort-item--active': activeSortUrl === u }" :title="`图${i + 1} · 拖拽排序 · 双击预览`" data-ref-sort-item="true" @pointerdown="(e:PointerEvent)=>onRefItemPointerDown(e, 'image', i, u)" @dragstart.prevent @dblclick.stop="emit('preview',u)">
                  <img :src="u" class="w-10 h-10 object-cover rounded-lg border pointer-events-none transition-all" :class="refImageThumbClass(i)" draggable="false" />
                  <span class="absolute left-0 bottom-0 rounded-tr bg-black/70 px-1 text-[9px] leading-4 text-white pointer-events-none">图{{ i + 1 }}</span>
                  <button class="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10" title="移除参考" @mousedown.stop @click.stop.prevent="emit('remove-ref', { type: 'image', url: u })">
                    <SvgIcon icon="mingcute:close-line" class="w-3 h-3" />
                  </button>
                </div>
              </div>
          </div>
        </template>
        <!-- ── 后台能力配置开启后的参考视频展示区 ── -->
        <div v-if="supportsRefVideo && refVideos && refVideos.length && (!isSeedance25Mode || effectiveInputType !== 'head-tail')" class="flex flex-col items-start gap-1">
          <span class="text-[10px] text-gray-400">参考视频 ({{ sortedRefVideos.length }}/{{ maxRefVideos }})</span>
          <div class="flex items-center gap-1 flex-wrap" data-ref-sort-list="video-video">
            <div
              v-for="(vid, i) in sortedRefVideos.slice(0, maxRefVideos)"
              :key="vid"
              class="ref-sort-item relative group w-10 h-10 rounded-lg border bg-black transition-all nodrag nopan"
              :class="[refVideoThumbClass(i), { 'ref-sort-item--editing': sortingMediaType === 'video', 'ref-sort-item--active': activeSortUrl === vid }]"
              :title="`视频${i + 1} · 拖拽排序`"
              data-ref-sort-item="true"
              @pointerdown="(e:PointerEvent)=>onRefItemPointerDown(e, 'video', i, vid)"
              @dragstart.prevent
            >
              <!-- 视频第一帧缩略图 -->
              <video
                :src="vid"
                class="w-full h-full object-cover rounded-lg pointer-events-none"
                muted
                draggable="false"
                preload="metadata"
                @loadedmetadata="(e: any) => { e.target.currentTime = 0.1 }"
              />
              <!-- 播放图标蒙层 -->
              <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div class="w-4 h-4 rounded-full bg-black/50 flex items-center justify-center">
                  <SvgIcon icon="solar:play-bold" class="w-2.5 h-2.5 text-white" />
                </div>
              </div>
              <span class="absolute left-0 bottom-0 rounded-tr bg-black/70 px-1 text-[9px] leading-4 text-white pointer-events-none">视频{{ i + 1 }}</span>
              <button class="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10" title="移除参考" @mousedown.stop @click.stop.prevent="emit('remove-ref', { type: 'video', url: vid })">
                <SvgIcon icon="mingcute:close-line" class="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
        <!-- ── Seedance 2.0 全能模式参考音频展示区 ── -->
        <div v-if="(isSeedance25Mode || (isSeedance20Mode && seedance20AdvancedEnabled)) && effectiveInputType !== 'head-tail' && sortedReferenceAudioMetas.length" class="flex flex-col items-start gap-1">
          <span class="text-[10px] text-gray-400">参考音频 ({{ sortedReferenceAudioMetas.length }}/{{ isSeedance25Mode ? 10 : 3 }})</span>
          <div class="flex items-center gap-1 flex-wrap" data-ref-sort-list="video-audio">
            <div
              v-for="(audio, i) in sortedReferenceAudioMetas.slice(0, isSeedance25Mode ? 10 : 3)"
              :key="audio.url"
              class="ref-sort-item relative group w-[132px] h-10 rounded-lg border border-emerald-400/40 bg-black/30 px-2 py-1 nodrag nopan flex items-center gap-1 transition-all"
              :class="{ 'ref-sort-item--editing': sortingMediaType === 'audio', 'ref-sort-item--active': activeSortUrl === audio.url }"
              :title="`音频${i + 1} · 拖拽排序`"
              data-ref-sort-item="true"
              @pointerdown="(e:PointerEvent)=>onRefItemPointerDown(e, 'audio', i, audio.url)"
              @dragstart.prevent
            >
              <SvgIcon icon="solar:music-note-2-linear" class="w-4 h-4 text-emerald-300 shrink-0 pointer-events-none" />
              <div class="min-w-0 flex-1 pointer-events-none">
                <div class="text-[10px] leading-4 text-white truncate">音频{{ i + 1 }}</div>
                <div class="text-[9px] leading-3 text-gray-400 truncate">{{ formatAudioDuration(audio.duration) }} · {{ formatAudioSize(audio.size) }}</div>
              </div>
              <audio :src="audio.url" controls class="absolute left-0 right-0 bottom-[-34px] z-20 h-7 w-[160px] max-w-[160px] opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity" @pointerdown.stop @click.stop />
              <button class="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10" title="移除参考音频" @mousedown.stop @click.stop.prevent="removeReferenceAudio(audio.url)">
                <SvgIcon icon="mingcute:close-line" class="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
        <!-- Subject Images (始终显示) -->
        <div v-if="subjectImages.length" class="flex flex-col items-start gap-1">
            <span class="text-[10px] text-gray-400">主体</span>
            <div class="flex items-center gap-1">
              <NTooltip v-for="it in subjectImages" :key="it.id" trigger="hover" placement="top">
                <template #trigger>
                  <img :src="it.url" class="w-10 h-10 object-cover rounded-lg border border-white/20 cursor-pointer" @dblclick="emit('preview', it.url)" />
                </template>
                {{ it.name }}
              </NTooltip>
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

    <div v-if="!(textRefs && textRefs.length > 1)" class="relative w-full preset-input-video mr-[5px]">
      <!-- 当上方参考图区域不可见时，焦点按钮独占一行 -->
      <div v-if="!showEmbeddedMediaArea" class="flex items-center gap-1.5 mb-1 text-white/90">
        <button
          class="focus-pick-btn"
          :class="{ active: isPickingMode }"
          :title="isPickingMode ? '焦点编辑' : '点击开启焦点编辑'"
          @click.stop="isPickingMode ? exitPickingMode() : emit('enter-focus-pick')"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 7V2h5M17 2h5v5M22 17v5h-5M7 22H2v-5"/>
          </svg>
        </button>
      </div>
      <!-- 统一输入组件：始终渲染，同时支持焦点芯片 + @主体 -->
      <FocusPromptInput
        ref="focusPromptInputRef"
        class="prompt-input-control w-full !bg-transparent !text-white text-lg border-none focus:!border-none no-ring"
        :class="{ 'prompt-input-control--expanded': isPromptExpanded }"
        :value="prompt"
        @update:value="(v:string)=>emit('update:prompt', v)"
        :chips="props.focusRefs || EMPTY_CHIPS"
        :activeMode="isPickingMode"
        :subjectOptions="subjectOptionsResolved"
        :mediaMentionOptions="props.mediaMentionOptions || []"
        @update:chips="(v:FocusChip[])=>{
          const keepIds = new Set(v.map(c => c.id))
          const allRefs = props.focusRefs || EMPTY_CHIPS
          allRefs.forEach(sc => {
            if (!keepIds.has(sc.id)) { removeChip(sc.id) }
          })
          emit('update:focusRefs', v)
        }"
        @blur="()=>{ emit('prompt-blur') }"
        @subject-mention="() => {}"
        @media-mention="(option:MediaMentionOption)=>emit('media-mention', option)"
        placeholder="您现在可以通过@来指定素材。"
        id="video-focus-prompt-input"
      />
    </div>

    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-1.5">
         <!-- Model Selector -->
         <NPopover trigger="click" placement="top-start" :show="showModelList && !readonly" @update:show="(v:boolean)=>showModelList=(v && !readonly)" style="padding: 0; background: transparent;">
            <template #trigger>
               <div class="flex h-[28px] min-w-[150px] max-w-[192px] items-center justify-between gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-sm font-medium transition-colors hover:bg-white/20 cursor-pointer box-border">
                  <div class="flex min-w-0 items-center gap-1.5">
                    <img v-if="selectedModel?.icon" :src="String(selectedModel?.icon || '').replace(/`/g, '')" class="w-4 h-4 rounded" />
                    <SvgIcon v-else icon="heroicons:video-camera" class="w-4 h-4 text-[#edcf83]" />
                    <span class="truncate text-white/90">{{ kmMissing ? kmModelHint : selectedModel?.label || mode || t('canvas.videoPanel.videoGeneration') }}</span>
                  </div>
                  <SvgIcon icon="lets-icons:chevron-down" class="w-3 h-3 shrink-0 text-white/50" />
               </div>
            </template>
            <div class="flex flex-col gap-2 bg-[#181818] border border-gray-700 rounded-xl p-2 w-[450px] max-h-[300px] overflow-y-auto shadow-2xl">
                <div
                  v-for="option in modelOptionsResolved"
                  :key="option.value"
                  class="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/5 px-3 py-3 cursor-pointer hover:bg-white/10 transition-colors"
                  :class="option.value === mode ? 'border-[#edcf83]/50 bg-[#edcf83]/10' : ''"
                  @click="selectModel(option.value)"
                >
                  <div class="flex items-center gap-3">
                    <div class="w-5 h-5 flex items-center justify-center text-[10px] font-semibold text-[#475569] overflow-hidden rounded">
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
                       {{ option.priceLabel }} {{ t('canvas.videoPanel.power') }}
                    </div>
                    <div v-else-if="typeof option.deduct === 'number'" class="flex items-center gap-1">
                      <span>{{ option.deduct === 0 ? t('canvas.videoPanel.free') : `x${option.deduct}` }}</span>
                    </div>
                    <div v-if="option.eta" class="text-[10px] opacity-80">{{ option.eta }}</div>
                  </div>
                </div>
            </div>
         </NPopover>

         <!-- Settings Popover -->
         <NPopover trigger="click" placement="top-start" :show="showSettingsPanel && !readonly" @update:show="(v:boolean)=>showSettingsPanel=(v && !readonly)" style="padding: 0; background: transparent;">
            <template #trigger>
               <div class="flex h-[28px] max-w-[180px] items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-0 text-sm text-white/90 transition-colors hover:bg-white/20 cursor-pointer box-border whitespace-nowrap">
                  <span class="truncate">{{ configSummary }}</span>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="text-white/50"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
               </div>
            </template>
            <div class="flex flex-col gap-4 bg-[#1a1a1a] border border-white/10 rounded-xl p-4 w-[320px] max-h-[75vh] overflow-y-auto shadow-2xl">
               <!-- 生成方式 -->
               <div v-if="ui.supportHead || ui.supportRefs" class="flex flex-col gap-2">
                  <div class="text-xs text-gray-500 font-medium">生成方式</div>
                  <div class="flex rounded-lg bg-white/5 p-0.5">
                     <button v-for="opt in inputTypeOptions" :key="opt.value"
                        class="flex-1 px-3 py-1.5 rounded-md text-sm transition-all duration-200"
                        :class="[effectiveInputType === opt.value ? 'bg-white/15 text-white font-medium shadow-sm' : 'text-gray-400 hover:text-gray-200', opt.disabled ? 'opacity-30 !cursor-not-allowed' : 'cursor-pointer']"
                        :disabled="opt.disabled || readonly"
                        @click="!opt.disabled && switchInputType(opt.value as any)"
                     >{{ opt.label }}</button>
                  </div>
               </div>
               <!-- 比例 -->
               <div v-if="showAspect" class="flex flex-col gap-2">
                  <div class="text-xs text-gray-500 font-medium">比例</div>
                  <div class="flex rounded-lg bg-white/5 p-0.5">
                     <button v-for="opt in aspectOptions" :key="opt.value"
                        class="flex-1 flex flex-col items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-sm transition-all duration-200"
                        :class="aspect === opt.value ? 'bg-white/15 text-white font-medium shadow-sm' : 'text-gray-400 hover:text-gray-200 cursor-pointer'"
                        :disabled="readonly || seedanceNeedsAdaptive"
                        @click="emit('update:aspect', opt.value)"
                     >
                        <!-- 比例图示 -->
                        <svg class="opacity-80" :width="aspectIconSize(opt.value).w" :height="aspectIconSize(opt.value).h" viewBox="0 0 12 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                          <rect :x="aspectIconSize(opt.value).x" :y="aspectIconSize(opt.value).y" :width="aspectIconSize(opt.value).rw" :height="aspectIconSize(opt.value).rh" />
                        </svg>
                        <span class="text-xs leading-none">{{ opt.label }}</span>
                     </button>
                  </div>
               </div>
               <!-- 清晰度 -->
               <div v-if="resolutionOptions.length" class="flex flex-col gap-2">
                  <div class="text-xs text-gray-500 font-medium">清晰度</div>
                  <div class="flex rounded-lg bg-white/5 p-0.5">
                     <button v-for="opt in resolutionOptions" :key="opt.value"
                        class="flex-1 px-2 py-1.5 rounded-md text-sm transition-all duration-200"
                        :class="[(props.resolution || '').toUpperCase() === opt.value.toUpperCase() ? 'bg-white/15 text-white font-medium shadow-sm' : 'text-gray-400 hover:text-gray-200', opt.disabled ? 'opacity-30 !cursor-not-allowed' : 'cursor-pointer']"
                        :disabled="opt.disabled || readonly"
                        @click="!opt.disabled && onResolutionChange(opt.value)"
                     >{{ opt.label }}</button>
                  </div>
               </div>
               <!-- 生成时长 -->
               <div v-if="durationOptions.length" class="flex flex-col gap-2">
                  <div class="text-xs text-gray-500 font-medium">生成时长</div>
                  <div class="flex rounded-lg bg-white/5 p-0.5 flex-wrap">
                     <button v-for="opt in durationOptions" :key="opt.value"
                        class="flex-1 min-w-[40px] px-2 py-1.5 rounded-md text-sm transition-all duration-200"
                        :class="[String(seconds) === String(opt.value) ? 'bg-white/15 text-white font-medium shadow-sm' : 'text-gray-400 hover:text-gray-200', opt.disabled ? 'opacity-30 !cursor-not-allowed' : 'cursor-pointer']"
                        :disabled="opt.disabled || readonly || (isSeedance25Mode && seedanceForm.taskType === 'edit')"
                        @click="!opt.disabled && onDurationChange(Number(opt.value))"
                     >{{ opt.label }}</button>
                  </div>
               </div>
               <!-- 自由时长输入 -->
               <div v-if="ui.durationControl==='input'" class="flex flex-col gap-2">
                  <div class="text-xs text-gray-500 font-medium">生成时长 (秒)</div>
                  <NInputNumber :value="seconds" @update:value="(v:any)=>emit('update:seconds', Number(v))" :min="String(mode).startsWith('veo3.1') ? 4 : 1" :max="String(mode).startsWith('veo3.1') ? 30 : 60" :show-button="false" size="small" class="w-full" />
               </div>
               <GenericVideoPanel v-if="isSeedance25Mode" v-model="seedanceForm" :capabilities="genericCapabilities" hide-media hide-basic-settings :readonly="readonly" />
               <!-- Kling 品质 -->
               <div v-if="String(mode).startsWith('kling-')" class="flex flex-col gap-2">
                  <div class="text-xs text-gray-500 font-medium">品质</div>
                  <div class="flex rounded-lg bg-white/5 p-0.5">
                     <button class="flex-1 px-2 py-1.5 rounded-md text-sm transition-all duration-200" :class="klingMode==='std' ? 'bg-white/15 text-white font-medium shadow-sm' : 'text-gray-400 hover:text-gray-200 cursor-pointer'" :disabled="readonly || isKling26" @click="klingMode='std'">标准</button>
                     <button class="flex-1 px-2 py-1.5 rounded-md text-sm transition-all duration-200" :class="klingMode==='pro' ? 'bg-white/15 text-white font-medium shadow-sm' : 'text-gray-400 hover:text-gray-200 cursor-pointer'" :disabled="readonly || isKling26" @click="klingMode='pro'">高品质</button>
                  </div>
               </div>
               <!-- Kling 声音 -->
               <div v-if="isKlingAudioCapable" class="flex items-center justify-between">
                  <div class="text-xs text-gray-500 font-medium">生成音频</div>
                  <NSwitch v-model:value="klingSound" :disabled="readonly" size="small" />
               </div>
               <!-- Sora HD -->
               <div v-if="mode === 'sora2'" class="flex items-center justify-between">
                  <div class="text-xs text-gray-500 font-medium">高清</div>
                  <NSwitch :value="!!soraHd" size="small" disabled />
               </div>
               <!-- Wan 2.6 扩展参数 -->
               <template v-if="mode === 'wan2.6'">
                  <div class="flex items-center justify-between">
                     <div class="text-xs text-gray-500 font-medium">提示词扩展</div>
                     <NSwitch :value="!!wanPromptExtend" :disabled="readonly" size="small" @update:value="onWanPromptOptimizeChange" />
                  </div>
                  <div class="flex items-center justify-between">
                     <div class="text-xs text-gray-500 font-medium">分镜</div>
                     <NSwitch :value="wanShotType === 'multi'" :disabled="readonly || !wanPromptExtend" size="small" @update:value="onWanSmartMultiChange" />
                  </div>
               </template>
               <!-- Vidu 音频开关（放在最底部） -->
               <div v-if="isViduMode" class="flex items-center justify-between">
                  <div class="text-xs text-gray-500 font-medium">生成音频</div>
                  <button
                     class="relative w-9 h-5 rounded-full transition-colors duration-200"
                     :class="viduAudio ? 'bg-[#edcf83]' : 'bg-white/10'"
                     :disabled="readonly"
                     @click="viduAudio = !viduAudio"
                  >
                     <span class="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200" :class="viduAudio ? 'translate-x-4' : 'translate-x-0'" />
                  </button>
               </div>
	               <!-- Seedance 2.0 音频开关 -->
	               <div v-if="isSeedance20Mode" class="flex items-center justify-between">
	                  <div class="text-xs text-gray-500 font-medium">生成音频</div>
                  <button
                     class="relative w-9 h-5 rounded-full transition-colors duration-200"
                     :class="seedance20GenerateAudio ? 'bg-[#edcf83]' : 'bg-white/10'"
                     :disabled="readonly"
                     @click="emit('update:seedanceGenerateAudio', !seedance20GenerateAudio)"
                  >
                     <span class="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200" :class="seedance20GenerateAudio ? 'translate-x-4' : 'translate-x-0'" />
	                  </button>
	               </div>
            </div>
         </NPopover>

         <PromptPresetSelect :prompt="prompt" node-type="video" :canvas-id="canvasId" :readonly="readonly" :refresh-balance="refreshBalance" :protected-prompt-tokens="videoProtectedPromptTokens" @select="applyPromptSelect" />
      </div>

      <!-- Right: Send Button -->
      <div class="flex shrink-0 items-center gap-2.5">
          <div class="text-xs text-gray-400 font-mono">
              {{ selectedModel?.priceLabel ? selectedModel.priceLabel : finalPrice }} {{ t('canvas.videoPanel.powerPerVideo') }}
          </div>
          <button
              class="w-8 h-8 rounded-full bg-[#edcf83] hover:bg-[#edcf83]/80 flex items-center justify-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
              :disabled="readonly || (!isLoading && kmMissing)"
              @click="isLoading ? emit('stop') : sendIfValid()"
          >
              <SvgIcon v-if="!isLoading" icon="line-md:arrow-small-up" class="text-black text-xl" />
              <SvgIcon v-else icon="mingcute:stop-line" class="text-red-500" />
          </button>
      </div>
    </div>

    <div v-if="mode === 'wan2.6' && showWanMore" class="flex flex-col gap-2 px-2 py-2 rounded-lg bg-white/5 border border-white/10">
      <div class="flex items-center gap-3 text-xs text-gray-300">
        <span class="whitespace-nowrap">{{ t('canvas.videoPanel.promptExtend') }}</span>
        <NSwitch :value="!!wanPromptExtend" :disabled="readonly" size="small" @update:value="onWanPromptOptimizeChange" />
        <div class="w-px h-3 bg-white/20"></div>
        <span class="whitespace-nowrap">{{ t('canvas.videoPanel.shotType') }}</span>
        <NSwitch :value="wanShotType === 'multi'" :disabled="readonly || !wanPromptExtend" size="small" @update:value="onWanSmartMultiChange" />
      </div>
    </div>
    <ModelsellSupplierSelect v-if="!authStore.userInfo.km" :model="mode" :disabled="readonly || isLoading" dark />
  </div>

  <!-- Old Mode -->
  <div v-else-if="activeId && pos" class="fixed z-[60] bg-white dark:bg-[#181818] text-gray-700 dark:text-gray-200 rounded-xl shadow-xl p-3 w-[420px]" :style="{ left: pos.x + 'px', top: pos.y + 'px' }">
    <div v-if="(mode !== 'sora2') && (ui.supportHead || ui.supportTail || ui.supportRefs || subjectImages.length)" class="flex items-start gap-3">
      <div v-if="ui.supportHead && (!subjectImages.length || allowSubjectWithRefs)" class="flex flex-col gap-1">
        <div class="text-xs text-gray-500">{{ t('canvas.videoPanel.headFrame') }}</div>
        <div class="w-12 h-12 rounded border-2 border-dashed border-[#e5e7eb] dark:border-[#333] bg-white/40 dark:bg-[#181818]/40 flex items-center justify-center overflow-hidden" @dragover.prevent @drop="emit('drop-head')">
          <img v-if="effectiveHeadImage" :src="effectiveHeadImage as any" class="w-full h-full object-cover" draggable="true" @dragstart="emit('drag-start','head',0,effectiveHeadImage as any)" @dblclick="emit('preview',effectiveHeadImage as any)" />
          <span v-else class="text-[10px] text-gray-400">{{ t('canvas.videoPanel.dragHere') }}</span>
        </div>
      </div>
      <div v-if="ui.supportTail && (!subjectImages.length || allowSubjectWithRefs)" class="flex flex-col gap-1">
        <div class="text-xs text-gray-500">{{ t('canvas.videoPanel.tailFrame') }}</div>
        <div class="w-12 h-12 rounded border-2 border-dashed border-[#e5e7eb] dark:border-[#333] bg-white/40 dark:bg-[#181818]/40 flex items-center justify-center overflow-hidden" @dragover.prevent @drop="emit('drop-tail')">
          <img v-if="effectiveTailImage" :src="effectiveTailImage as any" class="w-full h-full object-cover" draggable="true" @dragstart="emit('drag-start','tail',0,effectiveTailImage as any)" @dblclick="emit('preview',effectiveTailImage as any)" />
          <span v-else class="text-[10px] text-gray-400">{{ t('canvas.videoPanel.dragHere') }}</span>
        </div>
      </div>
      <div v-if="ui.supportRefs && (!subjectImages.length || allowSubjectWithRefs)" class="flex-1 flex flex-col gap-1">
        <div class="text-xs text-gray-500">{{ refsLimitLabel }}</div>
        <div class="flex items-center gap-2 overflow-x-auto pb-1" @dragover.prevent @drop="()=>emit('drop-refs')">
          <img v-for="(u,i) in refImages.slice(0, ui.refsLimit)" :key="u" :src="u" class="w-10 h-10 object-cover rounded cursor-move" draggable="true" @dragstart="emit('drag-start','refs',i,u)" @dragover.prevent @drop="()=>emit('drop-refs', i)" @dblclick="emit('preview',u)" />
          <div v-if="!refImages.length" class="w-12 h-12 rounded border-2 border-dashed border-[#e5e7eb] dark:border-[#333] bg-white/40 dark:bg-[#181818]/40 flex items-center justify-center" @dragover.prevent @drop="()=>emit('drop-refs')">
            <span class="text-[10px] text-gray-400">{{ t('canvas.videoPanel.dragHere') }}</span>
          </div>
        </div>
      </div>
      <div v-if="subjectImages.length" class="flex flex-col gap-1">
        <div class="text-xs text-gray-500">主体</div>
        <div class="flex items-center gap-2 overflow-x-auto pb-1">
          <NTooltip v-for="it in subjectImages" :key="it.id" trigger="hover" placement="top">
            <template #trigger>
              <img :src="it.url" class="w-10 h-10 object-cover rounded cursor-pointer" @dblclick="emit('preview', it.url)" />
            </template>
            {{ it.name }}
          </NTooltip>
        </div>
      </div>
    </div>
    <div v-else-if="mode === 'sora2' && (refImages.length || subjectImages.length)" class="flex items-center gap-3">
      <div v-if="!subjectImages.length && refImages.length" class="flex-1 flex flex-col gap-1">
        <div class="text-xs text-gray-500">{{ t('canvas.videoPanel.refImageWithLimit', { limit: 1 }) }}</div>
        <div class="flex items-center gap-2 overflow-x-auto pb-1">
          <img v-for="u in refImages.slice(0,1)" :key="u" :src="u" class="w-10 h-10 object-cover rounded" @dblclick="emit('preview',u)" />
        </div>
      </div>
      <div v-if="subjectImages.length" class="flex flex-col gap-1">
        <div class="text-xs text-gray-500">主体</div>
        <div class="flex items-center gap-2 overflow-x-auto pb-1">
          <NTooltip v-for="it in subjectImages" :key="it.id" trigger="hover" placement="top">
            <template #trigger>
              <img :src="it.url" class="w-10 h-10 object-cover rounded cursor-pointer" @dblclick="emit('preview', it.url)" />
            </template>
            {{ it.name }}
          </NTooltip>
        </div>
      </div>
    </div>

    <div v-if="mode === 'wan2.6'" class="mt-2 flex items-center justify-end">
      <button
        class="text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
        :disabled="readonly"
        @click="showWanMore = !showWanMore"
      >
        {{ t('canvas.videoPanel.moreParams') }}
      </button>
    </div>
    <div v-if="mode === 'wan2.6' && showWanMore" class="mt-2 flex flex-col gap-2 rounded-lg border border-[#e5e7eb] dark:border-[#333] bg-white/60 dark:bg-[#181818]/60 p-2">
      <div class="flex items-center gap-3 text-xs">
        <span class="whitespace-nowrap">{{ t('canvas.videoPanel.promptExtend') }}</span>
        <NSwitch :value="!!wanPromptExtend" :disabled="readonly" size="small" @update:value="onWanPromptOptimizeChange" />
        <span class="whitespace-nowrap">{{ t('canvas.videoPanel.shotType') }}</span>
        <NSwitch :value="wanShotType === 'multi'" :disabled="readonly || !wanPromptExtend" size="small" @update:value="onWanSmartMultiChange" />
      </div>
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
    <div v-if="!(textRefs && textRefs.length > 1)" class="flex items-center gap-2 mt-1.5">
      <div v-if="subjectOptionsResolved.length" class="rich-input rich-input-light flex-1">
        <div
          ref="promptRichElOld"
          class="rich-input-editor"
          contenteditable="true"
          :data-placeholder="t('canvas.videoPanel.promptPlaceholderOld')"
          @focus="isEditingRich = true"
          @blur="()=>{ isEditingRich = false; emit('prompt-blur'); subjectMenuOpen = false }"
          @input="onPromptRichInputOld"
          @paste="pastePlainText"
        ></div>
      </div>
      <NInput
        v-else
        type="textarea"
        :value="prompt"
        @update:value="(v:string)=>{ emit('update:prompt', v); updateSubjectMenuFromText(String(v||'')) }"
        @blur="()=>{ emit('prompt-blur'); subjectMenuOpen = false }"
        :placeholder="t('canvas.videoPanel.promptPlaceholderOld')"
        size="small"
        :autosize="{ minRows: 1, maxRows: 3 }"
      />
      <div class="ml-auto">
        <PromptPresetSelect :prompt="prompt" node-type="video" :canvas-id="canvasId" :readonly="readonly" :refresh-balance="refreshBalance" :protected-prompt-tokens="videoProtectedPromptTokens" @select="applyPromptSelect" />
      </div>
    </div>
    <div v-if="!(textRefs && textRefs.length > 1) && subjectMenuOpen && subjectList.length" class="relative">
      <div class="absolute left-0 bottom-full mb-2 w-[320px] max-h-[220px] overflow-auto rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#181818] shadow-xl z-50">
        <div v-for="it in subjectList" :key="`subject-old-${it.id}`" class="px-3 py-2 text-sm text-gray-700 dark:text-white/90 hover:bg-gray-100 dark:hover:bg-white/10 cursor-pointer flex items-center gap-2" @mousedown.prevent @click.stop="insertSubjectMention(it)">
          <img v-if="it.images && it.images[0]" :src="it.images[0]" class="w-7 h-7 object-cover rounded-md border border-gray-200 dark:border-white/10" />
          <div class="flex flex-col min-w-0">
            <div class="font-medium truncate">{{ it.name }}</div>
            <div class="text-xs text-gray-400 truncate">@{{ it.id }}</div>
          </div>
        </div>
      </div>
    </div>
    <div v-if="ui.priceKind==='seedance'" class="flex items-center gap-2 mt-1.5">
      <NSelect :disabled="readonly" :value="String(seconds)" @update:value="(v:string)=>emit('update:seconds', Number(v))" :options="durationOptions" size="small" class="w-[100px] size-select" />
      <NSelect :disabled="readonly" :value="props.resolution" @update:value="(v:string)=>emit('update:resolution', v)" :options="resolutionOptions" size="small" class="w-[120px] size-select" />
      <span v-if="typeof props.seedanceDeduct==='number'" class="text-xs text-gray-400">{{ t('canvas.videoPanel.price') }}: {{ props.seedanceDeduct === 0 ? t('canvas.videoPanel.free') : `x${props.seedanceDeduct}` }}</span>
    </div>
    <div v-if="ui.priceKind==='wan'" class="flex items-center gap-2 mt-1.5">
      <NSelect :disabled="readonly" :value="String(seconds)" @update:value="(v:string)=>emit('update:seconds', Number(v))" :options="mode==='wan2.6'?[{label:'5s',value:'5'}]:[{label:'5s',value:'5'},{label:'10s',value:'10'}]" size="small" class="w-[100px] size-select" />
      <NSelect :disabled="readonly" :value="props.resolution?.toUpperCase() || ((mode==='wan2.7'||mode==='happyhorse')?'1080P':(mode==='wan2.6'?'720P':'720P'))" @update:value="(v:string)=>emit('update:resolution', v)" :options="(mode==='wan2.6'||mode==='wan2.7'||mode==='happyhorse')?[{label:'720P',value:'720P'},{label:'1080P',value:'1080P'}]:[{label:'480P',value:'480P'},{label:'720P',value:'720P'},{label:'1080P',value:'1080P'}]" size="small" class="w-[120px] size-select" />
      <NSelect v-if="mode==='wan2.6'" :disabled="readonly" :render-label="renderAspectLabel" :value="aspect" @update:value="(v:string)=>emit('update:aspect', v)" :options="aspectOptions" size="small" class="w-[120px] size-select" />
      <span v-if="typeof props.wanDeduct==='number'" class="text-xs text-gray-400">{{ t('canvas.videoPanel.price') }}: {{ props.wanDeduct === 0 ? t('canvas.videoPanel.free') : `x${props.wanDeduct}` }}</span>
    </div>
    <div v-if="ui.priceKind==='vidu'" class="flex items-center gap-2 mt-1.5">
      <NSelect :disabled="readonly" :value="String(seconds)" @update:value="(v:string)=>emit('update:seconds', Number(v))" :options="[{label:'1s',value:'1'},{label:'2s',value:'2'},{label:'3s',value:'3'},{label:'4s',value:'4'},{label:'5s',value:'5'},{label:'6s',value:'6'},{label:'7s',value:'7'},{label:'8s',value:'8'},{label:'9s',value:'9'},{label:'10s',value:'10'}]" size="small" class="w-[100px] size-select" />
      <NSelect :disabled="readonly" :value="props.resolution || '720p'" @update:value="(v:string)=>emit('update:resolution', v)" :options="[{label:'540p',value:'540p'},{label:'720p',value:'720p'},{label:'1080p',value:'1080p'}]" size="small" class="w-[120px] size-select" />
      <span v-if="typeof props.viduDeduct==='number'" class="text-xs text-gray-400">{{ t('canvas.videoPanel.price') }}: {{ props.viduDeduct === 0 ? t('canvas.videoPanel.free') : `x${props.viduDeduct}` }}</span>
    </div>
    <div v-if="mode === 'sora2'" class="flex items-center gap-2 mt-1.5">
      <div class="flex items-center gap-2">
        <button :disabled="readonly" class="px-3 py-1 rounded border" :class="[(seconds===10)?'border-[#edcf83] bg-[#edcf83]/10 dark:bg-[#edcf83]/10':'border-[#e5e7eb] dark:border-[#333]', readonly ? 'opacity-60 cursor-not-allowed' : '']" @click="emit('update:seconds', 10)">10s</button>
        <button :disabled="readonly" class="px-3 py-1 rounded border" :class="[(seconds===15)?'border-[#edcf83] bg-[#edcf83]/10 dark:bg-[#edcf83]/10':'border-[#e5e7eb] dark:border-[#333]', readonly ? 'opacity-60 cursor-not-allowed' : '']" @click="emit('update:seconds', 15)">15s</button>
      </div>
      <NSelect :disabled="readonly" :render-label="renderAspectLabel" :value="aspect" @update:value="(v:string)=>emit('update:aspect', v)" :options="aspectOptions" size="small" class="w-[140px] size-select" />
      <div class="flex items-center gap-2">
        <span class="text-xs text-gray-500 whitespace-nowrap">{{ t('canvas.videoPanel.hdSwitch') }}</span>
        <n-switch :value="!!soraHd" size="small" disabled />
      </div>
    </div>
    <div class="flex items-center gap-2 mt-1.5">
      <NPopover trigger="click" placement="bottom-start" :show="showModelList && !readonly" @update:show="(v:boolean)=>showModelList=(v && !readonly)">
        <template #trigger>
          <button :disabled="readonly" class="flex items-center gap-2 rounded-xl border border-[#e5e7eb] dark:border-[#333] bg-white dark:bg-[#181818] text-gray-900 dark:text-gray-50 px-3 py-1 cursor-pointer whitespace-nowrap w-[180px] justify-between" :class="readonly ? 'opacity-60 cursor-not-allowed' : ''">
            <div class="flex items-center gap-2">
              <img v-if="selectedModel?.icon" :src="String(selectedModel?.icon || '').replace(/`/g, '')" class="w-4 h-4 rounded" />
              <span class="text-sm">{{ kmMissing ? kmModelHint : selectedModel?.label || mode || t('canvas.videoPanel.selectModel') }}</span>
            </div>
            <SvgIcon :icon="(showModelList ? 'lets-icons:chevron-up' : 'lets-icons:chevron-down')" class="w-4 h-4" />
          </button>
        </template>
        <div class="flex flex-col gap-2 max-h-[240px] overflow-y-auto pr-1 w-[360px] min-w-[360px]">
          <div v-for="option in modelOptionsResolved" :key="option.value" class="flex items-center justify-between gap-3 rounded-xl border border-[#e5e7eb] dark:border-[#333] bg-white dark:bg-[#181818] px-3 py-3 cursor-pointer transition-all duration-150" :class="option.value === mode ? 'border-[#edcf83] bg-[#edcf83]/10 dark:bg-[#edcf83]/10 shadow-[0_4px_20px_rgba(237,207,131,0.12)]' : 'hover:border-gray-300 dark:hover:border-[#4c5162]'" @click="selectModel(option.value)">
            <div class="flex items-center gap-3">
              <div class="w-5 h-5 flex items-center justify-center text-[10px] font-semibold text-gray-600 overflow-hidden">
                <img v-if="option.icon" :src="String(option.icon || '').replace(/`/g, '')" class="w-full h-full object-cover" alt="" />
                <span v-else>{{ option.label?.charAt(0)?.toUpperCase() }}</span>
              </div>
              <div class="flex flex-col">
                <span class="text-sm font-semibold text-gray-900 dark:text-gray-50">{{ option.label }}</span>
                <span v-if="option.desc" class="text-xs text-gray-400 dark:text-gray-400">{{ option.desc }}</span>
              </div>
            </div>
            <div class="flex flex-col items-end gap-1 text-xs text-gray-400 dark:text-gray-400">
              <div v-if="typeof option.deduct === 'number'" class="flex items-center gap-1 text-gray-400">
                <svg v-if="option.deduct > 0" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" role="img" class="text-[12px] iconify iconify--lets-icons inline align-middle" width="1em" height="1em" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2S2 6.477 2 12s4.477 10 10 10m-1.87-8.2h1.37c.236 0 .354 0 .427.073s.073.191.073.427v4.43c0 .89 0 1.336.196 1.38c.197.042.383-.362.758-1.17l2.731-5.9c.592-1.278.888-1.917.593-2.378s-1-.462-2.408-.462H12.5c-.236 0-.354 0-.427-.073S12 9.936 12 9.7V5.27c0-.89 0-1.336-.196-1.38c-.197-.042-.383.362-.758 1.17l-2.731 5.9c-.592 1.278-.888 1.917-.593 2.378s1 .462 2.408.462" clip-rule="evenodd"></path></svg>
                <span class="align-middle">{{ option.deduct === 0 ? t('canvas.videoPanel.free') : `x${option.deduct}` }}</span>
              </div>
              <div v-if="option.eta">{{ option.eta }}</div>
            </div>
          </div>
        </div>
      </NPopover>

      <NSelect v-if="showAspect" :disabled="readonly" :value="aspect" @update:value="(v:string)=>emit('update:aspect', v)" :options="aspectOptions" size="small" class="w-[140px] size-select" />
      <NSelect v-if="String(mode).startsWith('kling-')" :disabled="readonly || isKling26" v-model:value="klingMode" :options="[{label:t('canvas.videoPanel.standard'),value:'std'},{label:t('canvas.videoPanel.highQuality'),value:'pro'}]" size="small" class="w-[120px] size-select" />
      <div v-if="isKlingAudioCapable" class="flex items-center gap-2 text-xs text-gray-500">
        <span>{{ t('canvas.videoPanel.sound') }}</span>
        <NSwitch v-model:value="klingSound" :disabled="readonly" size="small" />
      </div>
      <template v-if="ui.durationControl==='input'">
        <NInputNumber :value="seconds" @update:value="(v:any)=>emit('update:seconds', Number(v))" :min="1" :max="60" :show-button="false" size="small" class="w-[120px]" />
      </template>
      <template v-if="!isLoading">
        <NButton type="primary" size="small" text-color="#000" class="ml-auto" :disabled="readonly || kmMissing" @click="sendIfValid()">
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
.size-select :deep(.n-base-selection-label) { font-size: 12px; }
.size-select :deep(.n-base-selection) { height: 28px; }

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

.transparent-input :deep(.n-input) {
    background-color: transparent !important;
}
.transparent-input :deep(.n-input__border) {
    display: none !important;
}
.transparent-input :deep(.n-input__state-border) {
    display: none !important;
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
.prompt-panel-root--expanded > .preset-input-video {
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

.rich-input {
  width: 100%;
}
.rich-input-editor {
  min-height: 54px;
  padding: 0;
  background: transparent;
  border: none;
  outline: none;
  white-space: pre-wrap;
  word-break: break-word;
}
.rich-input-editor:empty:before {
  content: attr(data-placeholder);
  color: rgba(156, 163, 175, 0.9);
}
.rich-input-dark .rich-input-editor {
  color: rgba(255, 255, 255, 0.9);
}
.rich-input-light .rich-input-editor {
  color: inherit;
  font-size: 0.875rem;
  line-height: 1.5;
  min-height: 32px;
}
.subject-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  margin: 0 2px;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.12);
  color: rgba(255, 255, 255, 0.95);
  font-size: 12px;
  line-height: 1.2;
  user-select: none;
}
.rich-input-light .subject-tag {
  background: rgba(0, 0, 0, 0.08);
  color: rgba(31, 41, 55, 0.9);
}

/* ── 焦点编辑按钮 ── */
.focus-pick-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.05);
  color: #9ca3af;
  cursor: pointer;
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  flex-shrink: 0;
  backdrop-filter: blur(4px);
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
</style>
