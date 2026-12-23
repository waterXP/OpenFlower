import { buildGptImage26Payload, createGptImage26Options, isGptImage26Model, validateGptImage26Options, type GptImage26Options } from '../../image/gptImage26Options'
import { fetchDrawTaskAPI } from '@/api/mjDraw'
import { fetchSSE } from '@/api/sse/fetchsse'
import { useAuthStore } from '@/store/modules/auth'
import { isLocalNetworkAbnormal } from './utils/network'
import { createFakeProgress } from './useFakeProgress'
import ImgActionsApi from '@/api/imgActions'
import { buildGenerationRunPatch, durableGenerationPayload, isCurrentGenerationRun } from './utils/canvasGenerationState'
import { readSeedreamLayers, type SeedreamLayer } from './utils/seedreamLayers'
import { buildSeedreamFocusInstruction } from './utils/seedreamFocusPrompt'
import { createSeedreamImageOptions, getSeedream55Background, isDolaSeedreamModel, isLatestImageModel, isSeedream55, isSeedreamImageModel, validateLatestImageReferences, type SeedreamImageOptionInput } from '../../image/imageModelCatalog'

export function useImageGen(deps: { currentCanvasId?: { value: string | null }; getUserId?: () => string; updateNodeData: (id: string, data: any) => void; setEdgesRunningFor: (id: string, running: boolean) => void; safeSendCanvasCollabEvent: (type: string, payload: any) => void; propagateImage?: (id: string) => void; findNode?: (id: string) => any; refreshBalance?: () => void | Promise<void>; onImageLayers?: (id: string, layers: SeedreamLayer[], runId: string) => void }) {
  const timers: Record<string, any> = {}
  const controllers: Record<string, AbortController> = {}
  const stoppedIds: Set<string> = new Set() // 已停止的任务ID，防止竞态覆盖
  const activeTaskTokens: Record<string, string> = {}
  // 全局累计重连次数：跨多次 startStreamByDbId 递归调用保持状态，防止无限重连
  const streamRetryCounts: Record<string, number> = {}
  const importedLayerRuns = new Set<string>()
  function layerResultPatch(result: any, runId: string) {
    const layers = readSeedreamLayers(result)
    if (!layers.length) return { seedreamLayers: [], seedreamLayerRunId: '' }
    return { title: '图层拆分', seedreamLayers: layers, seedreamLayerRunId: runId }
  }
  function importResultLayers(id: string, result: any, runId: string) {
    if (!isCurrentTask(id)) return
    const layers = readSeedreamLayers(result)
    const key = `${taskCanvasIds[id]}:${id}:${runId}`
    if (!layers.length || importedLayerRuns.has(key)) return
    deps.onImageLayers?.(id, layers, runId)
    importedLayerRuns.add(key)
  }
  // 伪进度：本地按指数衰减曲线推进，停在 90%；真实 SSE progress 用 bump 合并
  const fakeProgress = createFakeProgress({
    onTick: (id, v) => {
      if (stoppedIds.has(id)) return
      if (!isCurrentTask(id)) return
      if (!hasActiveTask(id)) return
      updateIfCurrent(id, { isLoading: true, progress: v } as any)
    },
  })
  // 任务终结：所有完成 / 失败 / 超时路径都通过此函数收尾，确保伪进度 timer 被停掉
  function markEnd(id: string) {
    try { fakeProgress.stop(id) } catch {}
    if (isCurrentTask(id)) deps.setEdgesRunningFor(id, false)
  }
  function taskToken(kind: 'task' | 'db', value: string | number) {
    return `${kind}:${String(value || '')}`
  }
  function isActiveTask(id: string, token?: string) {
    if (!isCurrentTask(id)) return false
    if (!token) return !activeTaskTokens[id]
    return activeTaskTokens[id] === token
  }
  function hasActiveTask(id: string) {
    return !!activeTaskTokens[id]
  }
  function setActiveTask(id: string, token: string) {
    activeTaskTokens[id] = token
    taskIdentities.set(token, { canvasId: taskCanvasIds[id], userId: taskUserIds[id], propagateImage: taskPropagateImages[id] !== false })
  }
  function clearActiveTaskIfCurrent(id: string, token?: string) {
    if (!token || activeTaskTokens[id] === token) delete activeTaskTokens[id]
  }
  function cleanupNodeRuntime(id: string) {
    try { if (timers[id]) { clearTimeout(timers[id]); timers[id] = null } } catch { }
    try { if (controllers[id]) { controllers[id].abort(); delete controllers[id] } } catch { }
    try { fakeProgress.stop(id) } catch {}
    delete streamRetryCounts[id]
  }
  function settle(id: string, token?: string) {
    if (!id) return
    stoppedIds.add(id)
    cleanupNodeRuntime(id)
    clearActiveTaskIfCurrent(id, token)
    if (isCurrentTask(id)) deps.setEdgesRunningFor(id, false)
  }

  function refreshBalance(delay = 0) {
    if (!deps.refreshBalance) return
    const userId = deps.getUserId?.()
    const run = () => { try { if (!deps.getUserId || deps.getUserId() === userId) void deps.refreshBalance?.() } catch {} }
    if (delay > 0) setTimeout(run, delay)
    else run()
  }

  const taskCanvasIds: Record<string, string> = {}
  const taskUserIds: Record<string, string> = {}
  const taskPropagateImages: Record<string, boolean> = {}
  const taskIdentities = new Map<string, { canvasId: string; userId?: string; propagateImage: boolean }>()
  function rememberTaskCanvas(id: string, canvasId?: string) {
    taskCanvasIds[id] = String(canvasId || deps.currentCanvasId?.value || '')
    if (deps.getUserId) taskUserIds[id] = String(deps.getUserId() || '')
  }
  function isCurrentCanvas(canvasId?: string) {
    return !canvasId || !deps.currentCanvasId || String(deps.currentCanvasId.value || '') === String(canvasId || '')
  }
  function isCurrentTask(id: string) {
    return isCurrentCanvas(taskCanvasIds[id]) && (!deps.getUserId || taskUserIds[id] === String(deps.getUserId() || ''))
  }
  function prepareTaskResume(id: string, token: string) {
    const previous = taskIdentities.get(token)
    if (previous && (!isCurrentCanvas(previous.canvasId) || (deps.getUserId && previous.userId !== String(deps.getUserId() || '')))) return false
    rememberTaskCanvas(id)
    taskPropagateImages[id] = previous?.propagateImage !== false
    return true
  }
  function propagateImageResult(id: string) {
    if (!isCurrentTask(id) || taskPropagateImages[id] === false) return
    try { deps.propagateImage?.(id) } catch { }
  }
  function updateIfCurrent(id: string, data: any) {
    if (!isCurrentTask(id)) return false
    deps.updateNodeData(id, data)
    return true
  }
  function sendIfCurrent(id: string, type: string, payload: any) {
    if (!isCurrentTask(id)) return false
    const nextPayload = type === 'node_update'
      ? durableGenerationPayload(payload, 'image', activeTaskTokens[id] || payload?.patch?.data?.currentGenerationRunId)
      : payload
    deps.safeSendCanvasCollabEvent(type, nextPayload)
    return true
  }
  function sendGenerationUpdate(id: string, data: any, runId?: string) {
    const payload = { id, patch: { data } }
    return sendIfCurrent(id, 'node_update', durableGenerationPayload(payload, 'image', runId))
  }
  function buildImageStartPatch(runId: string, extra: any = {}) {
    return buildGenerationRunPatch('image', runId, {
      isLoading: true,
      _pendingResume: true,
      error: null,
      progress: null,
      imgTaskId: '',
      imgDbId: 0,
      ...extra,
    })
  }
  function buildImageTaskPatch(runId: string, taskId: string) {
    return buildGenerationRunPatch('image', runId, {
      isLoading: true,
      _pendingResume: true,
      error: null,
      imgTaskId: taskId,
      imgDbId: 0,
    })
  }
  function buildImageDbPatch(runId: string, dbId: number) {
    return buildGenerationRunPatch('image', runId, {
      isLoading: true,
      _pendingResume: true,
      error: null,
      imgTaskId: '',
      imgDbId: dbId,
    })
  }
  function logStaleGenerationResult(id: string, expected: string, actual: string, phase: string) {
    try {
      console.warn('[canvas-generation] stale result ignored', {
        nodeId: id,
        kind: 'image',
        expectedRunId: expected,
        actualRunId: actual,
        phase,
      })
    } catch {}
  }
  function isActiveImageGeneration(id: string, token: string, phase: string) {
    if (!isActiveTask(id, token)) return false
    const node = deps.findNode?.(id) as any
    if (!isCurrentGenerationRun(node, 'image', token)) {
      logStaleGenerationResult(id, String(node?.data?.currentGenerationRunId || ''), token, phase)
      return false
    }
    return true
  }

  function fluxScaleFormat(scale: string) {
    const obj: Record<string, string> = { '1:1': '1024x1024', '3:2': '512x1024', '3:4': '960x1280', '4:3': '1280x960', '9:16': '768x1366', '16:9': '1366x768' }
    return obj[scale] || '1024x1024'
  }

  /**
   * 判断 URL 是否为第三方 AI API 可访问的公网直链。
   * blob: 是浏览器本地对象 URL，外部服务器无法访问；
   * 相对路径（/ 开头）是本站内部路由，同样无法被第三方拉取。
   */
  function isValidPublicUrl(url: string): boolean {
    if (!url || typeof url !== 'string') return false
    if (url.startsWith('blob:')) return false
    if (url.startsWith('/')) return false
    return /^https?:\/\//.test(url)
  }

  // 移除列表轮询，统一使用单任务模式和 SSE

  async function startStreamByTask(id: string, message_id: string, retryCount = 0, token = taskToken('task', message_id)) {
    if (!isActiveTask(id, token)) return
    if (timers[id]) { try { clearTimeout(timers[id]) } catch { } }
    if (controllers[id]) { try { controllers[id].abort() } catch { } }
    const controller = new AbortController()
    controllers[id] = controller
    const authStore = useAuthStore()
    const headers: any = { Authorization: authStore.token ? `Bearer ${authStore.token}` : '' }
    // 标志位：任务是否已明确结束（成功或失败），用于阻止后续重试
    let taskCompleted = false
    if (!fakeProgress.has(id)) fakeProgress.start(id, { tau: 12 })
    try {
      await fetchSSE(`/api/midjourney/task/${message_id}/stream`, {
        method: 'GET',
        headers,
        signal: controller.signal,
        onMessage: (data: string) => {
          try {
            // 竞态检查：如果已停止，忽略消息
            if (stoppedIds.has(id) || !isActiveTask(id, token)) return
            const j = JSON.parse(data || '{}')
            const type = j?.type || ''
            const d = j?.data || {}
            if (type === 'progress') {
              const s = d?.status;
              if (s === 4 || s === 5 || s === 'FAILURE' || s === 'EXCEPTION' || s === 'TIMEOUT') {
                const msg = d?.message || (s === 5 || s === 'TIMEOUT' ? '任务超时' : '图片生成失败，请稍后重试');
                updateIfCurrent(id, { isLoading: false, error: { message: msg } } as any);
                sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: false, error: { message: msg } } } });
                markEnd(id);
                refreshBalance(800);
                taskCompleted = true; // 标记任务已结束，阻止重试
                return;
              }
              const raw = String(d?.progress ?? '')
              const n = raw.endsWith('%') ? parseFloat(raw.replace('%', '')) : (isNaN(Number(raw)) ? 0 : Number(raw))
              if (stoppedIds.has(id) || !isActiveTask(id, token)) return // 再次检查
              const merged = fakeProgress.bump(id, isNaN(n) ? 0 : n)
              updateIfCurrent(id, { isLoading: true, progress: merged } as any)
              sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: true, progress: merged } } })
              if (isActiveTask(id, token)) deps.setEdgesRunningFor(id, true)
              return
            }
            if (type === 'result') {
              let url = d?.imageUrl || ''
              const imgs: string[] = []
              const arr1 = Array.isArray(d?.imageUrls) ? d.imageUrls : []
              const arr2 = Array.isArray(d?.imgUrls) ? d.imgUrls : []
              for (const it of arr1) { const u = (typeof it === 'string') ? it : (it?.url || ''); if (u) imgs.push(u) }
              for (const it of arr2) { const u = (typeof it === 'string') ? it : (it?.url || ''); if (u && !imgs.includes(u)) imgs.push(u) }
              if (imgs.length) url = imgs[0]
              if (url) {
                const patch = { title: '生成图片', content: url, contentImages: imgs.length ? imgs : [url], primaryIndex: 0, isObjectUrl: false, isLoading: false, error: null, progress: 100, _pendingResume: undefined, ...layerResultPatch(d, token) }
                updateIfCurrent(id, patch as any)
                markEnd(id)
                sendIfCurrent(id, 'node_update', { id, patch: { data: patch } })
                clearActiveTaskIfCurrent(id, token)
                importResultLayers(id, d, token)
                propagateImageResult(id)
                refreshBalance()
              } else {
                // result 消息中无 URL，可能是异常，停止 loading 避免卡死
                updateIfCurrent(id, { isLoading: false, error: { message: '图片生成失败，未获取到图片地址' } } as any)
                markEnd(id)
                clearActiveTaskIfCurrent(id, token)
              }
              taskCompleted = true; // 标记任务已结束
            }
            if (type === 'error') {
              // 注意：此处是业务层 JSON 消息，不应使用 isLocalNetworkAbnormal 过滤
              // isLocalNetworkAbnormal 只用于连接层的 onError/catch
              const msg = d?.message || '图片生成失败，请稍后重试'
              updateIfCurrent(id, { isLoading: false, error: { message: msg }, _pendingResume: undefined } as any)
              sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: false, error: { message: msg }, _pendingResume: undefined } } })
              markEnd(id)
              clearActiveTaskIfCurrent(id, token)
              refreshBalance(800)
              taskCompleted = true; // 标记任务已结束，阻止重试
            }
          } catch { }
        },
        onError: (e: any) => {
          // 网络异常时，只有在任务未明确完成时才重试
          if (!taskCompleted) {
            // 4xx 错误直接停止重试
            if (e && e.statusCode >= 400 && e.statusCode < 500) {
              const msg = e.statusText || '请求失败，请稍后重试'
              if (isActiveTask(id, token)) {
                updateIfCurrent(id, { isLoading: false, error: { message: `连接异常: ${msg}` } } as any)
                markEnd(id)
                clearActiveTaskIfCurrent(id, token)
              }
              return
            }
            const maxRetries = 5
            if (retryCount >= maxRetries) {
              if (isActiveTask(id, token)) {
                updateIfCurrent(id, { isLoading: false, error: { message: '网络连接超时，请刷新重试' } } as any)
                markEnd(id)
                clearActiveTaskIfCurrent(id, token)
              }
              return
            }
            const delay = Math.min(1000 * Math.pow(2, retryCount), 15000)
            if (!stoppedIds.has(id) && isActiveTask(id, token)) timers[id] = setTimeout(() => startStreamByTask(id, message_id, retryCount + 1, token), delay)
          }
        }
      })
    } catch (e: any) {
      // 网络异常时，只有在任务未明确完成时才重试
      if (!taskCompleted) {
        // 4xx 错误直接停止重试
        if (e && e.statusCode >= 400 && e.statusCode < 500) {
          const msg = e.statusText || '请求失败，请稍后重试'
          if (isActiveTask(id, token)) {
            updateIfCurrent(id, { isLoading: false, error: { message: `连接异常: ${msg}` } } as any)
            markEnd(id)
            clearActiveTaskIfCurrent(id, token)
          }
          return
        }
        const maxRetries = 5
        if (retryCount >= maxRetries) {
          if (isActiveTask(id, token)) {
            updateIfCurrent(id, { isLoading: false, error: { message: '网络连接超时，请刷新重试' } } as any)
            markEnd(id)
            clearActiveTaskIfCurrent(id, token)
          }
          return
        }
        const delay = Math.min(1000 * Math.pow(2, retryCount), 15000)
        if (!stoppedIds.has(id) && isActiveTask(id, token)) timers[id] = setTimeout(() => startStreamByTask(id, message_id, retryCount + 1, token), delay)
      }
    }
  }

  async function startStreamByDbId(id: string, dbId: number, retryCount = 0, token = taskToken('db', dbId)) {
    if (!isActiveTask(id, token)) return
    // 使用全局累计计数器，防止流正常关闭后 retryCount 被重置为0导致无限重连
    if (!(id in streamRetryCounts)) streamRetryCounts[id] = 0
    if (timers[id]) { try { clearTimeout(timers[id]) } catch { } }
    if (controllers[id]) { try { controllers[id].abort() } catch { } }
    const controller = new AbortController()
    controllers[id] = controller
    const authStore = useAuthStore()
    const headers: any = { Authorization: authStore.token ? `Bearer ${authStore.token}` : '' }
    // 标志位：任务是否已明确结束（成功或失败），用于阻止后续重试
    let taskCompleted = false
    if (!fakeProgress.has(id)) fakeProgress.start(id, { tau: 12 })
    try {
      await fetchSSE(`/api/midjourney/task/by-id/${dbId}/stream`, {
        method: 'GET',
        headers,
        signal: controller.signal,
        onMessage: (data: string) => {
          try {
            // 竞态检查：如果已停止，忽略消息
            if (stoppedIds.has(id) || !isActiveTask(id, token)) return
            const j = JSON.parse(data || '{}')
            const type = j?.type || ''
            const d = j?.data || {}
            if (type === 'progress') {
              const s = d?.status;
              if (s === 4 || s === 5 || s === 'FAILURE' || s === 'EXCEPTION' || s === 'TIMEOUT') {
                const msg = d?.message || (s === 5 || s === 'TIMEOUT' ? '任务超时' : '图片生成失败，请稍后重试');
                updateIfCurrent(id, { isLoading: false, error: { message: msg } } as any);
                sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: false, error: { message: msg } } } });
                markEnd(id);
                refreshBalance(800);
                taskCompleted = true; // 标记任务已结束，阻止重试
                return;
              }
              const raw = String(d?.progress ?? '')
              const n = raw.endsWith('%') ? parseFloat(raw.replace('%', '')) : (isNaN(Number(raw)) ? 0 : Number(raw))
              if (stoppedIds.has(id) || !isActiveTask(id, token)) return // 再次检查
              const merged = fakeProgress.bump(id, isNaN(n) ? 0 : n)
              updateIfCurrent(id, { isLoading: true, progress: merged } as any)
              sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: true, progress: merged } } })
              if (isActiveTask(id, token)) deps.setEdgesRunningFor(id, true)
              return
            }
            if (type === 'result') {
              let url = d?.imageUrl || ''
              const imgs: string[] = []
              const arr1 = Array.isArray(d?.imageUrls) ? d.imageUrls : []
              const arr2 = Array.isArray(d?.imgUrls) ? d.imgUrls : []
              for (const it of arr1) { const u = (typeof it === 'string') ? it : (it?.url || ''); if (u) imgs.push(u) }
              for (const it of arr2) { const u = (typeof it === 'string') ? it : (it?.url || ''); if (u && !imgs.includes(u)) imgs.push(u) }
              if (imgs.length) url = imgs[0]
              if (url) {
                const patch = { title: '生成图片', content: url, contentImages: imgs.length ? imgs : [url], primaryIndex: 0, isObjectUrl: false, isLoading: false, error: null, progress: 100, _pendingResume: undefined, ...layerResultPatch(d, token) }
                updateIfCurrent(id, patch as any)
                markEnd(id)
                sendIfCurrent(id, 'node_update', { id, patch: { data: patch } })
                clearActiveTaskIfCurrent(id, token)
                importResultLayers(id, d, token)
                propagateImageResult(id)
                refreshBalance()
              } else {
                // 有 result 但无 URL，可能是失败或异常，停止 loading 以免死循环
                updateIfCurrent(id, { isLoading: false } as any)
                markEnd(id)
                clearActiveTaskIfCurrent(id, token)
              }
              taskCompleted = true; // 标记任务已结束
            }
            if (type === 'error') {
              // 注意：此处是业务层 JSON 消息，不应使用 isLocalNetworkAbnormal 过滤
              const msg = d?.message || '图片生成失败，请稍后重试'
              updateIfCurrent(id, { isLoading: false, error: { message: msg }, _pendingResume: undefined } as any)
              sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: false, error: { message: msg }, _pendingResume: undefined } } })
              markEnd(id)
              clearActiveTaskIfCurrent(id, token)
              refreshBalance(800)
              taskCompleted = true; // 标记任务已结束，阻止重试
            }
          } catch { }
        },
        onError: (e: any) => {
          // 网络异常时，只有在任务未明确完成时才重试
          if (!taskCompleted) {
            // 4xx 错误直接停止重试
            if (e && e.statusCode >= 400 && e.statusCode < 500) {
              const msg = e.statusText || '请求失败，请稍后重试'
              if (isActiveTask(id, token)) {
                updateIfCurrent(id, { isLoading: false, error: { message: `连接异常: ${msg}` } } as any)
                markEnd(id)
                clearActiveTaskIfCurrent(id, token)
              }
              return
            }
            const maxRetries = 5
            if (retryCount >= maxRetries) {
              if (isActiveTask(id, token)) {
                updateIfCurrent(id, { isLoading: false, error: { message: '网络连接超时，请刷新重试' } } as any)
                markEnd(id)
                clearActiveTaskIfCurrent(id, token)
              }
              return
            }
            const delay = Math.min(1000 * Math.pow(2, retryCount), 15000)
            if (isActiveTask(id, token)) timers[id] = setTimeout(() => startStreamByDbId(id, dbId, retryCount + 1, token), delay)
          }
        }
      })
      // 流正常结束后，只有在任务未明确完成时才重试
      if (!taskCompleted) {
        streamRetryCounts[id] = (streamRetryCounts[id] || 0) + 1
        const globalRetry = streamRetryCounts[id]
        const maxGlobalRetries = 8 // 全局最多重连8次（约2分钟），防止无限重连
        if (globalRetry > maxGlobalRetries) {
          if (isActiveTask(id, token)) {
            updateIfCurrent(id, { isLoading: false, error: { message: '任务等待超时，请刷新重试' } } as any)
            markEnd(id)
            clearActiveTaskIfCurrent(id, token)
          }
          delete streamRetryCounts[id]
          return
        }
        // 连接正常关闭但任务未完成，延迟重连（使用全局计数计算退避）
        const delay = Math.min(1000 * Math.pow(2, Math.min(globalRetry, 4)), 15000)
        if (isActiveTask(id, token)) timers[id] = setTimeout(() => startStreamByDbId(id, dbId, 0, token), delay)
      } else {
        delete streamRetryCounts[id] // 任务完成，清理计数器
      }
    } catch (e: any) {
      // 网络异常时，只有在任务未明确完成时才重试
      if (!taskCompleted) {
        // 4xx 错误直接停止重试
        if (e && e.statusCode >= 400 && e.statusCode < 500) {
          const msg = e.statusText || '请求失败，请稍后重试'
          if (isActiveTask(id, token)) {
            updateIfCurrent(id, { isLoading: false, error: { message: `连接异常: ${msg}` } } as any)
            markEnd(id)
            clearActiveTaskIfCurrent(id, token)
          }
          delete streamRetryCounts[id]
          return
        }
        const maxRetries = 5
        if (retryCount >= maxRetries) {
          if (isActiveTask(id, token)) {
            updateIfCurrent(id, { isLoading: false, error: { message: '网络连接超时，请刷新重试' } } as any)
            markEnd(id)
            clearActiveTaskIfCurrent(id, token)
          }
          delete streamRetryCounts[id]
          return
        }
        const delay = Math.min(1000 * Math.pow(2, retryCount), 15000)
        if (isActiveTask(id, token)) timers[id] = setTimeout(() => startStreamByDbId(id, dbId, retryCount + 1, token), delay)
      } else {
        delete streamRetryCounts[id]
      }
    }
  }

  async function send(id: string, prompt: string, mode: string, scale: string, size: string, refImages: string[], canvasId?: string, opts?: SeedreamImageOptionInput & { kmOptions?: import('../../image/kmImageOptions').KmImageOptions; gptImage26Options?: Partial<GptImage26Options>; styleRefs?: string[]; charRefs?: string[]; omniRefs?: string[]; weights?: { iw?: number; sw?: number; cw?: number; ow?: number }; focusRefs?: Array<{ label: string; maskUrl?: string; sourceNodeId: string; point: { x: number; y: number } }>; rawPrompt?: string; compiledPrompt?: string; referenceMap?: Record<string, string>; canvasNodeId?: string; propagateImage?: boolean }) {
    if (!id || !prompt) return
    const seedreamOptions = createSeedreamImageOptions(mode, opts?.kmOptions ?? opts)
    const gptImage26Options = createGptImage26Options(opts?.gptImage26Options)
    if (isGptImage26Model(mode)) {
      const error = validateGptImage26Options(gptImage26Options, refImages, prompt)
      if (error) { try { (window as any).$message?.error(error) } catch {} ; return }
    }
    const readyRefs = refImages.filter(isValidPublicUrl)
    // Removing a pending image changes which reference 图1、图2、图3 point to.
    const referenceError = opts?.kmOptions && mode === 'qwen-image-2.0' && readyRefs.length !== refImages.length
      ? '参考图尚未上传完成或地址无效，请等待上传完成或重新选择图片'
      : validateLatestImageReferences(mode, refImages, seedreamOptions)
        || validateLatestImageReferences(mode, readyRefs, seedreamOptions)
    if (referenceError) {
      try { (window as any).$message?.error(referenceError) } catch {}
      return
    }
    rememberTaskCanvas(id, canvasId)
    if (!isCurrentTask(id)) return
    taskPropagateImages[id] = opts?.propagateImage !== false
    cleanupNodeRuntime(id)
    const startToken = `starting:${Date.now()}:${Math.random().toString(36).slice(2)}`
    setActiveTask(id, startToken)
    stoppedIds.delete(id) // 新任务开始，清除停止标记
    const normalizeMode = (m: string) => {
      const mm = String(m || '').toLowerCase()
      if (mm.includes('niji')) return 'niji'
      if (mm.includes('midjourney') || mm === 'mj' || mm === 'v' || mm.includes('mj')) return 'v'
      return m
    }
    const nm = normalizeMode(mode as unknown as string)
    let params: any
    const refs = [...refImages]
    if (nm === 'v' || nm === 'niji') {
      const styleRefs = (opts?.styleRefs || []).filter((u) => !!u)
      const charRefs = (opts?.charRefs || []).filter((u) => !!u)
      const omniRefs = (opts?.omniRefs || []).filter((u) => !!u)
      const clamp = (val: any, min: number, max: number, fallback: number) => {
        const n = Number(val)
        if (Number.isNaN(n)) return fallback
        return Math.min(max, Math.max(min, n))
      }
      const iw = clamp(opts?.weights?.iw, 0, 3, 1)
      const sw = clamp(opts?.weights?.sw, 0, 1000, 0)
      const cw = clamp(opts?.weights?.cw, 0, 100, 0)
      const ow = clamp(opts?.weights?.ow, 0, 1000, 0)
      const append = (base: string, segment: string) => {
        const safe = String(base || '').trim()
        if (!segment) return safe
        return safe ? `${safe} ${segment}` : segment
      }
      const promptWithRefs = refs.length ? `${refs.join(' ')} ${prompt}` : prompt
      let extraParam = scale ? `--ar ${scale}` : ''
      if (nm === 'niji') {
        const safe = String(extraParam || '').trim()
        extraParam = safe.includes('--niji 7') ? safe : (safe ? `${safe} --niji 7` : '--niji 7')
        if (refs.length) extraParam = append(extraParam, `--iw ${iw}`)
      }
      if (nm === 'v' || nm === 'niji') {
        if (refs.length) extraParam = append(extraParam, `--iw ${iw}`)
        if (styleRefs.length) extraParam = append(extraParam, `--sref ${styleRefs.join(' ')}`)
        if (styleRefs.length) extraParam = append(extraParam, `--sw ${sw}`)
        if (charRefs.length) extraParam = append(extraParam, `--cref ${charRefs.join(' ')}`)
        if (charRefs.length) extraParam = append(extraParam, `--cw ${cw}`)
        if (omniRefs.length) extraParam = append(extraParam, `--oref ${omniRefs[0]}`)
        if (omniRefs.length) extraParam = append(extraParam, `--ow ${ow}`)
      }
      params = {
        prompt: promptWithRefs,
        chinese_prompt: `${promptWithRefs}`,
        mode: nm,
        model: nm === 'v' ? 'mj' : 'niji',
        type: 'fast',
        extraParam,
        scale,
        imgUrl: undefined,
      }
    } else {
      params = { prompt, chinese_prompt: `${prompt}`, mode: nm, version: nm === 'seedream' ? 'doubao-seedream-4-0-250828' : (nm === 'doubao-seedream-4-5-251128' ? 'doubao-seedream-4-5-251128' : (nm === 'doubao-seedream-5-0' ? 'doubao-seedream-5-0-260128' : nm)), model: nm === 'flux' ? 'FLUX' : (nm === 'seedream' ? 'SEEDREAM_4_0' : (nm === 'doubao-seedream-4-5-251128' ? 'SEEDREAM_4_5' : (nm === 'doubao-seedream-5-0' ? 'SEEDREAM_5_0' : (nm === 'gpt-image-1.5' ? 'GPT_IMAGE' : (['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst'].includes(nm) ? 'GPT_IMAGE_2' : (nm === 'qwen-image-2.0' || nm === 'qwen-image-2.0-pro' ? 'QWEN_IMAGE_2' : 'NANO_BANANA'))))))  }
      params.aspectRatio = scale
      params.resolution = size
      if (isLatestImageModel(nm)) {
        params.model = nm
        params.outputFormat = 'png'
      }
      if (isSeedream55(nm)) {
        params.background = getSeedream55Background(opts?.background)
        params.image = refs.filter(isValidPublicUrl)
      } else if (isLatestImageModel(nm) || isSeedreamImageModel(nm)) {
        params.size = size; params.scale = scale
        if (refs.length) {
          const validRefs = refs.filter(isValidPublicUrl)
          if (validRefs.length < refs.length) {
            // 有参考图被过滤（如 blob: 临时 URL），提示用户
            try { (window as any).$message?.warning('部分参考图尚未上传完成，已自动跳过') } catch {}
          }
          if (validRefs.length) params.image = validRefs
        }
      } else if (nm === 'nano-banana' || nm === 'nano-banana-pro') {
        params.scale = scale; params.size = size; if (refs.length) params.prompt = `${refs.join(' ')} ${params.prompt}`
      } else if (['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst'].includes(nm)) {
        delete params.resolution
        if (nm === 'gpt-image-2' && scale) params.prompt = `${params.prompt} --ar ${scale}`
        if (refs.length) {
          const validRefs = refs.filter(isValidPublicUrl)
          if (validRefs.length < refs.length) {
            // 有参考图被过滤（如 blob: 临时 URL），提示用户
            try { (window as any).$message?.warning('部分参考图尚未上传完成，已自动跳过') } catch {}
          }
          if (validRefs.length) params.image = validRefs
        }
      } else if (nm === 'qwen-image-2.0' || nm === 'qwen-image-2.0-pro') {
        // Qwen Image 2.0 系列：直接透传 scale（宽高比字符串），后端负责映射为推荐分辨率
        params.scale = scale
        if (refs.length) {
          const validRefs = refs.filter(isValidPublicUrl)
          if (validRefs.length < refs.length) {
            try { (window as any).$message?.warning('部分参考图尚未上传完成，已自动跳过') } catch {}
          }
          if (validRefs.length) params.image = validRefs
        }
      } else {
        // flux 系列前端隐藏尺寸/比例选择，请求体里也不再传 scale/size
        const FLUX_FAMILY = ['flux', 'flux-dev', 'flux-pro', 'flux-kontext-max', 'flux-kontext-pro']
        const LEGACY_PROMPT_REF_MODELS = [...FLUX_FAMILY, 'qwen-image']
        if (FLUX_FAMILY.includes(nm)) {
          delete params.aspectRatio
          delete params.resolution
        } else if (!FLUX_FAMILY.includes(nm)) {
          params.scale = fluxScaleFormat(scale)
        }
        if (refs.length) {
          const validRefs = refs.filter(isValidPublicUrl)
          if (LEGACY_PROMPT_REF_MODELS.includes(nm)) params.prompt = `${validRefs.join(' ')} ${params.prompt}`
          else if (validRefs.length) params.image = validRefs
        }
      }
    }
    if (isGptImage26Model(nm)) {
      params.model = nm
      params.version = nm
      params.prompt = prompt
      params.image = refs
      delete params.aspectRatio
      delete params.resolution
      delete params.scale
      Object.assign(params, buildGptImage26Payload(gptImage26Options))
    }
    if (opts?.kmOptions && !isGptImage26Model(nm)) {
      // KM uses structured reference images and dimensions, not prompt suffixes.
      params.prompt = prompt
      params.image = readyRefs
      params.resolution = size
      delete params.outputFormat
      Object.assign(params, opts.kmOptions)
    } else if (isDolaSeedreamModel(nm)) {
      Object.assign(params, seedreamOptions)
      if (seedreamOptions.layerDecomposition) {
        delete params.aspectRatio
        delete params.scale
        params.size = size || 'auto'
        params.resolution = size || 'auto'
      }
    }
    // ── 方案 B：焦点标签 Prompt 增强 ──
    // 将焦点编辑选中的语义标签以自然语言描述注入到 prompt 尾部，
    // 引导底层 AI 模型聚焦修改指定元素。
    if (opts?.focusRefs && opts.focusRefs.length > 0) {
      params.focusRefs = opts.focusRefs // 原样保留（为未来 Mask 方案 A 预留）

      // 提取不重复的标签列表
      const labels = [...new Set(opts.focusRefs.map(r => r.label).filter(Boolean))]
      if (labels.length > 0) {
        // 构建自然语言焦点指令
        const focusInstruction = isDolaSeedreamModel(nm)
          ? buildSeedreamFocusInstruction(opts.focusRefs, Array.isArray(params.image) ? params.image : [], sourceId => String(deps.findNode?.(sourceId)?.data?.content || ''))
          : labels.length === 1
            ? `(Focus on the "${labels[0]}" area of the reference image, apply the modifications specifically to this element)`
            : `(Focus on these areas of the reference image: ${labels.map(l => `"${l}"`).join(', ')}. Apply modifications specifically to these elements)`

        // 追加到 prompt 末尾
        params.prompt = `${params.prompt} ${focusInstruction}`
        params.chinese_prompt = `${params.chinese_prompt || params.prompt}`
      }
    }
    const imgGenInfo = {
      kmOptions: opts?.kmOptions,
      ...(isDolaSeedreamModel(nm) ? seedreamOptions : {}),
      ...(isGptImage26Model(nm) ? { gptImage26Options } : {}),
      prompt: opts?.rawPrompt || prompt,
      mode,
      scale,
      size,
      background: params.background,
      version: params.version,
      referenceImages: refImages || [],
      styleReferenceImages: opts?.styleRefs || [],
      characterReferenceImages: opts?.charRefs || [],
      omniReferenceImages: opts?.omniRefs || [],
      focusRefs: opts?.focusRefs || [],
      refWeightIw: opts?.weights?.iw,
      styleWeightSw: opts?.weights?.sw,
      characterWeightCw: opts?.weights?.cw,
      omniWeightOw: opts?.weights?.ow,
      compiledPrompt: opts?.compiledPrompt,
      referenceMap: opts?.referenceMap,
      time: Date.now(),
    }
    const startPatch = buildImageStartPatch(startToken, { imgGenInfo })
    updateIfCurrent(id, startPatch as any)
    sendGenerationUpdate(id, startPatch, startToken)
    deps.setEdgesRunningFor(id, true)
    let submitRes: any = null
    if (canvasId) { params.canvasId = canvasId }
    if (opts?.canvasNodeId) { params.canvasNodeId = opts.canvasNodeId }
    params.catalogModel = String(mode || '')
    if (!isActiveTask(id, startToken)) return
    try { submitRes = await fetchDrawTaskAPI<any>(params) } catch (err: any) {
      if (!isActiveImageGeneration(id, startToken, 'submit-error')) return
      const eobj = typeof err === 'object' ? err : { message: String(err || '') }
      const msg = eobj?.message || '图片生成失败，请稍后重试'
      if (isLocalNetworkAbnormal(eobj)) return
      updateIfCurrent(id, { isLoading: false, error: { message: msg, code: eobj?.code } } as any)
      sendGenerationUpdate(id, buildGenerationRunPatch('image', startToken, { isLoading: false, error: { message: msg, code: eobj?.code } }), startToken)
      markEnd(id)
      clearActiveTaskIfCurrent(id, startToken)
      return
    }
    if (!isActiveImageGeneration(id, startToken, 'submitted')) return
    refreshBalance()
    const mid = submitRes?.data?.message_id
    const dbId = submitRes?.data?.id
    if (mid) {
      const token = taskToken('task', mid)
      const taskPatch = buildImageTaskPatch(token, mid)
      setActiveTask(id, token)
      updateIfCurrent(id, taskPatch as any)
      sendGenerationUpdate(id, taskPatch, token)
      await startStreamByTask(id, mid, 0, token)
    } else if (dbId) {
      const token = taskToken('db', dbId)
      const dbPatch = buildImageDbPatch(token, dbId)
      setActiveTask(id, token)
      updateIfCurrent(id, dbPatch as any)
      sendGenerationUpdate(id, dbPatch, token)
      await startStreamByDbId(id, dbId, 0, token)
    } else {
      // 最后兜底：尝试提示失败
      if (!isActiveImageGeneration(id, startToken, 'missing-task-id')) return
      updateIfCurrent(id, { isLoading: false, error: { message: '未获取到任务标识，无法跟踪进度' } } as any)
      markEnd(id)
      clearActiveTaskIfCurrent(id, startToken)
    }
  }

  function stop(id: string) {
    if (!id) return
    stoppedIds.add(id) // 标记为已停止，阻止后续竞态更新
    try { if (timers[id]) { clearTimeout(timers[id]); timers[id] = null } } catch { }
    try { if (controllers[id]) { controllers[id].abort(); delete controllers[id] } } catch { }
    try { delete activeTaskTokens[id] } catch {}
    delete streamRetryCounts[id] // 停止时清理全局重连计数器
    updateIfCurrent(id, { isLoading: false } as any)
    markEnd(id)
    sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: false } } })
  }

  /**
   * 局部重绘（Inpaint）：与现有图像生成完全独立的入口，
   * 调用 /picWish/inpaint 接口（红框 Prompting + Mask 回贴），
   * 失败处理与 send() 完全一致：节点保留 + 设 error 状态。
   */
  async function sendInpaint(
    id: string,
    sourceImageUrl: string,
    area: { x: number; y: number; w: number; h: number },
    prompt: string,
    model: string,
    imageWidth: number,
    imageHeight: number,
    canvasId?: string,
    opts?: SeedreamImageOptionInput & { gptImage26Options?: Partial<GptImage26Options>; scale?: string; size?: string; outputFormat?: 'png' | 'jpeg'; propagateImage?: boolean },
  ) {
    if (!id || !sourceImageUrl || !area || !prompt || !model) return
    const gptOptions = createGptImage26Options(opts?.gptImage26Options)
    if (isGptImage26Model(model)) {
      const error = validateGptImage26Options(gptOptions, [sourceImageUrl], prompt)
        || (gptOptions.n !== 1 || !['png', 'jpeg', 'webp'].includes(gptOptions.outputFormat) ? '选区重绘仅支持 PNG、JPEG、WebP，且一次一张' : undefined)
        || (gptOptions.mask || gptOptions.markup ? '选区重绘会自动生成涂鸦层，请先移除自定义编辑引导' : undefined)
      if (error) { try { (window as any).$message?.error(error) } catch {} ; return }
    }
    rememberTaskCanvas(id, canvasId)
    if (!isCurrentTask(id)) return
    cleanupNodeRuntime(id)
    const inpaintToken = `inpaint:${Date.now()}:${Math.random().toString(36).slice(2)}`
    taskPropagateImages[id] = opts?.propagateImage !== false
    setActiveTask(id, inpaintToken)
    stoppedIds.delete(id)
    // 仅设 isLoading，不预填 content（与原 send 行为一致：active 节点保留原状直到结果回来）
    updateIfCurrent(id, { isLoading: true, error: null, progress: 0 } as any)
    sendIfCurrent(id, 'node_update', {
      id,
      patch: { data: { isLoading: true, error: null, progress: 0 } },
    })
    deps.setEdgesRunningFor(id, true)
    // 启动伪进度（与 send 一致，inpaint 端点同步等待 30-60s，需要进度反馈避免"假死"感）
    try { if (!fakeProgress.has(id)) fakeProgress.start(id, { tau: 40 }) } catch { }
    try {
      if (!isActiveTask(id, inpaintToken)) return
      const rsp: any = await ImgActionsApi.modifyPic({
        type: 'inpaint',
        imageUrl: sourceImageUrl,
        area,
        prompt,
        model,
        imageWidth,
        imageHeight,
        scale: opts?.scale,
        size: opts?.size,
        ...(isDolaSeedreamModel(model) ? { ...createSeedreamImageOptions(model, opts), outputFormat: opts?.background === 'transparent' ? 'png' as const : (opts?.outputFormat || 'png') } : {}),
        ...(isSeedream55(model) ? { background: getSeedream55Background(opts?.background), outputFormat: opts?.background === 'transparent' ? 'png' as const : (opts?.outputFormat || 'png') } : {}),
        ...(isGptImage26Model(model) ? buildGptImage26Payload(gptOptions) : {}),
        canvasId: String(canvasId || ''),
      })
      if (!isActiveTask(id, inpaintToken)) return
      const resultUrl = (rsp as any)?.data?.imageURL || (rsp as any)?.imageURL || (rsp as any)?.data?.url || (rsp as any)?.url || ''
      if (!resultUrl) throw new Error('局部重绘失败，未获取到图片地址')
      // ★ 关键：先把 id 标记为 stopped,拦截 fakeProgress 残余 tick 在收尾后再把 isLoading 改回 true
      //   （send 路径有 SSE 后续消息会覆盖,sendInpaint 是单次请求,最后一次 tick 会把节点卡在 loading）
      stoppedIds.add(id)
      try { fakeProgress.stop(id) } catch { }
      updateIfCurrent(id, {
        title: '生成图片',
        content: resultUrl,
        contentImages: [resultUrl],
        primaryIndex: 0,
        isObjectUrl: false,
        isLoading: false,
        progress: 100,
        error: null,
      } as any)
      sendIfCurrent(id, 'node_update', {
        id,
        patch: {
          data: {
            title: '生成图片',
            content: resultUrl,
            contentImages: [resultUrl],
            primaryIndex: 0,
            isObjectUrl: false,
            isLoading: false,
            progress: 100,
            error: null,
          },
        },
      })
      propagateImageResult(id)
      refreshBalance()
    } catch (err: any) {
      if (!isActiveTask(id, inpaintToken)) return
      // 失败路径同样要拦 fakeProgress 残余 tick
      stoppedIds.add(id)
      try { fakeProgress.stop(id) } catch { }
      const eobj = typeof err === 'object' ? err : { message: String(err || '') }
      const msg = eobj?.message || '局部重绘失败，请稍后重试'
      // sendInpaint 是 30-60s 的长任务,用户已等待很久 —— 任何错误都直接落 error 状态,
      // 不走 isLocalNetworkAbnormal 早返回(否则 axios "Network Error" / 后端 timeout 等会让节点卡 loading)
      updateIfCurrent(id, { isLoading: false, error: { message: msg, code: eobj?.code } } as any)
      sendIfCurrent(id, 'node_update', {
        id,
        patch: { data: { isLoading: false, error: { message: msg, code: eobj?.code } } },
      })
      refreshBalance(800)
    } finally {
      if (isActiveTask(id, inpaintToken)) {
        markEnd(id)
        clearActiveTaskIfCurrent(id, inpaintToken)
      }
    }
  }

  return {
    send,
    sendInpaint,
    stop,
    settle,
    resumeByTask: (id: string, message_id: string) => {
      const token = taskToken('task', message_id)
      if (!prepareTaskResume(id, token)) return
      const node = deps.findNode?.(id) as any
      const current = String(node?.data?.imgTaskId || '')
      if (current && current !== String(message_id)) return
      cleanupNodeRuntime(id)
      stoppedIds.delete(id)
      setActiveTask(id, token)
      return startStreamByTask(id, message_id, 0, token)
    },
    resumeByDbId: (id: string, dbId: number) => {
      const token = taskToken('db', dbId)
      if (!prepareTaskResume(id, token)) return
      const node = deps.findNode?.(id) as any
      const current = Number(node?.data?.imgDbId || 0)
      if (current && current !== Number(dbId)) return
      cleanupNodeRuntime(id)
      stoppedIds.delete(id)
      setActiveTask(id, token)
      return startStreamByDbId(id, dbId, 0, token)
    },
  }
}
