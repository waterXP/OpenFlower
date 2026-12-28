import type { ModelDisplayConfig } from '@/api/modelDisplayConfig'
import type { CreationModelOption } from '@/components/creation/CreationModelSelect.vue'

export interface VideoModelSubmission {
  mode: lumaVideo.lumaPlatform
  model: string
}

export interface VideoRuntimeCapabilities {
  runtimeMode?: lumaVideo.lumaPlatform
  runtimeModel?: string
}

const KLING_MODELS: Record<string, string> = {
  'kling-video-v2-6': 'kling-v2-6',
  'kling-2.5': 'kling-v2-5-turbo',
  'kling-2.1': 'kling-v2-1-master',
  'kling-v1-6': 'kling-v1-6',
}

export function resolveVideoModelOptions(configs: ModelDisplayConfig[]): CreationModelOption[] {
  return configs.map(config => ({
    label: config.displayName,
    value: config.model,
    description: config.description,
    icon: config.icon,
    provider: '视频生成模型',
  }))
}

export function resolveVideoModelSubmission(modelId: string, hasImage = false, capabilities?: VideoRuntimeCapabilities): VideoModelSubmission {
  // Older canvas nodes can have only the catalog alias, without runtime capabilities.
  const variant = modelId === 'seedance-2.0-mini' ? 'doubao-seedance-2-0-mini-260615'
    : modelId === 'seedance-2.5-flash' ? 'doubao-seedance-2-5-flash-261115' : undefined
  if (capabilities?.runtimeMode) {
    return {
      mode: capabilities.runtimeMode,
      model: String(capabilities.runtimeModel || variant || modelId),
    }
  }
  if (variant || modelId === 'doubao-seedance-2-0-mini-260615')
    return { mode: 'seedanceModel', model: variant || modelId }
  const normalizedModelId = modelId.toLowerCase().replace(/[ _-]+/g, '')
  if (/^(?:doubao)?seedance2[. ]?5/.test(normalizedModelId)) {
    return { mode: 'seedanceModel' as lumaVideo.lumaPlatform, model: modelId }
  }
  if (normalizedModelId.startsWith('seedance2.0')) {
    return {
      mode: 'seedanceModel' as lumaVideo.lumaPlatform,
      model: normalizedModelId.includes('fast') ? 'starvideo2.0-fast' : 'starvideo2.0',
    }
  }
  if (modelId === 'seedance-lite') {
    return {
      mode: 'seedanceModel' as lumaVideo.lumaPlatform,
      model: hasImage ? 'doubao-seedance-1-0-lite-i2v-250428' : 'doubao-seedance-1-0-lite-t2v-250428',
    }
  }
  if (modelId === 'seedance-pro')
    return { mode: 'seedanceModel' as lumaVideo.lumaPlatform, model: 'doubao-seedance-1-0-pro-250528' }
  if (modelId.startsWith('veo3.1'))
    return { mode: 'veoModel' as lumaVideo.lumaPlatform, model: modelId }
  if (modelId.startsWith('grok-imagine-video'))
    return { mode: 'grokModel' as lumaVideo.lumaPlatform, model: modelId }
  if (modelId.startsWith('wan') || modelId === 'happyhorse')
    return { mode: 'wanModel' as lumaVideo.lumaPlatform, model: modelId }
  if (modelId.startsWith('vidu'))
    return { mode: 'viduModule' as lumaVideo.lumaPlatform, model: modelId }
  if (modelId.startsWith('minimax-'))
    return { mode: 'minimaxModel' as lumaVideo.lumaPlatform, model: modelId }
  if (modelId.startsWith('kling-'))
    return { mode: 'keling', model: KLING_MODELS[modelId] || modelId }
  if (modelId === 'sora2')
    return { mode: 'sora2Model', model: 'sora-2' }
  if (modelId === 'pika-2.0')
    return { mode: 'lumaPikaModel', model: '1.5' }
  if (modelId === 'gen3a_turbo')
    return { mode: 'lumaRunwayModel', model: 'gen3' }
  return { mode: 'lumaOther', model: modelId }
}
