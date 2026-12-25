import type { CanvasAgentMention } from '@/api/canvasAgent'
import type { CanvasAgentNode, CanvasAgentNodeType } from './canvasAgentCommands'

export const mentionLabels = { image: '图片', video: '视频', music: '音频', text: '文本', note: '便签' } as const
export const mentionPattern = /@(图片|视频|音频|文本|便签)\d+/g
export type MentionNode = CanvasAgentNode & { selected?: boolean }
export type MentionedMaterial = { token: string; type: string; content: string }

export function agentNodeContent(node: CanvasAgentNode): string {
  const data = node.data || {}
  let value = data.content
  if (node.type === 'image') value = data.resultUrl || value
  if (node.type === 'music') {
    const info = data.musicGenInfo as { musicUrl?: string; musicUrls?: string[] } | undefined
    value = info?.musicUrl || info?.musicUrls?.[0] || value
  }
  return typeof value === 'string' ? value : ''
}

export function mentionCandidates(nodes: MentionNode[]) {
  const counters = new Map<string, number>()
  const names = new Map<string, number>()
  const items = nodes.filter(node => Object.hasOwn(mentionLabels, node.type || '')).map(node => {
    const type = node.type as CanvasAgentNodeType
    const label = mentionLabels[type]
    const number = (counters.get(type) || 0) + 1
    counters.set(type, number)
    const content = agentNodeContent(node).trim()
    const snippet = type === 'text' || type === 'note' ? content.slice(0, 80).replace(/\s+/g, ' ') : ''
    const name = String(node.data?.title || '').trim() || snippet || label + number
    names.set(name, (names.get(name) || 0) + 1)
    const unavailable = ['image', 'video', 'music'].includes(type) && (!isAgentMediaUrl(content) || content.length > 4000 || !!node.data?.uploading)
    const preview = ['image', 'video'].includes(type) && !unavailable ? content : ''
    return { nodeId: node.id, type, label, name, number, snippet, preview, unavailable, selected: !!node.selected }
  })
  for (const item of items) {
    if (names.get(item.name)! > 1) item.name += ' · ' + item.nodeId.slice(-6)
  }
  return items.sort((a, b) => Number(b.selected) - Number(a.selected))
}

export function isAgentMediaUrl(content: string) {
  try {
    const url = new URL(content)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
}

export function mentionedMaterials(mentions: CanvasAgentMention[] = [], getNode: (id: string) => CanvasAgentNode | undefined, targetId: string): MentionedMaterial[] {
  return mentions.filter(item => item.nodeId !== targetId).map(({ nodeId, token }) => {
    const node = getNode(nodeId)
    if (!node?.type || !Object.hasOwn(mentionLabels, node.type)) throw new Error(`${token} 已失效，请重新引用`)
    const content = agentNodeContent(node).trim()
    if (['image', 'video', 'music'].includes(node.type) && !isAgentMediaUrl(content)) {
      throw new Error(`${token} 暂无可用素材，请上传完成后重试`)
    }
    return { token, type: node.type, content }
  })
}

// The planner may rewrite the sentence. Resolve tokens against the final, deduplicated
// upload order, including any saved or connected inputs already on the destination.
export function resolveMentionPrompt(prompt: string, mentioned: MentionedMaterial[] = [], images: string[], videos: string[] = [], audios: string[] = []) {
  if (!mentioned.length) return prompt
  const resolved = prompt.replace(mentionPattern, token => {
    const item = mentioned.find(ref => ref.token === token)
    if (!item) throw new Error(`未找到 ${token} 对应的素材，请重新引用`)
    if (item.type === 'text' || item.type === 'note') return item.content
    const list = item.type === 'image' ? images : item.type === 'video' ? videos : audios
    const index = list.indexOf(item.content)
    if (index < 0) throw new Error(`当前生成方式不支持 ${token}，请更换模型或调整引用`)
    const label = item.type === 'image' ? '图' : item.type === 'video' ? '视频' : '音频'
    return `@${label}${index + 1}`
  })
  if (resolved.length > 8000) throw new Error('展开引用后的提示词超过 8000 个字符，请缩短引用的文字')
  return resolved
}
