import type { AudioMode, AudioModelConfig, AudioVoice } from '@/api/audio'

export interface AudioForm {
  text: string
  instruction: string
  voice: string
  language: string
  format: string
  audioData: string
  audioUrl: string
  audioName: string
  referenceText: string
  name: string
  prefix: string
  targetModel: string
  description: string
  previewText: string
  task: string
  responseFormat: string
  voicePresetId: number | null
  values: Record<string, any>
}

export function stringOptions(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String).filter(Boolean) : []
}

export function matchingVoices(model: AudioModelConfig | undefined, voices: AudioVoice[]): AudioVoice[] {
  return model ? voices.filter(voice => voice.targetModel === model.model && !!voice.upstreamVoiceId && !voice.localPreset) : []
}

export function createsReusableVoice(model?: AudioModelConfig): boolean {
  const caps = model?.capabilities || {}
  return caps.createsReusableVoice === true || caps.voiceLifecycle === 'persistent'
}

export function audioTransport(model: AudioModelConfig | undefined, form: AudioForm): 'http' | 'websocket' {
  return model?.capabilities?.transport === 'websocket' || form.values.streamMode === 'websocket' ? 'websocket' : 'http'
}

export function allowedSampleRates(model: AudioModelConfig | undefined, form: AudioForm): number[] {
  const caps = model?.capabilities || {}
  const restrictions = [caps.sampleRates, caps.formatSampleRates?.[form.format], caps.transportSampleRates?.[audioTransport(model, form)]]
    .filter(Array.isArray).map(values => values.map(Number).filter((value: number) => Number.isFinite(value) && value > 0)) as number[][]
  if (!restrictions.length) return []
  return restrictions[0].filter(value => restrictions.every(values => values.includes(value)))
}

// Old catalogs and saved canvas nodes may still carry a speed for Seed 1.0.
export function isFixedSpeedSeed(model?: string): boolean {
  return model === 'seed-tts-1.0' || model === 'seed-audio-1.0'
}

export function audioSpeedOption(model?: AudioModelConfig) {
  if (!model || isFixedSpeedSeed(model.model)) return undefined
  const caps = model.capabilities || {}
  const option = caps.options?.speed
  if (option === undefined && !stringOptions(caps.controls).includes('speed')) return undefined
  if (option === false || option === null) return undefined
  return { min: 0.5, max: 2, step: 0.1, default: 1, ...option }
}

export function supportsAudioBitRate(model: AudioModelConfig | undefined, form: AudioForm): boolean {
  const formats = model?.capabilities?.bitRateFormats
  return !formats || stringOptions(formats[audioTransport(model, form)]).includes(form.format)
}

export function reconcileAudioSettings(model: AudioModelConfig | undefined, form: AudioForm): void {
  const rates = allowedSampleRates(model, form)
  const selected = form.values.sampleRate
  if (selected !== undefined && selected !== null && selected !== '' && rates.length && !rates.includes(Number(selected))) {
    const preferred = Number(model?.capabilities?.defaultSampleRate)
    form.values.sampleRate = rates.includes(preferred) ? preferred : rates[0]
  }
  if (!supportsAudioBitRate(model, form)) delete form.values.bitRate
  if (!audioSpeedOption(model)) delete form.values.speed
}

export function createAudioForm(model?: AudioModelConfig, voices: AudioVoice[] = []): AudioForm {
  const caps = model?.capabilities || {}
  const values: Record<string, any> = {}
  for (const [key, option] of Object.entries<any>(caps.options || {})) {
    if (option?.default !== undefined) values[key] = option.default
  }
  if (stringOptions(caps.controls).includes('sampleRate') && caps.defaultSampleRate) values.sampleRate = caps.defaultSampleRate
  if (stringOptions(caps.streamModes).length) values.streamMode = caps.streamModes[0]
  const customVoice = matchingVoices(model, voices)[0]?.upstreamVoiceId || ''
  const form: AudioForm = {
    text: '', instruction: '', voice: caps.requireCustomVoice ? customVoice : (caps.defaultVoice || stringOptions(caps.voices)[0] || customVoice),
    language: stringOptions(caps.languages)[0] || '', format: caps.defaultFormat || stringOptions(caps.outputFormats)[0] || '',
    audioData: '', audioUrl: '', audioName: '', referenceText: '', name: '', prefix: '',
    targetModel: stringOptions(caps.targetModels)[0] || '', description: '', previewText: '',
    task: values.task || 'transcribe', responseFormat: values.responseFormat || '', voicePresetId: null, values,
  }
  reconcileAudioSettings(model, form)
  return form
}

