import type { CanvasAgentMention } from '@/api/canvasAgent'

/** Narrow, sequential canvas commands. Mutations belong to the existing UI/collaboration adapters. */
export type CanvasAgentNodeType = 'text' | 'image' | 'video' | 'music' | 'note'
type ActionBase = { id: string }
export type CanvasAgentAction = ActionBase & (
  | { type: 'create_node'; nodeId: string; nodeType: CanvasAgentNodeType; title?: string; content?: string; x?: number; y?: number }
  | { type: 'update_node'; nodeId: string; title?: string; content?: string }
  | { type: 'move_node'; nodeId: string; x: number; y: number }
  | { type: 'connect_nodes'; source: string; target: string }
  | { type: 'delete_node' | 'read_node' | 'get_status'; nodeId: string }
  | { type: 'generate'; nodeId: string; prompt: string; model?: string }
  | { type: 'select_nodes'; nodeIds: string[] }
)
export type CanvasAgentToolResult = {
  actionId: string
  type: string
  status: 'success' | 'error' | 'skipped'
  nodeId?: string
  message?: string
  data?: Record<string, unknown>
}
export type CanvasAgentScope = { userId: string; canvasId: string; runId: string }
export type CanvasAgentExecutionOptions = CanvasAgentScope & { signal?: AbortSignal; imageSeries?: boolean; mentions?: CanvasAgentMention[] }
export type CanvasAgentCommandContext = CanvasAgentExecutionOptions & {
  actionId: string
  /** Async adapters must call this immediately before each actual canvas write. */
  assertCurrent: () => void
}
export type CanvasAgentNode = {
  id: string
  type?: string
  position?: { x: number; y: number }
  data?: Record<string, unknown>
}
type MaybePromise<T> = T | Promise<T>
export type CanvasAgentCreateInput = Omit<Extract<CanvasAgentAction, { type: 'create_node' }>, 'id' | 'type'>
export type CanvasAgentGenerateInput = { prompt: string; model?: string }
export type CanvasAgentDependencies = {
  getState: () => { userId: string; canvasId: string; editable: boolean; syncReady: boolean }
  getNode: (id: string) => CanvasAgentNode | null | undefined
  isNodeLocked: (id: string) => boolean
  isNodeBusy?: (id: string) => boolean
  assertWritable?: (action: CanvasAgentAction, nodeIds: string[]) => void
  createNode: (input: CanvasAgentCreateInput, context: CanvasAgentCommandContext) => MaybePromise<string>
  updateNode: (id: string, patch: { title?: string; content?: string }, context: CanvasAgentCommandContext) => MaybePromise<void>
  moveNode: (id: string, position: { x: number; y: number }, context: CanvasAgentCommandContext) => MaybePromise<void>
  connectNodes: (source: string, target: string, context: CanvasAgentCommandContext) => MaybePromise<void>
  deleteNode: (id: string, context: CanvasAgentCommandContext) => MaybePromise<void>
  generate: (id: string, input: CanvasAgentGenerateInput, context: CanvasAgentCommandContext) => MaybePromise<void | { taskId?: string; message?: string }>
  selectNodes: (ids: string[], context: CanvasAgentCommandContext) => MaybePromise<void>
}
export type CanvasAgentExecutionReport = {
  status: 'completed' | 'failed' | 'stopped'
  results: CanvasAgentToolResult[]
  nodeIdMap: Record<string, string>
}

const NODE_TYPES = new Set(['text', 'image', 'video', 'music', 'note'])
const GENERATION_TYPES = new Set(['text', 'image', 'video', 'music'])
const READ_TYPES = new Set(['read_node', 'get_status'])
const ACTIVE_STATUSES = new Set(['created', 'creating', 'init', 'pending', 'queued', 'processing', 'running', 'started', 'starting', 'submitting', 'submitted', 'uploading'])
const FIELDS: Record<string, string[]> = {
  create_node: ['nodeId', 'nodeType', 'title', 'content', 'x', 'y'],
  update_node: ['nodeId', 'title', 'content'],
  move_node: ['nodeId', 'x', 'y'],
  connect_nodes: ['source', 'target'],
  delete_node: ['nodeId'],
  read_node: ['nodeId'],
  get_status: ['nodeId'],
  generate: ['nodeId', 'prompt', 'model'],
  select_nodes: ['nodeIds'],
}
const MAX_ACTIONS = 50
const MAX_SCOPES = 128
const MAX_RUN_ACTIONS = 500

