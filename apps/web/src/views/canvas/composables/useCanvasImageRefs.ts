import { createGptImage26Options, isGptImage26Model } from '../../image/gptImage26Options'
import { ref, type Ref, watch } from 'vue'
import { createSeedreamImageOptions, getLatestImageReferenceLimit, isDolaSeedreamModel, isSeedream55, isSeedreamImageModel } from '../../image/imageModelCatalog'

// KM maps doubao-seedream-5-0-pro-260628 to this canvas model ID.
export const DEFAULT_CANVAS_IMAGE_MODEL = 'dola-seedream-5-0-pro-260628'

/** 根据模型返回合理的 size 默认值 */
export function getDefaultSizeForMode(mode: string): string {
  if (isGptImage26Model(mode)) return 'auto'
  if (mode === 'nano-banana-pro') return '2K'
  if (mode === 'nano-banana' || mode === 'gemini-nano-banana-2.1') return '1K'
  if (isDolaSeedreamModel(mode) || isSeedream55(mode)) return '2K'
  if (isSeedreamImageModel(mode)) return '2560x1440'
  return '1024x1024'
}

export function useCanvasImageRefs(deps: {
  imgActiveNodeId: Ref<string | null>
  findNode: (id: string) => any
  updateNodeData: (id: string, data: any) => void
  safeSendCanvasCollabEvent: (type: string, payload: any) => void
}) {
  // Only reuse dimensions from the preferred model. A different model belongs to its own node.
  const lastImageDefaults = ref({
    mode: DEFAULT_CANVAS_IMAGE_MODEL,
    scale: '1:1',
    size: getDefaultSizeForMode(DEFAULT_CANVAS_IMAGE_MODEL),
  })
  try {
    const stored = JSON.parse(localStorage.getItem('canvas:lastImageDefaults') || 'null')
    if (stored?.mode === DEFAULT_CANVAS_IMAGE_MODEL) {
      if (typeof stored.scale === 'string' && stored.scale) lastImageDefaults.value.scale = stored.scale
      if (['1K', '1.5K', '2K'].includes(stored.size)) lastImageDefaults.value.size = stored.size
    }
  } catch {}

  const imgPrompt = ref('')
  const imgMode = ref<string>(DEFAULT_CANVAS_IMAGE_MODEL)
  const imgScale = ref(lastImageDefaults.value.scale)
  const imgSize = ref(lastImageDefaults.value.size)
  const imgBackground = ref('auto')
  const imgQuantity = ref(1)
  const imgSeedreamOptions = ref(createSeedreamImageOptions(DEFAULT_CANVAS_IMAGE_MODEL))
  const imgGptImage26Options = ref(createGptImage26Options())

  const imgRefImages = ref<string[]>([])
  const imgStyleRefImages = ref<string[]>([])
  const imgCharRefImages = ref<string[]>([])
  const imgOmniRefImages = ref<string[]>([])
  const imgRefWeightIw = ref<number>(1)
  const imgStyleWeightSw = ref<number>(0)
  const imgCharWeightCw = ref<number>(0)
  const imgOmniWeightOw = ref<number>(0)

  const imgDragSource = ref<'ref' | 'style' | 'char' | 'omni' | null>(null)
  const imgDragIndex = ref<number | null>(null)
  const imgDragUrl = ref<string>('')

  function getImgListByGroup(group: 'ref' | 'style' | 'char' | 'omni') {
    if (group === 'style') return imgStyleRefImages.value
    if (group === 'char') return imgCharRefImages.value
    if (group === 'omni') return imgOmniRefImages.value
    return imgRefImages.value
  }

  function setImgListByGroup(group: 'ref' | 'style' | 'char' | 'omni', list: string[]) {
    if (group === 'style') { imgStyleRefImages.value = list; return }
    if (group === 'char') { imgCharRefImages.value = list; return }
    if (group === 'omni') { imgOmniRefImages.value = list; return }
    imgRefImages.value = list
  }

  function getImgGroupLimit(group: 'ref' | 'style' | 'char' | 'omni') {
    if (group === 'ref') {
      const configuredLimit = getLatestImageReferenceLimit(imgMode.value)
      if (configuredLimit !== undefined) return configuredLimit
      return (imgMode.value === 'midjourney' || imgMode.value === 'Midjourney' || imgMode.value === 'niji') ? 5 : 99
    }
    if (group === 'omni') return 1
    return 5
  }

  function applyImgGroupLimit(group: 'ref' | 'style' | 'char' | 'omni', list: string[]) {
    const limit = getImgGroupLimit(group)
    if (getImgListByGroup(group).length > limit) return list
    return list.slice(0, limit)
  }

  function onImgDragStart(group: 'ref' | 'style' | 'char' | 'omni', index: number, url: string) {
    imgDragSource.value = group
    imgDragIndex.value = index
    imgDragUrl.value = url
  }

  function clearImgDrag() {
    imgDragSource.value = null
    imgDragIndex.value = null
    imgDragUrl.value = ''
  }

  function onImgDrop(group: 'ref' | 'style' | 'char' | 'omni', index?: number) {
    const url = imgDragUrl.value
    const source = imgDragSource.value
    if (!url || !source) { clearImgDrag(); return }
    const srcList = [...getImgListByGroup(source)]
    if (imgDragIndex.value !== null && imgDragIndex.value >= 0 && imgDragIndex.value < srcList.length) {
      srcList.splice(imgDragIndex.value, 1)
      setImgListByGroup(source, srcList)
    }
    const targetList = [...getImgListByGroup(group)]
    const ins = typeof index === 'number' ? index : targetList.length
    if (group === 'omni') {
      setImgListByGroup(group, url ? [url] : [])
      clearImgDrag()
      return
    }
    if (source === group || !targetList.includes(url)) targetList.splice(ins, 0, url)
    setImgListByGroup(group, applyImgGroupLimit(group, targetList))
    clearImgDrag()
  }

  function onImagePromptBlur() {
    const id = deps.imgActiveNodeId.value
    if (!id) return
    const prev: any = (deps.findNode(id as string)?.data as any)?.imgGenInfo || {}
    const next = {
      ...prev,
      ...(isDolaSeedreamModel(imgMode.value) ? imgSeedreamOptions.value : {}),
      ...(isGptImage26Model(imgMode.value) ? { gptImage26Options: imgGptImage26Options.value } : {}),
      prompt: imgPrompt.value,
      mode: imgMode.value,
      scale: imgScale.value,
      size: imgSize.value,
      ...(isSeedream55(imgMode.value) ? { background: imgBackground.value } : {}),
      quantity: imgQuantity.value,
      referenceImages: imgRefImages.value || [],
      styleReferenceImages: imgStyleRefImages.value || [],
      characterReferenceImages: imgCharRefImages.value || [],
      omniReferenceImages: imgOmniRefImages.value || [],
      refWeightIw: imgRefWeightIw.value,
      styleWeightSw: imgStyleWeightSw.value,
      characterWeightCw: imgCharWeightCw.value,
      omniWeightOw: imgOmniWeightOw.value,
      time: Date.now(),
    }
    deps.updateNodeData(id, { imgGenInfo: next } as any)
    try {
      deps.safeSendCanvasCollabEvent('node_update', { id, patch: { data: { imgGenInfo: next } } })
    } catch {}
  }

  watch([imgMode, imgScale, imgSize], () => {
    if (imgMode.value !== DEFAULT_CANVAS_IMAGE_MODEL || imgSize.value === 'auto') return
    lastImageDefaults.value = { mode: DEFAULT_CANVAS_IMAGE_MODEL, scale: imgScale.value, size: imgSize.value }
    try { localStorage.setItem('canvas:lastImageDefaults', JSON.stringify(lastImageDefaults.value)) } catch {}
  })

  return {
    imgPrompt,
    imgMode,
    imgScale,
    imgSize,
    imgBackground,
    imgQuantity,
    imgSeedreamOptions,
    imgGptImage26Options,
    lastImageDefaults,
    imgRefImages,
    imgStyleRefImages,
    imgCharRefImages,
    imgOmniRefImages,
    imgRefWeightIw,
    imgStyleWeightSw,
    imgCharWeightCw,
    imgOmniWeightOw,
    imgDragSource,
    imgDragIndex,
    imgDragUrl,
    getImgListByGroup,
    setImgListByGroup,
    getImgGroupLimit,
    applyImgGroupLimit,
    onImgDragStart,
    onImgDrop,
    onImagePromptBlur,
  }
}
