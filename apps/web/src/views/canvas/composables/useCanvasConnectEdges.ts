import { orderConnectedRefs } from './utils/canvasImageReferences'
import type { Ref } from 'vue'
import type { Connection, Edge } from '@vue-flow/core'
import { isSeedance20CanvasMode, isSeedance25CanvasMode } from './utils/seedance25Canvas'

export function useCanvasConnectEdges(deps: {
  graph: { addEdges: (edges: Edge[]) => void }
  findNode: (id: string) => any
  updateNodeData: (id: string, data: any) => void
  safeSendCanvasCollabEvent: (type: string, payload: any) => void
  applyMergedPromptToTarget: (id: string) => void
  mergeBaseImageRefs: (next: string[], opts?: { mode?: string; styleRefs?: string[]; charRefs?: string[]; omniRefs?: string[] }) => string[]
  edges: Ref<any[]>
  syncConnectedDataToNode: (id: string) => void
  connectJustSucceeded: Ref<boolean>
  connectingFrom: Ref<any>
  clearConnectHover: () => void
  recordEdgeAdd?: (edge: Edge) => void
}) {
  function getConnectedMediaRefs(targetId: string, type: 'image' | 'video', pendingUrl?: string) {
    const refs: string[] = []
    for (const e of deps.edges.value as any[]) {
      if (String(e?.target || '') !== String(targetId || '')) continue
      const src = deps.findNode(String(e?.source || '')) as any
      if (String(src?.type || '') !== type) continue
      const data: any = src?.data || {}
      const srcUrl = String(data.content || data.resultUrl || '').trim()
      if (srcUrl) refs.push(srcUrl)
    }
    const extra = String(pendingUrl || '').trim()
    if (extra) refs.push(extra)
    return Array.from(new Set(refs))
  }

  function onConnect(connection: Connection) {
    const id = `e-${connection.source}-${connection.target}-${Date.now()}`
    const newEdge = { id, ...connection } as Edge
    deps.graph.addEdges([newEdge])
    try { deps.recordEdgeAdd?.(newEdge) } catch {}
    deps.safeSendCanvasCollabEvent('edge_add', { edge: newEdge })
    try {
      const src = deps.findNode(connection.source as string)
      const tar = deps.findNode(connection.target as string)
      const uploads: string[] = tar?.data?.uploadedReferenceImages || []
      if ((src as any)?.type === 'text' && (tar as any)?.type === 'image') {
        deps.applyMergedPromptToTarget(String(connection.target))
      }
      if ((src as any)?.type === 'text' && (tar as any)?.type === 'video') {
        if (String((tar as any)?.data?.videoGenInfo?.mode || '') !== 'wan2.6') {
          deps.applyMergedPromptToTarget(String(connection.target))
        }
      }
      if ((src as any)?.type === 'text' && (tar as any)?.type === 'text') {
        deps.applyMergedPromptToTarget(String(connection.target))
      }
      if ((src as any)?.type === 'image' && (tar as any)?.type === 'image') {
        const url = ((src as any)?.data || {})?.content || ''
        if (url) {
          const prev: any = (tar as any)?.data?.imgGenInfo || {}
          const connected = getConnectedMediaRefs(String(connection.target), 'image', url)
          const ordered = orderConnectedRefs(connected, prev.referenceImages, uploads)
          const list = deps.mergeBaseImageRefs(ordered, {
            mode: prev?.mode,
            styleRefs: Array.isArray(prev?.styleReferenceImages) ? prev.styleReferenceImages : [],
            charRefs: Array.isArray(prev?.characterReferenceImages) ? prev.characterReferenceImages : [],
            omniRefs: Array.isArray(prev?.omniReferenceImages) ? prev.omniReferenceImages : [],
          })
          deps.updateNodeData(connection.target as string, { imgGenInfo: { ...prev, referenceImages: list, linkedImages: connected, time: Date.now() } } as any)
          try { deps.safeSendCanvasCollabEvent('node_update', { id: connection.target as string, patch: { data: { imgGenInfo: { ...prev, referenceImages: list, linkedImages: connected, time: Date.now() } } } }) } catch {}
        }
      }
      if ((src as any)?.type === 'image' && (tar as any)?.type === 'video') {
        const url = ((src as any)?.data || {})?.content || ''
        if (url) {
          const prev: any = (tar as any)?.data?.videoGenInfo || {}
          const mode = String(prev?.mode || '')
          // 支持首尾帧的模型列表（与 VideoPanel.vue MODEL_UI 中 supportHead: true 的模型保持一致）
          const HEAD_TAIL_MODES = ['wan2.6', 'wan2.5', 'seedance-lite', 'seedance-pro', 'viduq3-pro', 'viduq3-turbo', 'viduq2-pro', 'viduq2-turbo', 'kling-video-v2-6', 'kling-video-o1', 'kling-2.5', 'kling-2.1', 'kling-v1-6', 'minimax-hailuo-2.3', 'minimax-hailuo-2.3-fast']
          const seedance = isSeedance25CanvasMode(mode) || isSeedance20CanvasMode(mode)
          const imageLimit = isSeedance25CanvasMode(mode) ? 30 : isSeedance20CanvasMode(mode) ? 9 : 5
          const supportsHeadTail = uploads.length
            ? prev.videoInputType === 'head-tail'
            : HEAD_TAIL_MODES.includes(mode) || (seedance && prev.videoInputType === 'head-tail')
          if (supportsHeadTail) {
            const h = prev?.headImage || url
            const t = prev?.headImage ? (prev?.tailImage || url) : (prev?.tailImage || null)
            const patch: any = { ...prev, headImage: h, tailImage: t, time: Date.now() }
            const connected = getConnectedMediaRefs(String(connection.target), 'image', url)
            const refCandidates = connected.filter((u: string) => u !== h && u !== (t || ''))
            const newRefs = orderConnectedRefs(refCandidates, prev.referenceImages, uploads).filter(u => u !== h && u !== t)
            patch.referenceImages = seedance ? [] : uploads.length ? newRefs : newRefs.slice(0, 5)
            patch.linkedImages = connected.slice(0, imageLimit)
            deps.updateNodeData(connection.target as string, { videoGenInfo: patch } as any)
            try { deps.safeSendCanvasCollabEvent('node_update', { id: connection.target as string, patch: { data: { videoGenInfo: patch } } }) } catch {}
            try { deps.syncConnectedDataToNode(connection.target as string) } catch {}
            deps.connectJustSucceeded.value = true
            deps.connectingFrom.value = null
            deps.clearConnectHover()
            return
          }
          const connected = getConnectedMediaRefs(String(connection.target), 'image', url)
          const refCandidates = connected.filter((u: string) => u !== (prev?.headImage || '') && u !== (prev?.tailImage || ''))
          const newRefs = orderConnectedRefs(refCandidates, prev.referenceImages, uploads)
          const refs = uploads.length ? newRefs : newRefs.slice(0, imageLimit)
          deps.updateNodeData(connection.target as string, { videoGenInfo: { ...prev, referenceImages: refs, linkedImages: connected.slice(0, imageLimit), time: Date.now() } } as any)
          try { deps.safeSendCanvasCollabEvent('node_update', { id: connection.target as string, patch: { data: { videoGenInfo: { ...prev, referenceImages: refs, linkedImages: connected.slice(0, imageLimit), time: Date.now() } } } }) } catch {}
        }
      }
      if ((src as any)?.type === 'music' && (tar as any)?.type === 'video') {
        const data: any = (src as any)?.data || {}
        const info: any = data.musicGenInfo || {}
        const url = info.musicUrl || (Array.isArray(info.musicUrls) ? info.musicUrls[0] : '') || data.content || ''
        if (url) {
          const prev: any = (tar as any)?.data?.videoGenInfo || {}
          if (prev.mode === 'wan2.6' || ((isSeedance25CanvasMode(prev.mode) || isSeedance20CanvasMode(prev.mode)) && prev.videoInputType !== 'head-tail')) {
            const audioUrls = isSeedance25CanvasMode(prev?.mode)
              ? Array.from(new Set([...(prev.referenceAudioUrls || []), url])).slice(0, 10)
              : prev.referenceAudioUrls
            const patch = { ...prev, audioUrl: url, ...(audioUrls ? { referenceAudioUrls: audioUrls } : {}), time: Date.now() }
            deps.updateNodeData(connection.target as string, { videoGenInfo: patch } as any)
            try { deps.safeSendCanvasCollabEvent('node_update', { id: connection.target as string, patch: { data: { videoGenInfo: patch } } }) } catch {}
          }
        }
      }
      if ((src as any)?.type === 'video' && (tar as any)?.type === 'video') {
        const url = ((src as any)?.data || {})?.content || ''
        if (url) {
          const prev: any = (tar as any)?.data?.videoGenInfo || {}
          const mini = prev.mode === 'seedance-2.0-mini'
          if (((isSeedance25CanvasMode(prev.mode) || mini) && prev.videoInputType !== 'head-tail') || prev.mode === 'wan2.6') {
            const prevRefs = Array.isArray(prev?.referenceVideos) ? prev.referenceVideos : []
            const limit = mini ? 1 : isSeedance25CanvasMode(prev.mode) ? 10 : 5
            const referenceVideos = Array.from(new Set([...prevRefs, url])).slice(0, limit)
            const videoGenInfo = { ...prev, referenceVideos, time: Date.now() }
            deps.updateNodeData(connection.target as string, { videoGenInfo } as any)
            try { deps.safeSendCanvasCollabEvent('node_update', { id: connection.target as string, patch: { data: { videoGenInfo } } }) } catch {}
          }
        }
      }
    } catch {}
    try { deps.syncConnectedDataToNode(connection.target as string) } catch {}
    deps.connectJustSucceeded.value = true
    deps.connectingFrom.value = null
    deps.clearConnectHover()
  }

  return { onConnect }
}
