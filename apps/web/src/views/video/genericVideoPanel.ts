import { isSeedance25Model } from './seedanceDraft'

export interface GenericVideoCapabilities {
  adaptiveFrameRatio?: boolean
  inputSchema: 'legacy' | 'generic-video'
  ratios: string[]
  durations: number[]
  resolutions: string[]
  presets: string[]
  supportsRefImages: boolean
  maxRefImages: number
  supportsRefVideo: boolean
  maxRefVideos: number
  supportsAudio: boolean
  maxRefAudios: number
  supportsGenerateAudio: boolean
  supportsWatermark: boolean
  supportsHeadImage: boolean
  supportsTailImage: boolean
  supportsAutomaticDuration: boolean
  supportsReturnLastFrame: boolean
  supportsWebSearch: boolean
  supportsAudioOnly: boolean
  supportsDraft: boolean
  taskTypes: string[]
  outputFormats: string[]
}

export interface GenericVideoForm {
  ratio: string
  duration: number
  resolution: string
  preset: string
  referenceImages: string[]
  referenceVideoUrl: string
  referenceAudioUrl: string
  generateAudio: boolean
  watermark: boolean
  inputType: 'reference' | 'head-tail'
  headImage: string
  tailImage: string
  referenceVideoUrls: string[]
  referenceAudioUrls: string[]
  taskType: string
  outputFormat: string
  returnLastFrame: boolean
  webSearch: boolean
  draft: boolean
}

export function normalizeGenericVideoCapabilities(raw: Record<string, any> = {}): GenericVideoCapabilities {
  return {
    adaptiveFrameRatio: isSeedance25Model(raw.runtimeModel) || Boolean(raw.taskTypes?.length),
    inputSchema: raw.inputSchema === 'generic-video' ? 'generic-video' : 'legacy',
    ratios: Array.isArray(raw.ratios) ? raw.ratios.map(String) : [],
    durations: [...new Set([...(Array.isArray(raw.durations) ? raw.durations.map(Number).filter(Number.isFinite) : []), ...(raw.supportsAutomaticDuration ? [-1] : [])])],
    resolutions: Array.isArray(raw.resolutions) ? raw.resolutions.map(String) : [],
    presets: Array.isArray(raw.presets) ? raw.presets.map(String) : [],
    supportsRefImages: Boolean(raw.supportsRefImages),
    maxRefImages: Math.max(0, Number(raw.maxRefImages || 0)),
    supportsRefVideo: Boolean(raw.supportsRefVideo),
    maxRefVideos: Math.max(0, Number(raw.maxRefVideos || 0)),
    supportsAudio: Boolean(raw.supportsAudio),
    maxRefAudios: Math.max(0, Number(raw.maxRefAudios || 0)),
    supportsGenerateAudio: Boolean(raw.supportsGenerateAudio),
    supportsWatermark: Boolean(raw.supportsWatermark),
    supportsHeadImage: Boolean(raw.supportsHeadImage),
    supportsTailImage: Boolean(raw.supportsTailImage),
    supportsAutomaticDuration: Boolean(raw.supportsAutomaticDuration),
    supportsReturnLastFrame: Boolean(raw.supportsReturnLastFrame),
    supportsWebSearch: Boolean(raw.supportsWebSearch),
    supportsAudioOnly: Boolean(raw.supportsAudioOnly),
    supportsDraft: Boolean(raw.supportsDraft),
    taskTypes: Array.isArray(raw.taskTypes) ? raw.taskTypes.map(String) : [],
    outputFormats: Array.isArray(raw.outputFormats) ? raw.outputFormats.map(String) : [],
  }
}

export function createGenericVideoForm(capabilities: GenericVideoCapabilities): GenericVideoForm {
  return {
    ratio: capabilities.ratios[0] || '16:9',
    duration: capabilities.durations[0] || 5,
    resolution: capabilities.resolutions[0] || '720p',
    preset: capabilities.presets[0] || '',
    referenceImages: [],
    referenceVideoUrl: '',
    referenceAudioUrl: '',
    generateAudio: capabilities.supportsGenerateAudio,
    watermark: false,
    inputType: capabilities.supportsRefImages || capabilities.supportsRefVideo || capabilities.supportsAudio ? 'reference' : 'head-tail',
    headImage: '',
    tailImage: '',
    referenceVideoUrls: [],
    referenceAudioUrls: [],
    taskType: capabilities.taskTypes[0] || 'auto',
    outputFormat: capabilities.outputFormats[0] || '',
    returnLastFrame: false,
    webSearch: false,
    draft: false,
  }
}

export const videoTaskTypeLabels: Record<string, string> = {
  auto: '自动识别', reference: '参考生成', edit: '视频编辑', extend: '视频延长',
}

export function cleanVideoMediaUrls(urls: string[] = [], legacyUrl = ''): string[] {
  return [...new Set([...urls, legacyUrl].map(url => String(url || '').trim()).filter(Boolean))]
}

export function hasGenericVideoMedia(form: GenericVideoForm): boolean {
  return form.inputType === 'head-tail'
    ? Boolean(form.headImage || form.tailImage)
    : Boolean(form.referenceImages.length || cleanVideoMediaUrls(form.referenceVideoUrls, form.referenceVideoUrl).length || cleanVideoMediaUrls(form.referenceAudioUrls, form.referenceAudioUrl).length)
}