export function audioAccept(model?: AudioModelConfig): string {
  const formats = stringOptions(model?.capabilities?.inputFormats)
  return formats.length ? formats.map(format => `.${format.toLowerCase()}`).join(',') : 'audio/*'
}

export function normalizeAudioDataUrl(value: string, filename: string): string {
  const extension = filename.split('.').pop()?.toLowerCase() || ''
  const mimeTypes: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', opus: 'audio/opus', flac: 'audio/flac', aac: 'audio/aac', webm: 'audio/webm', pcm: 'audio/pcm', pcm16: 'audio/pcm' }
  return mimeTypes[extension] ? value.replace(/^data:[^;]*;/, `data:${mimeTypes[extension]};`) : value
}

export function validateAudioFile(file: Pick<File, 'name' | 'size' | 'type'>, model?: AudioModelConfig): string {
  const formats = stringOptions(model?.capabilities?.inputFormats).map(format => format.toLowerCase())
  const extension = file.name.split('.').pop()?.toLowerCase() || ''
  if (!file.size) return '音频文件为空'
  if (formats.length && !formats.includes(extension)) return `当前模型支持 ${formats.map(format => format.toUpperCase()).join('、')} 格式`
  if (!formats.length && file.type && !file.type.startsWith('audio/')) return '请选择音频文件'
  // JSON requests are limited to 50 MB; 35 MB leaves room for Base64 encoding.
  const limit = Math.min(Number(model?.capabilities?.maxUploadMB) || 35, 35)
  if (file.size > limit * 1024 * 1024) return `文件不能超过 ${limit}MB${model?.capabilities?.supportsAudioUrl === false ? '' : '，请改用音频链接'}`
  return ''
}

function extraFields(model: AudioModelConfig, form: AudioForm): Record<string, unknown> {
  const caps = model.capabilities || {}
  const allowed = new Set([...stringOptions(caps.controls), ...Object.keys(caps.options || {})])
  const values: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(form.values)) {
    if (!allowed.has(key) || value === '' || value === undefined || value === null) continue
    if (key === 'bitRate' && !supportsAudioBitRate(model, form)) continue
    if (key === 'speed' && !audioSpeedOption(model)) continue
    values[key] = caps.options?.[key]?.type === 'json' && typeof value === 'string' ? JSON.parse(value) : value
  }
  return values
}

export function buildAudioPayload(mode: AudioMode, model: AudioModelConfig, form: AudioForm): Record<string, unknown> {
  const caps = model.capabilities || {}
  const payload: Record<string, unknown> = { model: model.model, ...extraFields(model, form) }
  if (stringOptions(caps.streamModes).includes(form.values.streamMode)) payload.streamMode = form.values.streamMode
  if (form.language && (stringOptions(caps.languages).length || stringOptions(caps.controls).includes('language') || caps.options?.language)) payload.language = form.language
  if (mode === 'asr') {
    if (form.audioUrl.trim()) payload.audioUrl = form.audioUrl.trim()
    else payload.audioData = form.audioData
    if (stringOptions(caps.controls).includes('task') || caps.options?.task) payload.task = form.task
    if (form.responseFormat && (caps.options?.responseFormat || stringOptions(caps.controls).includes('responseFormat'))) payload.responseFormat = form.responseFormat
    return payload
  }
  if (mode === 'voice_clone' || mode === 'voice_design') {
    payload.mode = mode
    if (form.voicePresetId) payload.voicePresetId = form.voicePresetId
    if (form.name.trim()) payload.name = form.name.trim()
    if (form.prefix.trim()) payload.prefix = form.prefix.trim()
    if (form.targetModel) payload.targetModel = form.targetModel
    if (form.audioUrl.trim()) payload.referenceAudioUrl = form.audioUrl.trim()
    else if (form.audioData) payload.referenceAudioData = form.audioData
    if (form.referenceText.trim()) payload.referenceText = form.referenceText.trim()
    if (form.description.trim()) payload.description = form.description.trim()
    if (form.previewText.trim()) payload.previewText = form.previewText.trim()
    if (form.text.trim()) payload.text = form.text.trim()
    if (form.format && stringOptions(caps.outputFormats).length) payload.format = form.format
    if (caps.supportsInstruction && form.instruction.trim()) payload.instruction = form.instruction.trim()
    return payload
  }
  if (mode === 'audio_chat') {
    payload.prompt = form.text.trim()
    if (form.audioUrl.trim()) payload.audioUrl = form.audioUrl.trim()
    else if (form.audioData) payload.audioData = form.audioData
  } else payload.text = form.text.trim()
  if (form.voice) payload.voice = form.voice
  if (form.format && stringOptions(caps.outputFormats).length) payload.format = form.format
  if (caps.supportsInstruction && form.instruction.trim()) payload.instruction = form.instruction.trim()
  if (caps.supportsReferenceAudio && mode === 'tts') {
    if (form.audioUrl.trim()) payload.referenceAudioUrl = form.audioUrl.trim()
    else if (form.audioData) payload.referenceAudioData = form.audioData
    if (form.referenceText.trim()) payload.referenceText = form.referenceText.trim()
  }
  return payload
}

