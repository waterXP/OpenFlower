import { ref, type Ref } from 'vue'
import type { Edge, Node } from '@vue-flow/core'

type XY = { x: number; y: number }
export type CanvasNodeDataFields = Partial<{ title: string; content: string }>

export type CanvasUndoCommand =
  | { type: 'node.move'; nodeId: string; before: XY; after: XY }
  | { type: 'node.data'; nodeId: string; before: CanvasNodeDataFields; after: CanvasNodeDataFields }
  | { type: 'edge.add'; edge: Edge }
  | { type: 'edge.remove'; edge: Edge }
  | { type: 'node.add'; node: Node }
  | { type: 'node.remove'; node: Node; edges: Edge[] }

type CanvasUndoEntry = { commands: CanvasUndoCommand[]; ts: number }

type UndoDeps = {
  nodes: Ref<Node[]>
  edges: Ref<Edge[]>
  graph: {
    addNodes: (nodes: Node[]) => void
    addEdges: (edges: Edge[]) => void
    removeNodesByIds: (ids: string[]) => void
    removeEdgeById: (id: string) => void
    setNodes: (nodes: Node[]) => void
  }
  safeSendCanvasCollabEvent: (type: string, payload: any) => boolean
  updateNodeInternals?: (ids: string[]) => void
  afterApply?: (reason: string, ids?: string[]) => void
  message?: { warning?: (msg: string) => void } | null
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

function toNumber(value: any) {
  const n = Number(value || 0)
  return Number.isFinite(n) ? n : 0
}

function sameXY(a: XY, b: XY) {
  return toNumber(a?.x) === toNumber(b?.x) && toNumber(a?.y) === toNumber(b?.y)
}

/** Only user-facing text fields can be restored; runtime/task state is never part of this command. */
function normalizeNodeDataCommand(command: Extract<CanvasUndoCommand, { type: 'node.data' }>) {
  const nodeId = String(command.nodeId || '')
  if (!nodeId || !command.before || !command.after) return null
  const before: CanvasNodeDataFields = {}
  const after: CanvasNodeDataFields = {}
  for (const key of ['title', 'content'] as const) {
    if (!Object.prototype.hasOwnProperty.call(command.after, key)) continue
    const previous = command.before[key] ?? ''
    const next = command.after[key]
    if (typeof previous !== 'string' || typeof next !== 'string') return null
    if (previous === next) continue
    before[key] = previous
    after[key] = next
  }
  return Object.keys(after).length ? { type: 'node.data' as const, nodeId, before, after } : null
}

const ACTIVE_TASK_STATUSES = new Set([
  'created',
  'creating',
  'init',
  'pending',
  'queued',
  'processing',
  'running',
  'started',
  'starting',
  'submitted',
  'uploading',
])

function hasActiveStatus(value: any) {
  const status = String(value || '').trim().toLowerCase()
  return !!status && ACTIVE_TASK_STATUSES.has(status)
}

export function isUndoProtectedNode(node: any) {
  const d = node?.data || {}
  const musicInfo = d.musicGenInfo || {}
  const hdInfo = d.videoHdInfo || {}
  // Older canvases kept _pendingResume after a rejected image submission with no task to resume.
  const rejectedImage = node?.type === 'image' && d.isLoading === false && d.error && !d.imgTaskId && !d.imgDbId
  return !!(
    d.isLoading ||
    d.uploading ||
    (d._pendingResume && !rejectedImage) ||
    hasActiveStatus(d.status) ||
    hasActiveStatus(d.state) ||
    hasActiveStatus(d.segStatus) ||
    hasActiveStatus(d.upscaleStatus) ||
    hasActiveStatus(musicInfo.status) ||
    hasActiveStatus(hdInfo.status)
  )
}

export function useCanvasUndoCommands(deps: UndoDeps) {
  const undoPast = ref([]) as Ref<CanvasUndoEntry[]>
  const undoFuture = ref([]) as Ref<CanvasUndoEntry[]>
  const applyingUndo = ref(false)

  function warnProtected() {
    try { deps.message?.warning?.('运行中的任务节点不会被撤回') } catch {}
  }

  function warnSyncing() {
    try { deps.message?.warning?.('画布还在同步中，请稍后再操作') } catch {}
  }

  function warnDataChanged() {
    try { deps.message?.warning?.('节点文字已被修改，本次撤销或重做已跳过，避免覆盖新的内容') } catch {}
  }

  function sendCollab(type: string, payload: any) {
    try { return !!deps.safeSendCanvasCollabEvent(type, payload) } catch { return false }
  }

  function getNode(id: string) {
    return (deps.nodes.value as any[]).find((n: any) => String(n?.id || '') === String(id || '')) as any
  }

  function getEdge(id: string) {
    return (deps.edges.value as any[]).find((e: any) => String(e?.id || '') === String(id || '')) as any
  }

  function commandTouchesProtectedNode(command: CanvasUndoCommand) {
    if (command.type === 'node.move' || command.type === 'node.data') return isUndoProtectedNode(getNode(command.nodeId))
    if (command.type === 'node.add') return isUndoProtectedNode(getNode(String((command.node as any)?.id || ''))) || isUndoProtectedNode(command.node)
    if (command.type === 'node.remove') return isUndoProtectedNode(getNode(String((command.node as any)?.id || ''))) || isUndoProtectedNode(command.node)
    const edge = command.edge as any
    const source = getNode(String(edge?.source || ''))
    const target = getNode(String(edge?.target || ''))
    return isUndoProtectedNode(source) || isUndoProtectedNode(target)
  }

  function filterSafeCommands(commands: CanvasUndoCommand[]) {
    return commands.filter((command) => !commandTouchesProtectedNode(command))
  }

  function record(commands: CanvasUndoCommand[] | CanvasUndoCommand | null | undefined) {
    if (applyingUndo.value) return
    const input = Array.isArray(commands) ? commands : (commands ? [commands] : [])
    const list = input.flatMap<CanvasUndoCommand>((command) => {
      if (command.type !== 'node.data') return [command]
      const normalized = normalizeNodeDataCommand(command)
      return normalized ? [normalized] : []
    })
    const safe = filterSafeCommands(list)
    if (!safe.length) {
      if (list.length) warnProtected()
      return
    }
    undoPast.value.push({ commands: clone(safe), ts: Date.now() })
    undoFuture.value = []
  }

  function recordNodeMove(nodeId: string, before: XY, after: XY) {
    const id = String(nodeId || '')
    if (!id || sameXY(before, after)) return
    record({ type: 'node.move', nodeId: id, before: { x: toNumber(before.x), y: toNumber(before.y) }, after: { x: toNumber(after.x), y: toNumber(after.y) } })
  }

  function recordNodeData(nodeId: string, before: CanvasNodeDataFields, after: CanvasNodeDataFields) {
    record({ type: 'node.data', nodeId, before, after })
  }

  function recordNodeAdd(node: any) {
    if (!node?.id) return
    record({ type: 'node.add', node: clone(node) })
  }

  function recordNodeRemove(node: any, relatedEdges: any[] = []) {
    if (!node?.id) return
    record({ type: 'node.remove', node: clone(node), edges: clone(relatedEdges || []) })
  }

  function recordEdgeAdd(edge: any) {
    if (!edge?.id) return
    record({ type: 'edge.add', edge: clone(edge) })
  }

  function recordEdgeRemove(edge: any) {
    if (!edge?.id) return
    record({ type: 'edge.remove', edge: clone(edge) })
  }

  function applyNodePosition(id: string, position: XY) {
    const node = getNode(id)
    if (!node) return false
    if (isUndoProtectedNode(node)) {
      warnProtected()
      return false
    }
    if (!sendCollab('node_move', { id, x: toNumber(position.x), y: toNumber(position.y), immediate: true })) {
      warnSyncing()
      return false
    }
    const nextNodes = (deps.nodes.value as any[]).map((n: any) => {
      if (String(n?.id || '') !== String(id)) return n
      return { ...n, position: { x: toNumber(position.x), y: toNumber(position.y) } }
    }) as any
    deps.graph.setNodes(nextNodes)
    try { deps.updateNodeInternals?.([id]) } catch {}
    return true
  }

  function applyNodeData(command: Extract<CanvasUndoCommand, { type: 'node.data' }>, direction: 'undo' | 'redo') {
    const normalized = normalizeNodeDataCommand(command)
    if (!normalized) return false
    const node = getNode(normalized.nodeId)
    if (!node) return false
    if (isUndoProtectedNode(node)) {
      warnProtected()
      return false
    }
    const expected = direction === 'undo' ? normalized.after : normalized.before
    const patch = direction === 'undo' ? normalized.before : normalized.after
    const keys = Object.keys(patch) as Array<keyof CanvasNodeDataFields>
    if (keys.some(key => (node.data?.[key] ?? '') !== expected[key])) {
      warnDataChanged()
      return false
    }
    if (!sendCollab('node_update', { id: normalized.nodeId, patch: { data: { ...patch } } })) {
      warnSyncing()
      return false
    }
    // Merge into the live graph after acceptance, never restore the recorded full node or canvas.
    const nextNodes = (deps.nodes.value as any[]).map((current: any) => {
      if (String(current?.id || '') !== normalized.nodeId) return current
      return { ...current, data: { ...(current.data || {}), ...patch } }
    }) as any
    deps.graph.setNodes(nextNodes)
    try { deps.updateNodeInternals?.([normalized.nodeId]) } catch {}
    return true
  }

  function applyEdgeAdd(edge: any) {
    const id = String(edge?.id || '')
    if (!id || getEdge(id)) return false
    const source = getNode(String(edge?.source || ''))
    const target = getNode(String(edge?.target || ''))
    if (!source || !target || isUndoProtectedNode(source) || isUndoProtectedNode(target)) {
      warnProtected()
      return false
    }
    if (!sendCollab('edge_add', { edge: clone(edge) })) {
      warnSyncing()
      return false
    }
    deps.graph.addEdges([clone(edge)] as any)
    return true
  }

  function applyEdgeRemove(edge: any) {
    const id = String(edge?.id || '')
    if (!id || !getEdge(id)) return false
    const source = getNode(String(edge?.source || ''))
    const target = getNode(String(edge?.target || ''))
    if (isUndoProtectedNode(source) || isUndoProtectedNode(target)) {
      warnProtected()
      return false
    }
    if (!sendCollab('edge_remove', { id })) {
      warnSyncing()
      return false
    }
    deps.graph.removeEdgeById(id)
    return true
  }

  function applyNodeAdd(node: any, relatedEdges: any[] = []) {
    const id = String(node?.id || '')
    if (!id || getNode(id)) return false
    if (isUndoProtectedNode(node)) {
      warnProtected()
      return false
    }
    if (!sendCollab('node_add', { id, node: clone(node) })) {
      warnSyncing()
      return false
    }
    deps.graph.addNodes([clone(node)] as any)
    const existingNodeIds = new Set((deps.nodes.value as any[]).map((n: any) => String(n?.id || '')))
    const edgesToAdd = (relatedEdges || []).filter((e: any) => {
      const eid = String(e?.id || '')
      return eid && !getEdge(eid) && existingNodeIds.has(String(e?.source || '')) && existingNodeIds.has(String(e?.target || ''))
    })
    if (edgesToAdd.length) {
      const persistedEdges: any[] = []
      for (const edge of edgesToAdd) {
        if (sendCollab('edge_add', { edge: clone(edge) })) persistedEdges.push(clone(edge))
      }
      if (persistedEdges.length) deps.graph.addEdges(persistedEdges as any)
    }
    try { deps.updateNodeInternals?.([id]) } catch {}
    return true
  }

  function applyNodeRemove(node: any) {
    const id = String(node?.id || '')
    const current = id ? getNode(id) : null
    if (!id || !current) return false
    if (isUndoProtectedNode(current)) {
      warnProtected()
      return false
    }
    if (!sendCollab('node_remove', { id })) {
      warnSyncing()
      return false
    }
    deps.graph.removeNodesByIds([id])
    return true
  }

  function applyCommand(command: CanvasUndoCommand, direction: 'undo' | 'redo') {
    if (command.type === 'node.move') return applyNodePosition(command.nodeId, direction === 'undo' ? command.before : command.after)
    if (command.type === 'node.data') return applyNodeData(command, direction)
    if (command.type === 'edge.add') return direction === 'undo' ? applyEdgeRemove(command.edge) : applyEdgeAdd(command.edge)
    if (command.type === 'edge.remove') return direction === 'undo' ? applyEdgeAdd(command.edge) : applyEdgeRemove(command.edge)
    if (command.type === 'node.add') return direction === 'undo' ? applyNodeRemove(command.node) : applyNodeAdd(command.node)
    if (command.type === 'node.remove') return direction === 'undo' ? applyNodeAdd(command.node, command.edges) : applyNodeRemove(command.node)
    return false
  }

  function getTouchedIds(commands: CanvasUndoCommand[]) {
    const ids = new Set<string>()
    for (const command of commands) {
      if (command.type === 'node.move' || command.type === 'node.data') ids.add(command.nodeId)
      else if (command.type === 'node.add' || command.type === 'node.remove') ids.add(String((command.node as any)?.id || ''))
      else {
        ids.add(String((command.edge as any)?.source || ''))
        ids.add(String((command.edge as any)?.target || ''))
      }
    }
    return Array.from(ids).filter(Boolean)
  }

  function applyEntry(entry: CanvasUndoEntry, direction: 'undo' | 'redo') {
    applyingUndo.value = true
    const applied = new Set<CanvasUndoCommand>()
    try {
      const list = direction === 'undo' ? entry.commands.slice().reverse() : entry.commands.slice()
      for (const command of list) {
        if (applyCommand(command, direction)) applied.add(command)
      }
    } finally {
      applyingUndo.value = false
    }
    const completed = entry.commands.filter(command => applied.has(command))
    const skipped = entry.commands.filter(command => !applied.has(command))
    if (completed.length) {
      try { deps.afterApply?.(`undo-${direction}`, getTouchedIds(completed)) } catch {}
    }
    return { completed, skipped }
  }

  function undoCanvas() {
    const entry = undoPast.value.pop()
    if (!entry) return
    const { completed, skipped } = applyEntry(entry, 'undo')
    if (skipped.length) undoPast.value.push({ ...entry, commands: skipped })
    if (completed.length) undoFuture.value.push({ ...entry, commands: completed })
  }

  function redoCanvas() {
    const entry = undoFuture.value.pop()
    if (!entry) return
    const { completed, skipped } = applyEntry(entry, 'redo')
    if (skipped.length) undoFuture.value.push({ ...entry, commands: skipped })
    if (completed.length) undoPast.value.push({ ...entry, commands: completed })
  }

  function clearUndoHistory() {
    undoPast.value = []
    undoFuture.value = []
  }

  return {
    undoPast,
    undoFuture,
    applyingUndo,
    isUndoProtectedNode,
    record,
    recordNodeMove,
    recordNodeData,
    recordNodeAdd,
    recordNodeRemove,
    recordEdgeAdd,
    recordEdgeRemove,
    undoCanvas,
    redoCanvas,
    clearUndoHistory,
  }
}
