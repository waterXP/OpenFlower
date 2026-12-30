import { computed, onScopeDispose, ref, watch } from 'vue'
import localforage from 'localforage'
import { v4 as newId } from 'uuid'
import { defaultTextModel } from '../utils/textModel'
import { imageSeriesIntent, planImageSeries, seriesActions } from './imageSeries'
import { fetchImagePlan, fetchCanvasAgentTurn, type CanvasAgentContext, type CanvasAgentMention, type CanvasAgentHistoryItem, type CanvasAgentTurnRequest, type CanvasAgentTurnResponse } from '@/api/canvasAgent'
import { createCanvasAgentExecutor, type CanvasAgentAction, type CanvasAgentExecutionReport } from './canvasAgentCommands'

export interface CanvasAgentMessage {
  id: string
  role: 'user' | 'assistant' | 'tool' | 'error'
  content: string
  title?: string
  status?: 'running' | 'success' | 'error'
}

type Executor = ReturnType<typeof createCanvasAgentExecutor>
type AgentDeps = {
  getIdentity: () => { userId: string; canvasId: string }
  getModelIds: () => string[]
  isKm?: () => boolean
  getContext: (mentions?: CanvasAgentMention[]) => CanvasAgentContext
  confirmReferenceChanges?: (changes: string[]) => boolean
  executor: Executor
  assertReady: () => void
  seriesModel?: (prompt: string, references: number) => string
  requestTurn?: (request: CanvasAgentTurnRequest, signal?: AbortSignal) => Promise<CanvasAgentTurnResponse>
  refreshBalance?: () => void
}
type SavedConversation = { version: 1; model: string; messages: CanvasAgentMessage[]; history: CanvasAgentHistoryItem[] }

export const CANVAS_AGENT_MAX_TURNS = 8
const historyStore = localforage.createInstance({ name: 'openflower', storeName: 'canvas_agent_conversations' })
const writes = new Map<string, Promise<unknown>>()
const actionLabels: Record<string, string> = {
  create_node: '创建节点', update_node: '修改节点', move_node: '移动节点', connect_nodes: '连接节点',
  delete_node: '删除节点', generate: '提交生成', read_node: '读取节点', get_status: '查看进度', select_nodes: '选择节点',
}

function describeInterruption({ status, results }: CanvasAgentExecutionReport) {
  const failed = results.find(result => result.status === 'error')
  if (status === 'stopped' || !failed) return '已停止后续操作。'
  const label = actionLabels[failed.type] || '画布操作'
  const skippedGeneration = results.some(result => result.type === 'generate' && result.status === 'skipped')
  return `“${label}”未完成${skippedGeneration ? '，后续生成任务未提交' : ''}。${failed.message || ''}`
}

/** Keep IDs and outcomes intact while bounding the text sent back to the planner. */
export function compactCanvasAgentHistory(items: CanvasAgentHistoryItem[]) {
  let budget = 24_000
  const result: CanvasAgentHistoryItem[] = []
  for (const item of items.slice(-20).reverse()) {
    if (item.content.length > 12_000) continue
    if (JSON.stringify(item).length > budget) break
    result.unshift(item)
    budget -= JSON.stringify(item).length
  }
  return result
}
function describePlan(response: CanvasAgentTurnResponse) {
  return JSON.stringify({ message: response.message.slice(0, 2000), done: response.done, actions: response.actions.map(action => {
    const { id, type } = action
    return { id, type, ...('nodeId' in action ? { nodeId: action.nodeId } : {}), ...('source' in action ? { source: action.source, target: action.target } : {}) }
  }) })
}
export function describeCanvasAgentResults(results: Awaited<ReturnType<Executor['execute']>>['results']) {
  let budget = 6000
  const summary = results.map(result => {
    const data = result.data ? { ...result.data } : undefined
    if (data && typeof data.content === 'string') {
      const size = Math.min(budget, 4000)
      const original = data.content
      data.content = original.slice(0, size)
      data.contentTruncated = original.length > size
      budget -= String(data.content).length
    }
    if (Array.isArray(data?.nodeIds)) { data.nodeCount = data.nodeIds.length; data.nodeIds = data.nodeIds.slice(0, 10) }
    return { ...result, message: result.message?.slice(0, 300), data }
  })
  if (JSON.stringify(summary).length <= 11_000) return JSON.stringify(summary)
  // Preserve complete operation and actual node IDs even when reading many large nodes.
  return JSON.stringify(summary.map(result => ({
    actionId: result.actionId, type: result.type, status: result.status, nodeId: result.nodeId,
    message: result.message?.slice(0, 80),
    data: result.data && Object.fromEntries(Object.entries(result.data).filter(([key]) => ['taskId', 'source', 'target', 'busy', 'status', 'progress', 'nodeCount'].includes(key))),
    detailsTruncated: true,
  })))
}

