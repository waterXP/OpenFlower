import { computed, onScopeDispose, ref, watch } from 'vue'
import localforage from 'localforage'
import { v4 as newId } from 'uuid'
import { callChat } from './api'
import { acceptSpeaker, briefPrompt, designingSpeaker, planBrief } from './speechBrief'
import { finishVoiceOver, planVoiceOver, prepareVoiceSample, shouldPlanVoiceOver } from './voiceOver'
import { cacheRecording, MAX_SPEECH_BYTES, prepareTranscriptionAudio, readRecordingDuration, resolveReferenceAudio } from './assetReferences'
import { videoAudioLimit } from '../generation'
import {
  attachSpeechFrame, checkSpeechReady, composeSpeech, planSpeech, readSpeechSource, refineSpeech,
  sliceSpeech, completeRecording, speechRecordings, speechModel, speechRequest, speechRetry, canRejoinSpeech, SpeechFrameError, spokenImageRoles, validImageRoles,
} from './speechVideo'
import { promptMentions } from './referenceMentions'
import { findAgentModel } from './catalog'
import { AGENT_INSTRUCTIONS, buildAgentContext, parseAgentPlan } from './protocol'
import { prepareTool, submitTool, TaskFailed, toolFingerprint, watchTool } from './tools'
import {
  MAX_AGENT_ROUNDS,
  REFERENCE_VOICE_MODEL,
  MAX_TOOL_CALLS,
  type AgentAsset,
  type AgentModel,
  type AgentRun,
  type AgentSession,
  type AgentStep,
  type SpeechImageRole,
  type SpeechBrief,
  type SpeechSubmission,
} from './types'

const historyStore = localforage.createInstance({ name: 'openflower', storeName: 'creative_agent_v1' })
const writes = new Map<string, Promise<unknown>>()
const message = (error: unknown) => (error instanceof Error ? error.message : '暂时无法完成请求')
const copy = <T>(data: T): T => JSON.parse(JSON.stringify(data))
export type PreviewAction = boolean | 'realign' | 'rejoin' | { roles: SpeechImageRole[] } | SpeechSubmission
export const canChangePlanner = (run: AgentRun) =>
  !run.speech && !run.voiceOver && run.state === 'paused' && run.steps.every(step => step.state === 'completed')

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
  const assets = session.runs.flatMap((item) => [
    ...item.references,
    ...(item.voiceOver?.draft ? [item.voiceOver.draft] : []),
    ...(item.voiceOver?.narration || []),
    ...(item.speech?.output ? [item.speech.output] : item.steps.flatMap((step) => step.outputs)),
  ])
  return [...new Map([...assets, ...(run?.references || [])].map((asset) => [asset.id, asset])).values()]
}

function interruptedVideo(step: AgentStep, reason = '') {
  return step.tool === 'create_video' && step.task?.kind === 'video' && !!step.task.id &&
    /^系统重启[,，]任务失败[!！]?$/.test(reason.trim())
}

// Older clients treated a local restart as a terminal provider failure.
// Only reopen the latest run, with its original task ID and approvals.
function recoverInterruptedSpeech(run: AgentRun) {
  if (!run.speech || run.state !== 'failed') return
  const step = run.steps.find(item => item.state !== 'completed')
  if (step?.state !== 'failed' || !interruptedVideo(step, step.error || run.error)) return
  step.state = 'running'
  step.error = ''
  run.error = ''
  run.state = 'paused'
}

