import post, { del, get } from '@/utils/request'

export type AudioMode = 'tts' | 'asr' | 'voice_clone' | 'voice_design' | 'audio_chat'

export interface AudioModelConfig {
  id: number
  mode: AudioMode
  model: string
  displayName: string
  provider?: string
  icon?: string
  description?: string
  price?: number
  billingSource?: 'ai_paas'
  sort: number
  visible: number | boolean
  enabled: number | boolean
  disabledReason?: string
  capabilities?: Record<string, any>
}

export interface AudioGeneration {
  id: number
  mode: AudioMode | 'music' | 'recording'
  model: string
  text: string
  voice?: string
  format: string
  audioUrl?: string
  upstreamId?: string
  status: number
  errorMessage?: string
  usage?: Record<string, any>
  requestMetadata?: Record<string, any>
  resultMetadata?: Record<string, any>
  createdAt: string
}

export interface AudioVoice {
  id: number
  name: string
  provider: string
  serviceModel?: string
  mode: 'voice_clone' | 'voice_design'
  targetModel: string
  upstreamVoiceId: string | null
  localPreset?: boolean
  reusable?: boolean
  sampleUrl?: string
  language?: string
  metadata?: Record<string, any>
  createdAt: string
}

export function fetchAudioModels(mode?: AudioMode) {
  return get<AudioModelConfig[]>({ url: '/audio/models', data: mode ? { mode } : undefined })
}
export function fetchAudioGenerations(data = { page: 1, size: 50 }) {
  return get<{ rows: AudioGeneration[]; count: number }>({ url: '/audio/generations', data })
}
export function fetchAudioGeneration(id: number) {
  return get<AudioGeneration>({ url: `/audio/generations/${id}` })
}
export function deleteAudioGeneration(id: number) {
  return del<string>({ url: `/audio/generations/${id}` })
}
export function saveAudioRecording(file: Blob, name: string, source: 'microphone' | 'upload') {
  const data = new FormData()
  data.append('name', name)
  data.append('source', source)
  data.append('file', file, source === 'upload' && /\.mp3$/i.test(name) ? 'original.mp3' : 'original.wav')
  return post<AudioGeneration>({ url: '/audio/recordings', data, timeout: 180000 })
}
export function createAudioGeneration(data: Record<string, unknown>) {
  return post<AudioGeneration>({ url: '/audio/generate', data, timeout: 300000 })
}
export function createAudioTranscription(data: Record<string, unknown>) {
  return post<AudioGeneration>({ url: '/audio/transcribe', data, timeout: 300000 })
}
export function createAudioChat(data: Record<string, unknown>) {
  return post<AudioGeneration>({ url: '/audio/chat', data, timeout: 300000 })
}
export function fetchAudioVoices() {
  return get<AudioVoice[]>({ url: '/audio/voices' })
}
export function saveReferenceVoice(data: { name: string; referenceAudioData: string }) {
  return post<AudioVoice>({ url: '/audio/voices/reference', data })
}
export function createAudioVoice(data: Record<string, unknown>) {
  return post<{ voice: AudioVoice | null; generation: AudioGeneration }>({ url: '/audio/voices', data, timeout: 300000 })
}
export function deleteAudioVoice(id: number) {
  return del<string>({ url: `/audio/voices/${id}` })
}
export function fetchAudioVoice(id: number) {
  return get<AudioVoice>({ url: `/audio/voices/${id}` })
}
export function updateAudioVoice(id: number, data: { referenceAudioData?: string; referenceAudioUrl?: string }) {
  return post<AudioVoice>({ url: `/audio/voices/${id}/update`, data, timeout: 180000 })
}
export function syncAudioVoices(data: { model: string; mode: 'voice_clone' | 'voice_design'; prefix?: string; pageIndex?: number; pageSize?: number }) {
  return post<{ voices: AudioVoice[]; resultMetadata?: Record<string, any>; usage?: Record<string, any> }>({ url: '/audio/voices/sync', data, timeout: 180000 })
}
