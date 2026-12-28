import { resolveMentionPrompt, type MentionedMaterial } from './canvasAgentMentions'
import { compileReferencePrompt } from '../composables/useReferenceMentions'
import type { ModelDisplayConfig } from '@/api/modelDisplayConfig'
import { buildGenericVideoPayload, cleanVideoMediaUrls, createGenericVideoForm, normalizeGenericVideoCapabilities, seedance25VideoCapabilities, validateGenericVideoForm, type GenericVideoCapabilities } from '@/views/video/genericVideoPanel'
import { resolveVideoModelSubmission } from '@/views/video/videoModelCatalog'
import { isSeedance20CanvasMode, isSeedance25CanvasMode, normalizeSeedance25Options } from '../composables/utils/seedance25Canvas'
import { normalizeSeedanceReferenceAudioMetas, validateSeedanceReferenceAudios } from '../composables/utils/seedanceReferenceAudio'

export type CanvasAgentVideoRequest = {
  mode: string
  body: Record<string, any>
  catalogModel: string
  /** Replace videoGenInfo after submission succeeds; mode is the catalog model, not the API route. */
  nodeDataPatch: { videoGenInfo: Record<string, any> }
}
export type CanvasAgentVideoInput = {
  model: string
  config: ModelDisplayConfig
  nodeData?: Record<string, any>
  prompt: string
  /** Connected references supplement the node's saved uploads; duplicates retain saved order. */
  imageRefs?: string[]
  videoRefs?: string[]
  audioRefs?: string[]
  mentioned?: MentionedMaterial[]
  /** New nodes and model changes must not inherit another model's generation parameters. */
  resetModelParameters?: boolean
}

type Family = 'seedance' | 'grok' | 'veo' | 'wan' | 'vidu' | 'kling' | 'minimax' | 'sora' | 'luma' | 'pika' | 'runway' | 'cogvideox'
type Protocol = { family: Family; mode: string; head: boolean; tail: boolean; images: number; videos: number; audios: number; seconds: number; resolution: string }

function protocolFor(model: string): Protocol | null {
  const make = (family: Family, mode: string, head: boolean, tail: boolean, images: number, videos = 0, audios = 0, seconds = 5, resolution = '720p'): Protocol => ({ family, mode, head, tail, images, videos, audios, seconds, resolution })
  if (isSeedance25CanvasMode(model)) return make('seedance', 'seedanceModel', true, true, 30, 10, 10, -1)
  if (model === 'seedance-2.0-mini') return make('seedance', 'seedanceModel', true, true, 9, 1, 1)
  if (isSeedance20CanvasMode(model)) return make('seedance', 'seedanceModel', true, true, 9, 3, 3)
  if (['seedance-lite', 'seedance-pro'].includes(model)) return make('seedance', 'seedanceModel', true, true, model === 'seedance-lite' ? 4 : 0)
  if (['grok-imagine-video', 'grok-imagine-video-1.5-preview'].includes(model)) return make('grok', 'grokModel', false, false, 1, 1, 0, 6, '480p')
  if (['veo3.1', 'veo3.1-pro', 'veo3.1-components'].includes(model)) return make('veo', 'veoModel', false, false, 5, 1, 0, 8)
  if (['wan2.2', 'wan2.5', 'wan2.6', 'wan2.7', 'happyhorse'].includes(model)) return make('wan', 'wanModel', true, model === 'wan2.7', model === 'wan2.7' ? 3 : model === 'wan2.6' ? 1 : 0, ['wan2.6', 'wan2.7'].includes(model) ? 3 : 0, ['wan2.6', 'wan2.7'].includes(model) ? 1 : 0, 5, ['wan2.7', 'happyhorse'].includes(model) ? '1080P' : '720P')
  if (['viduq2', 'viduq2-pro', 'viduq2-turbo', 'viduq3-pro', 'viduq3-turbo'].includes(model)) return make('vidu', 'viduModule', model !== 'viduq2', model !== 'viduq2', model.endsWith('-pro') ? 0 : 7)
  if (['kling-2.5', 'kling-2.1', 'kling-v1-6', 'kling-video-v2-6', 'kling-video-o1', 'kling-3.0-turbo'].includes(model)) return make('kling', 'keling', true, model !== 'kling-3.0-turbo', ['kling-v1-6', 'kling-video-o1'].includes(model) ? 4 : 0)
  if (['minimax-hailuo-2.3', 'minimax-hailuo-2.3-fast', 'minimax-s2v-01'].includes(model)) return make('minimax', 'minimaxModel', model !== 'minimax-s2v-01', false, model === 'minimax-s2v-01' ? 1 : 0, 0, 0, 6, '768P')
  if (['sora2', 'sora-2', 'sora-2-pro'].includes(model)) return make('sora', 'sora2Model', false, false, 1, 0, 0, 10)
  if (['ray-2', 'luma'].includes(model)) return make('luma', 'lumaOther', false, false, 1)
  if (['pika-2.0', 'pika'].includes(model)) return make('pika', 'lumaPikaModel', false, false, 1)
  if (['gen3a_turbo', 'runway'].includes(model)) return make('runway', 'lumaRunwayModel', false, false, 1)
  if (model === 'cogvideox') return make('cogvideox', 'lumaBigModel', false, false, 1)
  return null
}

