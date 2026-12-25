import { describe, expect, it } from 'vitest'
import { buildCanvasAgentContext, canvasAgentNodeFingerprint } from '../src/views/canvas/agent/canvasAgentContext'

describe('canvas agent context', () => {
  it('prioritizes selection and direct upstream nodes without exposing private metadata', () => {
    const nodes = Array.from({ length: 130 }, (_, i) => ({ id: `n${i}`, type: 'text', selected: i === 129, position: { x: i, y: 0 }, data: { title: '标题', content: '正文', accessToken: 'private', llmInfo: { model: 'chat', apiKey: 'private' } } }))
    const context = buildCanvasAgentContext(nodes, [{ id: 'link', source: 'n128', target: 'n129' }])
    expect(context.nodes.slice(0, 2).map(node => node.id)).toEqual(['n129', 'n128'])
    expect(context.nodes).toHaveLength(120)
    expect(context.edges).toHaveLength(1)
    expect(context.totalNodes).toBe(130)
    expect(context.truncated).toBe(true)
    expect(JSON.stringify(context)).not.toContain('private')
  })
  it('keeps encoded graph context bounded even for escape-heavy text and long IDs', () => {
    const nodes = Array.from({ length: 120 }, (_, i) => ({ id: `n${i}${'x'.repeat(120)}`, type: 'text', selected: true, data: { title: '"'.repeat(200), content: '\u0000'.repeat(5000) } }))
    const edges = Array.from({ length: 240 }, (_, i) => ({ id: `e${i}${'x'.repeat(120)}`, source: nodes[i % 120].id, target: nodes[(i + 1) % 120].id }))
    const context = buildCanvasAgentContext(nodes, edges)
    expect(JSON.stringify(context).length).toBeLessThanOrEqual(60000)
    expect(context.truncated).toBe(true)
    expect(context.nodes.every(node => node.content!.length <= 4000)).toBe(true)
    expect(context.edges.every(edge => context.nodes.some(node => node.id === edge.source) && context.nodes.some(node => node.id === edge.target))).toBe(true)
  })
  it('does not expose data/blob or basic-auth media URLs or truncate long resource URLs', () => {
    const contents = ['data:image/png;base64,private', 'blob:private', 'https://user:private@example.com/a.png', `https://example.com/${'a'.repeat(5000)}.png`]
    const context = buildCanvasAgentContext(contents.map((content, i) => ({ id: `n${i}`, type: 'image', data: { content } })), [])
    expect(context.nodes.every(node => node.content === '')).toBe(true)
    expect(JSON.stringify(context)).not.toContain('private')
  })
  it('detects meaningful collaborator changes while ignoring selection and transient display state', () => {
    const node = { id: 'n', type: 'text', position: { x: 0, y: 0 }, data: { content: 'a' } }
    expect(canvasAgentNodeFingerprint({ ...node, selected: true, data: { ...node.data, progress: 20 } })).toBe(canvasAgentNodeFingerprint(node))
    expect(canvasAgentNodeFingerprint({ ...node, data: { content: 'b' } })).not.toBe(canvasAgentNodeFingerprint(node))
  })
  it('recognizes music results stored in the existing task fields', () => {
    const context = buildCanvasAgentContext([{ id: 'music', type: 'music', data: { musicGenInfo: { status: 'completed', musicUrls: ['https://example.com/song.mp3'] } } }], [])
    expect(context.nodes[0]).toMatchObject({ content: 'https://example.com/song.mp3', status: 'completed' })
  })
})

it('reserves context for unselected mentions in prompt order without changing selection', () => {
  const nodes = Array.from({ length: 140 }, (_, i) => ({ id: 'n' + i, type: 'text', selected: i < 3, data: { content: '文'.repeat(5000) } }))
  const mentions = [{ token: '@图片1', nodeId: 'img' }, { token: '@文本1', nodeId: 'n139' }]
  const context = buildCanvasAgentContext([...nodes, { id: 'img', type: 'image', data: { resultUrl: 'https://example.org/a.png' } }], [], mentions)
  expect(context.mentions).toEqual(mentions)
  expect(context.nodes.slice(0, 2).map(n => n.id)).toEqual(['img', 'n139'])
  expect(context.nodes[0].content).toBe('https://example.org/a.png')
  expect(context.nodes[1].content).toHaveLength(4000)
  expect(context.selectedNodeIds).toEqual(['n0', 'n1', 'n2'])
  expect(() => buildCanvasAgentContext(nodes, [], mentions)).toThrow('已失效')
})
