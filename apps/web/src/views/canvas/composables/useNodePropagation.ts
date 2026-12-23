import { orderConnectedRefs } from './utils/canvasImageReferences'
import { isSeedance25CanvasMode } from './utils/seedance25Canvas'
export function useNodePropagation(deps: { findNode: (id: string) => any; updateNodeData: (id: string, data: any) => void; safeSendCanvasCollabEvent?: (type: string, payload: any) => void }) {
  function getUpstreamOutputs(edges: any[], targetId: string): Array<{ label: string; value: string }> {
    const list: Array<{ label: string; value: string }> = []
    for (const e of edges as any[]) {
      if (e.target === targetId) {
        const src = deps.findNode(e.source as string) as any
        const data: any = src?.data || {}
        let val = ''
        if ((src as any)?.type === 'text') val = data.content || ''
        else if ((src as any)?.type === 'image') val = data.resultUrl || data.content || ''
        else if ((src as any)?.type === 'video') val = data.content || ''
        if (val) list.push({ label: data.title || (src as any)?.type || String(e.source), value: val })
      }
    }
    return list
  }

  function getConnectedImageRefs(edges: any[], targetId: string): string[] {
    const refs: string[] = []
    for (const e of edges as any[]) {
      if (e.target === targetId) {
        const src = deps.findNode(e.source as string)
        const url = ((src as any)?.data || {})?.content || ''
        if ((src as any)?.type === 'image' && url) refs.push(url)
      }
    }
    return Array.from(new Set(refs))
  }

  function getConnectedVideoRefs(edges: any[], targetId: string): string[] {
    const refs: string[] = []
    for (const e of edges as any[]) {
      if (e.target === targetId) {
        const src = deps.findNode(e.source as string)
        const url = ((src as any)?.data || {})?.content || ''
        if ((src as any)?.type === 'video' && url) refs.push(url)
      }
    }
    return Array.from(new Set(refs))
  }

  function propagateText(edges: any[], textNodeId: string, text: string) {
    const targets = (edges as any[]).filter((e: any) => e.source === textNodeId).map((e: any) => e.target)
    for (const tid of targets) {
      const node = deps.findNode(tid as string)
      if ((node as any)?.type === 'image') { const prev: any = (node as any)?.data?.imgGenInfo || {}; const patch = { imgGenInfo: { ...prev, prompt: text, time: Date.now() } } as any; deps.updateNodeData(tid as string, patch); deps.safeSendCanvasCollabEvent?.('node_update', { id: tid, patch: { data: patch } }) }
      else if ((node as any)?.type === 'text') { const prev: any = (node as any)?.data?.llmInfo || {}; const patch = { llmInfo: { ...prev, prompt: text, time: Date.now() } } as any; deps.updateNodeData(tid as string, patch); deps.safeSendCanvasCollabEvent?.('node_update', { id: tid, patch: { data: patch } }) }
      else if ((node as any)?.type === 'video') {
        const prev: any = (node as any)?.data?.videoGenInfo || {}
        if (String(prev?.mode || '') === 'wan2.6') continue
        const patch = { videoGenInfo: { ...prev, prompt: text, time: Date.now() } } as any
        deps.updateNodeData(tid as string, patch); deps.safeSendCanvasCollabEvent?.('node_update', { id: tid, patch: { data: patch } })
      }
    }
  }

  function propagateImage(edges: any[], imageNodeId: string) {
    const src = deps.findNode(imageNodeId)
    const url = ((src as any)?.data || {})?.content || ''
    if (!url) return
    const targets = (edges as any[]).filter((e: any) => e.source === imageNodeId).map((e: any) => e.target)
    for (const tid of targets) {
      const node = deps.findNode(tid as string)
      // 重新计算该 target 当前所有上游 image 节点的 url 快照（含本次更新后的新 url）
      const connected = getConnectedImageRefs(edges, tid as string)
      const uploads: string[] = node?.data?.uploadedReferenceImages || []

      if ((node as any)?.type === 'image') {
        const prev: any = (node as any)?.data?.imgGenInfo || {}
        const newLinked = connected

        const styleRefs = Array.isArray(prev?.styleReferenceImages) ? prev.styleReferenceImages : []
        const charRefs = Array.isArray(prev?.characterReferenceImages) ? prev.characterReferenceImages : []
        const omniRefs = Array.isArray(prev?.omniReferenceImages) ? prev.omniReferenceImages : []
        const ordered = orderConnectedRefs(connected, prev.referenceImages, uploads)
        const list = ordered.filter((u: string) => !styleRefs.includes(u) && !charRefs.includes(u) && !omniRefs.includes(u))

        const patch = { imgGenInfo: { ...prev, referenceImages: list, linkedImages: newLinked, time: Date.now() } } as any
        deps.updateNodeData(tid as string, patch)
        deps.safeSendCanvasCollabEvent?.('node_update', { id: tid, patch: { data: patch } })
      }
      else if ((node as any)?.type === 'video') {
        const prev: any = (node as any)?.data?.videoGenInfo || {}
        const prevLinked: string[] | null = Array.isArray(prev?.linkedImages) ? prev.linkedImages : null
        const newLinked = connected

        // 通用 head/tail 过期 url 替换：head-tail 模式（wan2.6 / wan2.7 / viduq3-pro 等）
        // 若 head/tail 之前是从连线来的、且当前上游节点已换成新 url，则同步替换
        let h = (prev?.headImage as string | null) ?? null
        let t = (prev?.tailImage as string | null) ?? null
        const isStale = (u: string | null) =>
          !!u && !uploads.includes(u) && prevLinked !== null && prevLinked.includes(u as string) && !connected.includes(u as string)
        const hStale = isStale(h)
        const tStale = isStale(t)
        if (hStale) h = url
        if (tStale) t = url

        let list = orderConnectedRefs(connected, prev.referenceImages, uploads)

        if (String(prev?.mode || '') === 'wan2.6' && !(uploads.length && prev.videoInputType === 'reference')) {
          // wan2.6 专属：仅在没有发生替换时，按原"首次连线即填入 head/tail"语义兜底
          if (!hStale && !tStale) {
            if (!h) h = url
            else if (!t) t = url
          }
        }

        list = isSeedance25CanvasMode(prev?.mode) && prev.videoInputType === 'head-tail' ? [] : list.filter((u: string) => u !== h && u !== (t || ''))
        const patch = { videoGenInfo: { ...prev, referenceImages: list, linkedImages: newLinked, headImage: h, tailImage: t, time: Date.now() } } as any
        deps.updateNodeData(tid as string, patch)
        deps.safeSendCanvasCollabEvent?.('node_update', { id: tid, patch: { data: patch } })
      }
    }
  }

  return { getUpstreamOutputs, getConnectedImageRefs, getConnectedVideoRefs, propagateText, propagateImage }
}
