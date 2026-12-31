import localforage from 'localforage'
import { resolveCreativeUserId } from '../identity'
import { agentJson } from './api'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { transcriptionWave } from '@/views/audio/transcriptionWave'
import { safeMediaUrl } from '../generation'
import type { AgentAsset } from './types'

export const MAX_REFERENCES = 8
export const MAX_SPEECH_BYTES = 42 * 1024 * 1024
const maxAudioBytes = 20 * 1024 * 1024
const recordings = localforage.createInstance({ name: 'openflower', storeName: 'creative_recordings_v1' })

function recordingKey(token: string, asset: AgentAsset) {
  const owner = resolveCreativeUserId(token)
  if (!owner) throw new Error('请先登录后读取本机录音。')
  return `user:${owner}:audio:${asset.id}`
}

// A long run checkpoints before and after every paid request. Store the large
// immutable payload once rather than serializing it with every checkpoint.
export async function cacheRecording(asset: AgentAsset, token: string) {
  if (asset.kind !== 'audio' || !asset.dataUrl || asset.dataUrl.length < 1024 * 1024) return
  await recordings.setItem(recordingKey(token, asset), asset.dataUrl)
  asset.localAudio = true
  delete asset.dataUrl
}

export function audioDataUrl(blob: Blob, name: string, limit = maxAudioBytes): Promise<string> {
  if (!blob.size || blob.size > limit) throw new Error(`音频不能为空或超过 ${limit / 1024 / 1024} MB`)
  const wav = /\.wav$/i.test(name) || /^audio\/(x-)?wav(e)?$/i.test(blob.type)
  if (!wav && !/\.mp3$/i.test(name) && !/^audio\/(mpeg|mp3)$/i.test(blob.type))
    throw new Error('仅支持 MP3 或 WAV 音频')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;]*;/, `data:audio/${wav ? 'wav' : 'mpeg'};`))
    reader.onerror = () => reject(new Error('无法读取音频文件'))
    reader.readAsDataURL(blob)
  })
}

export function audioResultUrl(value: unknown) {
  if (typeof value === 'string' && /^\/api\/audio\/media\/[\w.-]+\?/.test(value))
    return new URL(value, location.origin).href
  return safeMediaUrl(value)
}

export function referenceKey(asset: AgentAsset) {
  // Signed audio links change whenever the user reopens their history.
  const url = asset.url
  if (asset.kind === 'audio' && url?.startsWith(location.origin + '/api/audio/media/'))
    return 'audio:' + url.split('?')[0]
  return asset.kind + ':' + (url || asset.text || asset.id)
}

// Public tracks have no local expiry. Only refresh links issued by our own media endpoint.
export function privateAudioExpiry(url?: string) {
  if (!url?.startsWith(location.origin + '/api/audio/media/')) return Infinity
  return Number(new URL(url).searchParams.get('exp')) * 1000 || 0
}

export async function renewAudioLink(asset: AgentAsset, token: string, signal: AbortSignal) {
  const id = Number(asset.audioGenerationId)
  const source = audioResultUrl(asset.url)
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isFinite(privateAudioExpiry(source)))
    throw new Error('音频链接已过期，请从我的创作重新选择')
  const row = await agentJson(`/audio/generations/${id}`, token, undefined, signal)
  const outputs = row?.resultMetadata?.outputs
  const urls = [row?.audioUrl, ...(Array.isArray(outputs) ? outputs.map(item => item?.audioUrl) : [])]
  // A multi-track generation can return several files. Never fall back to a different track.
  const path = new URL(source).pathname
  const refreshed = urls.map(audioResultUrl).find(url => {
    const expiry = privateAudioExpiry(url)
    return Number.isFinite(expiry) && expiry > Date.now() + 5000 && new URL(url).pathname === path
  })
  if (!refreshed) throw new Error('音频链接已失效，请从我的创作重新选择')
  return refreshed
}

// Download private recordings only for a tool that needs the bytes. Never pass a signed URL to a model.
export async function resolveReferenceAudio(asset: AgentAsset, signal: AbortSignal, token: string, limit = maxAudioBytes): Promise<AgentAsset> {
  if (asset.kind !== 'audio' || asset.dataUrl) return asset
  if (asset.localAudio) {
    const dataUrl = await recordings.getItem<string>(recordingKey(token, asset))
    signal.throwIfAborted()
    if (!dataUrl) throw new Error(`未找到本机录音「${asset.name}」，请重新选择。`)
    return { ...asset, dataUrl }
  }
  if (!asset.url) return asset
  const source = audioResultUrl(asset.url)
  if (!source) throw new Error('音频地址不可用')
  const url = privateAudioExpiry(source) <= Date.now() + 5000 ? await renewAudioLink(asset, token, signal) : source
  const response = await fetch(previewMediaUrl(url) || url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  })
  if (!response.ok) throw new Error('无法读取所选音频，请检查文件是否可访问')
  if (Number(response.headers.get('content-length')) > limit) throw new Error(`音频最大 ${limit / 1024 / 1024} MB`)
  const dataUrl = await audioDataUrl(await response.blob(), new URL(url).pathname, limit)
  return { ...asset, url, dataUrl }
}

export function recordingFile(asset: AgentAsset) {
  const match = /^data:(audio\/(?:mpeg|mp3|wav));base64,/.exec(asset.dataUrl || '')
  if (!match || !asset.dataUrl) throw new Error('请重新选择一份 MP3 或 WAV 音频')
  const binary = atob(asset.dataUrl.slice(match[0].length))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return new File([bytes], asset.name, { type: match[1] })
}

export async function readRecordingDuration(asset: AgentAsset) {
  if (asset.audioDuration || !asset.dataUrl || typeof OfflineAudioContext === 'undefined') return asset.audioDuration
  try {
    const decoder = new OfflineAudioContext(1, 1, 8000)
    const decoded = await decoder.decodeAudioData(await recordingFile(asset).arrayBuffer())
    return decoded.duration
  } catch {
    return undefined
  }
}

export async function prepareTranscriptionAudio(
  asset: AgentAsset, capabilities: Record<string, any>, signal: AbortSignal, token: string,
) {
  const original = await resolveReferenceAudio(asset, signal, token)
  if (original.kind !== 'audio' || !capabilities.convertToMonoWav) return original
  const wav = await transcriptionWave(recordingFile(original), capabilities.maxDuration || 480)
  const dataUrl = await audioDataUrl(wav, 'transcription.wav', (capabilities.maxUploadMB || 24) * 1024 * 1024)
  return { ...original, dataUrl }
}
