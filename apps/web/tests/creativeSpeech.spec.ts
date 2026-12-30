import { afterEach, expect, it, vi } from 'vitest'
vi.mock('@/utils/request', () => ({ post: vi.fn() }))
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
