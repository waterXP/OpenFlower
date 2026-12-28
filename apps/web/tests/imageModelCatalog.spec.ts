import { describe, expect, it } from 'vitest'
import {
  createImageGenerationForm,
  defaultImageModel,
  resolveImageModelOptions,
} from '../src/views/image/imageModelCatalog'

describe('backend-driven image model catalog', () => {
  it('uses the API order for KM and preserves the original local preference', () => {
    const available = ['gpt-image-2', 'dola-seedream-5-0-flash-260915']
    expect(defaultImageModel(available, true)).toBe(available[0])
    expect(defaultImageModel(available)).toBe(available[1])
    expect(defaultImageModel([], true)).toBe('')
  })

  it('uses backend capabilities for defaults and reference limits', () => {
    const form = createImageGenerationForm('gemini-3.1-flash-image-preview', {
      ratios: ['16:9', '1:1'], sizes: ['2K', '4K'], maxRefImages: 2,
    }, {
      prompt: 'product photo', referenceImages: ['1', '2', '3'], outputFormat: 'jpeg',
    })
    expect(form.prompt).toBe('product photo')
    expect(form.referenceImages).toEqual(['1', '2'])
    expect(form.modelId).toBe('gemini-3.1-flash-image-preview')
    expect(form.aspectRatio).toBe('16:9')
    expect(form.resolution).toBe('2K')
    expect(form.outputFormat).toBe('jpeg')
  })

  it('keeps the dated model ID in the value only for KM image selections', () => {
    const model = 'dola-seedream-5-0-pro-260628'
    const [option] = resolveImageModelOptions([{ model, displayName: 'Seedream 5.0 Pro', capabilities: { channel: 'km' } }])
    expect(option).toMatchObject({ label: 'Seedream 5.0 Pro', value: model })
    expect(option.provider).not.toContain('260628')
  })

  it('shows every backend row without matching a local model catalog', () => {
    const options = resolveImageModelOptions([
      {
        model: 'gemini-3.1-flash-image-preview',
        displayName: '后台名称',
        description: '后台维护的模型说明',
        icon: 'https://assets.example.com/nano-banana-2.png',
      },
      {
        model: 'custom-image-model-not-known-locally',
        displayName: 'Seedream 后台名称',
        description: 'Seedream 后台说明',
        icon: 'https://assets.example.com/seedream.png',
      },
    ])

    expect(options.map(option => option.value)).toEqual([
      'gemini-3.1-flash-image-preview',
      'custom-image-model-not-known-locally',
    ])
    expect(options[0]).toMatchObject({
      label: '后台名称',
      description: '后台维护的模型说明',
      icon: 'https://assets.example.com/nano-banana-2.png',
      provider: 'gemini-3.1-flash-image-preview',
    })
    expect(resolveImageModelOptions([])).toEqual([])
  })
})
