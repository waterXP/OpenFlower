import { plainMentionText } from '../utils/mentionText'

export type MediaMentionType = 'image' | 'video' | 'audio'

export type MediaMentionOption = {
  token: string
  label: string
  mediaType: MediaMentionType
  url: string
  index: number
  sourceNodeId?: string
  title?: string
}

export type CompiledReferencePrompt = {
  prompt: string
  imageUrls: string[]
  videoUrls: string[]
  audioUrls: string[]
  hasMediaRefs: boolean
  invalidTokens: string[]
  referenceMentions: Array<{ token: string; mediaType: MediaMentionType; url: string; index: number; sourceNodeId?: string }>
  referenceMap: Record<string, string>
}

export type ParsedReferenceTokens = {
  imageIndices: number[]
  videoIndices: number[]
  audioIndices: number[]
  invalidShapeTokens: string[]
}

export type ReferenceTokenKind = '图' | '视频' | '音频'

function uniqueUrls(list: string[]) {
  return (Array.isArray(list) ? list : [])
    .map((u) => String(u || '').trim())
    .filter(Boolean)
    .filter((u, i, arr) => arr.indexOf(u) === i)
}

export function parseReferenceTokens(prompt: string): ParsedReferenceTokens {
  const image = new Set<number>()
  const video = new Set<number>()
  const audio = new Set<number>()
  const invalidShapeTokens = new Set<string>()
  const text = String(prompt || '')
  text.replace(/@(图|视频|音频)(\d+)/g, (raw, kind, numRaw) => {
    const index = Number(numRaw)
    if (!Number.isFinite(index) || index < 1) {
      invalidShapeTokens.add(raw)
      return raw
    }
    if (kind === '图') image.add(index)
    else if (kind === '视频') video.add(index)
    else audio.add(index)
    return raw
  })
  text.replace(/@(图|视频|音频)(?!\d)([^\s@，。,.!?！？、]*)/g, (raw) => {
    invalidShapeTokens.add(raw)
    return raw
  })
  return {
    imageIndices: Array.from(image).sort((a, b) => a - b),
    videoIndices: Array.from(video).sort((a, b) => a - b),
    audioIndices: Array.from(audio).sort((a, b) => a - b),
    invalidShapeTokens: Array.from(invalidShapeTokens),
  }
}

export function buildImageMentionOptions(urls: string[], titles?: string[]): MediaMentionOption[] {
  return uniqueUrls(urls).map((url, i) => ({
    token: `图${i + 1}`,
    label: `图${i + 1}`,
    mediaType: 'image' as const,
    url,
    index: i + 1,
    title: Array.isArray(titles) ? String(titles[i] || '') : '',
  }))
}

export function buildVideoMentionOptions(urls: string[], titles?: string[]): MediaMentionOption[] {
  return uniqueUrls(urls).map((url, i) => ({
    token: `视频${i + 1}`,
    label: `视频${i + 1}`,
    mediaType: 'video' as const,
    url,
    index: i + 1,
    title: Array.isArray(titles) ? String(titles[i] || '') : '',
  }))
}

export function buildAudioMentionOptions(urls: string[], titles?: string[]): MediaMentionOption[] {
  return uniqueUrls(urls).map((url, i) => ({
    token: `音频${i + 1}`,
    label: `音频${i + 1}`,
    mediaType: 'audio' as const,
    url,
    index: i + 1,
    title: Array.isArray(titles) ? String(titles[i] || '') : '',
  }))
}

// A removed chip may leave its numeric separator next to another chip that still needs it.
function cleanRewrittenPrompt(text: string) {
  return text
    .replace(/(@(?:图|视频|音频)\d+)?\u2060/g, (raw, token) => token ? raw : '')
    .replace(/[ \t]{2,}/g, ' ')
}

export function rewriteReferenceTokensAfterRemoval(prompt: string, kind: ReferenceTokenKind, removedIndex: number) {
  const removed = Number(removedIndex)
  if (!Number.isFinite(removed) || removed < 1) return String(prompt || '')
  const pattern = new RegExp(`@${kind}(\\d+)`, 'g')
  const rewritten = String(prompt || '').replace(pattern, (raw, numRaw) => {
    const index = Number(numRaw)
    if (!Number.isFinite(index) || index < 1) return raw
    if (index === removed) return ''
    if (index > removed) return `@${kind}${index - 1}`
    return raw
  })
  return cleanRewrittenPrompt(rewritten)
}

