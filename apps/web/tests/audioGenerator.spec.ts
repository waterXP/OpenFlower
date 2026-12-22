import { describe, expect, it } from 'vitest'
import { allowedSampleRates, buildAudioPayload, createAudioForm, createsReusableVoice, matchingVoices, normalizeAudioDataUrl, reconcileAudioSettings, supportsAudioBitRate, validateAudioFile, validateAudioForm } from '../src/views/audio/audioForm'
import type { AudioModelConfig, AudioVoice } from '../src/api/audio'
import { encodeMonoWave } from '../src/views/audio/transcriptionWave'

const model = (mode: AudioModelConfig['mode'], capabilities: Record<string, any> = {}): AudioModelConfig => ({ id: 1, mode, model: `test-${mode}`, displayName: 'Test', sort: 0, visible: true, enabled: true, capabilities })
const voice = (targetModel: string): AudioVoice => ({ id: 1, mode: 'voice_clone', provider: 'Alibaba', targetModel, upstreamVoiceId: 'owned-reader', name: 'Reader', createdAt: '' })

describe('audio model capability forms', () => {
  it('mixes and clips decoded channels into a 16-bit mono PCM WAV file for Muse', () => {
    const channels = [Float32Array.of(-2, 1, 0.5), Float32Array.of(-1, -1, 0.5)]
    const wav = encodeMonoWave({ length: 3, numberOfChannels: 2, sampleRate: 24000, getChannelData: i => channels[i] })
    const view = new DataView(wav)
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(wav.byteLength - 8)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(24000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(view.getUint32(40, true)).toBe(6)
    expect([44, 46, 48].map(i => view.getInt16(i, true))).toEqual([-32768, 0, 16384])
  })

  it('requires the exact target model for custom voices and clears fields on a model switch', () => {
    const custom = model('tts', { requireCustomVoice: true, voices: ['Cherry'], outputFormats: ['wav'], defaultFormat: 'wav', languages: ['Chinese'], controls: ['sampleRate'], defaultSampleRate: 24000 })
    expect(matchingVoices(custom, [voice('other-model')])).toEqual([])
    expect(createAudioForm(custom, [voice('other-model')]).voice).toBe('')
    const form = createAudioForm(custom, [voice(custom.model)])
    expect(form.voice).toBe('owned-reader')
    expect(form.values.sampleRate).toBe(24000)
    form.instruction = 'Old model only'
    form.audioData = 'data:audio/wav;base64,UklGRg=='
    expect(createAudioForm(model('tts', { defaultVoice: 'mimo_default' }))).toMatchObject({ voice: 'mimo_default', instruction: '', audioData: '', values: {} })
  })

  it('keeps false and zero but omits controls unsupported by the selected model', () => {
    const selected = model('tts', { outputFormats: ['wav'], supportsInstruction: true, controls: ['optimizeInstructions', 'seed'], options: { optimizeInstructions: { type: 'boolean', default: false }, seed: { type: 'number', default: 0 } } })
    const form = createAudioForm(selected)
    form.text = 'Hello'; form.instruction = 'Gentle'; form.values.speed = 2
    expect(buildAudioPayload('tts', selected, form)).toEqual({ model: selected.model, text: 'Hello', format: 'wav', instruction: 'Gentle', optimizeInstructions: false, seed: 0 })
    expect(buildAudioPayload('tts', model('tts'), form)).toEqual({ model: 'test-tts', text: 'Hello' })
  })

  it('supports provider formats and validates the safe Base64 request envelope', () => {
    const selected = model('asr', { inputFormats: ['mp3', 'wav', 'flac'], maxUploadMB: 20 })
    expect(validateAudioFile({ name: 'voice.flac', size: 100, type: 'audio/flac' }, selected)).toBe('')
    expect(validateAudioFile({ name: 'voice.m4a', size: 100, type: 'audio/mp4' }, selected)).toContain('MP3、WAV、FLAC')
    expect(validateAudioFile({ name: 'voice.wav', size: 21 * 1024 * 1024, type: 'audio/wav' }, selected)).toContain('20MB')
    expect(validateAudioFile({ name: 'voice.wav', size: 36 * 1024 * 1024, type: 'audio/wav' }, model('asr', { inputFormats: ['wav'], maxUploadMB: 100 }))).toContain('35MB')
    expect(normalizeAudioDataUrl('data:application/octet-stream;base64,RIFF', 'voice.wav')).toBe('data:audio/wav;base64,RIFF')
    expect(normalizeAudioDataUrl('data:audio/vnd.wave;base64,RIFF', 'voice.wav')).toBe('data:audio/wav;base64,RIFF')
  })

  it('builds URL-based ASR tasks with structured options and never sends both file sources', () => {
    const selected = model('asr', { languages: ['auto', 'zh'], controls: ['task', 'timestamps', 'diarization'], options: { timestamps: { type: 'json' }, diarization: { type: 'boolean' } } })
    const form = createAudioForm(selected)
    form.audioData = 'old-file'; form.audioUrl = 'https://example.com/audio.wav'; form.task = 'translate'; form.values.timestamps = '["word","segment"]'; form.values.diarization = false
    expect(buildAudioPayload('asr', selected, form)).toEqual({ model: selected.model, language: 'auto', task: 'translate', audioUrl: form.audioUrl, timestamps: ['word', 'segment'], diarization: false })
    form.values.timestamps = 'bad json'
    expect(validateAudioForm('asr', selected, form)).toContain('有效的 JSON')
  })

  it('distinguishes one-off MiMo previews from persistent provider voices', () => {
    const mimo = model('voice_clone', { voiceLifecycle: 'generation', outputFormats: ['wav'], supportsInstruction: true })
    const form = createAudioForm(mimo)
    form.audioData = 'data:audio/wav;base64,UklGRg=='
    expect(createsReusableVoice(mimo)).toBe(false)
    expect(validateAudioForm('voice_clone', mimo, form)).toBe('请输入试听文本')
    form.previewText = 'Welcome'; form.instruction = 'Relaxed'
    expect(validateAudioForm('voice_clone', mimo, form)).toBe('')
    expect(buildAudioPayload('voice_clone', mimo, form)).toMatchObject({ previewText: 'Welcome', referenceAudioData: form.audioData, format: 'wav', instruction: 'Relaxed' })
    const enrollment = model('voice_clone', { voiceLifecycle: 'persistent', targetModels: ['cosyvoice-v3-flash'], options: { name: { type: 'string', required: true, label: '音色名称' } } })
    const persistent = createAudioForm(enrollment)
    persistent.audioUrl = 'https://example.com/audio.wav'; persistent.name = 'reader'
    expect(createsReusableVoice(enrollment)).toBe(true)
    expect(validateAudioForm('voice_clone', enrollment, persistent)).toBe('')
    expect(buildAudioPayload('voice_clone', enrollment, persistent)).toMatchObject({ name: 'reader', targetModel: 'cosyvoice-v3-flash', referenceAudioUrl: persistent.audioUrl })
  })

  it('keeps unavailable visible models uncallable with their documented reason', () => {
    const selected = { ...model('audio_chat'), enabled: false, disabledReason: '实时渠道未开放' }
    const form = createAudioForm(selected); form.text = 'Hello'
    expect(validateAudioForm('audio_chat', selected, form)).toBe('实时渠道未开放')
  })

  it('allows MiMo to generate its own preview text only for optimized voice design', () => {
    const selected = model('voice_design', { voiceLifecycle: 'generation', controls: ['optimizeTextPreview'], options: { optimizeTextPreview: { type: 'boolean' } } })
    const form = createAudioForm(selected); form.description = 'Gentle narrator'; form.values.optimizeTextPreview = true
    expect(validateAudioForm('voice_design', selected, form)).toBe('')
    expect(buildAudioPayload('voice_design', selected, form)).toEqual({ model: selected.model, mode: 'voice_design', description: 'Gentle narrator', optimizeTextPreview: true })
    form.values.optimizeTextPreview = false
    expect(validateAudioForm('voice_design', selected, form)).toBe('请输入试听文本')
    const clone = model('voice_clone', { voiceLifecycle: 'persistent', targetModels: ['MiniMax/test'], maxTextLength: 5 })
    const cloneForm = createAudioForm(clone); cloneForm.audioUrl = 'https://example.com/sample.wav'; cloneForm.previewText = 'too long'
    expect(validateAudioForm('voice_clone', clone, cloneForm)).toBe('文本不能超过 5 字符')
  })

  it('builds audio chat input without inventing a TTS voice or format', () => {
    const selected = model('audio_chat', { inputFormats: ['wav'] })
    const form = createAudioForm(selected); form.text = 'Summarize'; form.audioData = 'data:audio/wav;base64,UklGRg=='
    expect(buildAudioPayload('audio_chat', selected, form)).toEqual({ model: selected.model, prompt: 'Summarize', audioData: form.audioData })
  })

  it('intersects format and transport sampling rates and never forwards a hidden bitrate', () => {
    const selected = model('tts', {
      controls: ['sampleRate', 'bitRate'], outputFormats: ['mp3', 'wav', 'opus'], defaultFormat: 'mp3',
      sampleRates: [8000, 12000, 16000, 22050, 24000, 44100, 48000], defaultSampleRate: 24000,
      streamModes: ['none', 'sse', 'websocket'],
      formatSampleRates: { opus: [8000, 12000, 16000, 24000, 48000] },
      transportSampleRates: { http: [8000, 12000, 16000, 22050, 24000, 44100, 48000], websocket: [8000, 16000, 22050, 24000, 44100, 48000] },
      bitRateFormats: { http: ['opus'], websocket: ['mp3', 'opus'] },
      options: { bitRate: { type: 'number', default: 32 } },
    })
    const form = createAudioForm(selected); form.text = 'Hello'
    expect(supportsAudioBitRate(selected, form)).toBe(false)
    expect(form.values.bitRate).toBeUndefined()
    form.format = 'opus'; form.values.sampleRate = 44100
    expect(allowedSampleRates(selected, form)).toEqual([8000, 12000, 16000, 24000, 48000])
    expect(validateAudioForm('tts', selected, form)).toContain('当前输出格式与合成通道')
    reconcileAudioSettings(selected, form)
    expect(form.values.sampleRate).toBe(24000)
    form.values.sampleRate = 12000; form.values.streamMode = 'websocket'; form.values.bitRate = 32
    expect(allowedSampleRates(selected, form)).toEqual([8000, 16000, 24000, 48000])
    reconcileAudioSettings(selected, form)
    expect(form.values.sampleRate).toBe(24000)
    expect(buildAudioPayload('tts', selected, form)).toMatchObject({ format: 'opus', streamMode: 'websocket', sampleRate: 24000, bitRate: 32 })
    form.format = 'wav'
    expect(supportsAudioBitRate(selected, form)).toBe(false)
    expect(buildAudioPayload('tts', selected, form)).not.toHaveProperty('bitRate')
    reconcileAudioSettings(selected, form)
    expect(form.values.bitRate).toBeUndefined()
    form.format = 'mp3'
    expect(supportsAudioBitRate(selected, form)).toBe(true)
  })
})