export function useCanvasAgent(deps: AgentDeps) {
  const open = ref(false)
  const busy = ref(false)
  const loading = ref(false)
  const phase = ref('')
  const preferredModel = ref('')
  const model = computed({
    get() {
      const available = deps.getModelIds()
      if (available.includes(preferredModel.value)) return preferredModel.value
      return defaultTextModel(available, deps.isKm?.())
    },
    set(value: string) { preferredModel.value = value },
  })
  const messages = ref<CanvasAgentMessage[]>([])
  let history: CanvasAgentHistoryItem[] = []
  let controller: AbortController | null = null
  let epoch = 0
  let disposed = false
  const identityKey = computed(() => {
    const { userId, canvasId } = deps.getIdentity()
    return userId && canvasId ? `v1:${encodeURIComponent(userId)}:${encodeURIComponent(canvasId)}` : ''
  })

  function persist() {
    const key = identityKey.value
    if (!key || loading.value) return
    const value: SavedConversation = JSON.parse(JSON.stringify({ version: 1, model: preferredModel.value, messages: messages.value, history }))
    const write = (writes.get(key) || Promise.resolve()).catch(() => undefined).then(() => historyStore.setItem(key, value))
    writes.set(key, write)
    void write.catch(() => { if (identityKey.value === key && !disposed) phase.value = '对话暂未保存到本机' }).finally(() => { if (writes.get(key) === write) writes.delete(key) })
  }

  function append(message: Omit<CanvasAgentMessage, 'id'>) {
    messages.value.push({ ...message, id: newId() })
    persist()
  }

  function stop(silent = false) {
    if (!controller) return
    epoch++
    controller.abort()
    controller = null
    busy.value = false
    phase.value = '已停止后续操作'
    if (!silent) append({ role: 'assistant', content: '已停止后续操作，已经提交的生成任务会继续处理。' })
  }

  watch(identityKey, async (key) => {
    stop(true)
    const currentEpoch = ++epoch
    messages.value = []
    history = []
    preferredModel.value = ''
    phase.value = ''
    loading.value = !!key
    if (!key) return
    try {
      await writes.get(key)
      const saved = await historyStore.getItem<SavedConversation>(key)
      if (currentEpoch !== epoch || disposed) return
      if (saved?.version === 1 && Array.isArray(saved.messages) && Array.isArray(saved.history)) {
        messages.value = saved.messages.filter(item => item && typeof item.content === 'string' && ['user', 'assistant', 'tool', 'error'].includes(item.role))
        history = saved.history.filter(item => item && typeof item.content === 'string' && ['user', 'assistant', 'tool'].includes(item.role))
        preferredModel.value = typeof saved.model === 'string' ? saved.model : ''
      }
    } catch {
      if (currentEpoch === epoch) phase.value = '无法读取本机对话记录'
    } finally {
      if (currentEpoch === epoch) loading.value = false
    }
  }, { immediate: true, flush: 'sync' })

  function clear() {
    if (busy.value || loading.value) return
    history = []
    messages.value = []
    phase.value = ''
    persist()
  }

  async function send(input: string, mentions: CanvasAgentMention[] = []) {
    const prompt = input.trim()
    if (!prompt || busy.value || loading.value) return
    if (prompt.length > 8000) { append({ role: 'error', content: '指令最多支持 8000 个字符，请缩短后重试' }); return }
    try { deps.assertReady() } catch (error) {
      append({ role: 'error', content: error instanceof Error ? error.message : String(error) })
      return
    }
    const identity = { ...deps.getIdentity(), runId: newId() }
    const intent = imageSeriesIntent(prompt, true)
    const runModel = model.value
    const activeEpoch = ++epoch
    const abort = new AbortController()
    controller = abort
    busy.value = true
    append({ role: 'user', content: prompt })
    const current = () => !disposed && activeEpoch === epoch && !abort.signal.aborted
    const priorHistory = history.slice(-20)
    const runHistory: CanvasAgentHistoryItem[] = []
    try {
      for (let turn = 0; turn < CANVAS_AGENT_MAX_TURNS; turn++) {
        if (!current()) return
        deps.assertReady()
        phase.value = turn ? '正在根据操作结果继续处理' : '正在读取画布并思考'
        const context = deps.getContext(mentions)
        const request = {
          canvasId: identity.canvasId, runId: identity.runId, prompt, model: runModel || undefined,
          context, history: compactCanvasAgentHistory([...priorHistory, ...runHistory]),
        }
        const count = turn === 0 ? intent.count : 0
        let response: CanvasAgentTurnResponse
        if (count) {
          phase.value = '正在规划 ' + count + ' 张图片'
          const sources = (mentions.length ? mentions.map(item => item.nodeId) : context.selectedNodeIds)
            .filter(id => context.nodes.some(node => node.id === id && node.type === 'image' && node.content))
          const imageModel = deps.seriesModel?.(prompt, sources.length)
          const prompts = runModel ? await planImageSeries(prompt, count,
            () => fetchImagePlan({ ...request, count }, abort.signal), abort.signal) : undefined
          if (!current()) return
          deps.assertReady()
          // Selected images without explicit @ tokens also need to reach the image model.
          if (!mentions.length) mentions = sources.map((nodeId, i) => ({ nodeId, token: '@图片' + (i + 1) }))
          // Keep all references via mentions even when drawing every edge would exceed the executor limit.
          const items = prompts || [prompt]
          const linkSources = items.length * (2 + sources.length) <= 50 ? sources : []
          const actions = seriesActions(items, identity.runId, linkSources, imageModel)
          response = { actions, done: false, message: prompts
            ? '已规划 ' + count + ' 张不同的图片，将分别提交生成。'
            : '组图规划不可用，按原提示词提交一次生成。' }
        } else {
          response = await (deps.requestTurn || fetchCanvasAgentTurn)(request, abort.signal)
        }
        if (!current()) return
        if (typeof response.message !== 'string' || typeof response.done !== 'boolean' || !Array.isArray(response.actions) || response.actions.length > (count ? 50 : 16)) throw new Error('助手响应格式无效，本轮未执行操作')
        const actions: CanvasAgentAction[] = response.actions
        if (intent.discussionOnly && actions.some(action => action.type === 'generate'))
          throw new Error('本轮仅讨论方案，未提交生成任务。')
        if (turn === 0 && response.contextInfo?.visionEnabled && response.contextInfo.imageCount > 0) append({ role: 'tool', title: '图片参考', status: 'success', content: `本轮向模型提供了 ${response.contextInfo.imageCount} 张${mentions.some(m => m.token.startsWith('@图片')) ? '引用' : '选区相关'}图片。` })
        if (response.message) append({ role: 'assistant', content: response.message })
        runHistory.push({ role: 'assistant', content: describePlan(response) })
        if (!actions.length) {
          if (!response.done) throw new Error('助手未返回可执行操作，请换一种描述后重试')
          phase.value = '本轮处理完成'
          return
        }
        const changes: string[] = []
        for (const action of actions) {
          if (action.type === 'read_node' || action.type === 'get_status' || action.type === 'select_nodes' || action.type === 'create_node') continue
          const target = action.type === 'connect_nodes' ? action.target : action.nodeId
          const reference = mentions.find(item => item.nodeId === target)
          if (reference) changes.push(`${actionLabels[action.type]} ${reference.token}`)
        }
        if (changes.length && !deps.confirmReferenceChanges?.(changes)) {
          phase.value = '已取消操作'
          append({ role: 'assistant', content: '已取消这一步，未修改引用的原节点。' })
          return
        }
        phase.value = `正在执行 ${actions.length} 项画布操作`
        const execution = await deps.executor.execute(actions, { ...identity, signal: abort.signal, ...(count ? { imageSeries: true } : {}), ...(mentions.length ? { mentions } : {}) })
        if (!current()) return
        for (const result of execution.results) {
          append({ role: 'tool', title: actionLabels[result.type] || '画布操作', status: result.status === 'success' ? 'success' : 'error', content: result.message || (result.status === 'success' ? '操作已执行' : '操作未执行') })
        }
        runHistory.push({ role: 'tool', content: describeCanvasAgentResults(execution.results) })
        // A confirmed deletion is final. Do not resolve that token to a different node on a later turn.
        const removed = new Set(execution.results.filter(item => item.type === 'delete_node' && item.status === 'success').map(item => item.nodeId))
        mentions = mentions.filter(item => !removed.has(item.nodeId))
        // Retain completed work before a later network failure or user stop.
        history = [...priorHistory, { role: 'user', content: prompt }, ...runHistory]
        persist()
        if (count && execution.status === 'completed') {
          phase.value = '生成请求已提交'
          return
        }
        if (execution.status !== 'completed') {
          phase.value = execution.status === 'stopped' ? '已停止后续操作' : '部分操作未完成'
          append({ role: 'assistant', content: describeInterruption(execution) })
          return
        }
      }
      phase.value = '已达到单轮处理上限'
      append({ role: 'assistant', content: '本轮已处理 8 步，已停止继续调用。可以查看当前画布后发送新的指令。' })
    } catch (error) {
      if (current()) {
        phase.value = '本轮未完成'
        append({ role: 'error', content: error instanceof Error ? error.message : String(error) })
      }
    } finally {
      if (current()) {
        history = [...priorHistory, { role: 'user', content: prompt }, ...runHistory]
        busy.value = false
        controller = null
        persist()
      }
      deps.refreshBalance?.()
    }
  }

  watch(preferredModel, persist)
  onScopeDispose(() => { disposed = true; stop(true) })
  return { open, busy, loading, phase, model, messages, send, stop, clear }
}