function fail(message: string): never { throw new Error(message) }
function validId(value: unknown, label: string) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value)) fail(`${label}无效`)
}
function validText(value: unknown, label: string, max: number, required = false) {
  if (value === undefined && !required) return
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(`${label}无效或过长`)
}
function validCoordinate(value: unknown, required = false) {
  if (value === undefined && !required) return
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1_000_000) fail('节点坐标无效')
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}
function validateMediaContent(type: string | undefined, content: unknown) {
  if (!['image', 'video', 'music'].includes(type || '') || content === undefined || content === '') return
  try {
    const url = new URL(String(content))
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) fail('媒体内容必须为 HTTP(S) 资源地址')
  } catch { fail('媒体内容必须为 HTTP(S) 资源地址') }
}

/** Do not spread model-supplied fields into node.data; reject unknown fields before dispatch. */
export function validateCanvasAgentAction(input: unknown): CanvasAgentAction {
  if (!isRecord(input)) fail('画布动作格式无效')
  validId(input.id, '动作 ID')
  const type = typeof input.type === 'string' ? input.type : ''
  if (!Object.hasOwn(FIELDS, type)) fail('不支持的画布动作')
  const allowed = new Set(['id', 'type', ...FIELDS[type]])
  if (Object.keys(input).some(key => !allowed.has(key))) fail('画布动作包含未授权字段')
  if (type === 'connect_nodes') {
    validId(input.source, '来源节点 ID'); validId(input.target, '目标节点 ID')
  } else if (type === 'select_nodes') {
    if (!Array.isArray(input.nodeIds) || input.nodeIds.length > 100) fail('选择节点列表无效')
    input.nodeIds.forEach(id => validId(id, '节点 ID'))
  } else validId(input.nodeId, '节点 ID')
  if (type === 'create_node') {
    if (!NODE_TYPES.has(String(input.nodeType))) fail('不支持的节点类型')
    validateMediaContent(String(input.nodeType), input.content)
  }
  validText(input.title, '节点标题', 200)
  validText(input.content, '节点内容', 24_000)
  if (type === 'generate') {
    validText(input.prompt, '生成提示词', 16_000, true)
    validText(input.model, '模型名称', 200)
    if (input.model !== undefined && !String(input.model).trim()) fail('模型名称无效')
  }
  if (type === 'update_node' && input.title === undefined && input.content === undefined) fail('节点更新不能为空')
  if (type === 'move_node' || type === 'create_node') {
    validCoordinate(input.x, type === 'move_node'); validCoordinate(input.y, type === 'move_node')
  }
  // Copy the validated JSON shape so later caller mutation cannot alter queued actions.
  return JSON.parse(JSON.stringify(input)) as CanvasAgentAction
}

export function isCanvasAgentNodeBusy(node: CanvasAgentNode) {
  const data = node.data || {}
  const music = isRecord(data.musicGenInfo) ? data.musicGenInfo : {}
  const hd = isRecord(data.videoHdInfo) ? data.videoHdInfo : {}
  return !!(data.isLoading || data.uploading || data._pendingResume ||
    [data.status, data.state, data.segStatus, data.upscaleStatus, music.status, hd.status]
      .some(value => typeof value === 'string' && ACTIVE_STATUSES.has(value.trim().toLowerCase())))
}

