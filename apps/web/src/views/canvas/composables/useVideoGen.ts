import { MediaTaskStream } from '@/api/sse/mediaTaskStream'
import AiLumaVideoApi from '@/api/aiVideo'
import { normalizeVideoLastFrameUrl } from '@/views/video/videoLastFrame'
import { isLocalNetworkAbnormal } from './utils/network'
import { createFakeProgress } from './useFakeProgress'
import { buildGenerationRunPatch, durableGenerationPayload, isCurrentGenerationRun } from './utils/canvasGenerationState'
import { buildCanvasSeedanceDraftTask, buildCanvasSeedanceFinalSource } from './utils/seedanceDraftCanvas'

export function useVideoGen(deps: { currentCanvasId?: { value: string | null }; getUserId?: () => string; updateNodeData: (id: string, data: any) => void; setEdgesRunningFor: (id: string, running: boolean) => void; safeSendCanvasCollabEvent: (type: string, payload: any) => void; cleanUrl: (u: any) => string; onVideoGenerated?: (id: string, url: string) => void; findNode?: (id: string) => any }) {
  const timers: Record<string, any> = {}
  const sources: Record<string, MediaTaskStream> = {}
  const stoppedIds: Set<string> = new Set() // 已停止的任务ID，防止竞态覆盖
  const activeRunIds: Record<string, string> = {}
  // 伪进度：本地按指数衰减曲线推进，停在 90%；真实 progress 用 bump 合并
  const fakeProgress = createFakeProgress({
    onTick: (id, v) => {
      if (stoppedIds.has(id)) return
      if (!isCurrentTask(id)) return
      if (!hasActiveRun(id)) return
      updateIfCurrent(id, { isLoading: true, progress: v } as any)
    },
  })
  // 任务终结：所有完成 / 失败 / 超时路径都通过此函数收尾，确保伪进度 timer 被停掉
  function markEnd(id: string) {
    try { fakeProgress.stop(id) } catch {}
    if (isCurrentTask(id)) deps.setEdgesRunningFor(id, false)
  }
  function isActiveRun(id: string, runId?: string) {
    if (!isCurrentTask(id)) return false
    if (!runId) return !activeRunIds[id]
    return activeRunIds[id] === String(runId || '')
  }
  function hasActiveRun(id: string) {
    return !!activeRunIds[id]
  }
  function setActiveRun(id: string, runId: string) {
    activeRunIds[id] = String(runId || '')
    taskIdentities.set(String(runId || ''), { canvasId: taskCanvasIds[id], userId: taskUserIds[id] })
  }
  function clearActiveRunIfCurrent(id: string, runId?: string) {
    if (!runId || activeRunIds[id] === String(runId || '')) delete activeRunIds[id]
  }
  function cleanupNodeRuntime(id: string) {
    try { if (timers[id]) { clearTimeout(timers[id]); timers[id] = null } } catch { }
    try { if (sources[id]) { sources[id].close(); delete sources[id] } } catch { }
    try { fakeProgress.stop(id) } catch {}
  }
  function settle(id: string, runId?: string) {
    if (!id) return
    stoppedIds.add(id)
    cleanupNodeRuntime(id)
    clearActiveRunIfCurrent(id, runId)
    if (isCurrentTask(id)) deps.setEdgesRunningFor(id, false)
  }

  const taskCanvasIds: Record<string, string> = {}
  const taskUserIds: Record<string, string> = {}
  const taskIdentities = new Map<string, { canvasId: string; userId?: string }>()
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
  function updateIfCurrent(id: string, data: any) {
    if (!isCurrentTask(id)) return false
    deps.updateNodeData(id, data)
    return true
  }
  function sendIfCurrent(id: string, type: string, payload: any) {
    if (!isCurrentTask(id)) return false
    const nextPayload = type === 'node_update'
      ? durableGenerationPayload(payload, 'video', activeRunIds[id] || payload?.patch?.data?.currentGenerationRunId)
      : payload
    deps.safeSendCanvasCollabEvent(type, nextPayload)
    return true
  }
  function sendGenerationUpdate(id: string, data: any, runId?: string) {
    return sendIfCurrent(id, 'node_update', durableGenerationPayload({ id, patch: { data } }, 'video', runId))
  }
  function buildVideoStartPatch(runId: string) {
    return buildGenerationRunPatch('video', runId, {
      isLoading: true,
      _pendingResume: true,
      error: null,
      progress: null,
      videoGenRunId: '',
      lastFrameUrl: '',
      seedanceDraftTask: null,
      seedanceFinalSource: null,
    })
  }
  function buildVideoRunPatch(runId: string) {
    return buildGenerationRunPatch('video', runId, {
      isLoading: true,
      _pendingResume: true,
      error: null,
      videoGenRunId: String(runId || ''),
    })
  }
  function draftResultPatch(id: string, runId: string, raw: any, status?: string, catalogModel?: string) {
    const previous = deps.findNode?.(id)?.data?.seedanceDraftTask
    return { seedanceFinalSource: buildCanvasSeedanceFinalSource(id, raw, deps.findNode?.(id)?.data?.seedanceFinalSource), seedanceDraftTask: buildCanvasSeedanceDraftTask(id, runId, status ? { ...raw, status } : raw,
      previous?.nodeId === id && previous?.runId === runId ? previous : null,
      taskUserIds[id], catalogModel) }
  }
  function logStaleGenerationResult(id: string, expected: string, actual: string, phase: string) {
    try {
      console.warn('[canvas-generation] stale result ignored', {
        nodeId: id,
        kind: 'video',
        expectedRunId: expected,
        actualRunId: actual,
        phase,
      })
    } catch {}
  }
  function isActiveVideoGeneration(id: string, runId: string, phase: string) {
    if (!isActiveRun(id, runId)) return false
    const node = deps.findNode?.(id) as any
    if (!isCurrentGenerationRun(node, 'video', runId)) {
      logStaleGenerationResult(id, String(node?.data?.currentGenerationRunId || ''), runId, phase)
      return false
    }
    return true
  }

  function startPollByDbId(id: string, dbId: string) {
    if (!isActiveRun(id, dbId)) return
    if (timers[id]) { try { clearTimeout(timers[id]) } catch { } }
    if (!fakeProgress.has(id)) fakeProgress.start(id, { tau: 60 })
    const poll = async () => {
      if (!isActiveRun(id, dbId)) return
      try {
        const rsp: any = await AiLumaVideoApi.list({ page: 1, pageSize: 20 } as any)
        // 竞态检查：如果在请求期间被停止，直接返回
        if (stoppedIds.has(id) || !isActiveRun(id, dbId)) return
        const rows: any[] = rsp?.rows || rsp?.data?.rows || []
        const hit = rows.find((r: any) => String(r?.id || '') === String(dbId))
        const status = String(hit?.status || hit?.state || '').toLowerCase()
        const progressRaw = (hit?.video_info as any)?.progress
        const progress = progressRaw ? (typeof progressRaw === 'string' ? parseInt(progressRaw) : Number(progressRaw)) : undefined
        if (hit && ['processing', 'pending', 'running', 'queued'].includes(status)) {
          if (stoppedIds.has(id) || !isActiveRun(id, dbId)) return // 再次检查
          const merged = typeof progress === 'number' && isFinite(progress)
            ? fakeProgress.bump(id, progress)
            : fakeProgress.getCurrentValue(id) // 无真实进度时取当前 fake 值，避免写入 undefined 导致闪烁
          // 仅当 merged 为有效数字时才将 progress 字段带入更新，避免用 undefined 覆盖 fakeProgress 定时器刚写入的值
          const patch: any = { isLoading: true }
          if (typeof merged === 'number') patch.progress = merged
          updateIfCurrent(id, patch as any)
          sendIfCurrent(id, 'node_update', { id, patch: { data: patch } })
        }
        const upstreamUrlRaw = (hit?.video_info as any)?.video?.url
        const upstreamUrl = typeof upstreamUrlRaw === 'string' ? upstreamUrlRaw.replace(/`/g, '').trim() : undefined
        const lastFrameUrl = normalizeVideoLastFrameUrl(hit?.video_info?.last_frame_url)
        const draftPatch = draftResultPatch(id, dbId, hit, 'completed')
        const coverUrl = typeof hit?.cover_url === 'string' ? hit.cover_url : (typeof hit?.coverUrl === 'string' ? hit.coverUrl : undefined)
        const isFailed = hit && (status === 'failed' || status === 'failure' || status.includes('fail') || ((String(progressRaw || '').replace('%', '') === '100') && !(hit?.video_url || upstreamUrl)))
        const canCompleteWithUpstream = hit && (String(progressRaw || '').replace('%', '') === '100') && !!upstreamUrl
        if (isFailed) {
          const reason = ((hit?.video_info as any)?.fail_reason || hit?.fail_reason || hit?.message || hit?.error || hit?.error_message || '生成失败，请稍后重试')
          // 注意：轮询结果中的失败原因是业务层信息，不应使用 isLocalNetworkAbnormal 过滤
          updateIfCurrent(id, { isLoading: false, error: { message: reason }, _pendingResume: false } as any)
          sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: false, error: { message: reason }, _pendingResume: false } } })
          markEnd(id)
          clearActiveRunIfCurrent(id, dbId)
          return
        }
        if (canCompleteWithUpstream) {
          updateIfCurrent(id, { title: '生成视频', content: upstreamUrl, coverUrl, lastFrameUrl, ...draftPatch, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false } as any)
          markEnd(id)
          clearActiveRunIfCurrent(id, dbId)
          sendIfCurrent(id, 'node_update', { id, patch: { data: { title: '生成视频', content: upstreamUrl, coverUrl, lastFrameUrl, ...draftPatch, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false } } })
          try { deps.onVideoGenerated && deps.onVideoGenerated(id, upstreamUrl) } catch { }
          return
        }
        if (hit && status === 'completed' && (hit?.video_url || (hit?.video?.url))) {
          const urlRaw = hit?.video_url || hit?.video?.url || ''
          const url = typeof urlRaw === 'string' ? urlRaw.replace(/`/g, '').trim() : ''
          if (url) {
            updateIfCurrent(id, { title: '生成视频', content: url, coverUrl, lastFrameUrl, ...draftPatch, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false } as any)
            markEnd(id)
            clearActiveRunIfCurrent(id, dbId)
            sendIfCurrent(id, 'node_update', { id, patch: { data: { title: '生成视频', content: url, coverUrl, lastFrameUrl, ...draftPatch, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false } } })
            try { deps.onVideoGenerated && deps.onVideoGenerated(id, url) } catch { }
            return
          }
        }
      } catch { }
      if (isActiveRun(id, dbId)) timers[id] = setTimeout(poll, 10000)
    }
    poll()
  }

  function startStream(nodeId: string, dbId: string) {
    if (!isActiveRun(nodeId, dbId)) return
    if (sources[nodeId]) { try { sources[nodeId].close(); delete sources[nodeId] } catch { } }
    if (!fakeProgress.has(nodeId)) fakeProgress.start(nodeId, { tau: 60 })
    try {

      const es = new MediaTaskStream(`/luma_video/stream/${encodeURIComponent(dbId)}`)
      sources[nodeId] = es
      es.onmessage = (ev) => {
        try {
          // 竞态检查：如果已停止，忽略消息
          if (stoppedIds.has(nodeId) || !isActiveRun(nodeId, dbId)) return
          const data = JSON.parse(ev.data || '{}');
          const { state, progress, videoUrl, coverUrl } = data || {};
          const lastFrameUrl = normalizeVideoLastFrameUrl(data?.lastFrameUrl);
          const draftPatch = draftResultPatch(nodeId, dbId, data, 'completed');
          const p = (typeof progress === 'string' ? parseInt(progress) : Number(progress)) || undefined;
          if (state === 'processing') {
            if (stoppedIds.has(nodeId) || !isActiveRun(nodeId, dbId)) return // 再次检查
            const merged = typeof p === 'number' && isFinite(p) ? fakeProgress.bump(nodeId, p) : fakeProgress.getCurrentValue(nodeId)
            const patch: any = { isLoading: true }
            if (typeof merged === 'number') patch.progress = merged
            updateIfCurrent(nodeId, patch as any);
            sendIfCurrent(nodeId, 'node_update', { id: nodeId, patch: { data: patch } });
          }
          if (state === 'completed' && videoUrl) {
            updateIfCurrent(nodeId, { title: '生成视频', content: videoUrl, coverUrl, lastFrameUrl, ...draftPatch, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false } as any);
            markEnd(nodeId);
            clearActiveRunIfCurrent(nodeId, dbId);
            sendIfCurrent(nodeId, 'node_update', { id: nodeId, patch: { data: { title: '生成视频', content: videoUrl, coverUrl, lastFrameUrl, ...draftPatch, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false } } });
            try { deps.onVideoGenerated && deps.onVideoGenerated(nodeId, videoUrl) } catch { }
            try { es.close(); } catch { }
          }
          if (state === 'failed') {
            const reason = typeof (data as any)?.message === 'string'
              ? (data as any).message
              : (typeof (data as any)?.fail_reason === 'string' ? (data as any).fail_reason : '生成失败，请稍后重试');
            // 注意：此处是业务层SSE消息，不应使用 isLocalNetworkAbnormal 过滤
            updateIfCurrent(nodeId, { isLoading: false, error: { message: reason }, _pendingResume: false } as any);
            sendIfCurrent(nodeId, 'node_update', { id: nodeId, patch: { data: { isLoading: false, error: { message: reason }, _pendingResume: false } } });
            markEnd(nodeId);
            clearActiveRunIfCurrent(nodeId, dbId);
            // 不要提前关闭，等待 end 事件携带更完整的失败信息
          }
        } catch { }
      };
      es.addEventListener('end', (ev: any) => {
        try {
          const payload = typeof ev?.data === 'string' ? JSON.parse(ev.data || '{}') : (ev?.data || {});
          if (!isActiveRun(nodeId, dbId)) return
          const { state, videoUrl, coverUrl } = payload || {};
          const lastFrameUrl = normalizeVideoLastFrameUrl(payload?.lastFrameUrl);
          const draftPatch = draftResultPatch(nodeId, dbId, payload, 'completed');
          if (state === 'completed' && videoUrl) {
            const cleaned = typeof videoUrl === 'string' ? videoUrl.replace(/`/g, '').trim() : videoUrl
            updateIfCurrent(nodeId, { title: '生成视频', content: cleaned, coverUrl, lastFrameUrl, ...draftPatch, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false } as any);
            markEnd(nodeId);
            clearActiveRunIfCurrent(nodeId, dbId);
            sendIfCurrent(nodeId, 'node_update', { id: nodeId, patch: { data: { title: '生成视频', content: cleaned, coverUrl, lastFrameUrl, ...draftPatch, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false } } });

            try { deps.onVideoGenerated && deps.onVideoGenerated(nodeId, cleaned) } catch { }
          } else if (state === 'failed') {
            const reason = typeof (payload as any)?.message === 'string'
              ? (payload as any).message
              : (typeof (payload as any)?.fail_reason === 'string' ? (payload as any).fail_reason : '生成失败，请稍后重试');
            // 注意：此处是业务层SSE end 事件，不应使用 isLocalNetworkAbnormal 过滤
            updateIfCurrent(nodeId, { isLoading: false, error: { message: reason }, _pendingResume: false } as any);
            sendIfCurrent(nodeId, 'node_update', { id: nodeId, patch: { data: { isLoading: false, error: { message: reason }, _pendingResume: false } } });
            markEnd(nodeId);
            clearActiveRunIfCurrent(nodeId, dbId);
          }
        } catch { }
        try { es.close(); } catch { }
      });
      es.onerror = (status) => {
        es.close()
        if (status === 401 || status === 403 || status === 404) { markEnd(nodeId); return }
        if (!stoppedIds.has(nodeId) && isActiveRun(nodeId, dbId)) startPollByDbId(nodeId, dbId)
      }
    } catch {
      if (isActiveRun(nodeId, dbId)) startPollByDbId(nodeId, dbId);
    }
  }

  async function send(id: string, prompt: string, mode: 'luma' | 'keling' | 'kling-2.5' | 'kling-2.1' | 'kling-v1-6' | 'kling-video-v2-6' | 'kling-video-o1' | 'pika' | 'runway' | 'cogvideox' | 'vidu' | 'sora2' | 'veo3.1' | 'veo3.1-pro' | 'veo3.1-components' | 'seedance-lite' | 'seedance-pro' | 'seedance-2.0' | 'seedance-2.0-fast' | 'seedance-2.0-mini' | 'seedance-2.5-flash' | 'wan2.2' | 'wan2.5' | 'wan2.6' | 'wan2.7' | 'happyhorse' | 'viduq2' | 'viduq2-pro' | 'viduq2-turbo' | 'viduq3-pro' | 'viduq3-turbo', aspect: string, seconds: number, refImages: string[], opts?: { soraVersion?: 'sora-2' | 'sora-2-pro', hd?: boolean, resolution?: '480p' | '720p' | '1080p' | '480P' | '720P' | '1080P', viduHasHead?: boolean, subjectsList?: Array<{ id: string; images: string[]; voice_id?: string }>, focusRefs?: any[] }, canvasId?: string) {
    if (!id || !prompt) return
    rememberTaskCanvas(id, canvasId)
    if (!isCurrentTask(id)) return
    cleanupNodeRuntime(id)
    const startingRunId = `starting:${Date.now()}:${Math.random().toString(36).slice(2)}`
    setActiveRun(id, startingRunId)
    stoppedIds.delete(id) // 新任务开始，清除停止标记
    const refs = refImages
    let img = ''
    if (refs && refs.length) img = deps.cleanUrl(refs[0])
    const uiMode = mode
    const m = uiMode === 'luma' ? 'lumaOther' : uiMode === 'runway' ? 'lumaRunwayModel' : uiMode === 'cogvideox' ? 'lumaBigModel' : uiMode === 'pika' ? 'lumaPikaModel' : (uiMode === 'keling' || uiMode.startsWith('kling-')) ? 'keling' : uiMode === 'sora2' ? 'sora2Model' : (uiMode.startsWith('veo3.1') ? 'veoModel' : (uiMode.startsWith('seedance') ? 'seedanceModel' : (uiMode.startsWith('wan2.') || uiMode.startsWith('happyhorse') ? 'wanModel' : (uiMode.startsWith('vidu') ? 'viduModule' : 'lumaOther'))))
    let asp = aspect
    if (m === 'keling' && !['16:9', '9:16', '1:1'].includes(asp)) asp = '16:9'
    if (m === 'lumaRunwayModel' || m === 'lumaOther' || m === 'lumaBigModel') asp = '16:9'
    if (m === 'sora2Model' && !['16:9', '9:16'].includes(asp)) asp = '16:9'
    if (m === 'veoModel' && !['16:9', '9:16'].includes(asp)) asp = '16:9'
    let secs = typeof seconds === 'number' ? seconds : 10
    if (m === 'keling' || m === 'lumaRunwayModel') secs = (secs === 5 ? 5 : 10)
    const klingModelMap: Record<string, string> = {
      'kling-2.5': 'kling-v2-5-turbo',
      'kling-2.1': 'kling-v2-1-master',
      'kling-v1-6': 'kling-v1-6',
      'kling-video-v2-6': 'kling-v2-6',
      'kling-video-o1': 'kling-v2-6',
    }
    let model = m === 'lumaPikaModel' ? '1.5' : (m === 'lumaRunwayModel' ? 'gen3' : (m === 'lumaBigModel' ? 'cogvideox' : (m === 'sora2Model' ? (opts?.soraVersion || 'sora-2') : uiMode)))
    if (m === 'keling') model = klingModelMap[uiMode] || model
    if (m === 'seedanceModel') {
      if (uiMode === 'seedance-lite') { model = (refImages && refImages.length) ? 'doubao-seedance-1-0-lite-i2v-250428' : 'doubao-seedance-1-0-lite-t2v-250428' }
      if (uiMode === 'seedance-pro') { model = 'doubao-seedance-1-0-pro-250528' }
    }
    const body: any = { user_prompt: `${prompt}`, aspect_ratio: asp, ratio: asp, mode: m, model, cnPrompt: prompt, enPrompt: prompt }
    body.catalogModel = uiMode
    if (m === 'sora2Model') body.hd = !!opts?.hd
    if (m === 'seedanceModel') body.resolution = opts?.resolution || '480p'
    if (m === 'veoModel') body.resolution = opts?.resolution || '720p'
    if (m === 'wanModel') body.resolution = (opts?.resolution || ((uiMode === 'wan2.7' || uiMode === 'happyhorse') ? '1080P' : '720P'))
    if (img && uiMode !== 'wan2.6' && uiMode !== 'wan2.7' && uiMode !== 'happyhorse') body.image_url = img
    if (m === 'viduModule') body.resolution = opts?.resolution || '720p'
    if (m === 'viduModule' && refs && refs.length) {
      body.images = refs.map((u) => deps.cleanUrl(u)).filter(Boolean)
    }
    if (m === 'viduModule' && Array.isArray(opts?.subjectsList) && opts?.subjectsList?.length) body.subjectsList = opts?.subjectsList
    if (m === 'keling') {
      const defaultMode = (uiMode.startsWith('kling-2.5') || uiMode === 'kling-video-v2-6' || uiMode === 'kling-video-o1') ? 'pro' : 'std'
      const kMode = (body.kelingMode && ['std', 'pro'].includes(body.kelingMode)) ? body.kelingMode : defaultMode
      body.kelingMode = kMode
      if (uiMode === 'kling-video-o1') {
        const cleanedRefs = Array.isArray(refs) ? refs.map(u => deps.cleanUrl(u)).filter(Boolean) : []
        if (cleanedRefs.length) {
          delete body.image_url
          body.images = cleanedRefs.slice(0, 7)
        }
      }
    }
    if (m === 'veoModel' && refs && refs.length) body.images = refs.map(u => deps.cleanUrl(u))
    if (m === 'seedanceModel' && refs && refs.length) body.images = refs.map(u => deps.cleanUrl(u))
    if (m === 'wanModel' && uiMode === 'happyhorse') {
      const clean = (u: any) => deps.cleanUrl(u)
      const first = refs && refs.length ? clean(refs[0]) : ''
      if (first) {
        body.model = 'happyhorse-1.0-i2v'
        ;(body as any).first_frame_url = first
      } else {
        body.model = 'happyhorse-1.0-t2v'
      }
    } else if (m === 'wanModel' && uiMode === 'wan2.7') {
      const clean = (u: any) => deps.cleanUrl(u)
      const first = refs && refs.length ? clean(refs[0]) : ''
      const last = refs && refs.length > 1 ? clean(refs[1]) : ''
      if (first) {
        body.model = 'wan2.7-i2v'
        ;(body as any).first_frame_url = first
        if (last) (body as any).last_frame_url = last
      } else {
        body.model = 'wan2.7-t2v'
      }
    } else if (m === 'wanModel' && uiMode === 'wan2.6') {
      const clean = (u: any) => deps.cleanUrl(u)
      const first = refs && refs.length ? clean(refs[0]) : ''
      const last = refs && refs.length > 1 ? clean(refs[1]) : ''
      if (first) {
        body.model = 'wan2.6-i2v'
        if (last) {
          (body as any).first_frame_url = first
            ; (body as any).last_frame_url = last
        } else {
          ; (body as any).img_url = first
        }
      }
      if (!first) body.model = 'wan2.6-t2v'
    } else if (m === 'wanModel' && refs && refs.length) {
      body.images = [deps.cleanUrl(refs[0])]
    }
    if (typeof secs === 'number') body.seconds = secs
    if (canvasId) body.canvasId = canvasId
    body.canvasNodeId = body.canvasNodeId || id
    // 焦点编辑：将 focusRefs 附加到请求体
    if (Array.isArray(opts?.focusRefs) && opts!.focusRefs!.length > 0) {
      body.focusRefs = opts!.focusRefs
    }
    const startPatch = buildVideoStartPatch(startingRunId)
    updateIfCurrent(id, startPatch as any)
    deps.setEdgesRunningFor(id, true)
    sendGenerationUpdate(id, startPatch, startingRunId)
    if (!isActiveRun(id, startingRunId)) return
    try { const rsp: any = await AiLumaVideoApi.add(body); if (!isActiveVideoGeneration(id, startingRunId, 'submitted')) return; const dbId = rsp?.id || rsp?.data?.id; if (dbId) { const runPatch = buildVideoRunPatch(String(dbId)); setActiveRun(id, String(dbId)); updateIfCurrent(id, runPatch as any); sendGenerationUpdate(id, runPatch, String(dbId)); startStream(id, String(dbId)); } else { clearActiveRunIfCurrent(id, startingRunId); startPollByDbId(id, String(dbId || '')); } } catch (err: any) {
      if (!isActiveVideoGeneration(id, startingRunId, 'submit-error')) return
      const eobj = typeof err === 'object' ? err : { message: String(err || '') }
      const msg = eobj?.message || '视频生成失败，请稍后重试'
      if (isLocalNetworkAbnormal(eobj)) return
      updateIfCurrent(id, { isLoading: false, error: { message: msg, code: eobj?.code }, _pendingResume: false } as any)
      sendGenerationUpdate(id, buildGenerationRunPatch('video', startingRunId, { isLoading: false, error: { message: msg, code: eobj?.code }, _pendingResume: false }), startingRunId)
      markEnd(id)
      clearActiveRunIfCurrent(id, startingRunId)
      return
    }
    // SSE 已启动时，无需轮询；如果没有 id 则降级轮询已处理
  }

  async function sendBuilt(id: string, payload: { mode: string; body: any; catalogModel?: string }, canvasId?: string) {
    if (!id || !payload || !payload.body) return
    rememberTaskCanvas(id, canvasId)
    if (!isCurrentTask(id)) return
    cleanupNodeRuntime(id)
    const startingRunId = `starting:${Date.now()}:${Math.random().toString(36).slice(2)}`
    setActiveRun(id, startingRunId)
    stoppedIds.delete(id) // 新任务开始，清除停止标记
    const body = payload.body
    if (!body.catalogModel) body.catalogModel = payload.catalogModel || payload.mode
    if (canvasId && !body.canvasId) body.canvasId = canvasId
    body.canvasNodeId = body.canvasNodeId || id
    const finalSource = deps.findNode?.(id)?.data?.seedanceFinalSource
    const startPatch = { ...buildVideoStartPatch(startingRunId), ...(finalSource?.nodeId === id && finalSource.task?.taskId === body.draft_task_id ? { seedanceFinalSource: finalSource } : {}) }
    updateIfCurrent(id, startPatch as any)
    deps.setEdgesRunningFor(id, true)
    sendGenerationUpdate(id, startPatch, startingRunId)
    try {
      if (!isActiveRun(id, startingRunId)) return
      const rsp: any = await AiLumaVideoApi.add(body);
      if (!isActiveVideoGeneration(id, startingRunId, 'submitted-built')) return
      const dbId = rsp?.id || rsp?.data?.id;
      if (dbId) {
        const runPatch = { ...buildVideoRunPatch(String(dbId)), ...draftResultPatch(id, String(dbId), rsp?.data || rsp, undefined, body.catalogModel) }
        setActiveRun(id, String(dbId));
        updateIfCurrent(id, runPatch as any);
        sendGenerationUpdate(id, runPatch, String(dbId));
        startStream(id, String(dbId));
      }
      else { clearActiveRunIfCurrent(id, startingRunId); startPollByDbId(id, String(dbId || '')); }
    } catch (err: any) {
      if (!isActiveVideoGeneration(id, startingRunId, 'submit-built-error')) return
      const eobj = typeof err === 'object' ? err : { message: String(err || '') }
      const msg = eobj?.message || '视频生成失败，请稍后重试'
      if (isLocalNetworkAbnormal(eobj)) return
      updateIfCurrent(id, { isLoading: false, error: { message: msg, code: eobj?.code }, _pendingResume: false } as any)
      sendGenerationUpdate(id, buildGenerationRunPatch('video', startingRunId, { isLoading: false, error: { message: msg, code: eobj?.code }, _pendingResume: false }), startingRunId)
      markEnd(id)
      clearActiveRunIfCurrent(id, startingRunId)
      return
    }
  }

  function stop(id: string) {
    if (!id) return
    stoppedIds.add(id) // 标记为已停止，阻止后续竞态更新
    try { if (timers[id]) { clearTimeout(timers[id]); timers[id] = null } } catch { }
    try { if (sources[id]) { sources[id].close(); delete sources[id] } } catch { }
    try { delete activeRunIds[id] } catch {}
    updateIfCurrent(id, { isLoading: false, _pendingResume: false } as any)
    markEnd(id)
    sendIfCurrent(id, 'node_update', { id, patch: { data: { isLoading: false, _pendingResume: false } } })
  }

  // Both paths submit to the same queue. Keep unrelated nodes and sessions independent.
  const pending = new Set<string>()
  function guardSubmission<Args extends unknown[]>(submit: (id: string, ...args: Args) => Promise<void>) {
    return async (id: string, ...args: Args) => {
      const key = JSON.stringify([deps.getUserId?.(), deps.currentCanvasId?.value, id])
      if (pending.has(key)) return
      pending.add(key)
      try {
        await submit(id, ...args)
      } finally {
        pending.delete(key)
      }
    }
  }

  return {
    send: guardSubmission(send),
    sendBuilt: guardSubmission(sendBuilt),
    stop,
    settle,
    resume: (nodeId: string, dbId: string) => {
      const previous = taskIdentities.get(String(dbId || ''))
      if (previous && (!isCurrentCanvas(previous.canvasId) || (deps.getUserId && previous.userId !== String(deps.getUserId() || '')))) return
      rememberTaskCanvas(nodeId)
      const node = deps.findNode?.(nodeId) as any
      const current = String(node?.data?.videoGenRunId || '')
      if (current && current !== String(dbId || '')) return
      cleanupNodeRuntime(nodeId)
      stoppedIds.delete(nodeId)
      setActiveRun(nodeId, String(dbId || ''))
      return startStream(nodeId, dbId)
    },
  }
}