export function rewriteReferenceTokensAfterReorder(input: {
  prompt: string
  kind: ReferenceTokenKind
  beforeUrls: string[]
  afterUrls: string[]
}) {
  const before = uniqueUrls(input.beforeUrls || [])
  const after = uniqueUrls(input.afterUrls || [])
  if (!before.length || !after.length) return String(input.prompt || '')
  const urlToNewIndex = new Map(after.map((url, i) => [url, i + 1]))
  const oldIndexToNewIndex = new Map<number, number>()
  before.forEach((url, i) => {
    const nextIndex = urlToNewIndex.get(url)
    if (nextIndex) oldIndexToNewIndex.set(i + 1, nextIndex)
  })
  const pattern = new RegExp(`@${input.kind}(\\d+)`, 'g')
  return String(input.prompt || '').replace(pattern, (raw, numRaw) => {
    const index = Number(numRaw)
    if (!Number.isFinite(index) || index < 1) return raw
    const nextIndex = oldIndexToNewIndex.get(index)
    return nextIndex ? `@${input.kind}${nextIndex}` : raw
  })
}

export function rewriteReferenceTokensForQueueChange(input: {
  prompt: string
  kind: ReferenceTokenKind
  beforeUrls: string[]
  afterUrls: string[]
}) {
  const before = uniqueUrls(input.beforeUrls || [])
  const after = uniqueUrls(input.afterUrls || [])
  if (!before.length) return String(input.prompt || '')
  const urlToNewIndex = new Map(after.map((url, i) => [url, i + 1]))
  const pattern = new RegExp(`@${input.kind}(\\d+)`, 'g')
  const rewritten = String(input.prompt || '').replace(pattern, (raw, numRaw) => {
    const index = Number(numRaw)
    if (!Number.isFinite(index) || index < 1) return raw
    const oldUrl = before[index - 1]
    if (!oldUrl) return raw
    const nextIndex = urlToNewIndex.get(oldUrl)
    return nextIndex ? `@${input.kind}${nextIndex}` : ''
  })
  return cleanRewrittenPrompt(rewritten)
}

export function compileReferencePrompt(input: {
  prompt: string
  imageUrls?: string[]
  videoUrls?: string[]
  audioUrls?: string[]
}): CompiledReferencePrompt {
  const imageUrls = uniqueUrls(input.imageUrls || [])
  const videoUrls = uniqueUrls(input.videoUrls || [])
  const audioUrls = uniqueUrls(input.audioUrls || [])
  const invalidTokens: string[] = []
  const referenceMentions: CompiledReferencePrompt['referenceMentions'] = []
  const referenceMap: Record<string, string> = {}
  let hasMediaRefs = false

  const prompt = plainMentionText(String(input.prompt || '')).replace(/@(图|视频|音频)(\d+)/g, (raw, kind, numRaw) => {
    const index = Number(numRaw)
    if (!Number.isFinite(index) || index < 1) {
      invalidTokens.push(raw)
      return raw
    }
    if (kind === '图') {
      const url = imageUrls[index - 1]
      if (!url) {
        invalidTokens.push(raw)
        return raw
      }
      hasMediaRefs = true
      const compiled = `@Image${index}`
      referenceMap[raw] = compiled
      referenceMentions.push({ token: raw, mediaType: 'image', url, index })
      return compiled
    }
    if (kind === '视频') {
      const url = videoUrls[index - 1]
      if (!url) {
        invalidTokens.push(raw)
        return raw
      }
      hasMediaRefs = true
      const compiled = `@Video${index}`
      referenceMap[raw] = compiled
      referenceMentions.push({ token: raw, mediaType: 'video', url, index })
      return compiled
    }
    const url = audioUrls[index - 1]
    if (!url) {
      invalidTokens.push(raw)
      return raw
    }
    hasMediaRefs = true
    const compiled = `@Audio${index}`
    referenceMap[raw] = compiled
    referenceMentions.push({ token: raw, mediaType: 'audio', url, index })
    return compiled
  })

  return {
    prompt,
    imageUrls,
    videoUrls,
    audioUrls,
    hasMediaRefs,
    invalidTokens: Array.from(new Set(invalidTokens)),
    referenceMentions,
    referenceMap,
  }
}
