import { orderConnectedRefs } from './canvasImageReferences'
import { isSeedance25CanvasMode } from './seedance25Canvas'
import { normalizeSeedanceReferenceAudioMetas, type SeedanceReferenceAudioMeta } from './seedanceReferenceAudio'

export function resolveConnectedAudioMetas(
  connected: SeedanceReferenceAudioMeta[],
  savedOrder: string[],
  savedMetas: SeedanceReferenceAudioMeta[],
  mode: string,
) {
  const byUrl = new Map<string, SeedanceReferenceAudioMeta>()
  for (const item of [...savedMetas, ...connected]) {
    const url = String(item?.url || '').replace(/`/g, '').trim()
    if (!url) continue
    const merged = { ...byUrl.get(url), url }
    for (const key of ['duration', 'size', 'mimeType', 'name'] as const) {
      const value = item[key]
      if (key === 'duration' || key === 'size') {
        if (Number.isFinite(Number(value)) && Number(value) > 0) merged[key] = Number(value)
      } else if (typeof value === 'string' && value) merged[key] = value
    }
    byUrl.set(url, merged)
  }
  const isSeedance25 = isSeedance25CanvasMode(mode)
  const urls = isSeedance25
    ? Array.from(new Set([...savedOrder, ...connected.map(item => item.url)]))
    : orderConnectedRefs(connected.map(item => item.url), savedOrder)
  return normalizeSeedanceReferenceAudioMetas(urls.map(url => byUrl.get(url) || { url }), isSeedance25 ? 10 : 3)
}
