import { agentNodeContent, isAgentMediaUrl, type MentionNode as Node } from './canvasAgentMentions'
import type { CanvasAgentContext, CanvasAgentMention } from '@/api/canvasAgent'
import { isCanvasAgentNodeBusy } from './canvasAgentCommands'

type Edge = { id: string; source: string; target: string }

export function canvasAgentNodeFingerprint(node: Node) {
  const data = node.data || {}
  return JSON.stringify({ type: node.type, position: node.position, title: data.title, content: data.content, resultUrl: data.resultUrl, llmInfo: data.llmInfo, imgGenInfo: data.imgGenInfo, videoGenInfo: data.videoGenInfo, musicGenInfo: data.musicGenInfo })
}

/** Only model-relevant fields leave the canvas; callbacks, private metadata and credentials are excluded. */
export function buildCanvasAgentContext(nodes: Node[], edges: Edge[], mentions: CanvasAgentMention[] = []): CanvasAgentContext {
  const selected = nodes.filter(node => node.selected)
  const selectedIds = new Set(selected.map(node => node.id))
  const upstream = new Set(edges.filter(edge => selectedIds.has(edge.target)).map(edge => edge.source))
  const priority = new Map(mentions.map(({ nodeId }, i) => [nodeId, mentions.length + 2 - i]))
  const rank = (id: string) => priority.get(id) ?? (selectedIds.has(id) ? 2 : upstream.has(id) ? 1 : 0)
  const ordered = [...nodes].sort((a, b) => rank(b.id) - rank(a.id))
  let budget = 48_000
  let truncated = ordered.length > 120
  const snapshot = ordered.slice(0, 120).map(node => {
    const data = node.data || {}
    const info = (node.type === 'image' ? data.imgGenInfo : node.type === 'video' ? data.videoGenInfo : node.type === 'music' ? data.musicGenInfo : data.llmInfo) as Record<string, unknown> | undefined
    const original = agentNodeContent(node)
    const media = ['image', 'video', 'music'].includes(node.type || '')
    let content = media && !isAgentMediaUrl(original) ? '' : original
    const limit = Math.min(budget, priority.has(node.id) || selectedIds.has(node.id) ? 4000 : 1600)
    if (priority.has(node.id) && (Math.min(content.length, 4000) > budget || (media && (!content || content.length > limit)))) {
      throw new Error('引用素材暂不可用或内容过长，请检查素材或减少引用')
    }
    if (content.length > limit) truncated = true
    content = media && content.length > limit ? '' : content.slice(0, limit)
    budget -= content.length
    return {
      id: node.id, type: node.type || 'unknown', title: String(data.title || '').slice(0, 200), content,
      position: node.position ? { x: node.position.x, y: node.position.y } : undefined,
      model: String(info?.model || info?.mode || '').slice(0, 128),
      status: data.error ? 'failed' : isCanvasAgentNodeBusy(node) ? 'running' : original ? 'completed' : 'empty',
    }
  })
  const ids = new Set(snapshot.map(node => node.id))
  if (mentions.some(item => !ids.has(item.nodeId))) throw new Error('引用的节点已失效或数量过多，请重新选择')
  const connectedEdges = edges.filter(edge => ids.has(edge.source) && ids.has(edge.target))
  if (connectedEdges.length > 240) truncated = true
  const context: CanvasAgentContext = {
    ...(mentions.length ? { mentions } : {}),
    nodes: snapshot,
    edges: connectedEdges.slice(0, 240).map(edge => ({ id: edge.id, source: edge.source, target: edge.target })),
    selectedNodeIds: selected.map(node => node.id).filter(id => ids.has(id)),
    totalNodes: nodes.length, totalEdges: edges.length, truncated,
  }
  // JSON escaping and graph metadata also count towards the server's 100k request limit.
  // Reserve space for the current prompt and bounded conversation history.
  for (let index = context.nodes.length - 1; JSON.stringify(context).length > 60_000 && index >= mentions.length; index--) {
    context.nodes[index].content = ''
    context.truncated = true
  }
  while (JSON.stringify(context).length > 60_000 && context.nodes.length > mentions.length) {
    const removed = context.nodes.pop()!
    context.edges = context.edges.filter(edge => edge.source !== removed.id && edge.target !== removed.id)
    context.selectedNodeIds = context.selectedNodeIds.filter(id => id !== removed.id)
    context.truncated = true
  }
  if (JSON.stringify(context).length > 60_000) throw new Error('引用内容过长，请减少引用后重试')
  return context
}
