import { expect, it } from 'vitest'
import { kmImageOptions } from '../src/views/image/kmImageOptions'
import { createImageGenerationForm } from '../src/views/image/imageModelCatalog'

it('only submits options in the current model profile', () => {
  const state = { quality: 'high', outputFormat: 'webp', watermark: true, negativePrompt: 'no text', promptExpansion: false }
  expect(kmImageOptions({ qualities: ['medium', 'high'], outputFormats: [] }, state)).toEqual({ quality: 'high' })
  expect(kmImageOptions({ supportsWatermark: true, outputFormats: ['jpeg', 'png'] }, state))
    .toEqual({ outputFormat: 'jpeg', watermark: true })
  expect(kmImageOptions({ supportsNegativePrompt: true, supportsPromptExpansion: true }, state))
    .toEqual({ negativePrompt: 'no text', promptExpansion: false })
  expect(kmImageOptions({ supportsTransparentBackground: true, outputFormats: ['jpeg', 'png'] }, { background: 'transparent' }))
    .toEqual({ background: 'transparent', outputFormat: 'png' })
})

it('keeps three ordered references when switching to Qwen and respects disabled uploads', () => {
  const old = createImageGenerationForm('dola-seedream-5-0-pro-260628', { maxRefImages: 10 }, { referenceImages: ['a', 'b', 'c', 'd'] })
  const next = createImageGenerationForm('qwen-image-2.0', { sizes: ['2K', '1K'], maxRefImages: 3 }, old)
  expect(next.referenceImages).toEqual(['a', 'b', 'c'])
  expect(next.resolution).toBe('2K')
  expect(createImageGenerationForm('qwen-image-2.0', { maxRefImages: 0 }, next).referenceImages).toEqual([])
})