export function validateAudioForm(mode: AudioMode, model: AudioModelConfig | undefined, form: AudioForm): string {
  if (!model) return '后台尚未配置当前模式的可用模型'
  if (!Number(model.enabled)) return model.disabledReason || '当前模型尚未开放调用'
  const caps = model.capabilities || {}
  const rate = form.values.sampleRate
  const rates = allowedSampleRates(model, form)
  if (rate !== undefined && rate !== null && rate !== '' && rates.length && !rates.includes(Number(rate))) return '采样率不支持当前输出格式与合成通道的组合'
  if (mode === 'asr' && !form.audioData && !form.audioUrl.trim()) return caps.supportsAudioUrl === false ? '请上传待识别的音频文件' : '请上传待识别音频或填写音频链接'
  if (mode === 'audio_chat' && !form.text.trim() && !form.audioData && !form.audioUrl.trim()) return '请输入问题或上传音频'
  if (mode === 'tts' && !form.text.trim()) return '请输入要转换为语音的文本'
  if ((mode === 'tts' || mode === 'audio_chat') && caps.requireCustomVoice && !form.voice) return '请先创建绑定此模型的音色，或填写已有音色 ID'
  if (mode === 'voice_clone' && !form.voicePresetId && !form.audioData && !form.audioUrl.trim()) return '请上传声音样本或填写样本链接'
  if (mode === 'voice_design' && !form.voicePresetId && !form.description.trim()) return '请输入音色描述'
  if ((mode === 'voice_clone' || mode === 'voice_design') && createsReusableVoice(model) && !form.targetModel) return '请选择音色用于合成的目标模型'
  const generatesPreviewText = mode === 'voice_design' && form.values.optimizeTextPreview === true
  if ((mode === 'voice_clone' || mode === 'voice_design') && !createsReusableVoice(model) && !generatesPreviewText && !form.previewText.trim() && !form.text.trim()) return '请输入试听文本'
  const spokenText = mode === 'voice_clone' || mode === 'voice_design' ? form.previewText || form.text : form.text
  if (caps.textLimitUnit !== 'tokens' && Number(caps.maxTextLength) && spokenText.length > caps.maxTextLength) return `文本不能超过 ${caps.maxTextLength} 字符`
  if (form.audioUrl.trim() && !/^https?:\/\//i.test(form.audioUrl.trim())) return '音频链接需为公开可访问的 HTTP 或 HTTPS 地址'
  for (const [key, option] of Object.entries<any>(caps.options || {})) {
    if (key === 'speed' && !audioSpeedOption(model)) continue
    const aliases: Record<string, keyof AudioForm> = { voicePrompt: 'description', refText: 'referenceText' }
    const value = key in form ? form[key as keyof AudioForm] : aliases[key] ? form[aliases[key]] : form.values[key]
    if (option.required && (value === '' || value === undefined || value === null)) return `请填写${option.label || key}`
    if (option.type === 'string' && typeof value === 'string' && value && ((option.min && value.length < option.min) || (option.max && value.length > option.max))) return `${option.label || key}长度超出允许范围`
    if (option.type === 'json' && typeof value === 'string' && value.trim()) {
      try { JSON.parse(value) } catch { return `${option.label || key}需为有效的 JSON` }
    }
  }
  return ''
}
