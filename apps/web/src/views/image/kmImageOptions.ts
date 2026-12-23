export interface KmImageOptions {
  outputFormat?: string
  quality?: string
  negativePrompt?: string
  promptExpansion?: boolean
  watermark?: boolean
  background?: 'opaque' | 'transparent'
}

// Whitelist only the options advertised by this channel, including after a
// model switch or when opening a canvas saved before capability files existed.
export function kmImageOptions(caps: Record<string, any>, saved: KmImageOptions = {}): KmImageOptions {
  const result: KmImageOptions = {}
  if (caps.qualities?.length)
    result.quality = caps.qualities.includes(saved.quality) ? saved.quality : caps.qualities[0]
  if (caps.outputFormats?.length)
    result.outputFormat = caps.outputFormats.includes(saved.outputFormat) ? saved.outputFormat : caps.outputFormats[0]
  if (caps.supportsWatermark) result.watermark = saved.watermark === true
  if (caps.supportsNegativePrompt) result.negativePrompt = saved.negativePrompt || ''
  if (caps.supportsPromptExpansion) result.promptExpansion = saved.promptExpansion !== false
  if (caps.supportsTransparentBackground) {
    result.background = saved.background === 'transparent' && caps.outputFormats?.includes('png') ? 'transparent' : 'opaque'
    if (result.background === 'transparent') result.outputFormat = 'png'
  }
  return result
}
