import { describe, expect, it, vi } from 'vitest'
import { shallowRef, watch } from 'vue'
import { createCanvasAgentExecutor, type CanvasAgentDependencies, type CanvasAgentNode, type CanvasAgentExecutionOptions, validateCanvasAgentAction } from '../src/views/canvas/agent/canvasAgentCommands'
import { mentionedMaterials } from '../src/views/canvas/agent/canvasAgentMentions'
import { buildCanvasAgentVideoRequest } from '../src/views/canvas/agent/canvasAgentVideo'
import { createCanvasAgentNodeHandler } from '../src/views/canvas/agent/canvasAgentNode'

const scope: CanvasAgentExecutionOptions = { userId: 'user-1', canvasId: 'canvas-1', runId: 'run-1' }

function fixture() {
  const state = { userId: 'user-1', canvasId: 'canvas-1', editable: true, syncReady: true }
  const nodes = new Map<string, CanvasAgentNode>([
    ['image-1', { id: 'image-1', type: 'image', position: { x: 10, y: 20 }, data: { title: '原图', content: 'https://example.com/a.png' } }],
    ['text-1', { id: 'text-1', type: 'text', data: { content: '原始提示词' } }],
  ])
  const locked = new Set<string>()
  const deps: CanvasAgentDependencies = {
    getState: () => state,
    getNode: id => nodes.get(id),
    isNodeLocked: id => locked.has(id),
    createNode: vi.fn((input, context) => {
      context.assertCurrent()
      const id = `actual-${nodes.size}`
      nodes.set(id, { id, type: input.nodeType, data: { title: input.title, content: input.content }, position: { x: input.x || 0, y: input.y || 0 } })
      return id
    }),
    updateNode: vi.fn((id, patch, context) => { context.assertCurrent(); Object.assign(nodes.get(id)!.data!, patch) }),
    moveNode: vi.fn((id, position, context) => { context.assertCurrent(); nodes.get(id)!.position = position }),
    connectNodes: vi.fn((_source, _target, context) => { context.assertCurrent() }),
    deleteNode: vi.fn((id, context) => { context.assertCurrent(); nodes.delete(id) }),
    generate: vi.fn((_id, _input, context) => { context.assertCurrent(); return { taskId: 'task-1' } }),
    selectNodes: vi.fn((_ids, context) => { context.assertCurrent() }),
  }
  const executor = createCanvasAgentExecutor(deps)
  return { executor, deps, state, nodes, locked }
}

describe('canvas Agent node creation', () => {
  const actions = [
    { id: 'create', type: 'create_node', nodeId: 'draft', nodeType: 'video' },
    { id: 'generate', type: 'generate', nodeId: 'draft', prompt: '安静的咖啡馆' },
  ]

  it('waits for the canvas update before looking up and generating on the new video node', async () => {
    const { executor, deps, nodes } = fixture()
    // Vue Flow indexes nodes when the parent passes down its updated node list.
    const added = shallowRef<CanvasAgentNode>()
    watch(added, node => { if (node) nodes.set(node.id, node) }, { once: true })
    const onCreated = vi.fn()
    deps.createNode = createCanvasAgentNodeHandler({
      create: input => {
        added.value = { id: 'video-1', type: input.nodeType }
        return added.value.id
      },
      findNode: deps.getNode,
      onCreated,
    })
    const report = await executor.execute(actions, scope)
    expect(report.results.map(result => result.status)).toEqual(['success', 'success'])
    expect(onCreated).toHaveBeenCalledWith('video-1')
    expect(deps.generate).toHaveBeenCalledExactlyOnceWith('video-1', { prompt: '安静的咖啡馆' }, expect.any(Object))
  })

  it('skips generation if the canvas rolled back the node but returned its ID', async () => {
    const { executor, deps } = fixture()
    const onCreated = vi.fn()
    deps.createNode = createCanvasAgentNodeHandler({ create: () => 'rolled-back', findNode: deps.getNode, onCreated })
    const report = await executor.execute(actions, scope)
    expect(report.results.map(result => result.status)).toEqual(['error', 'skipped'])
    expect(report.results[0].message).toContain('重新发送')
    expect(report.nodeIdMap).toEqual({})
    expect(onCreated).not.toHaveBeenCalled()
    expect(deps.generate).not.toHaveBeenCalled()
  })

  it.each(['switch', 'stop'])('does not register the new node after a %s during the update', async action => {
    const { executor, deps, state, nodes } = fixture()
    const controller = new AbortController()
    const onCreated = vi.fn()
    deps.createNode = createCanvasAgentNodeHandler({
      create: () => {
        nodes.set('video-1', { id: 'video-1', type: 'video' })
        queueMicrotask(() => {
          if (action === 'switch') state.canvasId = 'canvas-2'
          else controller.abort()
        })
        return 'video-1'
      },
      findNode: deps.getNode,
      onCreated,
    })
    const report = await executor.execute(actions, { ...scope, signal: controller.signal })
    expect(report.status).toBe(action === 'switch' ? 'failed' : 'stopped')
    expect(report.nodeIdMap).toEqual({})
    expect(onCreated).not.toHaveBeenCalled()
    expect(deps.generate).not.toHaveBeenCalled()
  })
})

