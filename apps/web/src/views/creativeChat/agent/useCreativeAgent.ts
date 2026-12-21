import { computed, onScopeDispose, ref, watch } from 'vue'
import localforage from 'localforage'
import { callChat } from './api'
import { findAgentModel } from './catalog'
import { AGENT_INSTRUCTIONS, buildAgentContext, parseAgentPlan } from './protocol'
import { prepareTool, submitTool, TaskFailed, toolFingerprint, watchTool } from './tools'
import {
  MAX_AGENT_ROUNDS,
  MAX_TOOL_CALLS,
  type AgentAsset,
  type AgentModel,
  type AgentRun,
  type AgentSession,
  type AgentStep,
} from './types'

const historyStore = localforage.createInstance({ name: 'openflower', storeName: 'creative_agent_v1' })
const writes = new Map<string, Promise<unknown>>()
const message = (error: unknown) => (error instanceof Error ? error.message : '暂时无法完成请求')
const copy = <T>(data: T): T => JSON.parse(JSON.stringify(data))
export const canChangePlanner = (run: AgentRun) =>
  run.state === 'paused' && run.steps.every(step => step.state === 'completed')

export function mergeAgentHistory(saved: AgentSession[], incoming: AgentSession[]): AgentSession[] {
  const result = new Map(saved.map((session) => [session.id, session]))
  for (const session of incoming) {
    const previous = result.get(session.id)
    if (!previous) {
      result.set(session.id, session)
      continue
    }
    const runs = new Map(previous.runs.map((run) => [run.id, run]))
    for (const run of session.runs) {
      const old = runs.get(run.id)
      if (!old || (run.revision || 0) > (old.revision || 0)) runs.set(run.id, run)
    }
    result.set(session.id, {
      ...(previous.updatedAt > session.updatedAt ? previous : session),
      updatedAt: Math.max(previous.updatedAt, session.updatedAt),
      runs: [...runs.values()].sort((a, b) => a.createdAt - b.createdAt),
    })
  }
  return [...result.values()]
}
export function availableAssets(session: AgentSession, run?: AgentRun): AgentAsset[] {
  const assets = session.runs.flatMap((item) => [...item.references, ...item.steps.flatMap((step) => step.outputs)])
  return [...new Map([...assets, ...(run?.references || [])].map((asset) => [asset.id, asset])).values()]
}
export function recoverSessions(sessions: AgentSession[]) {
  for (const session of sessions)
    for (const run of session.runs) {
      for (const step of run.steps)
        if (step.state === 'submitting') {
          step.state = 'uncertain'
          step.error = '上次提交未收到确认，请先在对应工作台的生成记录中核对。'
        }
      if (run.steps.some((step) => step.state === 'uncertain')) run.state = 'uncertain'
      else if (['planning', 'running'].includes(run.state)) run.state = 'paused'
    }
  return sessions
}
export function useCreativeAgent(deps: {
  userId: () => string
  token: () => string
  models: () => AgentModel[]
  refreshBalance?: () => unknown
}) {
  const sessions = ref<AgentSession[]>([]),
    activeId = ref(''),
    loading = ref(true),
    storageError = ref('')
  const busy = ref(false),
    runningId = ref('')
  const activeSession = computed(() => sessions.value.find((session) => session.id === activeId.value))
  const identity = computed(() => (deps.userId() && deps.token() ? `user:${deps.userId()}` : ''))
  let epoch = 0,
    disposed = false,
    controller: AbortController | undefined

  async function save(key = identity.value, records = sessions.value, selected = activeId.value) {
    if (!key) return
    const snapshot = copy({ version: 1, sessions: records, activeId: selected })
    const write = (writes.get(key) || Promise.resolve())
      .catch(() => undefined)
      .then(async () => {
        const commit = async () => {
          const saved = await historyStore.getItem<{ version: number; sessions: AgentSession[] }>(key)
          if (saved?.version === 1 && Array.isArray(saved.sessions))
            snapshot.sessions = mergeAgentHistory(saved.sessions, snapshot.sessions)
          return historyStore.setItem(key, snapshot)
        }
        return navigator.locks?.request ? navigator.locks.request(`openflower-agent-history:${key}`, commit) : commit()
      })
    writes.set(key, write)
    try {
      await write
      if (identity.value === key) storageError.value = ''
    } catch {
      if (identity.value === key) storageError.value = '本机记录保存失败，已停止后续调用。请释放浏览器存储空间后继续。'
      throw new Error('无法保存任务状态，未继续提交创作')
    } finally {
      if (writes.get(key) === write) writes.delete(key)
    }
  }
  const saveQuietly = () => {
    if (!loading.value) void save().catch(() => undefined)
  }
  function newSession() {
    const empty = sessions.value.find((session) => !session.runs.length)
    if (empty) activeId.value = empty.id
    else {
      const session: AgentSession = { id: crypto.randomUUID(), title: '新的创作', updatedAt: Date.now(), runs: [] }
      sessions.value.unshift(session)
      activeId.value = session.id
    }
    saveQuietly()
  }
  function selectSession(id: string) {
    if (sessions.value.some((session) => session.id === id)) {
      activeId.value = id
      saveQuietly()
    }
  }
  function stop() {
    const run = sessions.value.flatMap((session) => session.runs).find((run) => run.id === runningId.value)
    if (run) run.error = '正在暂停后续步骤；已提交的请求会先保存任务编号与结果。'
    controller?.abort()
  }

  watch(
    identity,
    async (key) => {
      const version = ++epoch
      stop()
      busy.value = false
      runningId.value = ''
      sessions.value = []
      activeId.value = ''
      loading.value = true
      storageError.value = ''
      try {
        if (key) {
          await writes.get(key)?.catch(() => undefined)
          const saved = await historyStore.getItem<{ version: number; sessions: AgentSession[]; activeId: string }>(key)
          if (version !== epoch || disposed) return
          if (saved?.version === 1 && Array.isArray(saved.sessions)) {
            sessions.value = recoverSessions(
              saved.sessions.filter(
                (session) => session && typeof session.id === 'string' && Array.isArray(session.runs),
              ),
            )
            activeId.value = sessions.value.some((session) => session.id === saved.activeId)
              ? saved.activeId
              : sessions.value[0]?.id || ''
          }
        }
      } catch {
        if (version === epoch) storageError.value = '暂时无法读取本机创作记录'
      } finally {
        if (version === epoch && !disposed) {
          loading.value = false
          if (!activeId.value) newSession()
        }
      }
    },
    { immediate: true, flush: 'sync' },
  )

  async function execute(session: AgentSession, run: AgentRun, resumeModel?: string) {
    if (busy.value) throw new Error('请等待正在执行的任务，或先暂停它')
    const version = epoch,
      key = identity.value,
      token = deps.token(),
      records = sessions.value,
      selected = activeId.value
    if (!key || !token) throw new Error('请先登录后开始创作')
    const localController = new AbortController()
    controller = localController
    const signal = localController.signal
    const current = () => version === epoch && !disposed
    const assertActive = () => {
      if (!current() || signal.aborted) throw new DOMException('已暂停', 'AbortError')
    }
    const persist = () => {
      session.updatedAt = Date.now()
      run.revision = (run.revision || 0) + 1
      return save(key, records, selected)
    }
    const balance = () => {
      if (current()) void Promise.resolve(deps.refreshBalance?.()).catch(() => undefined)
    }
    busy.value = true
    runningId.value = run.id
    const work = async () => {
      assertActive()
      await writes.get(key)?.catch(() => undefined)
      const saved = await historyStore.getItem<{ version: number; sessions: AgentSession[] }>(key)
      const latest = saved?.sessions?.flatMap((session) => session.runs).find((item) => item.id === run.id)
      if (latest) {
        Object.assign(run, copy(latest))
        recoverSessions([{ ...session, runs: [run] }])
        if (['completed', 'failed', 'uncertain', 'limited', 'cancelled'].includes(run.state)) return
      }
      assertActive()
      // Check the latest persisted run under the lock before changing the planning model.
      if (resumeModel && canChangePlanner(run)) {
        run.model = findAgentModel(deps.models(), 'create_text', resumeModel).model
      }
      run.error = ''
      while (true) {
        assertActive()
        for (const step of run.steps) {
          if (step.state === 'completed') continue
          assertActive()
          if (['failed', 'uncertain', 'submitting'].includes(step.state))
            throw new Error('该步骤的提交结果未确认，请先在生成记录中核对')
          run.state = 'running'
          if (!step.task) {
            const assets = availableAssets(session, run)
            const inputs = step.assetIds
              .map((id) => assets.find((asset) => asset.id === id))
              .filter(Boolean) as AgentAsset[]
            for (const dependency of step.inputSteps) {
              const source = run.steps.find((item) => item.id === dependency)
              if (!source || source.state !== 'completed') throw new Error('引用步骤尚未完成，已停止后续调用')
              inputs.push(...source.outputs)
            }
            let prepared: ReturnType<typeof prepareTool>
            try {
              prepared = prepareTool(step, findAgentModel(deps.models(), step.tool, step.model), [
                ...new Map(inputs.map((asset) => [asset.id, asset])).values(),
              ])
              const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(toolFingerprint(prepared)))
              step.fingerprint = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
              if (run.steps.some((other) => other.id !== step.id && other.fingerprint === step.fingerprint))
                throw new Error('已阻止重复的创作调用，请修改创作要求后再试')
            } catch (error) {
              step.state = 'failed'
              run.state = 'failed'
              step.error = message(error)
              throw error
            }
            assertActive()
            step.state = 'submitting'
            // A durable marker precedes every paid creation call. No retries on unknown submission outcomes.
            await persist()
            if (signal.aborted || !current()) {
              step.state = 'planned'
              await persist()
              assertActive()
            }
            try {
              const result = await submitTool(prepared, step.title, token, (text) => {
                if (current()) step.previewText = text
              })
              step.task = result.task
              step.outputs = result.outputs.map((asset) => ({ ...asset, sourceStep: step.id }))
              step.state = result.task ? 'running' : 'completed'
              step.previewText = ''
              await persist()
              balance()
            } catch (error) {
              step.state = 'uncertain'
              step.error = `${message(error)}。未自动重试，请先核对生成记录。`
              run.state = 'uncertain'
              await persist()
              throw error
            }
            assertActive()
          }
          if (step.task && step.state !== 'completed') {
            try {
              step.outputs = (
                await watchTool(step.task, step.title, step.model, token, signal, (value) => {
                  if (current()) step.progress = value
                })
              ).map((asset) => ({ ...asset, sourceStep: step.id }))
              step.state = 'completed'
              step.progress = 100
              step.error = ''
              await persist()
              balance()
            } catch (error) {
              if (error instanceof TaskFailed) {
                step.state = 'failed'
                run.state = 'failed'
              } else run.state = 'paused'
              step.error = message(error)
              await persist()
              throw error
            }
          }
        }
        assertActive()
        if (run.rounds >= MAX_AGENT_ROUNDS || run.steps.length >= MAX_TOOL_CALLS) {
          run.state = 'limited'
          run.messages.push('本轮已达到执行上限。已生成的作品已保留，可以发送新消息继续。')
          await persist()
          return
        }
        run.state = 'planning'
        await persist()
        assertActive()
        findAgentModel(deps.models(), 'create_text', run.model)
        const assets = availableAssets(session, run)
        const context = buildAgentContext(session, run, deps.models(), assets, run.pinnedModel || '')
        run.rounds++
        await persist()
        assertActive()
        // Only an explicitly continued run may start another planning call after a disconnect.
        const raw = await callChat(run.model, context, AGENT_INSTRUCTIONS, token, signal)
        assertActive()
        balance()
        const plan = parseAgentPlan(raw, deps.models(), assets, run)
        if (run.pinnedModel) {
          const pinned = deps.models().find((model) => model.key === run.pinnedModel)
          if (!pinned || plan.calls.some((call) => call.tool === pinned.tool && call.model !== pinned.model))
            throw new Error('Agent 未遵循指定模型，方案未执行，请重新描述要求或选择自动选模型')
        }
        run.messages.push(plan.message)
        run.steps.push(...plan.calls.map((call) => ({ ...call, state: 'planned', outputs: [] }) as AgentStep))
        if (plan.done) {
          run.state = 'completed'
          await persist()
          return
        }
        if (run.review) {
          run.state = 'review'
          await persist()
          return
        }
        await persist()
      }
    }
    try {
      // Coordinate paid runs between tabs when supported. The lock is released automatically on navigation.
      if (navigator.locks?.request)
        await navigator.locks.request(`openflower-agent:${key}`, { ifAvailable: true }, async (lock) => {
          if (!lock) throw new Error('另一个页面正在执行创作，请先暂停那里的任务再继续')
          await work()
        })
      else await work()
    } catch (error) {
      if (!['uncertain', 'failed'].includes(run.state)) run.state = 'paused'
      run.error = signal.aborted ? '已暂停后续步骤。已提交的任务会继续生成，点击继续可查询结果。' : message(error)
      await persist().catch(() => undefined)
    } finally {
      if (current()) {
        busy.value = false
        runningId.value = ''
        controller = undefined
        balance()
      }
    }
  }
  async function send(prompt: string, model: string, references: AgentAsset[], review: boolean, pinnedModel = '') {
    if (!identity.value) throw new Error('请先登录后开始创作')
    if (busy.value || loading.value) return false
    if (!prompt.trim() || prompt.length > 8000) throw new Error('请输入创作要求，最多 8000 字')
    findAgentModel(deps.models(), 'create_text', model)
    if (activeSession.value?.runs.some((run) => ['paused', 'running', 'planning', 'review'].includes(run.state)))
      throw new Error('请先继续或结束当前任务，再发送新消息')
    if (!activeSession.value) newSession()
    const session = activeSession.value!
    const run: AgentRun = {
      id: crypto.randomUUID(),
      prompt: prompt.trim(),
      model,
      pinnedModel,
      createdAt: Date.now(),
      state: 'planning',
      messages: [],
      steps: [],
      references: copy(references),
      rounds: 0,
      review,
    }
    session.runs.push(run)
    if (session.runs.length === 1) session.title = prompt.trim().slice(0, 28)
    // execute sets busy synchronously before any asynchronous persistence.
    void execute(session, session.runs[session.runs.length - 1])
    return true
  }
  async function resume(run: AgentRun, resumeModel?: string) {
    const session = sessions.value.find((item) => item.runs.some((candidate) => candidate.id === run.id))
    if (!session || !['paused', 'review'].includes(run.state)) return
    await execute(session, run, resumeModel)
  }
  async function finish(run: AgentRun) {
    if (busy.value) return
    if (['paused', 'review'].includes(run.state)) {
      const end = async (lock?: unknown) => {
        if (lock === null) throw new Error('另一个页面正在执行本轮创作，请先在那里暂停')
        const saved = await historyStore.getItem<{ sessions: AgentSession[] }>(identity.value)
        const latest = saved?.sessions?.flatMap((session) => session.runs).find((item) => item.id === run.id)
        if (latest) Object.assign(run, copy(latest))
        if (['completed', 'failed', 'uncertain', 'limited', 'cancelled'].includes(run.state)) return
        run.state = 'cancelled'
        run.revision = (run.revision || 0) + 1
        run.messages.push('已结束本轮自动执行，已有作品和任务编号已保留。')
        await save()
      }
      if (navigator.locks?.request)
        await navigator.locks.request(`openflower-agent:${identity.value}`, { ifAvailable: true }, end)
      else await end()
    }
  }
  onScopeDispose(() => {
    disposed = true
    epoch++
    stop()
  })
  return {
    sessions,
    activeId,
    activeSession,
    busy,
    runningId,
    loading,
    storageError,
    newSession,
    selectSession,
    send,
    stop,
    resume,
    finish,
  }
}
