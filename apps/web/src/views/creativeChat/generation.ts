import { kmImageOptions } from '../image/kmImageOptions'
import { isGptImage26Model } from '@/views/image/gptImage26Options'
import type { ModelDisplayConfig } from '@/api/modelDisplayConfig'
import { buildCanvasAgentVideoRequest } from '@/views/canvas/agent/canvasAgentVideo'
import { buildKlingRequest, isKlingModel, klingDurations } from './kling'

export type MediaKind = 'image' | 'video'
export type GenerationStatus = 'queued' | 'running' | 'completed' | 'failed' | 'disconnected'
export interface ReferenceAsset {
  id: string
  kind: MediaKind
  url: string
  name: string
}
export interface GenerationSettings {
  ratio: string
  resolution: string
  duration: string
}
export interface GenerationUpdate {
  status?: GenerationStatus
  progress?: number
  outputs?: string[]
  coverUrl?: string
  error?: string
}
export const isEnabled = (value: unknown) => value === true || value === 1
export function safeMediaUrl(value: unknown): string {
  const candidate = typeof value === 'string' ? value.replace(/`/g, '').trim() : ''
  try {
    const url = new URL(candidate)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''
  } catch {
    return ''
  }
}

export function modelSettings(config?: ModelDisplayConfig) {
  const caps = config?.capabilities || {}
  const strings = (items: unknown) => (Array.isArray(items) ? [...new Set(items.map(String).filter(Boolean))] : [])
  const supported = (configured: unknown, allowed: string[]) => {
    const list = strings(configured)
    return list.length ? list.filter((value) => allowed.includes(value)) : allowed
  }
  return {
    ratios: isKlingModel(config)
      ? supported(caps.ratios, ['16:9', '9:16', '1:1'])
      : caps.hideRatio
        ? []
        : strings(caps.ratios),
    resolutions: isKlingModel(config)
      ? supported(caps.resolutions, ['720p', '1080p'])
      : config?.scene === 'image' && caps.hideSize
        ? []
        : strings(config?.scene === 'image' ? caps.sizes : caps.resolutions),
    durations:
      config?.scene === 'video'
        ? isKlingModel(config)
          ? supported(caps.durations, klingDurations(config))
          : strings(caps.durations)
        : [],
  }
}

export function buildCreativeRequest(
  config: ModelDisplayConfig,
  prompt: string,
  refs: ReferenceAsset[],
  settings: GenerationSettings,
) {
  if (!isEnabled(config.enabled) || !isEnabled(config.visible)) throw new Error('该模型当前不可用，请重新选择')
  if (!prompt.trim() || prompt.length > (isGptImage26Model(config.model) ? 32000 : 16000)) throw new Error(isGptImage26Model(config.model) ? '请填写创作描述，最多 32,000 个字符' : '请填写创作描述，最多 8000 字')
  if (refs.some((ref) => !safeMediaUrl(ref.url))) throw new Error('参考素材尚未上传完成或地址不可用')
  const images = refs.filter((ref) => ref.kind === 'image').map((ref) => ref.url)
  const videos = refs.filter((ref) => ref.kind === 'video').map((ref) => ref.url)
  const options = modelSettings(config)
  for (const [value, allowed, label] of [
    [settings.ratio, options.ratios, '比例'],
    [settings.resolution, options.resolutions, '分辨率'],
    [settings.duration, options.durations, '时长'],
  ] as const) {
    if (value && allowed.length && !allowed.includes(value)) throw new Error(`当前模型不支持所选${label}，请重新选择`)
  }
  if (config.scene === 'video') {
    if (isKlingModel(config)) return buildKlingRequest(config, prompt, images, videos, settings)
    try {
      const request = buildCanvasAgentVideoRequest({
        config,
        model: config.model,
        prompt,
        imageRefs: images,
        videoRefs: videos,
        nodeData: {
          videoGenInfo: {
            ...(settings.ratio ? { aspect: settings.ratio } : {}),
            ...(settings.resolution ? (isGptImage26Model(config.model) ? { size: settings.resolution } : { resolution: settings.resolution }) : {}),
            ...(settings.duration ? { seconds: Number(settings.duration) } : {}),
          },
        },
      })
      return { url: '/queue/addLumaVideoQueue', data: request.body }
    } catch (error) {
      const message = error instanceof Error ? error.message : '无法使用该视频模型'
      throw new Error(
        message
          .replaceAll('由画布助手', '在对话中')
          .replaceAll('画布助手', '对话创作')
          .replaceAll('视频节点面板', '视频工作台')
          .replaceAll('节点设置', '生成参数'),
      )
    }
  }
  if (videos.length) throw new Error('图片模型不能接收视频素材，请移除视频或切换到视频创作')
  const mj = ['midjourney', 'mj', 'niji'].includes(config.model)
  const max = mj ? 7 : Math.max(0, Number(config.capabilities?.maxRefImages || 0))
  if (images.length > max)
    throw new Error(max ? `该模型最多支持 ${max} 张参考图，请减少素材` : '该模型不支持参考图，请更换模型或移除素材')
  const data: Record<string, unknown> = {
    catalogModel: config.model,
    mode: config.model,
    version: config.model,
    model: config.model,
    prompt,
    chinese_prompt: prompt,
    image: images,
    type: 'fast',
    ...(config.capabilities?.channel === 'km'
      ? kmImageOptions(config.capabilities)
      : { outputFormat: 'png' }),
    ...(!isGptImage26Model(config.model) && settings.ratio ? { aspectRatio: settings.ratio } : {}),
    ...(settings.resolution ? (isGptImage26Model(config.model) ? { size: settings.resolution } : { resolution: settings.resolution }) : {}),
  }
  if (mj) {
    const niji = config.model === 'niji'
    data.mode = niji ? 'niji' : 'v'
    data.model = niji ? 'NIJI' : 'MJ'
    data.prompt = [
      images.join(' '),
      prompt,
      niji ? '--niji 7' : '--v 7',
      settings.ratio ? `--ar ${settings.ratio}` : '',
    ]
      .filter(Boolean)
      .join(' ')
  }
  return { url: '/queue/addMjDrawQueue', data }
}

/** Handle both raw Nest SSE data and the envelope used by older installations. */
export function parseGenerationEvent(kind: MediaKind, event: Record<string, any>): GenerationUpdate | null {
  const data = event.data && typeof event.data === 'object' ? { ...event, ...event.data } : event
  const state = data.state ?? data.status
  if (data.type === 'heartbeat' || data.type === 'done') return null
  if (['failed', 'FAILURE', 'EXCEPTION', 'TIMEOUT', 4, 5].includes(state)) {
    return {
      status: 'failed',
      error: String(data.message || data.fail_reason || data.failReason || '生成未完成，请修改描述后重试'),
    }
  }
  if (data.type === 'error') {
    // A polling/network error does not establish failure of the paid generation job.
    return { status: 'disconnected', error: String(data.message || '暂时无法获取进度，可以重新连接') }
  }
  const urls =
    kind === 'video'
      ? [data.videoUrl]
      : [
          ...(Array.isArray(data.imageUrls) ? data.imageUrls : []),
          ...(Array.isArray(data.imgUrls) ? data.imgUrls : []),
          data.imageUrl,
        ]
  const outputs = [
    ...new Set(urls.map((item) => safeMediaUrl(typeof item === 'object' ? item?.url : item)).filter(Boolean)),
  ]
  if (outputs.length && (kind === 'image' ? data.type === 'result' : state === 'completed')) {
    return { status: 'completed', progress: 100, outputs, coverUrl: safeMediaUrl(data.coverUrl), error: '' }
  }
  if (state === 'completed' || data.type === 'result')
    return { status: 'disconnected', error: '任务尚未返回可用文件，请重新连接查询结果' }
  const progress = Number(String(data.progress ?? '').replace('%', ''))
  return {
    status: state === 1 || state === 'queued' ? 'queued' : 'running',
    ...(Number.isFinite(progress) && progress > 0 ? { progress: Math.min(99, progress) } : {}),
    error: '',
  }
}
