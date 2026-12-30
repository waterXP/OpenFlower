import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import VoicePanel from '../src/views/canvas/components/panels/VoicePanel.vue'
import CanvasAudioCard from '../src/views/canvas/components/nodes/CanvasAudioCard.vue'
import { useCanvasVoice } from '../src/views/canvas/composables/useCanvasVoice'
import { waveformPeaks } from '../src/views/canvas/composables/utils/audioWaveform'

const api = vi.hoisted(() => ({ fetchAudioModels: vi.fn(), createAudioGeneration: vi.fn(), fetchAudioGeneration: vi.fn() }))
vi.mock('@/api/audio', () => api)
const model = {
  mode: 'tts', model: 'seed-tts-2.0', displayName: 'Seed TTS', enabled: 1, visible: 1,
  capabilities: {
    voices: ['v', 'h'], voiceLabels: { v: 'Vivi · 女声', h: '小何 · 女声' }, defaultVoice: 'v',
    outputFormats: ['wav', 'mp3'], defaultFormat: 'wav', maxTextLength: 8,
    options: { speed: { min: 0.5, max: 2, step: 0.1, default: 1 } },
  },
}
const draft = { voice: 'h', label: '小何 · 女声', model: model.model, speed: 1.2, text: '早上好' }
const payload = { model: model.model, text: draft.text, voice: 'h', speed: 1.2, format: 'wav' }
const result = { id: 8, status: 2, audioUrl: '/voice.wav', format: 'wav' }
beforeEach(() => {
  vi.resetAllMocks()
  api.fetchAudioModels.mockResolvedValue({ data: [model] })
})

