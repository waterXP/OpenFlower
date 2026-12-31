import { afterEach, expect, it, vi } from 'vitest'
vi.mock('@/utils/request', () => ({ post: vi.fn() }))
import { narrationParts, planVoiceOver, prepareVoiceSample, shouldPlanVoiceOver } from '@/views/creativeChat/agent/voiceOver'
import { speechRequest, spokenImageRoles } from '@/views/creativeChat/agent/speechVideo'
import { prepareTool } from '@/views/creativeChat/agent/tools'
import { buildAgentContext } from '@/views/creativeChat/agent/protocol'
import { prepareTranscriptionAudio } from '@/views/creativeChat/agent/assetReferences'
import type { AgentAsset, AgentModel, AgentCall, AgentRun, AgentSession } from '@/views/creativeChat/agent/types'

const video = (model = 'seedance-2.5', seconds = 30): AgentModel => {
  const capabilities = {
    runtimeMode: 'seedanceModel', inputSchema: 'generic-video', supportsAudio: true, maxRefAudios: 1,
    supportsGenerateAudio: true, supportsRefImages: true, maxRefImages: 9, supportsAudioOnly: false,
    ratios: ['16:9'], resolutions: ['720p'], durations: Array.from({ length: seconds - 3 }, (_, i) => i + 4),
  }
  return {
    key: 'create_video:' + model, tool: 'create_video', name: model, model, capabilities,
    config: { id: 1, model, displayName: model, enabled: 1, visible: 1, sort: 1, scene: 'video', capabilities },
  }
}
const call: AgentCall = {
  tool: 'create_video', id: 'v', model: 'seedance-2.5', title: '口播', prompt: '按原声口播',
  parameters: { ratio: '16:9' }, assetIds: ['image', 'voice'], inputSteps: [],
}
const image: AgentAsset = { kind: 'image', id: 'image', name: '讲者', url: 'https://example.com/image.png' }
const voice: AgentAsset = { kind: 'audio', id: 'voice', name: '1.mp3', audioDuration: 8.2, dataUrl: 'data:audio/mpeg;base64,SUQz' }
afterEach(() => vi.unstubAllGlobals())

it('passes original audio and image through Seedance, with a duration that covers the recording', () => {
  const prepared = prepareTool(call, video(), [image, voice])
  expect(prepared.body).toMatchObject({ seconds: 9, ratio: '16:9', generate_audio: true, images: [image.url] })
  expect(prepared.body?.reference_audio_urls || [prepared.body?.audio_url]).toEqual([voice.dataUrl])
  expect(prepared.body?.reference_audio_metas[0].duration).toBe(8.2)
  const context = buildAgentContext({ runs: [] } as unknown as AgentSession, { steps: [], references: [voice] } as unknown as AgentRun, [video()], [voice])
  expect(context).not.toContain('SUQz')
  expect(JSON.parse(context).assets[0].audioDuration).toBe(8.2)
  expect(JSON.parse(context).catalog[0].capabilities).toMatchObject({ supportsAudio: true, maxAudioSeconds: 30 })
})

it('stops unsupported models and too-long clips before generating instead of dropping or truncating the reference', () => {
  const long = { ...voice, audioDuration: 90.6 }
  expect(() => prepareTool(call, video(), [image, long])).toThrow(/90.6.*30.*分段/)
  expect(() => prepareTool({ ...call, parameters: { duration: 91 } }, video(), [image, long])).toThrow(/90.6.*30.*分段/)
  expect(() => prepareTool(call, video('seedance-2.0', 15), [image, long])).toThrow(/15 秒/)
  expect(() => prepareTool(call, video('kling-2.5'), [image, voice])).toThrow(/不支持.*参考音频/)
  expect(() => prepareTool(call, video(), [image, { ...voice, audioDuration: undefined }])).toThrow(/时长/)
  expect(() => prepareTool({ ...call, parameters: { duration: 5 } }, video(), [image, voice])).toThrow(/短于/)
})

it('converts a copy of a local MP3 into 24 kHz mono WAV only for Muse', async () => {
  class Decoder {
    async decodeAudioData() {
      return { duration: 0.1, sampleRate: 24000, length: 2400, numberOfChannels: 2, getChannelData: () => new Float32Array(2400) }
    }
  }
  vi.stubGlobal('OfflineAudioContext', Decoder)
  const signal = new AbortController().signal
  const caps = { convertToMonoWav: true, maxDuration: 480, maxUploadMB: 24 }
  const copy = await prepareTranscriptionAudio(voice, caps, signal, 'token')
  expect(copy.dataUrl).toMatch(/^data:audio\/wav;base64,UklG/)
  expect(voice.dataUrl).toBe('data:audio/mpeg;base64,SUQz')
  expect(await prepareTranscriptionAudio(voice, {}, signal, 'token')).toBe(voice)
})