describe('canvas Agent command execution', () => {
  it('maps a proposed node ID to its actual ID across actions and later tool rounds', async () => {
    const { executor, deps } = fixture()
    const first = await executor.execute([
      { id: 'create', type: 'create_node', nodeId: 'proposed', nodeType: 'image', title: '分镜' },
      { id: 'connect', type: 'connect_nodes', source: 'text-1', target: 'proposed' },
      { id: 'generate', type: 'generate', nodeId: 'proposed', prompt: '雨夜街景' },
    ], scope)
    expect(first.status).toBe('completed')
    expect(first.nodeIdMap).toEqual({ proposed: 'actual-2' })
    expect(deps.connectNodes).toHaveBeenCalledWith('text-1', 'actual-2', expect.any(Object))
    expect(deps.generate).toHaveBeenCalledWith('actual-2', { prompt: '雨夜街景' }, expect.any(Object))
    expect(first.results[2]).toMatchObject({ status: 'success', nodeId: 'actual-2', data: { taskId: 'task-1' } })
    const second = await executor.execute([{ id: 'read', type: 'read_node', nodeId: 'proposed' }], scope)
    expect(second.results[0].nodeId).toBe('actual-2')
  })

  it('does not submit generation twice for replayed or concurrent copies of an action', async () => {
    const { executor, deps } = fixture()
    const actions = [{ id: 'generate', type: 'generate', nodeId: 'image-1', prompt: '日落' }]
    const [first, second] = await Promise.all([executor.execute(actions, scope), executor.execute(actions, scope)])
    expect(deps.generate).toHaveBeenCalledTimes(1)
    expect(second.results).toEqual(first.results)
    await executor.execute(actions, { ...scope, runId: 'run-2' })
    expect(deps.generate).toHaveBeenCalledTimes(2)
  })

  it('rejects reuse of an action ID with changed parameters without replacing the previous record', async () => {
    const { executor, deps } = fixture()
    const action = { id: 'generate', type: 'generate', nodeId: 'image-1', prompt: '日落' }
    await executor.execute([action], scope)
    const changed = await executor.execute([{ ...action, prompt: '日出' }], scope)
    expect(changed.status).toBe('failed')
    expect(changed.results[0].message).toContain('不同参数')
    await executor.execute([action], scope)
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })

  it('keeps a possibly accepted generation failure in the replay ledger', async () => {
    const { executor, deps } = fixture()
    deps.generate = vi.fn(async () => { throw new Error('提交结果未知') })
    const actions = [{ id: 'generate', type: 'generate', nodeId: 'image-1', prompt: '海报' }]
    const first = await executor.execute(actions, scope)
    const replay = await executor.execute(actions, scope)
    expect(first.status).toBe('failed')
    expect(replay.results).toEqual(first.results)
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })

  it('separates aliases and idempotency by user and canvas as well as run', async () => {
    const { executor, deps, state } = fixture()
    const actions = [{ id: 'generate', type: 'generate', nodeId: 'image-1', prompt: '海报' }]
    await executor.execute(actions, scope)
    state.canvasId = 'canvas-2'
    await executor.execute(actions, { ...scope, canvasId: 'canvas-2' })
    state.userId = 'user-2'
    await executor.execute(actions, { ...scope, userId: 'user-2', canvasId: 'canvas-2' })
    expect(deps.generate).toHaveBeenCalledTimes(3)
  })

  it('blocks writes on a read-only canvas but permits safe reads', async () => {
    const { executor, deps, state } = fixture()
    state.editable = false
    const write = await executor.execute([{ id: 'move', type: 'move_node', nodeId: 'image-1', x: 0, y: 0 }], scope)
    expect(write.status).toBe('failed')
    expect(deps.moveNode).not.toHaveBeenCalled()
    const read = await executor.execute([{ id: 'read', type: 'read_node', nodeId: 'image-1' }], scope)
    expect(read.results[0].status).toBe('success')
  })

  it('requires synchronization and does not call adapters on a mismatched canvas', async () => {
    const { executor, deps, state } = fixture()
    state.syncReady = false
    const pending = await executor.execute([{ id: 'delete', type: 'delete_node', nodeId: 'image-1' }], scope)
    expect(pending.results[0].message).toContain('同步')
    state.syncReady = true
    state.canvasId = 'different-canvas'
    const switched = await executor.execute([{ id: 'create', type: 'create_node', nodeId: 'new', nodeType: 'note' }], scope)
    expect(switched.results[0].message).toContain('已切换')
    expect(deps.deleteNode).not.toHaveBeenCalled()
    expect(deps.createNode).not.toHaveBeenCalled()
  })

  it('reports a completed action and stops remaining actions after a canvas switch', async () => {
    const { executor, deps, state } = fixture()
    deps.moveNode = vi.fn(() => { state.canvasId = 'canvas-2' })
    const result = await executor.execute([
      { id: 'move', type: 'move_node', nodeId: 'image-1', x: 0, y: 0 },
      { id: 'update', type: 'update_node', nodeId: 'text-1', content: '新的提示词' },
      { id: 'delete', type: 'delete_node', nodeId: 'image-1' },
    ], scope)
    expect(result.status).toBe('failed')
    expect(result.results.map(item => item.status)).toEqual(['success', 'error', 'skipped'])
    expect(deps.updateNode).not.toHaveBeenCalled()
    expect(deps.deleteNode).not.toHaveBeenCalled()
  })

  it('lets async adapters reject a write if the user switches canvases while awaiting', async () => {
    const { executor, deps, state } = fixture()
    const actualWrite = vi.fn()
    deps.updateNode = vi.fn(async (_id, _patch, context) => {
      await Promise.resolve()
      state.canvasId = 'canvas-2'
      context.assertCurrent()
      actualWrite()
    })
    const result = await executor.execute([{ id: 'update', type: 'update_node', nodeId: 'text-1', content: '新内容' }], scope)
    expect(result.status).toBe('failed')
    expect(actualWrite).not.toHaveBeenCalled()
  })

  it('stops a queued batch before the first action and stops after a completed action', async () => {
    const { executor, deps } = fixture()
    const before = new AbortController()
    before.abort()
    const actions = [
      { id: 'move', type: 'move_node', nodeId: 'image-1', x: 0, y: 0 },
      { id: 'delete', type: 'delete_node', nodeId: 'image-1' },
    ]
    const untouched = await executor.execute(actions, { ...scope, signal: before.signal })
    expect(untouched.status).toBe('stopped')
    expect(untouched.results.map(item => item.status)).toEqual(['skipped', 'skipped'])
    expect(deps.moveNode).not.toHaveBeenCalled()
    const after = new AbortController()
    deps.moveNode = vi.fn(() => { after.abort() })
    const partial = await executor.execute(actions, { ...scope, signal: after.signal })
    expect(partial.status).toBe('stopped')
    expect(partial.results.map(item => item.status)).toEqual(['success', 'skipped'])
    expect(deps.deleteNode).not.toHaveBeenCalled()
  })

  it('reports partial completion and does not roll back other edits after a failure', async () => {
    const { executor, deps, nodes } = fixture()
    deps.connectNodes = vi.fn(() => { throw new Error('连线失败') })
    const report = await executor.execute([
      { id: 'update', type: 'update_node', nodeId: 'text-1', content: '已完成的改动' },
      { id: 'connect', type: 'connect_nodes', source: 'text-1', target: 'image-1' },
      { id: 'generate', type: 'generate', nodeId: 'image-1', prompt: '不可执行' },
    ], scope)
    expect(report.status).toBe('failed')
    expect(report.results.map(item => item.status)).toEqual(['success', 'error', 'skipped'])
    expect(nodes.get('text-1')!.data!.content).toBe('已完成的改动')
    expect(deps.generate).not.toHaveBeenCalled()
  })

  it.each([
    { isLoading: true }, { uploading: true }, { _pendingResume: true },
    { status: 'PROCESSING' }, { segStatus: 'pending' }, { upscaleStatus: 'queued' },
    { musicGenInfo: { status: 'running' } }, { musicGenInfo: { status: 'submitting' } }, { videoHdInfo: { status: 'submitted' } },
  ])('protects busy nodes from mutation: %j', async (busy) => {
    const { executor, deps, nodes } = fixture()
    Object.assign(nodes.get('image-1')!.data!, busy)
    const report = await executor.execute([{ id: 'delete', type: 'delete_node', nodeId: 'image-1' }], scope)
    expect(report.results[0].message).toContain('仍在运行')
    expect(deps.deleteNode).not.toHaveBeenCalled()
  })

  it('protects locked nodes and busy upstream nodes but still allows selection and status reads', async () => {
    const { executor, deps, nodes, locked } = fixture()
    locked.add('image-1')
    expect((await executor.execute([{ id: 'move', type: 'move_node', nodeId: 'image-1', x: 0, y: 0 }], scope)).status).toBe('failed')
    nodes.get('text-1')!.data!.isLoading = true
    expect((await executor.execute([{ id: 'connect', type: 'connect_nodes', source: 'text-1', target: 'image-1' }], scope)).status).toBe('failed')
    const read = await executor.execute([
      { id: 'status', type: 'get_status', nodeId: 'text-1' },
      { id: 'select', type: 'select_nodes', nodeIds: ['text-1', 'image-1', 'text-1'] },
    ], scope)
    expect(read.results[0].data!.busy).toBe(true)
    expect(deps.selectNodes).toHaveBeenCalledWith(['text-1', 'image-1'], expect.any(Object))
    expect(deps.moveNode).not.toHaveBeenCalled()
    expect(deps.connectNodes).not.toHaveBeenCalled()
  })

  it('checks callback-specific protection and actual node types', async () => {
    const { executor, deps, nodes } = fixture()
    deps.assertWritable = vi.fn(() => { throw new Error('管理员限制') })
    expect((await executor.execute([{ id: 'delete', type: 'delete_node', nodeId: 'image-1' }], scope)).results[0].message).toBe('管理员限制')
    deps.assertWritable = undefined
    nodes.set('note-1', { id: 'note-1', type: 'note', data: {} })
    const unsupported = await executor.execute([{ id: 'generate', type: 'generate', nodeId: 'note-1', prompt: 'test' }], scope)
    expect(unsupported.results[0].message).toContain('不支持生成')
    expect(deps.generate).not.toHaveBeenCalled()
  })

  it('does not expose arbitrary node data, credentials, raw errors or generation options', async () => {
    const { executor, nodes } = fixture()
    Object.assign(nodes.get('image-1')!.data!, { apiKey: 'secret', token: 'secret', privateData: { value: 'secret' }, error: { message: 'secret' }, imgGenInfo: { secret: 'secret' }, progress: 50 })
    const result = await executor.execute([{ id: 'read', type: 'read_node', nodeId: 'image-1' }, { id: 'status', type: 'get_status', nodeId: 'image-1' }], scope)
    expect(result.results[0].data).toEqual({ id: 'image-1', type: 'image', title: '原图', content: 'https://example.com/a.png', position: { x: 10, y: 20 }, busy: false, progress: 50 })
    expect(JSON.stringify(result)).not.toContain('secret')
    expect(result.results[1].data).not.toHaveProperty('content')
  })

  it('only sends the permitted title/content patch and preserves other live node data', async () => {
    const { executor, deps, nodes } = fixture()
    nodes.get('text-1')!.data!.collaboratorField = 'keep'
    await executor.execute([{ id: 'update', type: 'update_node', nodeId: 'text-1', content: '更新' }], scope)
    expect(deps.updateNode).toHaveBeenCalledWith('text-1', { content: '更新' }, expect.any(Object))
    expect(nodes.get('text-1')!.data!.collaboratorField).toBe('keep')
  })

  it('does not reuse an existing node as a supposedly new node or read a missing node', async () => {
    const { executor, deps } = fixture()
    const duplicate = await executor.execute([{ id: 'create', type: 'create_node', nodeId: 'image-1', nodeType: 'image' }], scope)
    expect(duplicate.results[0].message).toContain('已存在')
    const missing = await executor.execute([{ id: 'read', type: 'read_node', nodeId: 'missing' }], scope)
    expect(missing.results[0].message).toContain('不存在')
    expect(deps.createNode).not.toHaveBeenCalled()
  })

  it('captures queued instructions at call time and never dispatches a later caller mutation', async () => {
    const { executor, deps } = fixture()
    const action = { id: 'generate', type: 'generate', nodeId: 'image-1', prompt: '原始请求' }
    const pending = executor.execute([action], scope)
    action.prompt = '被替换'
    await pending
    expect(deps.generate).toHaveBeenCalledWith('image-1', { prompt: '原始请求' }, expect.any(Object))
  })
})

