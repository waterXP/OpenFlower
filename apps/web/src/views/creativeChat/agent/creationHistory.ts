import { v4 as newId } from 'uuid'
import { safeMediaUrl } from '../generation'
import { agentJson } from './api'
import { audioResultUrl, referenceKey } from './assetReferences'
import type { AgentAsset, AgentSession } from './types'

export const historySources = {
  image: { name: '图片', path: '/midjourney/drawList', kinds: ['image'] },
  video: { name: '视频', path: '/luma_video/list', kinds: ['video'] },
  audio: { name: '音频与转录', path: '/audio/generations', kinds: ['audio', 'text'] },
  edit: { name: '图片处理', path: '/picWish/getPicList', kinds: ['image'] },
  replicate: { name: '图片工具', path: '/replicate/list', kinds: ['image'] },
  music: { name: '音乐', path: '/suno/getSunoList', kinds: ['audio'] },
  musicTools: { name: '音乐工具', path: '/audio/generations', kinds: ['audio', 'text'] },
}
export type HistorySource = keyof typeof historySources
export interface Creation {
  asset: AgentAsset
  createdAt: number
}

type ImageFile = string | { url?: string; cosUrl?: string }
interface HistoryRow {
  id?: number
  userId?: number | string
  isDelete?: number
  deletedAt?: string | null
  status: number | string
  createdAt?: string
  title?: string
  model?: string
  mode?: string
  prompt?: string
  chinese_prompt?: string
  imageUrls?: ImageFile[]
  fileInfo?: string | { images?: ImageFile[]; cosUrl?: string }
  imgUrl?: string
  originUrl?: string
  modifyImageUrl?: string
  image_url?: string
  user_prompt?: string
  cnPrompt?: string
  enPrompt?: string
  video_url?: string
  video_info?: { video?: { url?: string } }
  cover_url?: string
  musicUrl?: string
  imageUrl?: string
  text?: string
  audioUrl?: string
  resultMetadata?: { operation?: string; outputs?: { audioUrl?: string; title?: string }[] }
}

function imageResults(row: HistoryRow) {
  let file = row.fileInfo
  if (typeof file === 'string') {
    try { file = JSON.parse(file) } catch { file = undefined }
  }
  // The "image" field contains input references, never use it as a result.
  const info = typeof file === 'object' ? file : undefined
  const images = row.imageUrls?.length ? row.imageUrls : info?.images
  const urls = Array.isArray(images)
    ? images.map(item => safeMediaUrl(typeof item === 'string' ? item : item?.url || item?.cosUrl)).filter(Boolean)
    : []
  return urls.length ? [...new Set(urls)] : [safeMediaUrl(info?.cosUrl || row.imgUrl || row.originUrl)].filter(Boolean)
}

export function creationResults(source: HistorySource, rows: HistoryRow[], ownerId: string): Creation[] {
  const results: Creation[] = []
  for (const row of rows) {
    if (!row || row.deletedAt || Number(row.isDelete) || (row.userId != null && String(row.userId) !== ownerId)) continue
    const createdAt = Date.parse(row.createdAt || '') || 0
    function add(kind: AgentAsset['kind'], name: string, data: Partial<AgentAsset>) {
      if (!data.url && !data.text) return
      const title = name.trim().replace(/\s+/g, ' ').slice(0, 80)
      results.push({ createdAt, asset: { id: newId(), kind, name: title || historySources[source].name, model: row.model, ...data } })
    }
    if (source === 'image' && Number(row.status) === 3) {
      const title = row.title || row.chinese_prompt || row.prompt || '图片'
      const urls = imageResults(row)
      urls.forEach((url, index) => add('image', urls.length > 1 ? `${title.slice(0, 74)} · ${index + 1}` : title, { url }))
    } else if (source === 'edit' && Number(row.status) === 1) {
      add('image', row.title || '图片处理', { url: safeMediaUrl(row.modifyImageUrl) })
    } else if (source === 'replicate' && row.status === 'succeeded') {
      add('image', row.title || '图片工具', { url: safeMediaUrl(row.image_url) })
    } else if (source === 'video' && row.status === 'completed') {
      add('video', row.user_prompt || row.cnPrompt || row.enPrompt || '视频', {
        url: safeMediaUrl(row.video_url || row.video_info?.video?.url), cover: safeMediaUrl(row.cover_url),
      })
    } else if (source === 'music' && Number(row.status) === 3) {
      add('audio', row.title || row.prompt || '音乐', { url: safeMediaUrl(row.musicUrl), cover: safeMediaUrl(row.imageUrl) })
    } else if ((source === 'audio' || source === 'musicTools') && Number(row.status) === 2) {
      const text = row.text?.trim()
      if (text && (row.mode === 'asr' || row.mode === 'audio_chat' || row.resultMetadata?.operation === 'lyrics'))
        add('text', text, { text })
      const outputs = row.resultMetadata?.outputs
      const tracks = Array.isArray(outputs) && outputs.some(item => item.audioUrl) ? outputs : [row]
      for (const track of tracks) {
        add('audio', track.title || text || '音频', { url: audioResultUrl(track.audioUrl), audioGenerationId: row.id })
      }
    }
  }
  return results
}

export function conversationTexts(sessions: AgentSession[]): Creation[] {
  return sessions.flatMap(session => session.runs.flatMap(run => run.steps
    .filter(step => step.state === 'completed')
    .flatMap(step => step.outputs.filter(asset => asset.kind === 'text' && asset.text?.trim())
      .map(asset => ({ asset, createdAt: run.createdAt })))))
}

export function newestCreations(items: Creation[]) {
  const unique = new Map<string, Creation>()
  for (const item of items) {
    const key = referenceKey(item.asset)
    if (!unique.has(key) || unique.get(key)!.createdAt < item.createdAt) unique.set(key, item)
  }
  return [...unique.values()].sort((a, b) => b.createdAt - a.createdAt)
}

export async function loadCreationPage(source: HistorySource, page: number, ownerId: string, token: string, signal: AbortSignal) {
  const size = 20
  const sizeKey = source === 'video' || source === 'replicate' ? 'pageSize' : 'size'
  const query = new URLSearchParams({ page: String(page), [sizeKey]: String(size) })
  if (source === 'musicTools') query.set('mode', 'music')
  const data = await agentJson(`${historySources[source].path}?${query}`, token, undefined, signal)
  const rows = data?.rows ?? data?.list
  const count = data?.count ?? data?.total
  if (!Array.isArray(rows)) throw new Error('创作记录格式异常')
  const items = creationResults(source, rows, ownerId)
  // A page can include failed tasks or multiple outputs from the same task.
  const more = rows.length > 0 && (count == null ? rows.length === size : page * size < Number(count))
  return { items, more }
}