it('maps mentions to the attached asset IDs and recognizes speaker and audio instructions', () => {
  const references = [image, voice, { ...image, id: 'speaker' }, { ...voice, id: 'second' }]
  const run = { id: 'r', references, steps: [], prompt: '@图2 就是演讲人物，背景用 @图1 ，口播内容用 @音频2 ' } as unknown as AgentRun
  const session = { runs: [run] } as AgentSession
  const context = JSON.parse(buildAgentContext(session, run, [video()], references))
  expect(context.mentions).toEqual([
    { token: '@图2', assetId: 'speaker' }, { token: '@图1', assetId: 'image' }, { token: '@音频2', assetId: 'second' },
  ])
  expect(spokenImageRoles(run.prompt, 2)).toEqual(['background', 'speaker'])
  expect(speechRequest(session, run)?.voices.map(asset => asset.id)).toEqual(['second'])
  run.prompt = '制作口播视频，先 @音频2 再 @音频1'
  expect(speechRequest(session, run)?.voices.map(asset => asset.id)).toEqual(['second', 'voice'])
})

it('does not use a voice sample as the original narration when the script is separate', () => {
  const run = { id: 'r', prompt: '用 @音频1 的音色，@图1 的人物，以 @文本1 内容做一段口播视频',
    references: [voice, image, { id: 'script', kind: 'text', name: '文案', text: '演讲稿' }] } as unknown as AgentRun
  const session = { runs: [run] } as AgentSession
  expect(speechRequest(session, run)).toBeUndefined()
  run.prompt = '按 @音频1 原声制作口播视频，保持音色不变'
  expect(speechRequest(session, run)?.audio).toBe(voice)
})

it('uses the selected sample, preserves quoted words and keeps script contents out of routing', () => {
  const model: AgentModel = { key: 'synthesize_speech:seed-audio-1.0', model: 'seed-audio-1.0',
    name: '参考音色', tool: 'synthesize_speech', capabilities: { supportsReferenceAudio: true } }
  const run = { prompt: '用 @音频2 的音色配音，文案：怎么做视频？我们今天讨论 9:16 的画面。',
    references: [voice, { ...voice, id: 'chosen' }], steps: [] } as unknown as AgentRun
  expect(shouldPlanVoiceOver(run)).toBe(true)
  planVoiceOver(run, [model])
  expect(run.voiceOver).toMatchObject({ sampleId: 'chosen', previewOnly: false })
  expect(run.voiceOver?.videoModel).toBeUndefined()
  const sample = { ...voice, dataUrl: 'data:audio/wav;base64,UklGRg==' }
  const request = prepareTool(run.steps[0], model, [sample])
  expect(request.body).toEqual({
    model: model.model, mode: 'voice_clone', referenceAudioData: sample.dataUrl, referenceAudioName: '1.mp3', text: '怎么做视频？我们今天讨论 9:16 的画面。',
  })
  expect(() => prepareTool(run.steps[0], model, [])).toThrow(/参考/)
  run.prompt = '可以克隆 @音频1 的音色吗？'
  expect(shouldPlanVoiceOver(run)).toBe(false)
  run.prompt = '使用原声，不要克隆音色'
  expect(shouldPlanVoiceOver(run)).toBe(false)
})

it('splits a long script at pauses without dropping repeated phrases or splitting surrogate pairs', () => {
  const text = '开场白。'.repeat(15) + '大家好，今天的主题是海洋。'.repeat(123) + '🌊'.repeat(302)
  const parts = narrationParts(text)
  expect(parts[0].length).toBeLessThanOrEqual(64)
  expect(parts.every(p => p.length > 0 && p.length <= 320 && !/[\uD800-\uDBFF]$/.test(p))).toBe(true)
  expect(parts.join('')).toBe(text)
})

it('limits the reference to the disclosed first 30 seconds and rejects a changed sample on resume', async () => {
  vi.stubGlobal('OfflineAudioContext', class {
    async decodeAudioData() {
      const data = new Float32Array(31 * 24000)
      return { numberOfChannels: 1, sampleRate: 24000, length: data.length, getChannelData: () => data }
    }
  })
  const run = { references: [{ ...voice }], voiceOver: { sampleId: voice.id } } as unknown as AgentRun
  const signal = new AbortController().signal
  const sample = await prepareVoiceSample(run, 'token', signal)
  expect(atob(sample.dataUrl.split(',')[1]).length).toBe(44 + 30 * 24000 * 2)
  run.references[0].dataUrl = 'data:audio/mpeg;base64,QUJDRA=='
  await expect(prepareVoiceSample(run, 'token', signal)).rejects.toThrow(/音色参考已改变/)
})
