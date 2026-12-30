import { ref, shallowReactive, type Ref } from 'vue'
import { canvasFeatures } from '@/constants/canvasFeatures'
import { showErrorOnce } from '@/utils/request/feedback'
import type { Edge, Node } from '@vue-flow/core'
import { uploadFileDirect } from '@/api/directUpload'
import ImgActionsApi from '@/api/imgActions'
import VideoEnhanceApi from '@/api/videoEnhance'
import { readAudioWaveform } from './utils/audioWaveform'
import { cleanUrl } from './utils/cleanUrl'
import { isLocalNetworkAbnormal } from './utils/network'
import type { resolveImageExpansion } from './useCanvasImageModels'
import { t } from '@/locales'
import { previewMediaUrl } from '@/utils/previewMediaUrl'

const uploadFile = uploadFileDirect

type UseCanvasAssetsOptions = {
  currentCanvasId: Ref<string | null>
  canUsePlatformTools: () => boolean
  getImageExpansion: () => ReturnType<typeof resolveImageExpansion>
  route: any
  nodes: Ref<Node[]>
  edges: Ref<Edge[]>
  updateNodeData: (id: string, patch: any) => void
  updateNodeInternals: (ids: string[]) => void
  findNode: (id: string) => any
  createNodeAt: (
    type: 'image' | 'video' | 'music',
    data: { title: string; content: string },
    opts?: { screenPos?: { x: number; y: number }; flowPos?: { x: number; y: number } },
  ) => string
  getNodeRect: (id: string) => Pick<DOMRect, 'left' | 'top' | 'width' | 'height'> | null
  screenToFlowCoordinate?: (pos: { x: number; y: number }) => { x: number; y: number }
  onConnect: (connection: any) => void
  propagateImageToConnectedImages: (id: string) => void
  runConnectedTextFromFileSource: (id: string, type: 'image' | 'video' | 'music') => void
  safeSendCanvasCollabEvent: (type: string, payload: any) => void
  commitNodeUpdate?: (id: string, data: any, options?: { reason?: string; warnOnFailure?: boolean }) => boolean
  toAccel: (url: string) => string
  ms: any
}

export async function readMediaDuration(file: File): Promise<number | undefined> {
  if (typeof URL === 'undefined' || !URL.createObjectURL || typeof Audio === 'undefined') return undefined
  const objectUrl = URL.createObjectURL(file)
  try {
    const video = file.type.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name)
    return await readMediaDurationFromUrl(objectUrl, video)
  } finally {
    try { URL.revokeObjectURL(objectUrl) } catch {}
  }
}

export async function uploadedAudioMetadata(file: File) {
  const duration = await readMediaDuration(file)
  const waveform = await readAudioWaveform(file, duration)
  return { duration, waveform, size: file.size, mimeType: file.type, name: file.name }
}

// Reuse the player's URL handling; uploaded loopback files must load on the page origin.
export function readAudioDurationFromUrl(url: string) {
  return readMediaDurationFromUrl(url, false)
}