function resultIdentity(input: unknown) {
  const value = isRecord(input) ? input : {}
  return { actionId: typeof value.id === 'string' ? value.id.slice(0, 128) : '', type: typeof value.type === 'string' ? value.type.slice(0, 40) : 'invalid' }
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 500) : '画布操作失败'
}
function fingerprint(action: CanvasAgentAction) {
  return JSON.stringify(action, Object.keys(action).sort())
}
function cloneResult(result: CanvasAgentToolResult): CanvasAgentToolResult {
  return JSON.parse(JSON.stringify(result))
}
function generationModel(node: CanvasAgentNode, requested?: string) {
  if (requested !== undefined) return requested.trim()
  const data = node.data || {}
  const info = node.type === 'image' ? data.imgGenInfo : node.type === 'video' ? data.videoGenInfo : node.type === 'music' ? data.musicGenInfo : data.llmInfo
  if (!isRecord(info)) return ''
  const model = node.type === 'music' ? info.mv : node.type === 'text' ? info.model : info.mode
  return typeof model === 'string' ? model.trim() : ''
}
function generationFingerprint(nodeId: string, prompt: string, model: string) {
  return JSON.stringify([nodeId, prompt.trim(), model])
}
function safeMediaContent(content: string) {
  if (!content) return ''
  if (content.length > 24_000) return undefined
  try {
    const url = new URL(content)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return content
  } catch { /* Invalid or browser-local resources must not enter Agent history. */ }
  return undefined
}
function safeNode(node: CanvasAgentNode, busy: boolean, statusOnly: boolean) {
  const source = node.data || {}
  const music = node.type === 'music' && isRecord(source.musicGenInfo) ? source.musicGenInfo : {}
  const status = typeof music.status === 'string' ? music.status : source.status
  const sourceContent = node.type === 'music' ? source.content || music.musicUrl || (Array.isArray(music.musicUrls) ? music.musicUrls[0] : undefined) : source.content
  const data: Record<string, unknown> = { id: node.id, type: node.type, busy }
  if (typeof status === 'string') data.status = status.slice(0, 80)
  if (typeof source.progress === 'number' && Number.isFinite(source.progress)) data.progress = source.progress
  if (typeof source.title === 'string') data.title = source.title.slice(0, 200)
  if (!statusOnly) {
    if (typeof sourceContent === 'string') {
      const content = ['image', 'video', 'music'].includes(node.type || '') ? safeMediaContent(sourceContent) : sourceContent.slice(0, 24_000)
      if (content !== undefined) data.content = content
    }
    if (node.position && Number.isFinite(node.position.x) && Number.isFinite(node.position.y)) data.position = { x: node.position.x, y: node.position.y }
  }
  return data
}

type RunState = {
  ids: Map<string, string>
  attempts: Map<string, { fingerprint: string; result: CanvasAgentToolResult }>
  generations: Map<string, CanvasAgentToolResult>
}

/**
 * Keep one executor for the mounted canvas page, including all tool rounds in a run.
 * Replay protection lasts for this executor's lifetime. It is not a cross-device task ledger.
 * Every started action is remembered, including errors: a timed-out generation may have been accepted.
 * A failed batch is partial, never rolled back with an old full-canvas snapshot.
 */