describe('canvas Agent action validation', () => {
  it.each([
    { id: 'a', type: 'update_node', nodeId: 'image-1', content: 'https://example.com/a.png', data: { isLoading: false } },
    { id: 'a', type: 'generate', nodeId: 'image-1', prompt: 'p', apiKey: 'secret' },
    { id: 'a', type: 'replace_snapshot', state: {} },
    { id: 'a', type: 'create_node', nodeId: 'new', nodeType: 'script' },
    { id: 'a', type: 'create_node', nodeId: 'new', nodeType: 'image', content: 'javascript:alert(1)' },
    { id: 'a', type: 'create_node', nodeId: 'new', nodeType: 'image', content: 'https://user:pass@example.com/x' },
    { id: 'a', type: 'generate', nodeId: 'image-1', prompt: ' ' },
    { id: 'a', type: 'update_node', nodeId: 'image-1' },
    { id: 'a', type: 'move_node', nodeId: 'image-1', x: NaN, y: 0 },
    { id: 'a', type: 'move_node', nodeId: 'image-1', x: 2_000_000, y: 0 },
    { id: 'a', type: 'select_nodes', nodeIds: ['ok', {}] },
  ])('rejects unsupported, unsafe or unbounded fields: %j', async (action) => {
    expect(() => validateCanvasAgentAction(action)).toThrow()
    const { executor, deps } = fixture()
    const report = await executor.execute([action], scope)
    expect(report.status).toBe('failed')
    expect(deps.generate).not.toHaveBeenCalled()
    expect(deps.createNode).not.toHaveBeenCalled()
    expect(deps.updateNode).not.toHaveBeenCalled()
    expect(deps.moveNode).not.toHaveBeenCalled()
  })

  it('rejects unsafe media replacement using the existing node type', async () => {
    const { executor, deps } = fixture()
    const result = await executor.execute([{ id: 'replace', type: 'update_node', nodeId: 'image-1', content: 'data:text/html,evil' }], scope)
    expect(result.status).toBe('failed')
    expect(deps.updateNode).not.toHaveBeenCalled()
  })

  it('rejects an oversized batch before making any change', async () => {
    const { executor, deps } = fixture()
    const actions = Array.from({ length: 51 }, (_, i) => ({ id: `a-${i}`, type: 'move_node', nodeId: 'image-1', x: i, y: 0 }))
    const result = await executor.execute(actions, scope)
    expect(result.results).toHaveLength(51)
    expect(result.results[0].status).toBe('error')
    expect(result.results.slice(1).every(item => item.status === 'skipped')).toBe(true)
    expect(deps.moveNode).not.toHaveBeenCalled()
  })
})

