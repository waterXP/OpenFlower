import { isGptImage26Model } from './gptImage26Options'

// KM maps the upstream doubao model to this local ID.
export const SEEDREAM_50_PRO_MODEL = 'dola-seedream-5-0-pro-260628'
export const DEFAULT_IMAGE_MODEL = SEEDREAM_50_PRO_MODEL

export function defaultImageModel(available: string[], km = false): string {
  if (km) return available[0] || ''
  return available.includes(DEFAULT_IMAGE_MODEL)
    ? DEFAULT_IMAGE_MODEL
    : available.find(isSeedreamImageModel) || available[0] || ''
}

export interface ImageModelCapabilities {
  channel?: string
  ratios?: string[]
  sizes?: string[]
  maxRefImages?: number
  hideRatio?: boolean
  hideSize?: boolean
}

export interface ImageModelDisplayConfig {
  model: string
  displayName: string
  icon?: string
  description?: string
  capabilities?: ImageModelCapabilities
}

export interface ImageModelOption {
  label: string
  value: string
  description: string
  icon: string
  provider: string
}

export interface ImageGenerationForm {
  modelId: string
  prompt: string
  referenceImages: string[]
  aspectRatio: string
  resolution: string
  outputFormat: string
  background: string
}

export interface SeedreamImageOptions {
  layerDecomposition: boolean
  background: 'opaque' | 'transparent'
  optimizePromptMode: 'standard' | 'fast'
  watermark: boolean
}

export type SeedreamImageOptionInput = Partial<Omit<SeedreamImageOptions, 'background'>> & { background?: string }

export function createSeedreamImageOptions(modelId: string, previous?: SeedreamImageOptionInput): SeedreamImageOptions {
  return {
    layerDecomposition: previous?.layerDecomposition === true,
    background: previous?.background === 'transparent' ? 'transparent' : 'opaque',
    optimizePromptMode: modelId === DEFAULT_IMAGE_MODEL && previous?.optimizePromptMode === 'fast' ? 'fast' : 'standard',
    watermark: previous?.watermark !== false,
  }
}

export function getLatestImageReferenceLimit(modelId: string): number | undefined {
  if (isGptImage26Model(modelId)) return 16
  if (modelId === 'gemini-nano-banana-2.1') return 14
  if (isDolaSeedreamModel(modelId) || isSeedream55(modelId)) return 10
}

export function validateLatestImageReferences(modelId: string, references: string[], options?: Partial<SeedreamImageOptions>): string | undefined {
  const max = getLatestImageReferenceLimit(modelId)
  if (max !== undefined && references.length > max) return `当前模型最多支持 ${max} 张参考图，请移除多余素材后再生成`
  if (!isDolaSeedreamModel(modelId)) return
  if (options?.layerDecomposition && !references.length) return '图层拆分需要至少一张参考图'
  if (options?.background === 'transparent' && references.length !== 1) return '透明背景需要且只能使用一张含透明通道的参考图'
}

export function isDolaSeedreamModel(modelId: string): boolean {
  return modelId === 'dola-seedream-5-0-flash-260915' || modelId === DEFAULT_IMAGE_MODEL
}

export function isSeedreamImageModel(modelId: string): boolean {
  return modelId === 'seedream' || modelId.startsWith('doubao-seedream') || isDolaSeedreamModel(modelId) || isSeedream55(modelId)
}

export function isNanoBananaImageModel(modelId: string): boolean {
  return modelId === 'nano-banana' || modelId === 'nano-banana-pro' || modelId === 'gemini-nano-banana-2.1'
}

export function isLatestImageModel(modelId: string): boolean {
  return modelId === 'gemini-nano-banana-2.1' || isDolaSeedreamModel(modelId) || isSeedream55(modelId)
}

export const SEEDREAM_55_MODEL = 'dola-seedream-5-5-261028'
export const isSeedream55 = (model: string) => model === SEEDREAM_55_MODEL
export function getSeedream55Background(value: unknown): 'auto' | 'opaque' | 'transparent' {
  return value === 'opaque' || value === 'transparent' ? value : 'auto'
}

export function resolveImageModelOptions(configs: ImageModelDisplayConfig[]): ImageModelOption[] {
  return configs.map(config => ({
    label: config.displayName,
    value: config.model,
    description: config.description || '',
    icon: String(config.icon || '').trim(),
    provider: config.capabilities?.channel === 'km' ? '图片生成模型' : config.model,
  }))
}

export function createImageGenerationForm(
  modelId: string,
  capabilities: ImageModelCapabilities = {},
  previous?: Partial<ImageGenerationForm>,
): ImageGenerationForm {
  const ratios = Array.isArray(capabilities.ratios) ? capabilities.ratios : []
  const sizes = Array.isArray(capabilities.sizes) ? capabilities.sizes : []
  const maxReferenceImages = Math.max(0, Number(capabilities.maxRefImages || 0))

  return {
    modelId,
    prompt: previous?.prompt || '',
    referenceImages: (previous?.referenceImages || []).slice(0, maxReferenceImages),
    aspectRatio: ratios[0] || '',
    resolution: sizes[0] || '',
    outputFormat: isSeedream55(modelId) && !['png', 'jpeg'].includes(previous?.outputFormat || '')
      ? 'png' : (previous?.outputFormat || 'png'),
    background: 'auto',
  }
}