export function createCanvasAgentExecutor(deps: CanvasAgentDependencies) {
  const runs = new Map<string, RunState>()
  let queue = Promise.resolve()

  async function executeBatch(inputs: unknown[], options: CanvasAgentExecutionOptions): Promise<CanvasAgentExecutionReport> {
    const results: CanvasAgentToolResult[] = []
    const key = JSON.stringify([options.userId, options.canvasId, options.runId])
    let run = runs.get(key)
    const report = (status: CanvasAgentExecutionReport['status']): CanvasAgentExecutionReport => ({ status, results, nodeIdMap: Object.fromEntries(run?.ids || []) })
    const skipped = (input: unknown, message: string) => results.push({ ...resultIdentity(input), status: 'skipped', message })
    if (!Array.isArray(inputs)) return { status: 'failed', results: [{ actionId: '', type: 'invalid', status: 'error', message: '画布动作列表无效' }], nodeIdMap: {} }
    try {
      validText(options.userId, '用户 ID', 128, true)
      validText(options.canvasId, '画布 ID', 128, true)
      validId(options.runId, '运行 ID')
      if (inputs.length > MAX_ACTIONS) fail(`单轮最多执行 ${MAX_ACTIONS} 个动作`)
      if (!run) {
        if (runs.size >= MAX_SCOPES) fail('画布 Agent 会话数量已达上限，请重新打开画布')
        run = { ids: new Map(), attempts: new Map(), generations: new Map() }
        runs.set(key, run)
      }
    } catch (error) {
      if (inputs.length) {
        results.push({ ...resultIdentity(inputs[0]), status: 'error', message: errorMessage(error) })
        inputs.slice(1).forEach(input => skipped(input, '批次校验失败，未执行'))
      } else results.push({ actionId: '', type: 'invalid', status: 'error', message: errorMessage(error) })
      return report('failed')
    }
    const currentRun = run!
    const resolveId = (id: string) => currentRun.ids.get(id) || id
    const requireNode = (id: string) => {
      const node = deps.getNode(id)
      if (!node) fail(`节点不存在：${id}`)
      return node
    }
    const assertIdentity = () => {
      const state = deps.getState()
      if (state.userId !== options.userId || state.canvasId !== options.canvasId) fail('账号或画布已切换，操作已停止')
      if (options.signal?.aborted) fail('操作已停止')
      return state
    }
    for (let index = 0; index < inputs.length; index++) {
      const input = inputs[index]
      if (options.signal?.aborted) {
        inputs.slice(index).forEach(item => skipped(item, '已停止，未执行'))
        return report('stopped')
      }
      let action: CanvasAgentAction | undefined
      let signature = ''
      let remember = false
      let generationAttempt: { key: string; nodeId: string; prompt: string; model?: string } | undefined
      const rememberGeneration = (result: CanvasAgentToolResult) => {
        if (!generationAttempt) return
        currentRun.generations.set(generationAttempt.key, cloneResult(result))
        // An omitted model can fall back to an enabled model in the host. Remember the
        // actual model written by that adapter too, including when submission later times out.
        if (generationAttempt.model !== undefined) return
        try {
          const state = deps.getState()
          if (state.canvasId !== options.canvasId || state.userId !== options.userId) return
          const node = deps.getNode(generationAttempt.nodeId)
          if (!node) return
          const actualKey = generationFingerprint(generationAttempt.nodeId, generationAttempt.prompt, generationModel(node))
          currentRun.generations.set(actualKey, cloneResult(result))
        } catch { /* Keep the original attempt even if the canvas is no longer readable. */ }
      }
      try {
        assertIdentity()
        action = validateCanvasAgentAction(input)
        signature = fingerprint(action)
        const previous = currentRun.attempts.get(action.id)
        if (previous) {
          if (previous.fingerprint !== signature) fail('相同动作 ID 不得使用不同参数')
          results.push(cloneResult(previous.result))
          if (previous.result.status === 'error') {
            inputs.slice(index + 1).forEach(item => skipped(item, '此前动作失败，未执行'))
            return report('failed')
          }
          continue
        }
        if (currentRun.attempts.size >= MAX_RUN_ACTIONS) fail('本次 Agent 运行的动作数量已达上限')
        remember = true
        const nodeIds = action.type === 'create_node' ? []
          : action.type === 'connect_nodes' ? [resolveId(action.source), resolveId(action.target)]
            : action.type === 'select_nodes' ? [...new Set(action.nodeIds.map(resolveId))] : [resolveId(action.nodeId)]
        if (action.type === 'generate') {
          const node = requireNode(nodeIds[0])
          const semanticKey = generationFingerprint(nodeIds[0], action.prompt, generationModel(node, action.model))
          const previousGeneration = currentRun.generations.get(semanticKey)
          if (previousGeneration) {
            const reused = cloneResult(previousGeneration)
            reused.actionId = action.id
            reused.data = { ...reused.data, reusedActionId: previousGeneration.actionId }
            reused.message = previousGeneration.status === 'success'
              ? '本次运行中已尝试相同生成请求，已复用提交结果，未重复生成'
              : '本次运行中已尝试相同生成请求，未重复提交；请查看节点及任务状态后决定是否发起新指令'
            currentRun.attempts.set(action.id, { fingerprint: signature, result: cloneResult(reused) })
            results.push(reused)
            if (reused.status === 'error') {
              inputs.slice(index + 1).forEach(item => skipped(item, '此前相同生成请求未完成，未执行'))
              return report('failed')
            }
            continue
          }
        }
        const readonly = READ_TYPES.has(action.type)
        const assertCurrent = () => {
          const state = assertIdentity()
          if (!readonly) {
            if (!state.editable) fail('当前画布不可编辑')
            if (!state.syncReady) fail('画布同步尚未完成')
          }
          for (const id of nodeIds) {
            const node = requireNode(id)
            if (!readonly && action!.type !== 'select_nodes') {
              if (deps.isNodeLocked(id)) fail(`节点被锁定：${id}`)
              if (isCanvasAgentNodeBusy(node) || deps.isNodeBusy?.(id)) fail(`节点任务仍在运行：${id}`)
            }
          }
          if (!readonly) deps.assertWritable?.(action!, nodeIds)
        }
        assertCurrent()
        const context: CanvasAgentCommandContext = { ...options, actionId: action.id, assertCurrent }
        const result: CanvasAgentToolResult = { actionId: action.id, type: action.type, status: 'success' }
        const nodeId = nodeIds[0]
        if (nodeId && action.type !== 'connect_nodes' && action.type !== 'select_nodes') result.nodeId = nodeId
        switch (action.type) {
          case 'create_node': {
            if (currentRun.ids.has(action.nodeId) || deps.getNode(action.nodeId)) fail(`节点 ID 已存在：${action.nodeId}`)
            const { id: _id, type: _type, ...createInput } = action
            const actualId = await deps.createNode(createInput, context)
            validId(actualId, '创建结果节点 ID')
            currentRun.ids.set(action.nodeId, actualId)
            result.nodeId = actualId
            break
          }
          case 'update_node': {
            const node = requireNode(nodeId)
            if (!NODE_TYPES.has(node.type || '')) fail('该节点类型不支持内容更新')
            validateMediaContent(node.type, action.content)
            const patch: { title?: string; content?: string } = {}
            if (action.title !== undefined) patch.title = action.title
            if (action.content !== undefined) patch.content = action.content
            await deps.updateNode(nodeId, patch, context)
            break
          }
          case 'move_node': await deps.moveNode(nodeId, { x: action.x, y: action.y }, context); break
          case 'connect_nodes': {
            const [source, target] = nodeIds
            if (source === target) fail('节点不能连接自身')
            if (nodeIds.some(id => !GENERATION_TYPES.has(requireNode(id).type || ''))) fail('该节点类型不支持连接')
            await deps.connectNodes(source, target, context)
            result.data = { source, target }
            break
          }
          case 'delete_node': await deps.deleteNode(nodeId, context); break
          case 'generate': {
            const node = requireNode(nodeId)
            if (!GENERATION_TYPES.has(node.type || '')) fail('该节点类型不支持生成')
            generationAttempt = { key: generationFingerprint(nodeId, action.prompt, generationModel(node, action.model)), nodeId, prompt: action.prompt, model: action.model }
            const output = await deps.generate(nodeId, { prompt: action.prompt, ...(action.model === undefined ? {} : { model: action.model }) }, context)
            if (output?.taskId) result.data = { taskId: String(output.taskId).slice(0, 200) }
            result.message = typeof output?.message === 'string' ? output.message.slice(0, 500) : '生成请求已提交，结果请查询任务状态'
            break
          }
          case 'read_node':
          case 'get_status': {
            const node = requireNode(nodeId)
            result.data = safeNode(node, isCanvasAgentNodeBusy(node) || !!deps.isNodeBusy?.(nodeId), action.type === 'get_status')
            break
          }
          case 'select_nodes': await deps.selectNodes(nodeIds, context); result.data = { nodeIds }; break
        }
        rememberGeneration(result)
        currentRun.attempts.set(action.id, { fingerprint: signature, result: cloneResult(result) })
        results.push(result)
      } catch (error) {
        const result: CanvasAgentToolResult = { ...resultIdentity(input), status: 'error', message: errorMessage(error) }
        if (generationAttempt) result.nodeId = generationAttempt.nodeId
        rememberGeneration(result)
        if (remember && action) currentRun.attempts.set(action.id, { fingerprint: signature, result: cloneResult(result) })
        results.push(result)
        const stopped = !!options.signal?.aborted
        inputs.slice(index + 1).forEach(item => skipped(item, stopped ? '已停止，未执行' : '前序动作失败，未执行'))
        return report(stopped ? 'stopped' : 'failed')
      }
    }
    return report(options.signal?.aborted ? 'stopped' : 'completed')
  }

  function execute(actions: unknown[], options: CanvasAgentExecutionOptions): Promise<CanvasAgentExecutionReport> {
    // Snapshot at call time; callers must not be able to change a queued instruction.
    let snapshot: unknown[]
    try { snapshot = JSON.parse(JSON.stringify(actions)) } catch { snapshot = [null] }
    const scope = { ...options, mentions: options.mentions?.map(({ token, nodeId }) => ({ token, nodeId })) }
    const next = queue.then(() => executeBatch(snapshot, scope))
    queue = next.then(() => undefined, () => undefined)
    return next
  }
  return { execute }
}