describe('canvas Agent semantic generation replay protection', () => {
  it('reuses the same request under a new action ID even while the original task is busy', async () => {
    const { executor, deps, nodes } = fixture()
    nodes.get('image-1')!.data!.imgGenInfo = { mode: 'image-model' }
    deps.generate = vi.fn((id) => { nodes.get(id)!.data!.isLoading = true; return { taskId: 'already-submitted' } })
    const first = { id: 'first', type: 'generate', nodeId: 'image-1', prompt: '同一个创意' }
    await executor.execute([first], scope)
    const repeated = await executor.execute([{ ...first, id: 'new-action-id' }], scope)
    expect(repeated.status).toBe('completed')
    expect(repeated.results[0]).toMatchObject({ actionId: 'new-action-id', status: 'success', nodeId: 'image-1', data: { taskId: 'already-submitted', reusedActionId: 'first' } })
    expect(repeated.results[0].message).toContain('未重复生成')
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['image', 'imgGenInfo', 'mode', 'image-model'],
    ['video', 'videoGenInfo', 'mode', 'video-model'],
    ['text', 'llmInfo', 'model', 'text-model'],
    ['music', 'musicGenInfo', 'mv', 'chirp-hawk'],
  ])('resolves the current %s model when the action omits it', async (type, infoKey, modelKey, model) => {
    const { executor, deps, nodes } = fixture()
    nodes.set('target', { id: 'target', type, data: { [infoKey]: { [modelKey]: model } } })
    await executor.execute([{ id: 'implicit', type: 'generate', nodeId: 'target', prompt: '创意' }], scope)
    const result = await executor.execute([{ id: 'explicit', type: 'generate', nodeId: 'target', prompt: '创意', model }], scope)
    expect(result.results[0].data!.reusedActionId).toBe('implicit')
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })

  it('uses actual node IDs so a proposed alias cannot submit an identical task again', async () => {
    const { executor, deps } = fixture()
    const result = await executor.execute([
      { id: 'create', type: 'create_node', nodeId: 'proposal', nodeType: 'image' },
      { id: 'one', type: 'generate', nodeId: 'proposal', prompt: '场景', model: 'm' },
      { id: 'two', type: 'generate', nodeId: 'actual-2', prompt: '场景', model: 'm' },
    ], scope)
    expect(result.status).toBe('completed')
    expect(result.results[2].data!.reusedActionId).toBe('one')
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })

  it('does not resubmit an uncertain failure with a different action ID', async () => {
    const { executor, deps, nodes } = fixture()
    deps.generate = vi.fn(async () => {
      nodes.get('image-1')!.data!.isLoading = true
      throw new Error('提交超时，服务端可能已接收')
    })
    await executor.execute([{ id: 'attempt', type: 'generate', nodeId: 'image-1', prompt: '创意' }], scope)
    const retry = await executor.execute([{ id: 'retry', type: 'generate', nodeId: 'image-1', prompt: '创意' }], scope)
    expect(retry.status).toBe('failed')
    expect(retry.results[0]).toMatchObject({ actionId: 'retry', status: 'error', data: { reusedActionId: 'attempt' } })
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })

  it('remembers the effective model after the host falls back from a disabled saved model', async () => {
    const { executor, deps, nodes } = fixture()
    nodes.get('image-1')!.data!.imgGenInfo = { mode: 'disabled-model' }
    deps.generate = vi.fn(async () => {
      nodes.get('image-1')!.data!.imgGenInfo = { mode: 'enabled-model' }
      throw new Error('提交超时')
    })
    await executor.execute([{ id: 'attempt', type: 'generate', nodeId: 'image-1', prompt: '创意' }], scope)
    const retry = await executor.execute([{ id: 'retry', type: 'generate', nodeId: 'image-1', prompt: '创意', model: 'enabled-model' }], scope)
    expect(retry.results[0].data!.reusedActionId).toBe('attempt')
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })

  it('permits a different prompt or model and permits the same request in a new run', async () => {
    const { executor, deps } = fixture()
    const action = { id: 'one', type: 'generate', nodeId: 'image-1', prompt: '创意', model: 'm1' }
    await executor.execute([action], scope)
    await executor.execute([{ ...action, id: 'two', prompt: '另一创意' }], scope)
    await executor.execute([{ ...action, id: 'three', model: 'm2' }], scope)
    await executor.execute([{ ...action, id: 'four' }], { ...scope, runId: 'new-run' })
    expect(deps.generate).toHaveBeenCalledTimes(4)
  })

  it('does not treat a preflight rejection as a submitted semantic attempt', async () => {
    const { executor, deps, nodes } = fixture()
    nodes.get('image-1')!.data!.isLoading = true
    await executor.execute([{ id: 'busy', type: 'generate', nodeId: 'image-1', prompt: '创意' }], scope)
    nodes.get('image-1')!.data!.isLoading = false
    const result = await executor.execute([{ id: 'ready', type: 'generate', nodeId: 'image-1', prompt: '创意' }], scope)
    expect(result.status).toBe('completed')
    expect(result.results[0].data).not.toHaveProperty('reusedActionId')
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })

  it('checks identity before returning semantic results from a different canvas or user', async () => {
    const { executor, deps, state } = fixture()
    const action = { id: 'one', type: 'generate', nodeId: 'image-1', prompt: '创意' }
    await executor.execute([action], scope)
    state.userId = 'other-user'
    const result = await executor.execute([{ ...action, id: 'two' }], scope)
    expect(result.status).toBe('failed')
    expect(result.results[0].data).toBeUndefined()
    expect(result.results[0].message).toContain('已切换')
    expect(deps.generate).toHaveBeenCalledTimes(1)
  })
})

