import { describe, expect, it } from 'vitest'
import { buildGenericVideoPayload, createGenericVideoForm, normalizeGenericVideoCapabilities, seedance25VideoCapabilities, validateGenericVideoForm } from '../src/views/video/genericVideoPanel'

describe('generic video panel', () => {
  it('normalizes backend-configured fields for reusable video panels', () => {
    expect(normalizeGenericVideoCapabilities({
      inputSchema: 'generic-video',
      ratios: ['16:9', '9:16'],
      durations: [4, 15],
      resolutions: ['480p', '1080p'],
      supportsRefImages: true,
      maxRefImages: 3,
      supportsRefVideo: true,
      maxRefVideos: 1,
      supportsAudio: true,
      maxRefAudios: 1,
      supportsGenerateAudio: true,
      supportsWatermark: true,
    })).toEqual(expect.objectContaining({
      inputSchema: 'generic-video',
      durations: [4, 15],
      maxRefImages: 3,
      supportsRefVideo: true,
      supportsAudio: true,
      supportsWatermark: true,
    }))
  })

  it('builds the Seedance generic-video fields from capability-driven form state', () => {
    const capabilities = normalizeGenericVideoCapabilities({
      inputSchema: 'generic-video',
      ratios: ['16:9'],
      durations: [5],
      resolutions: ['720p'],
      supportsRefImages: true,
      maxRefImages: 2,
      supportsRefVideo: true,
      maxRefVideos: 1,
      supportsAudio: true,
      maxRefAudios: 1,
      supportsGenerateAudio: true,
      supportsWatermark: true,
    })
    const form = createGenericVideoForm(capabilities)
    Object.assign(form, {
      referenceImages: ['image-1', 'image-2', 'image-3'],
      referenceVideoUrl: ' https://example.com/video.mp4 ',
      referenceAudioUrl: 'https://example.com/audio.mp3',
      generateAudio: true,
      watermark: false,
    })

    expect(buildGenericVideoPayload(capabilities, form)).toEqual({
      aspect_ratio: '16:9',
      ratio: '16:9',
      seconds: 5,
      resolution: '720p',
      images: ['image-1', 'image-2'],
      reference_video_urls: ['https://example.com/video.mp4'],
      audio_url: 'https://example.com/audio.mp3',
      generate_audio: true,
      watermark: false,
    })
  })
})


describe('Seedance 2.5 creation form', () => {
  const capabilities = normalizeGenericVideoCapabilities(seedance25VideoCapabilities)

  it('preserves multi-video and multi-audio references and requested output features', () => {
    const form = createGenericVideoForm(capabilities)
    Object.assign(form, {
      duration: 30, taskType: 'reference', outputFormat: 'mov', returnLastFrame: true, webSearch: true,
      referenceImages: Array.from({ length: 30 }, (_, i) => `https://example.com/image-${i}.png`),
      referenceVideoUrls: Array.from({ length: 10 }, (_, i) => `https://example.com/video-${i}.mp4`),
      referenceAudioUrls: Array.from({ length: 10 }, (_, i) => `https://example.com/audio-${i}.wav`),
    })
    expect(validateGenericVideoForm(capabilities, form, '')).toBe('')
    const payload = buildGenericVideoPayload(capabilities, form)
    expect(payload.images).toHaveLength(30)
    expect(payload.reference_video_urls).toHaveLength(10)
    expect(payload.reference_audio_urls).toHaveLength(10)
    expect(payload).toMatchObject({ seconds: 30, omni_reference_task_type: 'reference', output_format: 'mov', return_last_frame: true, tools: [{ type: 'web_search' }] })
  })

  it.each(['edit', 'extend'])('requires a source video for %s and follows its frame size', (taskType) => {
    const form = createGenericVideoForm(capabilities)
    Object.assign(form, { taskType, ratio: '16:9', duration: 20 })
    expect(validateGenericVideoForm(capabilities, form, '修改视频')).toContain('原视频')
    form.referenceVideoUrls = ['https://example.com/source.mov']
    expect(validateGenericVideoForm(capabilities, form, '')).toBe('')
    expect(buildGenericVideoPayload(capabilities, form)).toMatchObject({ aspect_ratio: 'adaptive', seconds: taskType === 'edit' ? -1 : 20 })
  })

  it('retains first/last frame roles without mixing hidden references or task types', () => {
    const form = createGenericVideoForm(capabilities)
    Object.assign(form, { inputType: 'head-tail', headImage: 'head.png', tailImage: 'tail.png', referenceImages: ['old.png'], referenceVideoUrls: ['old.mp4'] })
    const payload = buildGenericVideoPayload(capabilities, form)
    expect(payload).toMatchObject({ head_image: 'head.png', tail_image: 'tail.png', aspect_ratio: 'adaptive' })
    expect(payload.images).toBeUndefined()
    expect(payload.reference_video_urls).toBeUndefined()
    expect(payload.omni_reference_task_type).toBeUndefined()
    form.headImage = ''
    expect(validateGenericVideoForm(capabilities, form, '')).toContain('首帧')
  })

  it('rejects excess references and allows audio-only generation with no prompt', () => {
    const form = createGenericVideoForm(capabilities)
    form.referenceAudioUrls = ['audio.mp3']
    expect(validateGenericVideoForm(capabilities, form, '')).toBe('')
    form.referenceAudioUrls = Array.from({ length: 11 }, (_, i) => `audio-${i}.mp3`)
    expect(validateGenericVideoForm(capabilities, form, '')).toContain('最多 10')
    form.referenceAudioUrls = []
    form.referenceVideoUrls = Array.from({ length: 11 }, (_, i) => `video-${i}.mp4`)
    expect(validateGenericVideoForm(capabilities, form, '')).toContain('最多 10')
  })

  it('honors the automatic duration capability even if the duration list omits it', () => {
    expect(normalizeGenericVideoCapabilities({ durations: [5, 10], supportsAutomaticDuration: true }).durations).toEqual([5, 10, -1])
  })
})

it('keeps KM Seedance 2.5 frame ratios adaptive without enabling edit, extend or draft', () => {
  const caps = normalizeGenericVideoCapabilities({
    inputSchema: 'generic-video', runtimeModel: 'doubao-seedance-2-5-260628', taskTypes: [],
    supportsHeadImage: true, supportsRefVideo: true, maxRefVideos: 1, supportsDraft: false,
    ratios: ['adaptive', '16:9'], resolutions: ['720p', '1080p'], durations: [4, 5],
  })
  const form = createGenericVideoForm(caps)
  expect(form.inputType).toBe('reference')
  Object.assign(form, { inputType: 'head-tail', headImage: 'head.png', ratio: '16:9', draft: true })
  const body = buildGenericVideoPayload(caps, form)
  expect(body).toMatchObject({ ratio: 'adaptive', resolution: '720p', head_image: 'head.png' })
  expect(body).not.toHaveProperty('draft')
  expect(body).not.toHaveProperty('omni_reference_task_type')
})
