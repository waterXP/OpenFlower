import type { AgentAsset } from './types'

const labels = { image: '图', video: '视频', audio: '音频', text: '文本', model3d: '3D' } as const
const tokenPattern = /[@＠](?:图|音频|视频|文本|3D)\d+/g

export function referenceMentions(assets: AgentAsset[]) {
  const counts = new Map<string, number>()
  return assets.map(asset => {
    const number = (counts.get(asset.kind) || 0) + 1
    counts.set(asset.kind, number)
    return { token: '@' + labels[asset.kind] + number, asset }
  })
}

export type ReferenceMention = ReturnType<typeof referenceMentions>[number]

export function promptMentions(text: string, assets: AgentAsset[]) {
  const ids = new Map(referenceMentions(assets).map(({ token, asset }) => [token, asset.id]))
  const tokens = new Set(Array.from(text.matchAll(tokenPattern), m => '@' + m[0].slice(1)))
  return Array.from(tokens, token => {
    const assetId = ids.get(token)
    if (!assetId) throw new Error(`${token} 没有对应的素材，请重新选择或删除该引用。`)
    return { token, assetId }
  })
}

// Renumber in one pass, so swapping two audio files never swaps their meaning.
export function remapMentions(text: string, before: ReferenceMention[], after: ReferenceMention[]) {
  const ids = new Map(before.map(item => [item.token, item.asset.id]))
  const current = new Map(after.map(item => [item.asset.id, item.token]))
  return text.replace(tokenPattern, token => {
    const id = ids.get('@' + token.slice(1))
    return id ? current.get(id) || '' : token
  })
}

// A speech request ultimately sends one audio slice per clip, even when the
// user's original recording was assembled from several different references.
export function speechPromptText(text: string) {
  return text.replace(tokenPattern, token => token.slice(1).startsWith('音频') ? '音频1' : token.slice(1))
}