describe('canvas Agent safe media read results', () => {
  it.each([
    { musicUrl: 'https://example.com/result.mp3' },
    { musicUrls: ['https://example.com/result.mp3', 'https://example.com/other.mp3'] },
  ])('reads completed music from generation info without a root content field: %j', async (media) => {
    const { executor, nodes } = fixture()
    nodes.set('music', { id: 'music', type: 'music', data: { musicGenInfo: { ...media, status: 'completed' } } })
    const result = await executor.execute([
      { id: 'music-read', type: 'read_node', nodeId: 'music' },
      { id: 'music-status', type: 'get_status', nodeId: 'music' },
    ], scope)
    expect(result.results[0].data).toMatchObject({ busy: false, status: 'completed', content: 'https://example.com/result.mp3' })
    expect(result.results[1].data).toMatchObject({ busy: false, status: 'completed' })
    expect(result.results[1].data).not.toHaveProperty('content')
  })

  it.each(['data:audio/mp3;base64,secret', 'blob:https://example.com/secret', 'https://user:secret@example.com/result.mp3'])('filters music generation URLs using the media rules: %s', async (url) => {
    const { executor, nodes } = fixture()
    nodes.set('music', { id: 'music', type: 'music', data: { musicGenInfo: { musicUrls: [url], status: 'failed' } } })
    const result = await executor.execute([{ id: 'music-read', type: 'read_node', nodeId: 'music' }], scope)
    expect(result.results[0].data).toMatchObject({ busy: false, status: 'failed' })
    expect(result.results[0].data).not.toHaveProperty('content')
    expect(JSON.stringify(result)).not.toContain('secret')
  })

  it.each([
    'data:image/png;base64,secret',
    'blob:https://example.com/local-secret',
    'https://user:secret@example.com/file.png',
    'https://us%65r:s%65cret@example.com/file.mp4',
    'file:///private/secret.mp3',
    'ftp://example.com/file.png',
    '/private/local.png',
  ])('omits unsafe media URLs in read_node: %s', async (content) => {
    const { executor, nodes } = fixture()
    for (const type of ['image', 'video', 'music']) {
      nodes.set(type, { id: type, type, data: { content, private: 'secret' } })
    }
    const result = await executor.execute(['image', 'video', 'music'].map(type => ({ id: `read-${type}`, type: 'read_node', nodeId: type })), scope)
    expect(result.status).toBe('completed')
    for (const item of result.results) expect(item.data).not.toHaveProperty('content')
    expect(JSON.stringify(result)).not.toContain('secret')
  })

  it('preserves normal HTTPS media URLs and ordinary text content', async () => {
    const { executor, nodes } = fixture()
    nodes.get('text-1')!.data!.content = 'data: 是本段说明中的文字'
    const result = await executor.execute([
      { id: 'image', type: 'read_node', nodeId: 'image-1' },
      { id: 'text', type: 'read_node', nodeId: 'text-1' },
    ], scope)
    expect(result.results[0].data!.content).toBe('https://example.com/a.png')
    expect(result.results[1].data!.content).toBe('data: 是本段说明中的文字')
  })
})

