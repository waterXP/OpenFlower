import { uploadedReferenceUrl } from './canvasImageReferences'
import { mergeConnectedSeedance25References, isSeedance25CanvasMode } from './seedance25Canvas'
import type { SeedanceReferenceAudioMeta as MediaMeta } from './seedanceReferenceAudio'

type MediaSlot = 'video' | 'audio'
type MediaInfo = {
  mode?: string
  videoInputType?: string
  referenceVideos?: string[]
  referenceVideoMetas?: MediaMeta[]
  linkedVideos?: string[]
  referenceAudioUrls?: string[]
  referenceAudioMetas?: MediaMeta[]
  linkedAudios?: string[]
  [key: string]: unknown
}
type MediaNodeData = {
  videoGenInfo?: MediaInfo
  uploadedReferenceVideos?: MediaMeta[]
  uploadedReferenceAudios?: MediaMeta[]
}

const mediaFormats = {
  video: { label: '视频', formats: 'MP4/MOV', extension: /\.(mp4|mov)$/i, megabytes: 200 },
  audio: { label: '音频', formats: 'MP3/WAV', extension: /\.(mp3|wav)$/i, megabytes: 15 },
}

export async function uploadMediaReferences(
  slot: MediaSlot, files: File[], info: MediaInfo, limit: number,
  upload: (file: File) => Promise<string>, readDuration: (file: File) => Promise<number | undefined>,
) {
  const { label, formats, extension, megabytes } = mediaFormats[slot]
  const existing = slot === 'video' ? info.referenceVideos : info.referenceAudioUrls
  const remaining = limit - (existing?.length || 0)
  if (!files.length || files.some(file => !extension.test(file.name) || (file.type && !file.type.startsWith(slot + '/')))) {
    throw new Error(`参考${label}仅支持 ${formats} 格式`)
  }
  if (files.length > remaining) throw new Error(`当前还可上传 ${Math.max(0, remaining)} 段${label}，请重新选择`)
  if (files.some(file => !file.size || file.size > megabytes * 1024 * 1024)) throw new Error(`参考${label}不能为空或超过 ${megabytes}MB`)

  const durations = await Promise.all(files.map(readDuration))
  if (/seedance/i.test(info.mode || '')) {
    const max = isSeedance25CanvasMode(info.mode) ? 30 : 15
    if (durations.some(d => d != null && (d < 2 || d > max))) throw new Error(`单段参考${label}时长应为 2–${max} 秒`)
    const saved = (slot === 'audio' ? info.referenceAudioMetas : info.referenceVideoMetas) || []
    const total = saved.reduce((sum, item) => sum + (Number(item.duration) || 0), 0)
    if (durations.reduce<number>((sum, d) => sum + (d || 0), total) > max) throw new Error(`参考${label}总时长不能超过 ${max} 秒`)
  }
  const items: MediaMeta[] = []
  for (const [i, file] of files.entries()) {
    const url = uploadedReferenceUrl(await upload(file))
    items.push({ url, duration: durations[i], name: file.name, size: file.size, mimeType: file.type })
  }
  return items
}

// Apply to the latest node, as connections may change while a file is uploading.
export function mediaUploadPatch(data: MediaNodeData, slot: MediaSlot, items: MediaMeta[], limit: number) {
  const info = data.videoGenInfo || {}
  if (slot === 'video') {
    const urls = items.map(item => item.url)
    const referenceVideos = [...new Set([...(info.referenceVideos || []), ...urls])]
    if (referenceVideos.length > limit) throw new Error(`当前模型最多支持 ${limit} 段参考视频`)
    const uploaded = new Map([...(data.uploadedReferenceVideos || []), ...items].map(item => [item.url, item]))
    const referenceVideoMetas = referenceVideos.flatMap(url => uploaded.get(url) || [])
    return { uploadedReferenceVideos: referenceVideoMetas, videoGenInfo: { ...info, referenceVideos, referenceVideoMetas } }
  }
  const uploaded = new Map((data.uploadedReferenceAudios || []).map(item => [item.url, item]))
  for (const item of items) uploaded.set(item.url, item)
  const byUrl = new Map([...(info.referenceAudioMetas || []), ...items].map(item => [item.url, item]))
  const referenceAudioUrls = [...new Set([...(info.referenceAudioUrls || []), ...byUrl.keys()])]
  if (referenceAudioUrls.length > limit) throw new Error(`当前模型最多支持 ${limit} 段参考音频`)
  const referenceAudioMetas = referenceAudioUrls.map(url => byUrl.get(url) || { url })
  return {
    uploadedReferenceAudios: [...uploaded.values()],
    videoGenInfo: { ...info, referenceAudioUrls, referenceAudioMetas, audioUrl: referenceAudioUrls[0] || '' },
  }
}

// Direct references survive frame mode, but must never be included in its request.
export function restoreSeedanceMedia(data: MediaNodeData, videos: string[], audios: MediaMeta[]) {
  const info = data.videoGenInfo || {}
  const frames = info.videoInputType === 'head-tail'
  const uploadedVideos = new Map((data.uploadedReferenceVideos || []).map(item => [item.url, item]))
  const liveVideos = [...videos, ...uploadedVideos.keys()]
  const liveAudios = [...audios, ...(data.uploadedReferenceAudios || [])]
  const referenceVideos = frames ? [] : mergeConnectedSeedance25References(liveVideos, info.referenceVideos || [], info.linkedVideos)
  const referenceAudioUrls = frames ? [] : mergeConnectedSeedance25References(liveAudios.map(item => item.url), info.referenceAudioUrls || [], info.linkedAudios)
  const byUrl = new Map<string, MediaMeta>()
  for (const item of [...(data.uploadedReferenceAudios || []), ...(info.referenceAudioMetas || []), ...audios]) {
    const fields = Object.fromEntries(Object.entries(item).filter(([, value]) => value != null && value !== ''))
    byUrl.set(item.url, { ...byUrl.get(item.url), ...fields, url: item.url })
  }
  const referenceAudioMetas = referenceAudioUrls.map(url => byUrl.get(url) || { url })
  const referenceVideoMetas = referenceVideos.flatMap(url => uploadedVideos.get(url) || [])
  return { ...info, referenceVideos, referenceVideoMetas, referenceAudioUrls, referenceAudioMetas, audioUrl: referenceAudioUrls[0] || '',
    linkedVideos: videos, linkedAudios: audios.map(item => item.url) }
}