describe('canvas voice panel', () => {
  it('uses the studio catalog, connected script and selected voice and speed', async () => {
    const panel = mount(VoicePanel, { props: { draft: {}, connectedText: '早上好', busy: false } })
    await flushPromises()
    expect(api.fetchAudioModels).toHaveBeenCalledWith('tts')
    expect(panel.get('textarea').element.value).toBe('早上好')
    await panel.get('[data-voice="h"]').trigger('click')
    await panel.get('input[type=range]').setValue('1.2')
    await panel.get('button.generate').trigger('click')
    expect(panel.emitted('generate')?.[0]).toEqual([draft, payload])
    await panel.get('textarea').setValue('超过允许的八个字上限')
    expect(panel.get('button.generate').attributes('disabled')).toBeDefined()
    await panel.get('textarea').setValue('修改')
    await panel.setProps({ connectedText: '更新的连接内容' })
    expect(panel.get('textarea').element.value).toBe('修改')
  })
  it('clears the speed on switching to an unconfigured model, including from an old draft', async () => {
    const fixed = { ...model, model: 'unconfigured-tts', capabilities: { ...model.capabilities, options: {} } }
    api.fetchAudioModels.mockResolvedValue({ data: [model, fixed] })
    const panel = mount(VoicePanel, { props: { draft, busy: false, connectedText: '' } })
    await flushPromises()
    expect(panel.get('input').element.value).toBe('1.2')
    await panel.get('select').setValue(fixed.model)
    expect(panel.find('input[type=range]').exists()).toBe(false)
    expect(panel.emitted('change')?.at(-1)?.[0]).not.toHaveProperty('speed')
    await panel.get('button.generate').trigger('click')
    const [saved, body] = panel.emitted('generate')![0]
    expect(saved).not.toHaveProperty('speed')
    expect(body).toEqual({ model: fixed.model, text: draft.text, voice: 'v', format: 'wav' })
    await panel.get('select').setValue(model.model)
    expect(panel.get('input').element.value).toBe('1')
  })
  it('uses the configured range and default for other providers, including 1.0 models', async () => {
    const speed = { min: 0.8, max: 1.6, step: 0.2, default: 1.2 }
    const other = { ...model, model: 'other-tts-1.0', capabilities: { ...model.capabilities, options: { speed } } }
    api.fetchAudioModels.mockResolvedValue({ data: [other] })
    const panel = mount(VoicePanel, { props: { draft: {}, busy: false, connectedText: '试音' } })
    await flushPromises()
    expect(panel.get('input').attributes()).toMatchObject({ min: '0.8', max: '1.6', step: '0.2' })
    expect(panel.get('input').element.value).toBe('1.2')
    await panel.get('button.generate').trigger('click')
    expect(panel.emitted('generate')![0][1]).toMatchObject({ model: other.model, speed: 1.2 })
  })
  it.each(['seed-tts-1.0', 'seed-audio-1.0'])('ignores stale speed settings and badges on %s', async id => {
    api.fetchAudioModels.mockResolvedValue({ data: [{ ...model, model: id }] })
    const old = { ...draft, model: id }
    const panel = mount(VoicePanel, { props: { draft: old, busy: false, connectedText: '' } })
    await flushPromises()
    expect(panel.find('input[type=range]').exists()).toBe(false)
    await panel.get('button.generate').trigger('click')
    const [saved, body] = panel.emitted('generate')![0]
    expect(saved).not.toHaveProperty('speed')
    expect(body).not.toHaveProperty('speed')
    const card = mount(CanvasAudioCard, { props: { data: { voiceInfo: old, musicGenInfo: { spoken: old } }, canEdit: true } })
    expect(card.text()).not.toContain('×')
    await card.setProps({ data: { voiceInfo: draft } })
    expect(card.text()).toContain('1.2×')
  })
  it('fills an empty voice draft from a new text connection and blocks submission while busy', async () => {
    const panel = mount(VoicePanel, { props: { draft: { ...draft, text: '' }, connectedText: '开场白', busy: true } })
    await flushPromises()
    expect(panel.get('textarea').element.value).toBe('开场白')
    expect(panel.get('.generate').attributes('disabled')).toBeDefined()
    await panel.setProps({ busy: false })
    await panel.get('textarea').setValue('')
    expect(panel.get('.generate').attributes('disabled')).toBeDefined()
    await panel.get('.meta button').trigger('click')
    expect(panel.get('textarea').element.value).toBe('开场白')
  })
  it('never substitutes another voice silently or offers inaccessible models', async () => {
    api.fetchAudioModels.mockResolvedValue({ data: [
      { ...model, enabled: 0 }, { ...model, visible: 0 },
      { ...model, capabilities: { ...model.capabilities, requireCustomVoice: true } },
    ] })
    const panel = mount(VoicePanel, { props: { draft, busy: false, connectedText: '' } })
    await flushPromises()
    expect(panel.findAll('[data-voice]')).toHaveLength(0)
    expect(panel.get('.generate').attributes('disabled')).toBeDefined()
    api.fetchAudioModels.mockResolvedValue({ data: [model] })
    const stale = mount(VoicePanel, { props: { draft: { ...draft, voice: 'gone' }, busy: false, connectedText: '' } })
    await flushPromises()
    expect(stale.get('.generate').attributes('disabled')).toBeDefined()
    await stale.get('[data-voice="v"]').trigger('click')
    expect(stale.get('.generate').attributes('disabled')).toBeUndefined()
  })
})

function harness() {
  const commit = vi.fn()
  const error = vi.fn()
  const current = vi.fn(() => true)
  const save = vi.fn(async () => '/canvas/dub.wav')
  const tasks = useCanvasVoice({ commit, current, error, save })
  return { ...tasks, commit, error, current, save }
}

