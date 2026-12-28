import { describe, expect, it } from 'vitest'
import type { ModelDisplayConfig } from '../src/api/modelDisplayConfig'
import { buildCanvasAgentVideoRequest } from '../src/views/canvas/agent/canvasAgentVideo'
import { seedance25VideoCapabilities } from '../src/views/video/genericVideoPanel'

const image = (id: number) => `https://assets.example.test/${id}.png`
const video = (id: number) => `https://assets.example.test/${id}.mp4`
const audio = (id: number) => `https://assets.example.test/${id}.mp3`
function config(model: string, capabilities: Record<string, any> = {}): ModelDisplayConfig {
  return { id: 1, scene: 'video', model, displayName: model, sort: 1, visible: 1, enabled: 1, capabilities }
}
function build(model: string, options: Record<string, any> = {}) {
  return buildCanvasAgentVideoRequest({ model, config: config(model), prompt: '让画面动起来', ...options })
}

describe('canvas agent video requests', () => {
  it.each([
    ['seedance-2.0-mini', 'doubao-seedance-2-0-mini-260615'],
    ['seedance-2.5-flash', 'doubao-seedance-2-5-flash-261115'],
  ])('keeps the selected %s gateway model and references in assistant requests', (model, runtimeModel) => {
    const capabilities = {
      channel: 'km', runtimeMode: 'seedanceModel', inputSchema: 'generic-video', runtimeModel,
      supportsRefImages: true, maxRefImages: 9, supportsRefVideo: true, maxRefVideos: 1,
      supportsAudio: true, maxRefAudios: 1, resolutions: ['720p'], durations: [4], taskTypes: [],
      supportsDraft: false, supportsAutomaticDuration: false, outputFormats: [],
    }
    const result = build(model, { config: config(model, capabilities), imageRefs: [image(1)], videoRefs: [video(1)], audioRefs: [audio(1)] })
    expect(result).toMatchObject({ mode: 'seedanceModel', catalogModel: model, body: {
      model: runtimeModel, seconds: 4, images: [image(1)], reference_video_urls: [video(1)], audio_url: audio(1),
    } })
    expect(result.body).not.toHaveProperty('draft')
  })

  it('reuses Seedance 2.5 generic edit semantics and preserves options, saved uploads and new references', () => {
    const result = build('seedance-2.5', {
      config: config('seedance-2.5', { ...seedance25VideoCapabilities, runtimeModel: 'doubao-seedance-2-5-260628' }),
      nodeData: { videoGenInfo: { aspect: '16:9', seconds: 12, resolution: '1080p', referenceImages: [image(1)], referenceVideos: [video(1)], seedanceOptions: { taskType: 'edit', outputFormat: 'mov', returnLastFrame: true, webSearch: true, watermark: false } } },
      imageRefs: [image(1), image(2)], audioRefs: [audio(1)],
    })
    expect(result).toMatchObject({ mode: 'seedanceModel', catalogModel: 'seedance-2.5', body: {
      model: 'doubao-seedance-2-5-260628', catalogModel: 'seedance-2.5', ratio: 'adaptive', seconds: -1, resolution: '1080p', images: [image(1), image(2)], reference_video_urls: [video(1)], reference_audio_urls: [audio(1)], omni_reference_task_type: 'edit', output_format: 'mov', return_last_frame: true, tools: [{ type: 'web_search' }],
    } })
  })

  it('keeps explicit Seedance head/tail roles and rejects media the selected mode would discard', () => {
    const nodeData = { videoGenInfo: { videoInputType: 'head-tail', headImage: image(2), tailImage: image(1), seconds: 8 } }
    const result = build('seedance-2.5', { nodeData, imageRefs: [image(1), image(2)] })
    expect(result.body).toMatchObject({ head_image: image(2), tail_image: image(1), ratio: 'adaptive', seconds: 8 })
    expect(result.body.images).toBeUndefined()
    expect(() => build('seedance-2.5', { nodeData, videoRefs: [video(1)] })).toThrow('首尾帧模式不能同时')
    expect(() => build('seedance-2.5', { nodeData, imageRefs: [image(3)] })).toThrow('最多使用 2 张图片')
  })

  it('validates generic reference counts and edit requirements before the shared builder can truncate them', () => {
    expect(() => build('seedance-2.5', { imageRefs: Array.from({ length: 31 }, (_, id) => image(id)) })).toThrow('参考图片最多支持 30')
    expect(() => build('seedance-2.5', { videoRefs: Array.from({ length: 11 }, (_, id) => video(id)) })).toThrow('参考视频最多支持 10')
    expect(() => build('seedance-2.5', { audioRefs: Array.from({ length: 11 }, (_, id) => audio(id)) })).toThrow('参考音频最多支持 10')
    expect(() => build('seedance-2.5', { nodeData: { videoGenInfo: { seedanceOptions: { taskType: 'extend' } } } })).toThrow('请添加需要编辑或延长的原视频')
  })

  it('builds generic Grok and Veo requests using their configured runtime and actual media limits', () => {
    const grokCaps = { inputSchema: 'generic-video', runtimeMode: 'grokModel', runtimeModel: 'grok-imagine-video', supportsRefImages: true, maxRefImages: 1, supportsRefVideo: true, maxRefVideos: 1, durations: [6, 10], resolutions: ['480p', '720p'], ratios: ['16:9', '9:16'] }
    const grok = build('grok-imagine-video', { config: config('grok-imagine-video', grokCaps), imageRefs: [image(1)], videoRefs: [video(1)], nodeData: { videoGenInfo: { seconds: 10, resolution: '720p', aspect: '9:16' } } })
    expect(grok.body).toMatchObject({ mode: 'grokModel', model: 'grok-imagine-video', images: [image(1)], reference_video_urls: [video(1)], seconds: 10, resolution: '720p', aspect_ratio: '9:16' })
    const veo = build('veo3.1', { config: config('veo3.1', { ...grokCaps, runtimeMode: 'veoModel', runtimeModel: 'veo3.1', maxRefImages: 5, durations: [8] }), imageRefs: [image(1), image(2)] })
    expect(veo.body).toMatchObject({ mode: 'veoModel', model: 'veo3.1', images: [image(1), image(2)], seconds: 8 })
    expect(() => build('grok-imagine-video', { config: config('grok-imagine-video', { ...grokCaps, maxRefImages: 10 }), imageRefs: [image(1), image(2)] })).toThrow('最多支持 1')
    expect(() => build('veo3.1', { config: config('veo3.1', { ...grokCaps, runtimeMode: 'veoModel', supportsAudio: true, maxRefAudios: 2 }), audioRefs: [audio(1)] })).toThrow('不支持参考音频')
  })

  it('does not route known legacy models through the administrative lumaOther default', () => {
    const seedance = build('seedance-2.0-fast', { config: config('seedance-2.0-fast', { runtimeMode: 'lumaOther' }), imageRefs: [image(1)] })
    expect(seedance).toMatchObject({ mode: 'seedanceModel', body: { model: 'starvideo2.0-fast', images: [image(1)] } })
    expect(build('seedance-lite', { imageRefs: [image(1)] }).body.model).toBe('doubao-seedance-1-0-lite-i2v-250428')
    expect(build('seedance-lite').body.model).toBe('doubao-seedance-1-0-lite-t2v-250428')
    expect(() => build('seedance-2.0-fast', { nodeData: { videoGenInfo: { resolution: '1080p' } } })).toThrow('暂不支持 1080p')
  })

  it('preserves Seedance advanced audio metadata and validates unknown durations', () => {
    const meta = { url: audio(1), duration: 6, size: 1000, mimeType: 'audio/mpeg' }
    const result = build('seedance-2.0', { imageRefs: [image(1)], nodeData: { videoGenInfo: { seedanceAdvancedEnabled: true, referenceAudioMetas: [meta], seedanceGenerateAudio: false } } })
    expect(result.body).toMatchObject({ seedance_advanced_enabled: true, reference_audio_urls: [audio(1)], reference_audio_metas: [meta], generate_audio: false })
    expect(() => build('seedance-2.0', { imageRefs: [image(1)], audioRefs: [audio(1)], nodeData: { videoGenInfo: { seedanceAdvancedEnabled: true } } })).toThrow('参考音频时长未知')
  })

  it('preserves Sora version, orientation, duration and HD settings', () => {
    expect(build('sora2', { imageRefs: [image(1)], nodeData: { videoGenInfo: { aspect: '9:16', seconds: 15, soraVersion: 'sora-2-pro', soraHd: true } } })).toMatchObject({ mode: 'sora2Model', body: { model: 'sora-2-pro', image_url: image(1), aspect_ratio: '9:16', seconds: 15, hd: true } })
    expect(() => build('sora2', { imageRefs: [image(1), image(2)] })).toThrow('最多支持 1')
  })

  it('selects Wan 2.7 text, frame, reference and edit protocols without losing inputs', () => {
    expect(build('wan2.7').body.model).toBe('wan2.7-t2v')
    expect(build('wan2.7', { imageRefs: [image(1)], videoRefs: [video(1)] }).body).toMatchObject({ model: 'wan2.7-r2v', images: [image(1)], reference_video_urls: [video(1)] })
    expect(build('wan2.7', { videoRefs: [video(1)] }).body.model).toBe('wan2.7-videoedit')
    expect(build('wan2.7', { nodeData: { videoGenInfo: { videoInputType: 'head-tail', headImage: image(1), tailImage: image(2), seconds: 12, resolution: '1080P' } } }).body).toMatchObject({ model: 'wan2.7-i2v', first_frame_url: image(1), last_frame_url: image(2), seconds: 12, resolution: '1080P' })
    expect(() => build('wan2.7', { imageRefs: [image(1)], audioRefs: [audio(1)] })).toThrow('暂不支持驱动音频')
    expect(() => build('wan2.7', { config: config('wan2.7', { runtimeModel: 'wan2.7-i2v' }), videoRefs: [video(1)] })).toThrow('接口与引用素材不匹配')
  })

  it('keeps Wan 2.6 voice and shot controls and rejects unsupported reference combinations', () => {
    expect(build('wan2.6', { imageRefs: [image(1)], audioRefs: [audio(1)], nodeData: { videoGenInfo: { promptExtend: true, shotType: 'multi' } } }).body).toMatchObject({ model: 'wan2.6-i2v', img_url: image(1), audio_url: audio(1), prompt_extend: true, shot_type: 'multi' })
    expect(build('wan2.6', { videoRefs: [video(1)] }).body).toMatchObject({ model: 'wan2.6-r2v', reference_video_urls: [video(1)] })
    expect(() => build('wan2.6', { imageRefs: [image(1)], videoRefs: [video(1)] })).toThrow('参考视频与图片不能混用')
    expect(() => build('wan2.5', { imageRefs: [image(1), image(2)] })).toThrow('最多使用 1 张图片')
    expect(build('happyhorse', { imageRefs: [image(1)] }).body).toMatchObject({ model: 'happyhorse-1.0-i2v', first_frame_url: image(1) })
  })

  it('builds Vidu image and Kling frame or multi-image requests', () => {
    expect(build('viduq3-pro', { imageRefs: [image(1), image(2)] })).toMatchObject({ mode: 'viduModule', body: { model: 'viduq3-pro', images: [image(1), image(2)], audio: true } })
    expect(() => build('viduq3-pro', { videoRefs: [video(1)], config: config('viduq3-pro', { supportsRefVideo: true, maxRefVideos: 1 }) })).toThrow('不支持参考视频')
    expect(build('kling-2.5', { imageRefs: [image(1), image(2)], nodeData: { videoGenInfo: { seconds: 5 } } })).toMatchObject({ mode: 'keling', body: { model: 'kling-v2-5-turbo', image_url: image(1), image_tail: image(2), kelingMode: 'pro' } })
    expect(build('kling-video-o1', { imageRefs: [image(1), image(2)] }).body).toMatchObject({ images: [image(1), image(2)], model: 'kling-video-o1' })
    expect(() => build('kling-2.5', { imageRefs: [image(1), image(2)], nodeData: { videoGenInfo: { seconds: 10 } } })).toThrow('尾帧生成仅支持 5 秒')
  })

  it('maps MiniMax and legacy Luma, Pika, Runway models explicitly', () => {
    expect(build('minimax-hailuo-2.3', { imageRefs: [image(1)], nodeData: { videoGenInfo: { seconds: 6, resolution: '768P' } } })).toMatchObject({ mode: 'minimaxModel', body: { model: 'MiniMax-Hailuo-2.3', image_url: image(1), resolution: '768P', seconds: 6 } })
    expect(build('minimax-s2v-01', { imageRefs: [image(1)] }).body.model).toBe('S2V-01')
    expect(build('ray-2')).toMatchObject({ mode: 'lumaOther', body: { model: 'ray-2' } })
    expect(build('pika-2.0')).toMatchObject({ mode: 'lumaPikaModel', body: { model: '1.5' } })
    expect(build('gen3a_turbo')).toMatchObject({ mode: 'lumaRunwayModel', body: { model: 'gen3' } })
    expect(() => build('ray-2', { imageRefs: [image(1), image(2)] })).toThrow('最多支持 1')
  })

  it('rejects unavailable, unknown and contradictory models instead of falling back to Luma', () => {
    expect(() => build('custom-model')).toThrow('当前模型暂不支持')
    expect(() => build('custom-model', { config: config('custom-model', { inputSchema: 'generic-video', runtimeMode: 'lumaOther' }) })).toThrow('当前模型暂不支持')
    expect(() => build('seedance-2.0', { config: config('seedance-2.0', { runtimeMode: 'veoModel' }) })).toThrow('配置不匹配')
    expect(() => build('veo3.1', { config: { ...config('veo3.1'), enabled: 0 } })).toThrow('当前视频模型不可用')
    expect(() => build('veo3.1', { config: config('different-model') })).toThrow('当前视频模型不可用')
  })

  it('does not mutate saved settings, URL arrays or custom node data', () => {
    const saved = Object.freeze({ seconds: 6, aspect: '16:9', referenceImages: Object.freeze([image(1)]) })
    const nodeData = Object.freeze({ videoGenInfo: saved, arbitrary: 'do-not-send' })
    const imageRefs = Object.freeze([image(1)])
    const result = build('grok-imagine-video', { nodeData, imageRefs })
    expect(result.body.arbitrary).toBeUndefined()
    expect(saved.referenceImages).toEqual([image(1)])
    expect(result.body.images).not.toBe(imageRefs)
  })

  it('resets inherited model parameters to catalog defaults while retaining references', () => {
    const videoGenInfo = Object.freeze({ mode: 'veo3.1', seconds: 15, aspect: '21:9', resolution: '4k',
      referenceImages: Object.freeze([image(1)]), referenceVideos: Object.freeze([video(1)]), videoInputType: 'reference',
      soraVersion: 'sora-2-pro', soraHd: true, kelingMode: 'pro', seedanceOptions: { taskType: 'edit', outputFormat: 'mov' }, promptExtend: true, watermark: true })
    const result = build('grok-imagine-video', { resetModelParameters: true, nodeData: { title: '保留节点标题', videoGenInfo },
      config: config('grok-imagine-video', { ratios: ['9:16', '16:9'], durations: [10, 6], resolutions: ['720p', '480p'] }), imageRefs: [image(1)] })
    expect(result.body).toMatchObject({ model: 'grok-imagine-video', aspect_ratio: '9:16', seconds: 10, resolution: '720p', images: [image(1)], reference_video_urls: [video(1)] })
    expect(result.nodeDataPatch).toEqual({ videoGenInfo: {
      mode: 'grok-imagine-video', prompt: '让画面动起来', aspect: '9:16', seconds: 10, resolution: '720p',
      videoInputType: 'reference', headImage: null, tailImage: null, referenceImages: [image(1)], referenceVideos: [video(1)], referenceAudioUrls: [], referenceAudioMetas: [],
    } })
    expect(videoGenInfo.seconds).toBe(15)
    expect(() => build('grok-imagine-video', { nodeData: { videoGenInfo } })).toThrow('时长 15')
  })

  it('uses valid protocol defaults for a new node with no catalog parameter arrays', () => {
    const inherited = { videoGenInfo: { mode: 'veo3.1', seconds: 15, aspect: '21:9', resolution: '4k' } }
    expect(build('grok-imagine-video', { nodeData: inherited, resetModelParameters: true }).nodeDataPatch.videoGenInfo)
      .toMatchObject({ mode: 'grok-imagine-video', seconds: 6, aspect: '16:9', resolution: '480p' })
    expect(build('veo3.1', { nodeData: inherited, resetModelParameters: true }).body.seconds).toBe(8)
    expect(build('sora2', { nodeData: { videoGenInfo: { ...inherited.videoGenInfo, soraVersion: 'sora-2-pro', soraHd: true } }, resetModelParameters: true }).nodeDataPatch.videoGenInfo)
      .toMatchObject({ mode: 'sora2', seconds: 10, soraVersion: 'sora-2', soraHd: false })
  })

  it('preserves frame roles on model change and chooses a duration that supports the saved tail', () => {
    const nodeData = { videoGenInfo: { seconds: 15, aspect: '21:9', resolution: '4k', videoInputType: 'head-tail', headImage: image(2), tailImage: image(1), kelingMode: 'std' } }
    const result = build('kling-2.5', { nodeData, resetModelParameters: true, config: config('kling-2.5', { durations: [10, 5], resolutions: ['720p'], ratios: ['16:9'] }), imageRefs: [image(1), image(2)] })
    expect(result.body).toMatchObject({ seconds: 5, image_url: image(2), image_tail: image(1), kelingMode: 'pro' })
    expect(result.nodeDataPatch.videoGenInfo).toMatchObject({ mode: 'kling-2.5', videoInputType: 'head-tail', seconds: 5, headImage: image(2), tailImage: image(1), referenceImages: [], kelingMode: 'pro' })
    expect(() => build('grok-imagine-video', { nodeData, resetModelParameters: true })).toThrow('不支持首帧输入')
    expect(() => build('kling-2.5', { nodeData, resetModelParameters: true, imageRefs: [image(3)] })).toThrow('最多使用 2 张图片')
  })

  it('resets Seedance-specific options to the target catalog and retains audio metadata', () => {
    const meta = { url: audio(1), duration: 6, size: 1000, mimeType: 'audio/mpeg' }
    const result = build('seedance-2.5', { resetModelParameters: true,
      config: config('seedance-2.5', { ...seedance25VideoCapabilities, taskTypes: ['reference', 'auto'], outputFormats: ['mov', 'mp4'] }),
      nodeData: { videoGenInfo: { seconds: 15, aspect: '1:1', resolution: '1080p', videoInputType: 'reference', referenceVideos: [video(1)], referenceAudioMetas: [meta], seedanceGenerateAudio: false, seedanceOptions: { taskType: 'edit', outputFormat: 'mp4', webSearch: true, watermark: true, returnLastFrame: true } } } })
    expect(result.body).toMatchObject({ ratio: 'adaptive', seconds: -1, resolution: '720p', omni_reference_task_type: 'reference', output_format: 'mov', generate_audio: true, reference_video_urls: [video(1)], reference_audio_urls: [audio(1)], reference_audio_metas: [meta] })
    expect(result.body.tools).toBeUndefined()
    expect(result.nodeDataPatch.videoGenInfo).toMatchObject({ mode: 'seedance-2.5', seconds: -1, aspect: 'adaptive', referenceAudioMetas: [meta], seedanceGenerateAudio: true, seedanceOptions: { taskType: 'reference', outputFormat: 'mov', webSearch: false, watermark: false, returnLastFrame: false } })
  })

  it('persists the final payload parameters so subsequent submissions match', () => {
    const result = build('seedance-2.5', { nodeData: { videoGenInfo: { seconds: 12, aspect: '16:9', resolution: '1080p', seedanceOptions: { taskType: 'edit', outputFormat: 'mov', webSearch: true } } }, videoRefs: [video(1)], imageRefs: [image(1)] })
    expect(result.nodeDataPatch.videoGenInfo).toMatchObject({ mode: 'seedance-2.5', seconds: -1, aspect: 'adaptive', resolution: '1080p', referenceVideos: [video(1)], referenceImages: [image(1)], seedanceOptions: { taskType: 'edit', outputFormat: 'mov', webSearch: true } })
    const repeated = build('seedance-2.5', { nodeData: result.nodeDataPatch })
    expect(repeated.body).toEqual(result.body)
    const wan = build('wan2.6', { imageRefs: [image(1)], audioRefs: [audio(1)], nodeData: { videoGenInfo: { seconds: 5, resolution: '720p', shotType: 'multi', promptExtend: true } } })
    expect(wan.nodeDataPatch.videoGenInfo).toMatchObject({ mode: 'wan2.6', resolution: '720P', shotType: 'multi', promptExtend: true, audioUrl: audio(1) })
    expect(build('wan2.6', { nodeData: wan.nodeDataPatch }).body).toEqual(wan.body)
  })

  it('selects compatible defaults and still rejects illegal saved same-model parameters', () => {
    expect(build('minimax-hailuo-2.3', { resetModelParameters: true, config: config('minimax-hailuo-2.3', { durations: [10, 6], resolutions: ['1080P'] }) }).body).toMatchObject({ seconds: 6, resolution: '1080P' })
    expect(build('seedance-2.0-fast', { resetModelParameters: true, config: config('seedance-2.0-fast', { resolutions: ['1080p', '720p'] }) }).body.resolution).toBe('720p')
    expect(() => build('grok-imagine-video', { config: config('grok-imagine-video', { durations: [6, 10] }), nodeData: { videoGenInfo: { mode: 'grok-imagine-video', seconds: 15 } } })).toThrow('时长 15')
    expect(() => build('grok-imagine-video', { resetModelParameters: true, config: config('grok-imagine-video', { durations: [15] }) })).toThrow('没有可用的时长默认值')
  })
})

it('uses unconnected @ media, maps tokens to final indices, and refuses unsupported inputs', () => {
  const mentioned = [
    { token: '@视频1', type: 'video', content: video(1) },
    { token: '@图片2', type: 'image', content: image(2) },
    { token: '@音频1', type: 'music', content: audio(1) },
  ]
  const result = build('seedance-2.5', { mentioned, prompt: '让@图片2 跟着@音频1 模仿@视频1', nodeData: { videoGenInfo: { referenceImages: [image(1)] } } })
  expect(result.body).toMatchObject({ images: [image(1), image(2)], reference_video_urls: [video(1)], reference_audio_urls: [audio(1)], user_prompt: '让@Image2 跟着@Audio1 模仿@Video1' })
  expect(() => build('veo3.1', { mentioned })).toThrow('参考音频')
})