async function readMediaDurationFromUrl(url: string, video: boolean): Promise<number | undefined> {
  const src = String(url || '').replace(/`/g, '').trim()
  if (!src || typeof Audio === 'undefined') return undefined
  try {
    const media = video ? document.createElement('video') : new Audio()
    media.preload = 'metadata'
    return await new Promise<number | undefined>((resolve) => {
      let finished = false
      const finish = (duration?: number) => {
        if (finished) return
        finished = true
        clearTimeout(timer)
        media.onloadedmetadata = null
        media.ondurationchange = null
        media.onerror = null
        try { media.pause(); media.removeAttribute('src'); media.load() } catch {}
        resolve(duration)
      }
      const readDuration = () => {
        const duration = Number(media.duration)
        if (Number.isFinite(duration) && duration > 0) finish(duration)
      }
      const timer = setTimeout(() => finish(), 10000)
      media.onloadedmetadata = readDuration
      media.ondurationchange = readDuration
      media.onerror = () => finish()
      try { media.src = previewMediaUrl(src) || src } catch { finish() }
    })
  } catch {
    return undefined
  }
}

export function useCanvasAssets(options: UseCanvasAssetsOptions) {
  const pendingToolIds = ref(new Set<string>())
  const polls = shallowReactive(new Map<string, ReturnType<typeof setTimeout>>())
  let generation = 0

  function cleanupPollingTimers() {
    generation++
    pendingToolIds.value.clear()
    for (const timer of polls.values()) clearTimeout(timer)
    polls.clear()
  }

  function isCurrentCanvas(canvasId: string) {
    return String(options.currentCanvasId.value || '') === String(canvasId || '')
  }

  function notifyUploadNotSaved() {
    try { options.ms.error('上传失败，未保存到画布') } catch {}
  }

  function extractStableUploadUrl(rsp: any) {
    let url = (
      rsp?.data?.url || rsp?.data?.download_url || rsp?.data?.ossUrl ||
      rsp?.url || rsp?.download_url || rsp?.ossUrl ||
      rsp?.data?.data?.url || rsp?.data?.data?.download_url || rsp?.data?.data?.ossUrl ||
      ''
    )
    if (!url && typeof rsp?.data === 'string') url = cleanUrl(rsp.data)
    url = String(url || '').trim()
    return /^https?:\/\//i.test(url) ? url : ''
  }

  function commitNodeData(id: string, data: any, reason: string) {
    if (options.commitNodeUpdate) return options.commitNodeUpdate(id, data, { reason })
    options.updateNodeData(id, data as any)
    try { options.safeSendCanvasCollabEvent('node_update', { id, patch: { data } }) } catch {}
    return true
  }

  async function onDrop(e: DragEvent) {
    const startedCanvasId = String(options.currentCanvasId.value || '')
    const files = Array.from(e.dataTransfer?.files || [])
    if (!files.length) return
    const { clientX, clientY } = e
    let offset = 0
    const offsetStep = 30
    for (const file of files) {
      const isImage = file.type.startsWith('image/')
      const isVideo = file.type.startsWith('video/')
      const isAudio = file.type.startsWith('audio/')
      if (!isImage && !isVideo && !isAudio) continue
      const type = isImage ? 'image' : isVideo ? 'video' : 'music'
      // ★ 在 drop 同步阶段就把落点换算为 flow 坐标，避免 await 上传期间画布平移/缩放导致落点漂移；
      //   screenToFlowCoordinate 会扣除画布容器 DOM 偏移（project 不会），保证落点准确
      const screenPos = { x: clientX + offset, y: clientY + offset }
      const flowPos = options.screenToFlowCoordinate ? options.screenToFlowCoordinate(screenPos) : undefined
      offset += offsetStep
      try {
        const canvasIdRaw = options.currentCanvasId.value || String(options.route.query.canvasId || '') || 'unknown'
        const audioMeta = isAudio ? await uploadedAudioMetadata(file) : undefined
        const serverUrl = await uploadBlobToConfiguredStorage(file, file.name || (isImage ? 'image.png' : isVideo ? 'video.mp4' : 'audio.mp3'), String(canvasIdRaw || 'unknown'))
        if (!isCurrentCanvas(startedCanvasId)) return
        const nodeId = options.createNodeAt(type, { title: file.name, content: serverUrl }, flowPos ? { flowPos } : { screenPos })
        const patch: any = { title: file.name, content: serverUrl, isObjectUrl: false }
        if (type === 'music') patch.musicGenInfo = { musicUrl: serverUrl, musicUrls: [serverUrl], ...audioMeta, time: Date.now() }
        options.updateNodeData(nodeId, patch as any)
        try { options.updateNodeInternals([nodeId]) } catch {}
        if (type === 'image') { try { options.propagateImageToConnectedImages(nodeId) } catch {} }
        if (type === 'music') { try { options.runConnectedTextFromFileSource(nodeId, 'music') } catch {} }
        try { options.safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: patch } }) } catch {}
      } catch {
        if (!isCurrentCanvas(startedCanvasId)) return
        notifyUploadNotSaved()
      }
    }
  }

  async function onUploadImage(id: string, e: Event) {
    const startedCanvasId = String(options.currentCanvasId.value || '')
    options.updateNodeData(id, { isLoading: true, progress: null, uploading: true } as any)
    const input = e.target as HTMLInputElement
    const file = input.files && input.files[0]
    if (!file) { options.updateNodeData(id, { isLoading: false, uploading: false } as any); return }
    let serverUrl = ''
    try {
      const rsp: any = await uploadFile(file)
      serverUrl = extractStableUploadUrl(rsp)
    } catch {}
    if (!isCurrentCanvas(startedCanvasId)) return
    if (serverUrl) {
      const patch = { title: file.name, content: serverUrl, isObjectUrl: false }
      options.updateNodeData(id, patch as any)
      try { options.updateNodeInternals([id]) } catch {}
      try { options.propagateImageToConnectedImages(id) } catch {}
      try { options.runConnectedTextFromFileSource(id, 'image') } catch {}
      try { options.safeSendCanvasCollabEvent('node_update', { id, patch: { data: patch } }) } catch {}
    } else {
      notifyUploadNotSaved()
    }
    input.value = ''
    options.updateNodeData(id, { isLoading: false, uploading: false } as any)
  }

  async function onImageSegment(id: string) {
    return processImage(id)
  }

  async function onImageUpscale(id: string, factor: 2 | 4) {
    return processImage(id, factor)
  }

  // Keep the busy indicator local. A rejected request must never create a
  // persistent node, edge, undo entry or collaboration event.
  async function runMediaTool<T>(sourceId: string, kind: 'image' | 'video', action: (tool: {
    src: string
    canvasId: string
    current: () => boolean
    addResult: (title: string, content?: string) => string | undefined
  }) => Promise<T>, allowed = options.canUsePlatformTools) {
    if (!allowed() || pendingToolIds.value.has(sourceId) || polls.has(sourceId)) return
    const source = options.findNode(sourceId)
    if (!source || (source.type && source.type !== kind)) return
    const data = source.data
    const images = kind === 'image' && Array.isArray(data?.contentImages) ? data.contentImages : []
    const src = String(data?.content || images[data?.primaryIndex] || images[0] || '').trim()
    if (!src || data?.isLoading || data?.uploading) return
    const canvasId = String(options.currentCanvasId.value || '')
    const epoch = generation
    const current = () => epoch === generation && isCurrentCanvas(canvasId) && allowed()
    const addResult = (title: string, content = '') => {
      if (!current() || !options.findNode(sourceId)) return
      const rect = options.getNodeRect(sourceId)
      const screenPos = rect ? { x: rect.left + rect.width + 36, y: rect.top + 12 }
        : { x: window.innerWidth / 2 + 180, y: window.innerHeight / 2 }
      const id = options.createNodeAt(kind, { title, content }, { screenPos })
      if (!id) return
      options.onConnect({ source: sourceId, target: id })
      return id
    }
    pendingToolIds.value.add(sourceId)
    try {
      return await action({ src, canvasId, current, addResult })
    } catch (err: any) {
      if (current()) showErrorOnce(String(err?.message || '任务创建失败'), options.ms)
    } finally {
      if (epoch === generation) pendingToolIds.value.delete(sourceId)
    }
  }

  // Schedule the next poll only after the previous response has been handled.
  function pollTool(sourceId: string, resultId: string, delay: number, current: () => boolean,
    query: () => Promise<any>, apply: (data: any) => boolean, failure: (message: string) => object) {
    const active = () => current() && !!options.findNode(resultId)
    const tick = async () => {
      let received = false
      try {
        if (!active()) return
        const rsp = await query()
        received = true
        if (!active() || apply(rsp?.data ?? rsp)) return
      } catch (err: any) {
        if (!active()) return
        if (received || !isLocalNetworkAbnormal(err)) {
          const message = String(err?.message || '处理失败')
          commitNodeData(resultId, { isLoading: false, error: { message }, ...failure(message) }, 'media-tool-error')
          showErrorOnce(message, options.ms)
          return
        }
      } finally {
        if (polls.get(sourceId) === timer) polls.delete(sourceId)
      }
      if (active()) schedule()
    }
    let timer: ReturnType<typeof setTimeout>
    function schedule() {
      timer = setTimeout(tick, delay)
      polls.set(sourceId, timer)
    }
    schedule()
  }

  function processImage(id: string, factor?: 2 | 4) {
    return runMediaTool(id, 'image', async ({ src, canvasId, current, addResult }) => {
      const label = factor ? '高清放大' : '抠图'
      const title = factor ? `高清放大${factor}倍` : '抠图结果'
      const rsp: any = factor ? await ImgActionsApi.addScale(src, factor, canvasId) : await ImgActionsApi.add(src, canvasId)
      const data = rsp?.data ?? rsp
      const taskId = String(data?.task_id || data?.taskId || '')
      const url = String(data?.imageURL || data?.modifyImageUrl || data?.url || '')
      if (!taskId && !url) throw new Error(label + '任务创建失败')
      const newId = addResult(title, url)
      if (!newId) return
      const info = factor ? { upscaleTaskId: taskId, upscaleFactor: factor } : { segTaskId: taskId }
      const status = factor ? 'upscaleStatus' : 'segStatus'
      const complete = (content: string, response: any) => {
        commitNodeData(newId, { ...info, originalImageUrl: src, content, isLoading: false, progress: null,
          [status]: 'done', [factor ? 'upscaleResponse' : 'segResponse']: response }, factor ? 'upscale-result' : 'segment-result')
        options.updateNodeInternals([newId])
        options.ms.success(label + '完成')
      }
      if (url) return complete(url, data)
      commitNodeData(newId, { ...info, originalImageUrl: src, isLoading: true, progress: null, [status]: 'processing' }, 'image-tool-start')
      pollTool(id, newId, 2000, current, () => ImgActionsApi.info(taskId), result => {
        const state = result?.state ?? result?.status
        const content = result?.image || result?.modifyImageUrl || result?.imageURL || result?.data?.image
        if (content && (Number(state) === 1 || state == null)) {
          complete(content, result)
          return true
        }
        if (['FAILED', 'ERROR', '-1'].includes(String(state).toUpperCase())) throw new Error(result?.message || label + '失败')
        return false
      }, message => ({ [status]: 'error', [factor ? 'upscaleError' : 'segError']: message }))
    })
  }

  async function uploadBlobToConfiguredStorage(blob: Blob, filename: string, canvasId?: string) {
    const canvasIdRaw = canvasId || options.currentCanvasId.value || 'unknown'
    const canvasIdSafe = String(canvasIdRaw || 'unknown').replace(/[^a-zA-Z0-9-_]/g, '_')
    const file = new File([blob], filename || 'upload.bin', { type: blob.type || 'application/octet-stream' })
    const response = await uploadFileDirect(file, { dir: `canvas/${canvasIdSafe}` })
    return response.data
  }

  async function onImageCrop(id: string, blob: Blob, cropInfo?: Record<string, any>) {
    try {
      const startedCanvasId = String(options.currentCanvasId.value || '')
      const node = options.findNode(id) as any
      if (!node) return
      if (!blob) { try { options.ms.warning(t('canvas.cropper.cropFailed')) } catch {} ; return }
      const src = String((node?.data || {}).content || '')
      const rect = options.getNodeRect(id)
      const base = rect ? { x: rect.left + rect.width + 36, y: rect.top + 12 } : { x: window.innerWidth / 2 + 180, y: window.innerHeight / 2 }
      const baseTitle = String((node?.data || {}).title || '').trim()
      const nextTitle = t('canvas.nodes.crop')
      const newId = options.createNodeAt('image', { title: nextTitle, content: '' }, { screenPos: base })
      options.updateNodeData(newId, { isLoading: true, uploading: true, progress: null } as any)
      try { options.updateNodeInternals([newId]) } catch {}
      try { options.safeSendCanvasCollabEvent('node_update', { id: newId, patch: { data: { isLoading: true, uploading: true, progress: null } } }) } catch {}
      try { options.onConnect({ source: id, target: newId } as any) } catch {}

      const outputType = String(cropInfo?.outputType || 'png').toLowerCase()
      const ext = outputType === 'jpeg' ? 'jpg' : outputType
      const safeTitle = baseTitle ? baseTitle.replace(/[^a-zA-Z0-9-_]/g, '_') : 'crop'
      const filename = `${safeTitle || 'crop'}.${ext}`
      let url = ''
      try {
        url = await uploadBlobToConfiguredStorage(blob, filename, String(options.currentCanvasId.value || ''))
      } catch (err: any) {
        try { options.ms.warning(t('canvas.cropper.uploadFailed')) } catch {}
      }

      if (!isCurrentCanvas(startedCanvasId)) return
      const payload: any = {
        isLoading: false,
        uploading: false,
        progress: null,
        cropInfo: {
          sourceId: id,
          sourceUrl: src,
          ratio: cropInfo?.ratio || '',
          ratioMode: cropInfo?.ratioMode || '',
          outputType: cropInfo?.outputType || outputType,
          outputQuality: cropInfo?.outputQuality,
          width: cropInfo?.width,
          height: cropInfo?.height,
          time: Date.now(),
        },
      }
      if (url) {
        payload.content = url
        payload.isObjectUrl = false
      } else {
        const localUrl = URL.createObjectURL(blob)
        payload.content = localUrl
        payload.isObjectUrl = true
      }
      commitNodeData(newId, payload, 'crop-result')
      try { options.updateNodeInternals([newId]) } catch {}
    } catch {}
  }

  async function onImageExpand(id: string, blob: Blob, expandInfo?: Record<string, any>) {
    const expansion = options.getImageExpansion()
    const quality = String(expandInfo?.expandQuality || '')
    const ratio = String(expandInfo?.ratio || '')
    if (!expansion || !expansion.qualities.includes(quality) || !expansion.ratios.includes(ratio) || !blob) return
    return runMediaTool(id, 'image', async ({ src, canvasId, addResult }) => {
      const outputType = String(expandInfo?.outputType || 'png').toLowerCase()
      const ext = outputType === 'jpeg' ? 'jpg' : outputType
      const title = String(options.findNode(id)?.data?.title || '').trim().replace(/[^a-zA-Z0-9-_]/g, '_')
      const refUrl = await uploadBlobToConfiguredStorage(blob, `${title || 'expand'}.${ext}`, canvasId)
      if (!/^https?:\/\//i.test(refUrl)) throw new Error('上传失败，未保存到画布')
      const newId = addResult(t('canvas.nodes.expand'), refUrl)
      if (!newId) return
      const saved = commitNodeData(newId, {
        expandInfo: {
          sourceId: id,
          sourceUrl: src,
          ratio,
          ratioMode: expandInfo?.ratioMode || '',
          outputType,
          outputQuality: expandInfo?.outputQuality,
          width: expandInfo?.width,
          height: expandInfo?.height,
          background: '#ffffff',
          time: Date.now(),
        },
      }, 'expand-result')
      if (!saved) return
      options.updateNodeInternals([newId])
      return { id: newId, refUrl, quality, ratio, expansion }
    }, () => options.getImageExpansion() === expansion)
  }

  async function onVideoHd(id: string, resolution: '720P' | '1080P') {
    if (!canvasFeatures.videoEnhance) return
    return runMediaTool(id, 'video', async ({ src, canvasId, current, addResult }) => {
      if (resolution === '720P') {
        const meta = await getVideoMeta(src, 5000)
        const data = options.findNode(id)?.data
        if (!current() || data?.isLoading || data?.uploading || String(data?.content || '').trim() !== src) return
        if (meta && (meta.height >= 1080 || meta.width >= 1920)) {
          options.ms.warning('不支持该尺寸高清')
          return
        }
      }
      const rsp: any = await VideoEnhanceApi.superResolve(src, resolution, canvasId)
      const data = rsp?.data ?? rsp
      const jobId = String(data?.job_id || data?.jobId || data?.request_id || '')
      if (!jobId) throw new Error('视频高清任务创建失败')
      const resultId = addResult(`视频高清${resolution}`)
      if (!resultId) return
      const hdInfo = { sourceUrl: src, resolution, status: 'processing', sourceNodeId: id, jobId }
      commitNodeData(resultId, { isLoading: true, progress: null, error: null, videoHdInfo: hdInfo }, 'video-hd-start')
      options.updateNodeInternals([resultId])
      pollTool(id, resultId, 3000, current, () => VideoEnhanceApi.result(jobId), result => {
        const state = String(result?.state || result?.status || '').toUpperCase()
        if (['SUCCEEDED', 'SUCCESS', 'FINISHED'].includes(state)) {
          const url = String(result?.video_url || result?.videoUrl || '').trim()
          if (!url) throw new Error('视频高清未返回视频地址')
          const coverUrl = String(result?.cover_url || result?.coverUrl || '').trim()
          commitNodeData(resultId, { title: '高清视频', content: url, coverUrl: coverUrl || undefined, isObjectUrl: false,
            isLoading: false, progress: 100, error: null, videoHdInfo: { ...hdInfo, status: 'done', progress: 100 } }, 'video-hd-result')
          options.updateNodeInternals([resultId])
          options.ms.success('视频高清完成')
          return true
        }
        if (['FAILED', 'FAIL', 'ERROR', 'PROCESS_FAILED'].includes(state)) {
          throw new Error(result?.message || result?.errorMessage || result?.error_code || result?.errorCode || '视频高清失败')
        }
        const progress = parseInt(String(result?.progress), 10)
        if (Number.isFinite(progress)) {
          options.updateNodeData(resultId, { progress })
          options.safeSendCanvasCollabEvent('node_update', { id: resultId, patch: { data: { progress } } })
        }
        return false
      }, () => ({ videoHdInfo: { ...hdInfo, status: 'error' } }))
    })
  }

  async function getVideoMeta(url: string, timeoutMs = 5000): Promise<{ width: number; height: number } | null> {
    return new Promise((resolve) => {
      let done = false
      const video = document.createElement('video')
      const finish = (meta: { width: number; height: number } | null) => {
        if (done) return
        done = true
        try { video.removeAttribute('src') } catch {}
        try { video.load() } catch {}
        resolve(meta)
      }
      const timer = window.setTimeout(() => finish(null), timeoutMs)
      video.preload = 'metadata'
      video.muted = true
      video.playsInline = true
      video.crossOrigin = 'anonymous'
      video.onloadedmetadata = () => {
        window.clearTimeout(timer)
        const width = Number(video.videoWidth || 0)
        const height = Number(video.videoHeight || 0)
        if (width > 0 && height > 0) finish({ width, height })
        else finish(null)
      }
      video.onerror = () => {
        window.clearTimeout(timer)
        finish(null)
      }
      video.src = url
    })
  }

  async function onUploadVideo(id: string, e: Event) {
    const startedCanvasId = String(options.currentCanvasId.value || '')
    options.updateNodeData(id, { isLoading: true, progress: null, uploading: true } as any)
    const input = e.target as HTMLInputElement
    const file = input.files && input.files[0]
    if (!file) { options.updateNodeData(id, { isLoading: false, uploading: false } as any); return }
    let serverUrl = ''
    try {
      const rsp: any = await uploadFile(file)
      serverUrl = extractStableUploadUrl(rsp)
    } catch {}
    if (!isCurrentCanvas(startedCanvasId)) return
    if (serverUrl) {
      const patch = { title: file.name, content: serverUrl, isObjectUrl: false, seedanceDraftTask: null, seedanceFinalSource: null }
      options.updateNodeData(id, patch as any)
      try { options.runConnectedTextFromFileSource(id, 'video') } catch {}
      try { options.safeSendCanvasCollabEvent('node_update', { id, patch: { data: patch } }) } catch {}
    } else {
      notifyUploadNotSaved()
    }
    input.value = ''
    options.updateNodeData(id, { isLoading: false, uploading: false } as any)
  }

  async function onUploadAudio(id: string, e: Event) {
    if (options.findNode(id)?.data?.voiceInfo) return
    const startedCanvasId = String(options.currentCanvasId.value || '')
    options.updateNodeData(id, { isLoading: true, progress: null, uploading: true } as any)
    const input = e.target as HTMLInputElement
    const file = input.files && input.files[0]
    if (!file) { options.updateNodeData(id, { isLoading: false, uploading: false } as any); return }
    let serverUrl = ''
    const audioMeta = await uploadedAudioMetadata(file)
    try {
      const rsp: any = await uploadFile(file)
      serverUrl = extractStableUploadUrl(rsp)
    } catch {}
    if (!isCurrentCanvas(startedCanvasId)) return
    if (serverUrl) {
      const node = options.findNode(id) as any
      const prev: any = (node as any)?.data?.musicGenInfo || {}
      const nextInfo = { ...prev, musicUrl: serverUrl, musicUrls: [serverUrl], ...audioMeta, time: Date.now() }
      const patch = { title: file.name, content: serverUrl, isObjectUrl: false, musicGenInfo: nextInfo }
      options.updateNodeData(id, patch as any)
      try { options.safeSendCanvasCollabEvent('node_update', { id, patch: { data: patch } }) } catch {}
      try { options.runConnectedTextFromFileSource(id, 'music') } catch {}
    } else {
      notifyUploadNotSaved()
    }
    input.value = ''
    options.updateNodeData(id, { isLoading: false, uploading: false } as any)
  }

  return {
    runMediaTool,
    getMediaToolState: (id: string) => ({
      platformTools: options.canUsePlatformTools() && !polls.has(id),
      toolPending: pendingToolIds.value.has(id),
    }),
    onDrop,
    onUploadImage,
    onImageSegment,
    onImageUpscale,
    onImageCrop,
    onImageExpand,
    uploadBlobToConfiguredStorage,
    onVideoHd,
    onUploadVideo,
    onUploadAudio,
    cleanupPollingTimers,
  }
}