function record(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function urls(...values: unknown[]): string[] {
  return cleanVideoMediaUrls(values.flatMap(value => Array.isArray(value) ? value : [value]).filter(value => typeof value === 'string').map(value => value.replace(/`/g, '').trim()))
}

function limitMedia(values: string[], max: number, kind: string) {
  if (values.length > max) throw new Error(max ? `${kind}最多支持 ${max} 个，请减少引用后重试。` : `当前模型暂不支持${kind}，请移除后重试。`)
}

function capabilityLimit(raw: Record<string, any>, support: string, limit: string, protocolLimit: number) {
  if (raw[support] === false) return 0
  const configured = Number(raw[limit])
  return Number.isFinite(configured) && configured >= 0 ? Math.min(Math.floor(configured), protocolLimit) : protocolLimit
}

function validateChoice(value: string | number, options: unknown, label: string) {
  if (Array.isArray(options) && options.length && !options.some(option => String(option).toLowerCase() === String(value).toLowerCase())) throw new Error(`当前模型不支持${label} ${value}，请调整节点设置。`)
}

function chooseDefault<T extends string | number>(options: unknown, fallback: T, valid: (value: T) => boolean, label: string): T {
  const values = Array.isArray(options) && options.length ? options : [fallback]
  const value = values.map(value => (typeof fallback === 'number' ? Number(value) : String(value)) as T).find(valid)
  if (value === undefined) throw new Error(`当前模型没有可用的${label}默认值，请调整模型配置。`)
  return value
}

function referenceSettings(info: Record<string, any>): Record<string, any> {
  return Object.fromEntries(['headImage', 'tailImage', 'referenceImages', 'referenceVideos', 'referenceVideoUrls', 'referenceAudioUrls', 'referenceAudioMetas', 'audioUrl', 'videoInputType']
    .filter(key => info[key] !== undefined).map(key => [key, info[key]]))
}

function resolveImageInput(info: Record<string, any>, images: string[], headSupported: boolean, tailSupported: boolean, referenceLimit: number) {
  const savedHead = urls(info.headImage)[0] || ''
  const savedTail = urls(info.tailImage)[0] || ''
  if (savedHead && !headSupported) throw new Error('当前模型不支持首帧输入，请改用参考图片。')
  if (savedTail && !tailSupported) throw new Error('当前模型不支持尾帧输入，请移除尾帧后重试。')
  const headTail = headSupported && (referenceLimit === 0 || info.videoInputType === 'head-tail' || (!info.videoInputType && Boolean(savedHead || savedTail)))
  if (!headTail) {
    if (savedHead || savedTail) throw new Error('首尾帧与参考素材不能混用，请在节点设置中选择输入方式。')
    limitMedia(images, referenceLimit, '参考图片')
    return { inputType: 'reference' as const, head: '', tail: '', images }
  }
  const head = savedHead || images[0] || ''
  const tail = savedTail || (tailSupported ? images.find(image => image !== head) || '' : '')
  if (tail && !head) throw new Error('使用尾帧前请先添加首帧。')
  const extra = images.filter(image => image !== head && image !== tail)
  if (extra.length) throw new Error(`首尾帧模式最多使用 ${tailSupported ? 2 : 1} 张图片，请减少引用或切换输入方式。`)
  return { inputType: 'head-tail' as const, head, tail, images: [] as string[] }
}

/** Explain unsupported catalog entries before a user selects or submits them. */
export function canvasAgentVideoUnavailableReason(config: ModelDisplayConfig): string {
  const model = config.model
  const raw = record(config.capabilities)
  const protocol = protocolFor(model)
  const generic = isSeedance25CanvasMode(model) || raw.inputSchema === 'generic-video'
  const configuredMode = String(raw.runtimeMode || '').trim()
  const mode = generic && configuredMode && configuredMode !== 'lumaOther' ? configuredMode : protocol?.mode || ''
  if (!mode || (!protocol && !generic) || (!protocol && configuredMode === 'lumaOther')) return '当前模型暂不支持由画布助手生成视频，请使用视频节点面板。'
  if (!generic && configuredMode && configuredMode !== 'lumaOther' && configuredMode !== protocol?.mode) return '当前模型的生成接口配置不匹配，请联系管理员。'
  if (generic && !['seedanceModel', 'veoModel', 'grokModel'].includes(mode)) return '当前模型的视频参数格式暂不支持画布助手，请使用视频节点面板。'

  return ''
}

/** Build only validated, existing video API contracts; this function never submits or bills a task. */
export function buildCanvasAgentVideoRequest(input: CanvasAgentVideoInput): CanvasAgentVideoRequest {
  const model = String(input.model || '').trim()
  const config = input.config
  if (!config || config.scene !== 'video' || config.model !== model || ![true, 1].includes(config.enabled) || ![true, 1].includes(config.visible)) throw new Error('当前视频模型不可用，请重新选择模型。')
  const savedInfo = { ...record(input.nodeData), ...record(input.nodeData?.videoGenInfo) }
  const info = input.resetModelParameters ? referenceSettings(savedInfo) : savedInfo
  const raw = record(config.capabilities)
  const protocol = protocolFor(model)
  const seedance25 = isSeedance25CanvasMode(model)
  const generic = seedance25 || raw.inputSchema === 'generic-video'
  // Legacy rows often contain the admin default "lumaOther" even for other providers.
  const configuredMode = String(raw.runtimeMode || '').trim()
  const mode = generic && configuredMode && configuredMode !== 'lumaOther' ? configuredMode : protocol?.mode || ''
  const unavailableReason = canvasAgentVideoUnavailableReason(config)
  if (unavailableReason) throw new Error(unavailableReason)
  const media = (type: string) => input.mentioned?.filter(ref => ref.type === type).map(ref => ref.content)
  const images = urls(info.referenceImages, input.imageRefs, media('image'))
  const videos = urls(info.referenceVideos, info.referenceVideoUrls, input.videoRefs, media('video'))
  const audioMetas = normalizeSeedanceReferenceAudioMetas(info.referenceAudioMetas, Number.MAX_SAFE_INTEGER)
  const audios = urls(info.referenceAudioUrls, audioMetas.map(item => item.url), info.audioUrl, input.audioRefs, media('music'))
  const caps = generic ? normalizeGenericVideoCapabilities({ ...(seedance25 ? seedance25VideoCapabilities : {}), ...raw }) : null
  // Enforce runtime limits before the generic payload builder can truncate references.
  const guardedCaps: GenericVideoCapabilities | null = caps ? {
    ...caps,
    maxRefImages: Math.min(caps.maxRefImages, mode === 'grokModel' ? 1 : mode === 'veoModel' ? 5 : seedance25 ? 30 : caps.maxRefImages),
    maxRefVideos: Math.min(caps.maxRefVideos, mode === 'grokModel' || mode === 'veoModel' ? 1 : seedance25 ? 10 : caps.maxRefVideos),
    maxRefAudios: Math.min(caps.maxRefAudios, mode === 'seedanceModel' ? (seedance25 ? 10 : caps.maxRefAudios) : 0),
  } : null
  const imageInput = caps && guardedCaps
    ? resolveImageInput(info, images, caps.supportsHeadImage, caps.supportsTailImage, caps.supportsRefImages ? guardedCaps.maxRefImages : 0)
    : resolveImageInput(info, images, protocol!.head && raw.supportsHeadImage !== false, protocol!.tail && raw.supportsTailImage !== false, capabilityLimit(raw, 'supportsRefImages', 'maxRefImages', protocol!.images))
  const allowedRatios = protocol?.family === 'grok' ? ['16:9', '9:16', '1:1', '2:3', '3:2']
    : protocol?.family === 'kling' ? ['16:9', '9:16', '1:1']
      : protocol?.family === 'sora' ? ['16:9', '9:16']
        : protocol && ['luma', 'pika', 'runway', 'cogvideox'].includes(protocol.family) ? ['16:9'] : null
  const durationValid = (value: number) => {
    if (!Number.isInteger(value) || (value <= 0 && !(value === -1 && caps?.supportsAutomaticDuration))) return false
    if (protocol?.family === 'grok') return [6, 10].includes(value)
    if (protocol?.family === 'kling') return model === 'kling-3.0-turbo' ? value >= 3 && value <= 15 : imageInput.tail ? value === 5 : [5, 10].includes(value)
    if (protocol?.family === 'minimax' && model.includes('hailuo')) {
      const resolutions = caps?.resolutions || raw.resolutions
      return [6, 10].includes(value) && (value !== 10 || !Array.isArray(resolutions) || !resolutions.length || resolutions.some(item => String(item).toUpperCase() !== '1080P'))
    }
    if (protocol?.family === 'sora') return [10, 15].includes(value)
    if (protocol?.family === 'runway') return [5, 10].includes(value)
    return true
  }
  const ratio = input.resetModelParameters
    ? chooseDefault(caps?.ratios || raw.ratios, '16:9', value => !allowedRatios || allowedRatios.includes(value), '画面比例')
    : String(info.aspect || info.ratio || caps?.ratios[0] || raw.ratios?.[0] || '16:9')
  const seconds = input.resetModelParameters
    ? chooseDefault(caps?.durations || raw.durations, protocol?.seconds ?? 5, durationValid, '时长')
    : Number(info.seconds ?? info.duration ?? caps?.durations[0] ?? raw.durations?.[0] ?? protocol?.seconds ?? 5)
  const resolution = input.resetModelParameters
    ? chooseDefault(caps?.resolutions || raw.resolutions, protocol?.resolution || '720p', value => {
      if (protocol?.family === 'grok') return ['480p', '720p'].includes(value.toLowerCase())
      if (model === 'seedance-2.0-fast' || model === 'seedance-2.0-mini') return ['480p', '720p'].includes(value.toLowerCase())
      if (protocol?.family === 'minimax' && model.includes('hailuo') && seconds === 10) return value.toUpperCase() !== '1080P'
      return true
    }, '分辨率')
    : String(info.resolution || caps?.resolutions[0] || raw.resolutions?.[0] || protocol?.resolution || '720p')
  if (!Number.isInteger(seconds) || (seconds <= 0 && !(seconds === -1 && caps?.supportsAutomaticDuration))) throw new Error('视频时长无效，请调整节点设置。')
  validateChoice(ratio, caps?.ratios || raw.ratios, '画面比例')
  validateChoice(seconds, caps?.durations || raw.durations, '时长')
  validateChoice(resolution, caps?.resolutions || raw.resolutions, '分辨率')

  const imageUrls = urls(imageInput.head, imageInput.tail, imageInput.images)
  const rawPrompt = resolveMentionPrompt(String(input.prompt || '').trim(), input.mentioned, imageUrls, videos, audios)
  const compiled = input.mentioned?.length ? compileReferencePrompt({ prompt: rawPrompt, imageUrls, videoUrls: videos, audioUrls: audios }) : null
  if (compiled?.invalidTokens.length) throw new Error('视频提示词引用了不存在的素材，请检查引用编号')
  const prompt = compiled?.prompt ?? rawPrompt
  const finish = (runtimeModel: string, fields: Record<string, any>, options: Record<string, any> = {}): CanvasAgentVideoRequest => ({
    mode,
    catalogModel: model,
    body: { ...fields, user_prompt: prompt, cnPrompt: prompt, enPrompt: prompt, model: runtimeModel, mode, catalogModel: model },
    nodeDataPatch: { videoGenInfo: {
      mode: model, prompt: rawPrompt,
      aspect: fields.aspect_ratio ?? fields.ratio ?? ratio,
      seconds: fields.seconds ?? fields.duration ?? seconds,
      resolution: fields.resolution ?? resolution,
      videoInputType: imageInput.inputType,
      headImage: imageInput.head || null, tailImage: imageInput.tail || null,
      referenceImages: [...imageInput.images], referenceVideos: [...videos],
      referenceAudioUrls: [...audios], referenceAudioMetas: audioMetas.filter(item => audios.includes(item.url)),
      ...options,
    } },
  })
  const hasImage = images.length > 0 || Boolean(info.headImage)
  const defaultSubmission = resolveVideoModelSubmission(model, hasImage)
  const submission = resolveVideoModelSubmission(model, hasImage, { runtimeMode: mode as lumaVideo.lumaPlatform, runtimeModel: String(raw.runtimeModel || defaultSubmission.model) })

  if (caps && guardedCaps) {
    if (imageInput.inputType === 'head-tail' && (videos.length || audios.length)) throw new Error('首尾帧模式不能同时使用参考视频或音频，请切换至参考素材模式。')
    limitMedia(videos, caps.supportsRefVideo ? guardedCaps.maxRefVideos : 0, '参考视频')
    limitMedia(audios, caps.supportsAudio ? guardedCaps.maxRefAudios : 0, '参考音频')
    const form = {
      ...createGenericVideoForm(guardedCaps),
      ...(seedance25 && !input.resetModelParameters ? normalizeSeedance25Options(info.seedanceOptions) : {}),
      ratio, duration: seconds, resolution,
      preset: String(info.preset || raw.presets?.[0] || ''),
      inputType: imageInput.inputType, headImage: imageInput.head, tailImage: imageInput.tail,
      referenceImages: imageInput.images, referenceVideoUrls: videos, referenceAudioUrls: audios,
      generateAudio: info.seedanceGenerateAudio ?? info.generateAudio ?? caps.supportsGenerateAudio,
    }
    const error = validateGenericVideoForm(guardedCaps, form, prompt)
    if (error) throw new Error(error)
    const body = buildGenericVideoPayload(guardedCaps, form)
    if (audioMetas.length && audios.length) body.reference_audio_metas = audios.map(url => audioMetas.find(item => item.url === url) || { url })
    return finish(submission.model, body, {
      ...(form.preset ? { preset: form.preset } : {}),
      ...(body.generate_audio !== undefined ? { seedanceGenerateAudio: body.generate_audio } : {}),
      ...(seedance25 ? { seedanceOptions: {
        taskType: body.omni_reference_task_type || 'auto', outputFormat: body.output_format || 'mp4',
        returnLastFrame: body.return_last_frame === true, webSearch: Boolean(body.tools?.length), watermark: body.watermark === true,
      } } : {}),
    })
  }

  if (!prompt) throw new Error('请输入视频创意描述。')
  const spec = protocol!
  limitMedia(videos, capabilityLimit(raw, 'supportsRefVideo', 'maxRefVideos', spec.videos), '参考视频')
  limitMedia(audios, capabilityLimit(raw, 'supportsAudio', 'maxRefAudios', spec.audios), '参考音频')
  const { head, tail } = imageInput
  const refs = imageInput.images
  const allImages = urls(head, tail, refs)
  const body: Record<string, any> = { aspect_ratio: ratio, seconds, resolution }
  const fallbackSubmission = resolveVideoModelSubmission(model, Boolean(allImages.length))
  let runtimeModel = String(raw.runtimeModel || fallbackSubmission.model)

  if (spec.family === 'seedance') {
    body.ratio = ratio
    body.duration = seconds
    if (model === 'seedance-2.0-fast' && resolution.toLowerCase() === '1080p') throw new Error('Seedance 2.0 Fast 暂不支持 1080p，请选择 480p 或 720p。')
    if (head) body.head_image = head
    if (tail) body.tail_image = tail
    if (refs.length) body.images = refs
    if (videos.length) body.reference_video_urls = videos
    if (isSeedance20CanvasMode(model)) {
      body.generate_audio = info.seedanceGenerateAudio ?? info.generateAudio ?? true
      if (audios.length && info.seedanceAdvancedEnabled) {
        const metas = audios.map(url => audioMetas.find(item => item.url === url) || { url })
        const validation = validateSeedanceReferenceAudios(metas, { hasVisualReference: Boolean(allImages.length || videos.length) })
        if (!validation.ok) throw new Error(validation.message)
        body.reference_audio_urls = audios
        body.reference_audio_metas = metas
        body.seedance_advanced_enabled = true
      } else if (audios.length) {
        limitMedia(audios, 1, '配音音频')
        body.audio_url = audios[0]
      }
    }
  } else if (spec.family === 'grok' || spec.family === 'veo') {
    if (refs.length) body.images = refs
    if (videos.length) body.reference_video_urls = videos
    if (spec.family === 'grok') {
      validateChoice(seconds, [6, 10], '时长')
      validateChoice(resolution, ['480p', '720p'], '分辨率')
      validateChoice(ratio, ['16:9', '9:16', '1:1', '2:3', '3:2'], '画面比例')
    }
  } else if (spec.family === 'wan') {
    body.ratio = ratio
    body.duration = seconds
    body.resolution = resolution.toUpperCase()
    if (model === 'happyhorse') {
      runtimeModel = head ? 'happyhorse-1.0-i2v' : 'happyhorse-1.0-t2v'
      if (head) body.first_frame_url = head
    } else if (model === 'wan2.7') {
      body.prompt_extend = info.promptExtend ?? false
      if (imageInput.inputType === 'head-tail' && videos.length) throw new Error('Wan 2.7 首尾帧与参考视频不能混用，请选择一种生成方式。')
      if (videos.length === 1 && !allImages.length) runtimeModel = 'wan2.7-videoedit'
      else if (videos.length || refs.length) runtimeModel = 'wan2.7-r2v'
      else runtimeModel = head ? 'wan2.7-i2v' : 'wan2.7-t2v'
      if (head) body.first_frame_url = head
      if (tail) body.last_frame_url = tail
      if (refs.length) body.images = refs
      if (videos.length) body.reference_video_urls = videos
      if (audios.length && runtimeModel.endsWith('-r2v')) throw new Error('Wan 2.7 参考生视频暂不支持驱动音频，请移除音频。')
      if (audios.length) body.audio_url = audios[0]
    } else if (model === 'wan2.6') {
      if (videos.length && allImages.length) throw new Error('Wan 2.6 参考视频与图片不能混用，请选择一种素材。')
      runtimeModel = videos.length ? 'wan2.6-r2v' : allImages.length ? 'wan2.6-i2v' : 'wan2.6-t2v'
      if (audios.length && videos.length) throw new Error('Wan 2.6 参考生视频暂不支持配音音频，请移除音频。')
      body.prompt_extend = info.promptExtend ?? false
      body.shot_type = info.shotType || 'single'
      if (body.shot_type === 'multi' && (!body.prompt_extend || !runtimeModel.endsWith('-i2v'))) throw new Error('Wan 2.6 多镜头需要开启智能改写并提供首帧。')
      if (head) body.first_frame_url = head
      else if (refs.length) body.img_url = refs[0]
      if (videos.length) body.reference_video_urls = videos
      if (audios.length) body.audio_url = audios[0]
    } else {
      if (model === 'wan2.5' && !head) throw new Error('Wan 2.5 需要一张首帧图片。')
      if (head) body.images = [head]
    }
    if (raw.runtimeModel && raw.runtimeModel !== model && raw.runtimeModel !== runtimeModel) throw new Error('当前 Wan 模型的接口与引用素材不匹配，请调整节点设置或联系管理员。')
  } else if (spec.family === 'vidu') {
    body.duration = seconds
    if (allImages.length) body.images = allImages
    if (info.viduAudio ?? model.startsWith('viduq3')) body.audio = true
  } else if (spec.family === 'kling') {
    validateChoice(ratio, ['16:9', '9:16', '1:1'], '画面比例')
    if (model === 'kling-3.0-turbo') {
      if (seconds < 3 || seconds > 15) throw new Error('Kling 3.0 Turbo 时长需为 3 到 15 秒。')
    } else {
      validateChoice(seconds, [5, 10], '时长')
      if (tail && seconds !== 5) throw new Error('Kling 尾帧生成仅支持 5 秒，请调整节点时长。')
    }
    if (head) body.image_url = head
    if (tail) body.image_tail = tail
    if (refs.length) body.images = refs
    body.kelingMode = info.kelingMode || info.klingMode || (['kling-2.5', 'kling-video-v2-6', 'kling-video-o1'].includes(model) ? 'pro' : 'std')
    if (model === 'kling-video-v2-6') { body.kelingMode = 'pro'; body.sound = info.klingSound ?? info.sound ?? false }
    if (model === 'kling-3.0-turbo') body.watermark = info.watermark ?? false
  } else if (spec.family === 'minimax') {
    const map: Record<string, string> = { 'minimax-hailuo-2.3': 'MiniMax-Hailuo-2.3', 'minimax-hailuo-2.3-fast': 'MiniMax-Hailuo-2.3-Fast', 'minimax-s2v-01': 'S2V-01' }
    runtimeModel = String(raw.runtimeModel || map[model])
    if (allImages.length) body.image_url = allImages[0]
    if (model.includes('hailuo')) {
      validateChoice(seconds, [6, 10], '时长')
      if (seconds === 10 && resolution.toUpperCase() === '1080P') throw new Error('Hailuo 10 秒视频暂不支持 1080P，请调整分辨率。')
      delete body.aspect_ratio
    }
  } else if (spec.family === 'sora') {
    runtimeModel = String(raw.runtimeModel || info.soraVersion || (model === 'sora2' ? 'sora-2' : model))
    validateChoice(ratio, ['16:9', '9:16'], '画面比例')
    validateChoice(seconds, [10, 15], '时长')
    if (refs.length) body.image_url = refs[0]
    body.hd = info.soraHd ?? false
  } else {
    if (spec.family === 'pika') runtimeModel = String(raw.runtimeModel || '1.5')
    if (spec.family === 'runway') runtimeModel = String(raw.runtimeModel || 'gen3')
    if (refs.length) body.image_url = refs[0]
    validateChoice(ratio, ['16:9'], '画面比例')
    if (spec.family === 'runway') validateChoice(seconds, [5, 10], '时长')
  }
  const options: Record<string, any> = {}
  if (body.audio_url) options.audioUrl = body.audio_url
  if (spec.family === 'seedance') {
    if (body.generate_audio !== undefined) options.seedanceGenerateAudio = body.generate_audio
    options.seedanceAdvancedEnabled = body.seedance_advanced_enabled === true
  }
  if (spec.family === 'wan') {
    if (body.prompt_extend !== undefined) options.promptExtend = body.prompt_extend
    if (body.shot_type !== undefined) options.shotType = body.shot_type
  }
  if (spec.family === 'vidu') options.viduAudio = body.audio === true
  if (spec.family === 'kling') {
    options.kelingMode = body.kelingMode
    if (body.sound !== undefined) options.klingSound = body.sound
    if (body.watermark !== undefined) options.watermark = body.watermark
  }
  if (spec.family === 'sora') { options.soraVersion = runtimeModel; options.soraHd = body.hd }
  return finish(runtimeModel, body, options)
}