export function recoverSessions(sessions: AgentSession[]) {
  for (const session of sessions)
    for (const run of session.runs) {
      if (run === session.runs.at(-1)) recoverInterruptedSpeech(run)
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
      const session: AgentSession = { id: newId(), title: '新的创作', updatedAt: Date.now(), runs: [] }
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

  async function execute(session: AgentSession, run: AgentRun, resumeModel?: string, action: PreviewAction = false) {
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
    const reviewedRevision = run.revision
    const reviewing = run.state === 'review'
    const reviewedPreview = run.speech?.preview?.id
    const work = async () => {
      assertActive()
      await writes.get(key)?.catch(() => undefined)
      const saved = await historyStore.getItem<{ version: number; sessions: AgentSession[] }>(key)
      const latest = saved?.sessions?.flatMap((session) => session.runs).find((item) => item.id === run.id)
      if (latest) {
        run.imageQuestion = undefined
        Object.assign(run, copy(latest))
        recoverSessions([{ ...session, runs: [run] }])
        // A stale tab must not turn a sample approval into full narration or video approval.
        if ((run.voiceOver || run.brief) && run.revision !== reviewedRevision) return
        if (run.speech && run.state === 'review' && (!reviewing || run.speech.preview?.id !== reviewedPreview)) return
        if (['completed', 'failed', 'uncertain', 'limited', 'cancelled'].includes(run.state) && !speechRetry(run) && action !== 'rejoin') return
      }
      assertActive()
      if (action === 'rejoin') {
        // Never enter the planner or the paid submission loop for a finished run.
        if (!canRejoinSpeech(run) || !run.speech) return
        const source = await readSpeechSource(speechRecordings(run, availableAssets(session, run)), token, signal)
        if (source.digest !== run.speech.digest) throw new Error('原录音内容已改变，旧成片已保留。')
        const result = await composeSpeech(run, source, token, signal)
        assertActive()
        if (!(result.timingVersion >= 3)) throw new Error('当前服务尚未支持首尾帧衔接，旧成片已保留。')
        run.speech.output = result.asset
        run.speech.outputTimingVersion = result.timingVersion
        run.error = ''
        run.messages.push(`已用原片重新合成，两个版本均保留在「我的创作」。${result.note}`)
        await persist()
        return
      }
      if (typeof action === 'object' && 'brief' in action) {
        if (!run.brief || run.state !== 'review' || run.steps.length || run.speech || run.voiceOver) return
        run.brief = copy(action.brief)
        run.references = copy(action.references)
        run.prompt = briefPrompt(action)
        if (session.runs[0]?.id === run.id) session.title = run.prompt.slice(0, 28)
        action = false
      }
      // A role answer only creates a proposal, even if another tab has already answered.
      if (typeof action === 'object' && (!run.imageQuestion || run.steps.length || run.state !== 'review')) return
      if (run.imageQuestion && typeof action !== 'object') return
      if (action === true || action === 'realign') {
        if (!run.speech || run.speech.ends.length < 2 || run.state !== 'review') return
        if (action === 'realign') {
          if (!run.speech.preview || run.speech.previewTimingVersion || run.steps[0]?.state !== 'completed'
            || run.steps[0].tool !== 'create_video' || !run.steps[0].task?.id) return
          run.messages = ['正在用已有首段校准画面节奏，不会重新生成视频。']
        } else {
          if (run.speech.preview || run.steps.some(step => step.state !== 'planned')) return
          // Freeze the displayed cuts. Preview approval covers only the first video, including on reconnect.
          run.steps = run.steps.filter(step => step.tool === 'create_video')
          run.messages = ['已按录音停顿固定切点，仅生成第 1 段，保留原声。']
        }
        run.speech.previewOnly = true
        run.state = 'running'
        await persist()
        assertActive()
      }
      // Check the latest persisted run under the lock before changing the planning model.
      if (resumeModel && canChangePlanner(run)) {
        run.model = findAgentModel(deps.models(), 'create_text', resumeModel).model
      }
      run.error = ''
      for (const asset of run.references) {
        await cacheRecording(asset, token)
        assertActive()
      }
      if (run.brief && !run.steps.length) {
        try {
          await planBrief(run, deps.models(), token, signal)
          assertActive()
        } catch (error) {
          assertActive()
          run.state = 'failed'
          throw error
        }
        await persist()
        return
      }
      if (!run.steps.length && shouldPlanVoiceOver(run)) {
        try {
          planVoiceOver(run, deps.models(), typeof action === 'object' ? action.roles : undefined)
        } catch (error) {
          run.state = 'failed'
          throw error
        }
        await persist()
        // Only a requested writing step can start immediately. Narration always needs approval.
        if (run.state !== 'running') return
        assertActive()
      }
      const voiceStage = run.voiceOver && !run.speech
      let voiceSample: AgentAsset | undefined
      const request = run.voiceOver || run.brief ? undefined : speechRequest(session, run)
      const original = request?.audio
      let originalSource: AgentAsset | undefined
      let speechSource: Awaited<ReturnType<typeof readSpeechSource>> | undefined
      if (!run.steps.length) {
        const model = request?.execute && speechModel(deps.models(), run)
        const limit = model && model.config ? videoAudioLimit(model.config) : 0
        const roles = typeof action === 'object' ? action.roles : request && spokenImageRoles(request.context, request.images.length)
        if (typeof action === 'object' && (!request || !model || !limit ||
          run.imageQuestion?.length !== request.images.length ||
          run.imageQuestion.some((image, i) => image.id !== request.images[i].id))) {
          run.error = '图片或可用模型有变化，请重新选择素材和模型。'
          return
        }
        // Decode direct talking-head requests only once, in selection order.
        const direct = request && model && (request.voices.length > 1 || (request.talking && request.images.length > 0))
        for (const asset of new Set([...run.references, original])) {
          if (asset?.kind !== 'audio' || asset.audioDuration || (direct && request.voices.includes(asset))) continue
          if (asset === original && limit && !asset.dataUrl) {
            originalSource = await resolveReferenceAudio(asset, signal, token, MAX_SPEECH_BYTES)
            assertActive()
            originalSource.audioDuration = await readRecordingDuration(originalSource)
            asset.audioDuration = originalSource.audioDuration
          } else if (asset.localAudio) {
            const cached = await resolveReferenceAudio(asset, signal, token)
            asset.audioDuration = await readRecordingDuration(cached)
          } else if (asset.dataUrl) asset.audioDuration = await readRecordingDuration(asset)
          assertActive()
        }
        if (request && model && limit && original &&
          (direct || (original.audioDuration || 0) > limit)) {
          if (request.images.length > 1 && (!roles || !validImageRoles(roles, request.images.length))) {
            run.imageQuestion = request.images.map(({ id, name, url }) => ({ id, name, url }))
            run.messages = ['这几张图分别怎么用？请选择一张讲者图，背景图可选，其余图片可作为风格参考。']
            run.state = 'review'
            await persist()
            return
          }
          try {
            if (!request.images.length) throw new Error('请同时选择讲者人物图和原音频，即可自动分段制作口播。')
            const source = await readSpeechSource(originalSource ? [originalSource] : request.voices, token, signal)
            assertActive()
            if (run.imageQuestion) {
              run.imageQuestion = undefined
              run.messages = []
            }
            planSpeech(run, request, source, model, deps.models(), roles || [])
          } catch (error) {
            assertActive()
            run.state = 'failed'
            throw error
          }
          // A single confirmation covers all of the displayed paid tasks.
          run.state = 'review'
          await persist()
          return
        }
      }
      if (run.speech) {
        const source = speechRecordings(run, availableAssets(session, run))
        const pending = run.speech.previewOnly ? run.steps.slice(0, 1) : run.steps
        if (pending.some(step => step.state === 'planned')) await checkSpeechReady(token, signal, run.speech.ends)
        assertActive()
        speechSource = await readSpeechSource(source, token, signal)
        assertActive()
        if (speechSource.digest !== run.speech.digest) throw new Error('原录音内容已变化，为防止错位已暂停后续生成。')
        originalSource = speechSource.audio
      }
      while (true) {
        assertActive()
        const firstOnly = run.speech?.previewOnly || (voiceStage && run.voiceOver?.previewOnly)
        for (const step of firstOnly ? run.steps.slice(0, 1) : run.steps) {
          if (step.state === 'completed') continue
          assertActive()
          if (['failed', 'uncertain', 'submitting'].includes(step.state))
            throw new Error('该步骤的提交结果未确认，请先在生成记录中核对')
          run.state = 'running'
          if (!step.task) {
            const assets = availableAssets(session, run)
            const inputs = step.assetIds
              .map((id) => originalSource?.id === id ? originalSource : assets.find((asset) => asset.id === id))
              .filter(Boolean) as AgentAsset[]
            for (const dependency of step.inputSteps) {
              const source = run.steps.find((item) => item.id === dependency)
              if (!source || source.state !== 'completed') throw new Error('引用步骤尚未完成，已停止后续调用')
              inputs.push(...source.outputs)
            }
            let prepared: ReturnType<typeof prepareTool>
            try {
              const model = findAgentModel(deps.models(), step.tool, step.model)
              const unique = [...new Map(inputs.map((asset) => [asset.id, asset])).values()]
              if (step.tool === 'synthesize_speech' && step.model === REFERENCE_VOICE_MODEL) {
                if (!voiceStage || unique.length !== 1 || unique[0].id !== run.voiceOver?.sampleId)
                  throw new Error('请先确认要使用的音色样本。')
                voiceSample ??= await prepareVoiceSample(run, token, signal)
                assertActive()
                unique[0] = voiceSample
              }
              if (step.tool === 'transcribe_audio' && unique.length === 1) {
                unique[0] = speechSource && !speechSource.audio.dataUrl
                  ? await completeRecording(speechSource)
                  : await prepareTranscriptionAudio(unique[0], model.capabilities, signal, token)
                assertActive()
              }
              if (step.tool === 'create_video' && speechSource) {
                refineSpeech(run, model, speechSource)
                const index = unique.findIndex(asset => asset.id === run.speech!.audioId)
                if (index < 0) throw new Error('未找到本段原声')
                unique[index] = await sliceSpeech(run, step, speechSource)
                assertActive()
              } else if (step.tool === 'create_video') {
                if (original && !unique.some(asset => asset.id === original.id))
                  throw new Error('视频方案没有引用指定的原音频，已停止提交。请重新选择音频并说明按原声制作口播。')
                for (const [index, asset] of unique.entries()) {
                  if (asset.kind !== 'audio') continue
                  const source = await resolveReferenceAudio(asset, signal, token)
                  assertActive()
                  unique[index] = { ...source, audioDuration: await readRecordingDuration(source) }
                  assertActive()
                }
              }
              prepared = prepareTool(step, model, unique)
              if (speechSource && step.tool === 'create_video') {
                await attachSpeechFrame(run, step, model, prepared, token, signal)
                assertActive()
              }
              step.fingerprint = await toolFingerprint(prepared)
              if (!voiceStage && run.steps.some((other) => other.id !== step.id && other.fingerprint === step.fingerprint))
                throw new Error('已阻止重复的创作调用，请修改创作要求后再试')
            } catch (error) {
              // Pausing an audio read happens before any task has been submitted.
              assertActive()
              step.state = error instanceof SpeechFrameError ? 'planned' : 'failed'
              run.state = error instanceof SpeechFrameError ? 'paused' : 'failed'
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
              if (run.speech && interruptedVideo(step, message(error))) {
                run.state = 'paused'
                step.error = ''
                await persist()
                return
              }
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
        if (designingSpeaker(run)) {
          acceptSpeaker(run)
          await planBrief(run, deps.models(), token, signal)
          await persist()
          return
        }
        if (voiceStage) {
          await finishVoiceOver(run, deps.models(), token, signal)
          await persist()
          return
        }
        if (run.speech && speechSource) {
          run.state = 'running'
          await persist()
          assertActive()
          const result = await composeSpeech(run, speechSource, token, signal)
          if (run.speech.previewOnly) {
            run.speech.preview = result.asset
            run.speech.previewTimingVersion = result.timingVersion
            run.speech.previewOnly = false
            run.state = 'review'
            run.messages = [`第 1 段已配回原声。${result.note}其余片段尚未提交，继续制作时会复用这一段。`]
            await persist()
            return
          }
          run.speech.output = result.asset
          run.speech.outputTimingVersion = result.timingVersion
          run.state = 'completed'
          run.messages.push(`完整口播视频已保存到「我的创作」。${result.note}`)
          await persist()
          return
        }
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
        if (run.review || plan.requiresReview) {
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
      if (action !== 'rejoin' && !['uncertain', 'failed'].includes(run.state))
        run.state = run.imageQuestion ? 'review' : 'paused'
      run.error = signal.aborted ? '已暂停后续步骤。点击继续可查询已提交的任务。' : message(error)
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
  async function send(prompt: string, model: string, references: AgentAsset[], review: boolean, pinnedModel = '', brief?: SpeechBrief) {
    if (!identity.value) throw new Error('请先登录后开始创作')
    if (busy.value || loading.value) return false
    if (!prompt.trim() || prompt.length > 8000) throw new Error('请输入创作要求，最多 8000 字')
    if (!brief) promptMentions(prompt, references)
    findAgentModel(deps.models(), 'create_text', model)
    if (activeSession.value?.runs.some((run) => ['paused', 'running', 'planning', 'review'].includes(run.state)))
      throw new Error('请先继续或结束当前任务，再发送新消息')
    if (!activeSession.value) newSession()
    const session = activeSession.value!
    const run: AgentRun = {
      id: newId(),
      prompt: prompt.trim(),
      model,
      pinnedModel,
      ...(brief ? { brief: copy(brief) } : {}),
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
  async function resume(run: AgentRun, resumeModel?: string, action: PreviewAction = false) {
    const session = sessions.value.find((item) => item.runs.some((candidate) => candidate.id === run.id))
    if (!session || (!['paused', 'review'].includes(run.state) && !speechRetry(run) && action !== 'rejoin')) return
    await execute(session, run, resumeModel, action)
  }
  async function finish(run: AgentRun) {
    if (busy.value) return
    if (['paused', 'review'].includes(run.state)) {
      const end = async (lock?: unknown) => {
        if (lock === null) throw new Error('另一个页面正在执行本轮创作，请先在那里暂停')
        const saved = await historyStore.getItem<{ sessions: AgentSession[] }>(identity.value)
        const latest = saved?.sessions?.flatMap((session) => session.runs).find((item) => item.id === run.id)
        if (latest) {
          Object.assign(run, copy(latest))
          recoverInterruptedSpeech(run)
        }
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
