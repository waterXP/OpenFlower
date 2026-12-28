import { describe, expect, it } from 'vitest'
import { resolveVideoModelOptions, resolveVideoModelSubmission } from '../src/views/video/videoModelCatalog'

describe('video model catalog', () => {
  it('uses backend display fields without local presentation fallbacks', () => {
    expect(resolveVideoModelOptions([{
      id: 1,
      scene: 'video',
      model: 'wan2.7',
      displayName: '后台名称',
      icon: 'https://example.com/wan.svg',
      description: '后台说明',
      sort: 1,
      visible: 1,
      enabled: 1,
    }])).toEqual([{
      label: '后台名称',
      value: 'wan2.7',
      icon: 'https://example.com/wan.svg',
      description: '后台说明',
      provider: '视频生成模型',
    }])
  })

  it.each([
    ['seedance-2.5', false, 'seedanceModel', 'seedance-2.5'],
    ['doubao-seedance-2-5-260628', false, 'seedanceModel', 'doubao-seedance-2-5-260628'],
    ['seedance-2.0', false, 'seedanceModel', 'starvideo2.0'],
    ['seedance-2.0-mini', true, 'seedanceModel', 'doubao-seedance-2-0-mini-260615'],
    ['doubao-seedance-2-0-mini-260615', true, 'seedanceModel', 'doubao-seedance-2-0-mini-260615'],
    ['seedance-2.5-flash', true, 'seedanceModel', 'doubao-seedance-2-5-flash-261115'],
    ['seedance2.0', false, 'seedanceModel', 'starvideo2.0'],
    ['seedance2.0 pro', false, 'seedanceModel', 'starvideo2.0'],
    ['veo3.1-pro', false, 'veoModel', 'veo3.1-pro'],
    ['wan2.7', false, 'wanModel', 'wan2.7'],
    ['viduq3-pro', false, 'viduModule', 'viduq3-pro'],
    ['minimax-hailuo-2.3', false, 'minimaxModel', 'minimax-hailuo-2.3'],
    ['kling-video-v2-6', false, 'keling', 'kling-v2-6'],
    ['sora2', false, 'sora2Model', 'sora-2'],
  ])('maps %s to its supported submission provider', (modelId, hasImage, mode, model) => {
    expect(resolveVideoModelSubmission(modelId, hasImage)).toEqual({ mode, model })
  })

  it('uses admin-configured runtime routing without inferring model prefixes', () => {
    expect(resolveVideoModelSubmission('dreamina-seedance-2-0-fast-ep', false, {
      runtimeMode: 'seedanceModel',
      runtimeModel: 'dreamina-seedance-2-0-fast-ep',
    })).toEqual({ mode: 'seedanceModel', model: 'dreamina-seedance-2-0-fast-ep' })
    expect(resolveVideoModelSubmission('custom-video-model', false, {
      runtimeMode: 'seedanceModel',
      runtimeModel: 'upstream-model-id',
    })).toEqual({ mode: 'seedanceModel', model: 'upstream-model-id' })
  })
})