describe('canvas speech result', () => {
  it('guards double clicks and saves a reusable music reference with the spoken script', async () => {
    const { generate, commit, pending } = harness()
    api.createAudioGeneration.mockResolvedValue({ data: result })
    await Promise.all([generate('a', draft, payload), generate('a', draft, payload)])
    expect(api.createAudioGeneration).toHaveBeenCalledTimes(1)
    expect(commit).toHaveBeenCalledWith('a', expect.objectContaining({
      content: result.audioUrl,
      musicGenInfo: expect.objectContaining({ musicUrl: result.audioUrl, musicUrls: [result.audioUrl], spoken: draft, mimeType: 'audio/wav' }),
    }))
    expect(pending.has('a')).toBe(false)
  })
  it('copies expiring studio audio to canvas storage before sharing the reference', async () => {
    const { generate, commit, save } = harness()
    api.createAudioGeneration.mockResolvedValue({ data: { ...result, audioUrl: '/api/audio/media/test.wav?exp=123&sig=temp' } })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['test'], { type: 'audio/wav' }) })))
    try {
      await generate('a', draft, payload)
      expect(save).toHaveBeenCalledTimes(1)
      expect(commit).toHaveBeenCalledWith('a', expect.objectContaining({ content: '/canvas/dub.wav' }))
      expect(JSON.stringify(commit.mock.calls)).not.toContain('sig=')
    } finally { vi.unstubAllGlobals() }
  })
  it('rejects missing uploads and private or temporary links without exposing them to collaborators', async () => {
    for (const audioUrl of ['private-audio:personal', 'blob:temporary', 'data:audio/wav;base64,xxx', '']) {
      const { generate, commit, error } = harness()
      api.createAudioGeneration.mockResolvedValue({ data: { ...result, audioUrl } })
      await generate('a', draft, payload)
      expect(commit).not.toHaveBeenCalled()
      expect(error).toHaveBeenCalledOnce()
    }
  })
  it('polls an asynchronous result without submitting again', async () => {
    vi.useFakeTimers()
    try {
      const { generate, commit } = harness()
      api.createAudioGeneration.mockResolvedValue({ data: { id: 8, status: 1 } })
      api.fetchAudioGeneration.mockResolvedValue({ data: result })
      const task = generate('a', draft, payload)
      await vi.advanceTimersByTimeAsync(3000)
      await task
      expect(api.createAudioGeneration).toHaveBeenCalledOnce()
      expect(api.fetchAudioGeneration).toHaveBeenCalledWith(8)
      expect(commit).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })
  it('does not overwrite existing audio after failure or a canvas switch', async () => {
    const { generate, commit, current, error } = harness()
    api.createAudioGeneration.mockResolvedValueOnce({ data: { status: 3, errorMessage: '生成失败' } }).mockResolvedValueOnce({ data: result })
    await generate('a', draft, payload)
    expect(error).toHaveBeenCalled()
    const task = generate('a', draft, payload)
    current.mockReturnValue(false)
    await task
    expect(commit).not.toHaveBeenCalled()
  })
  it('shows the last generated script separately from an edited draft and keeps replacement on audio only', async () => {
    const card = mount(CanvasAudioCard, { props: { data: { voiceInfo: { ...draft, text: '新台词' }, musicGenInfo: { spoken: draft } }, src: '/voice.wav', canEdit: true } })
    expect(card.text()).toContain('早上好')
    expect(card.text()).not.toContain('新台词')
    expect(card.find('.upload').exists()).toBe(false)
    await card.setProps({ data: { musicGenInfo: { name: '海浪.wav', duration: 65 } } })
    expect(card.text()).toContain('海浪.wav')
    expect(card.text()).toContain('01:05')
    await card.get('.upload').trigger('click')
    expect(card.emitted('upload')).toHaveLength(1)
    await card.setProps({ canEdit: false })
    expect(card.find('.upload').exists()).toBe(false)
  })
  it('downsamples absolute amplitudes, including the last sample and silence', () => {
    expect(waveformPeaks(new Float32Array([0, -.5, 0, 0, 1]), 2)).toEqual([50, 100])
    expect(waveformPeaks(new Float32Array([0, 0]), 2)).toEqual([0, 0])
  })
})