it('keeps the queued bindings for a new Seedance node and uses the unconnected source material without mutating it', async () => {
  const { nodes, deps, executor } = fixture()
  const url = 'http://localhost:12002/service_file/clip.mp3'
  nodes.set('music', { id: 'music', type: 'music', data: { musicGenInfo: { musicUrls: [url] } } })
  nodes.set('note', { id: 'note', type: 'note', data: { content: '室内' } })
  nodes.set('other', { id: 'other', type: 'image', data: { title: '原图', content: 'https://example.com/wrong.png' } })
  const mentions = [
    { nodeId: 'image-1', token: '@图片1' }, { nodeId: 'music', token: '@音频1' },
    { nodeId: 'text-1', token: '@文本1' }, { nodeId: 'note', token: '@便签1' },
  ]
  const send = vi.fn()
  deps.generate = (id, input, context) => {
    const model = 'seedance-2.5'
    const payload = buildCanvasAgentVideoRequest({
      model, config: { model, id: 1, enabled: true, visible: true, displayName: model, scene: 'video', sort: 1 },
      prompt: input.prompt, resetModelParameters: true, mentioned: mentionedMaterials(context.mentions, nodeId => nodes.get(nodeId), id),
    })
    send(payload.body)
  }
  const execution = executor.execute([
    { type: 'create_node', id: 'c', nodeId: 'out', nodeType: 'video' },
    { type: 'generate', id: 'g', nodeId: 'out', prompt: '@图片1 在@便签1 跟着@音频1 舞蹈，@文本1' },
  ], { ...scope, mentions })
  mentions[0].nodeId = 'other'
  expect((await execution).status).toBe('completed')
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    images: ['https://example.com/a.png'], reference_audio_urls: [url], user_prompt: '@Image1 在室内 跟着@Audio1 舞蹈，原始提示词',
  }))
  expect(deps.connectNodes).not.toHaveBeenCalled()
  expect(deps.updateNode).not.toHaveBeenCalled()
})