export function validateGenericVideoForm(capabilities: GenericVideoCapabilities, form: GenericVideoForm, prompt: string): string {
  const videos = cleanVideoMediaUrls(form.referenceVideoUrls, form.referenceVideoUrl)
  const audios = cleanVideoMediaUrls(form.referenceAudioUrls, form.referenceAudioUrl)
  const headTail = form.inputType === 'head-tail'
  if (!prompt.trim() && !(capabilities.taskTypes.length && hasGenericVideoMedia(form))) return '请输入创意描述或添加参考素材'
  if (headTail && form.tailImage && !form.headImage) return '使用尾帧前请先添加首帧'
  if (!headTail && form.referenceImages.length > capabilities.maxRefImages) return `参考图片最多 ${capabilities.maxRefImages} 张`
  if (!headTail && videos.length > capabilities.maxRefVideos) return `参考视频最多 ${capabilities.maxRefVideos} 段`
  if (!headTail && audios.length > capabilities.maxRefAudios) return `参考音频最多 ${capabilities.maxRefAudios} 段`
  if (capabilities.taskTypes.length && ['edit', 'extend'].includes(form.taskType)) {
    if (headTail) return '视频编辑和延长需要切换至参考素材模式'
    if (!videos.length) return '请添加需要编辑或延长的原视频'
  }
  if (capabilities.taskTypes.length && form.taskType === 'reference' && !hasGenericVideoMedia(form)) return '参考生成需要添加参考素材'
  if (!headTail && audios.length && !capabilities.supportsAudioOnly && !form.referenceImages.length && !videos.length) return '参考音频需要同时提供参考图或参考视频'
  return ''
}

export function buildGenericVideoPayload(capabilities: GenericVideoCapabilities, form: GenericVideoForm) {
  const headTail = form.inputType === 'head-tail'
  const usesSeedanceTasks = capabilities.taskTypes.length > 0
  const requiresAdaptive = (capabilities.adaptiveFrameRatio && headTail && Boolean(form.headImage || form.tailImage))
    || (usesSeedanceTasks && ['edit', 'extend'].includes(form.taskType))
  const ratio = requiresAdaptive ? 'adaptive' : form.ratio
  const payload: Record<string, any> = {
    aspect_ratio: ratio,
    ratio,
    seconds: usesSeedanceTasks && form.taskType === 'edit' ? -1 : form.duration,
    resolution: capabilities.supportsDraft && form.draft ? '480p' : form.resolution,
  }
  if (form.preset) payload.preset = form.preset
  if (headTail) {
    if (capabilities.supportsHeadImage && form.headImage) payload.head_image = form.headImage.trim()
    if (capabilities.supportsTailImage && form.tailImage) payload.tail_image = form.tailImage.trim()
  } else {
    if (capabilities.supportsRefImages && form.referenceImages.length)
      payload.images = form.referenceImages.slice(0, capabilities.maxRefImages || 1)
    const videos = cleanVideoMediaUrls(form.referenceVideoUrls, form.referenceVideoUrl)
    const audios = cleanVideoMediaUrls(form.referenceAudioUrls, form.referenceAudioUrl)
    if (capabilities.supportsRefVideo && videos.length)
      payload.reference_video_urls = videos.slice(0, capabilities.maxRefVideos || 1)
    if (capabilities.supportsAudio && audios.length) {
      if (usesSeedanceTasks || audios.length > 1) payload.reference_audio_urls = audios.slice(0, capabilities.maxRefAudios || 1)
      else payload.audio_url = audios[0]
    }
  }
  if (capabilities.supportsGenerateAudio) payload.generate_audio = form.generateAudio
  if (capabilities.supportsWatermark) payload.watermark = form.watermark
  if (!headTail && capabilities.taskTypes.includes(form.taskType)) payload.omni_reference_task_type = form.taskType
  if (capabilities.outputFormats.includes(form.outputFormat)) payload.output_format = form.outputFormat
  if (capabilities.supportsReturnLastFrame) payload.return_last_frame = form.returnLastFrame
  if (capabilities.supportsWebSearch && form.webSearch) payload.tools = [{ type: 'web_search' }]
  if (capabilities.supportsDraft) payload.draft = form.draft
  return payload
}

export const seedance25VideoCapabilities = {
  inputSchema: 'generic-video', runtimeMode: 'seedanceModel',
  ratios: ['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  durations: [-1, ...Array.from({ length: 27 }, (_, i) => i + 4)],
  resolutions: ['720p', '480p', '1080p'],
  supportsHeadImage: true, supportsTailImage: true,
  supportsRefImages: true, maxRefImages: 30,
  supportsRefVideo: true, maxRefVideos: 10,
  supportsAudio: true, maxRefAudios: 10, supportsAudioOnly: true,
  supportsGenerateAudio: true, supportsWatermark: true,
  taskTypes: ['auto', 'reference', 'edit', 'extend'],
  supportsAutomaticDuration: true, outputFormats: ['mp4', 'mov'],
  supportsReturnLastFrame: true, supportsWebSearch: true,
  supportsDraft: true,
}
