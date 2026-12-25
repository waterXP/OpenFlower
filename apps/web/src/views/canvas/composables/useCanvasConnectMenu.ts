import { ref, type Ref, nextTick } from 'vue'

export type CanvasConnectNodeType = 'text' | 'image' | 'video' | 'music'
type ConnectMenuItem = { type: CanvasConnectNodeType; label: string }
type ExistingTargetItem = { id: string; type: CanvasConnectNodeType; label: string; locked: boolean; preview?: string }

export function useCanvasConnectMenu(deps: {
  nodes: Ref<any[]>
  edges: Ref<any[]>
  edgesByTarget: Ref<Record<string, any[]>>
  findNode: (id: string) => any
  isLockedByOther: (id: string) => boolean
  t: (key: string) => string
  onConnectRef: Ref<((connection: { source: any; target: any }) => void) | null>
  createNodeAt: (type: any, payload: any) => any
  lastPoint: Ref<{ x: number; y: number } | null>
  onHoverChange?: (prev: string | null, next: string | null) => void
  connectingFromRef?: Ref<{ id: string; type: CanvasConnectNodeType; handle: 'source' | 'target' } | null>
  connectFromSnapshotRef?: Ref<{ id: string; type: CanvasConnectNodeType; handle: 'source' | 'target' } | null>
  connectJustSucceededRef?: Ref<boolean>
}) {
  const connectingFrom = deps.connectingFromRef || ref<{ id: string; type: CanvasConnectNodeType; handle: 'source' | 'target' } | null>(null)
  const connectFromSnapshot = deps.connectFromSnapshotRef || ref<{ id: string; type: CanvasConnectNodeType; handle: 'source' | 'target' } | null>(null)
  const connectJustSucceeded = deps.connectJustSucceededRef || ref(false)
  const connectHoverNodeId = ref<string | null>(null)
  const connectMenuVisible = ref(false)
  const connectMenuPos = ref<{ x: number; y: number } | null>(null)
  const connectMenuOpenedAt = ref<number | null>(null)
  const justReleasedForConnectAt = ref<number | null>(null)
  const connectMenuOptions = ref<ConnectMenuItem[]>([])
  const connectExistingTargets = ref<ExistingTargetItem[]>([])
  const connectQuickQuery = ref('')
  const connectQuickInput = ref<HTMLInputElement | null>(null)

  function clearConnectHover() {
    const prev = connectHoverNodeId.value
    connectHoverNodeId.value = null
    deps.onHoverChange?.(prev, null)
  }

  function setConnectHover(id: string | null) {
    if (id === connectHoverNodeId.value) return
    const prev = connectHoverNodeId.value
    clearConnectHover()
    if (!id) return
    connectHoverNodeId.value = id
    deps.onHoverChange?.(prev, id)
  }

  function getNodeIdFromDomTarget(el: HTMLElement | null): string | null {
    if (!el) return null
    const nodeWrap = el.closest('.vue-flow__node') as HTMLElement | null
    if (!nodeWrap) return null
    const id = String(
      nodeWrap.getAttribute('data-id') ||
      nodeWrap.getAttribute('data-node-id') ||
      nodeWrap.getAttribute('data-nodeid') ||
      ''
    ).trim()
    return id || null
  }

  function getNodeIdFromPoint(clientX: number, clientY: number): string | null {
    const els = (document.elementsFromPoint ? document.elementsFromPoint(clientX, clientY) : []) as HTMLElement[]
    for (const el of els) {
      const nid = getNodeIdFromDomTarget(el as any)
      if (nid) return nid
    }
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null
    return getNodeIdFromDomTarget(el)
  }

  function getAllowedConnectNodeTypes(from: { type: CanvasConnectNodeType; handle: 'source' | 'target' }) {
    if (from.handle === 'target') return ['image']
    if (from.type === 'text') return ['text', 'image', 'video', 'music']
    if (from.type === 'image') return ['text', 'image', 'video', 'music']
    return ['video', 'music']
  }

  function updateConnectHoverAt(clientX: number, clientY: number) {
    const from = connectingFrom.value
    if (!from) { clearConnectHover(); return }
    const topEl = document.elementFromPoint(clientX, clientY) as HTMLElement | null
    const overHandle = !!(topEl && topEl.closest('.vue-flow__handle'))
    if (overHandle) { clearConnectHover(); return }
    const nid = getNodeIdFromPoint(clientX, clientY)
    if (!nid || nid === String(from.id)) { clearConnectHover(); return }
    const n: any = deps.findNode(nid)
    const allowed = getAllowedConnectNodeTypes(from)
    if (!allowed.includes(String(n?.type || ''))) { clearConnectHover(); return }
    setConnectHover(nid)
  }

  function onConnectStart(id: string, type: CanvasConnectNodeType) {
    connectingFrom.value = { id, type, handle: 'source' }
    connectJustSucceeded.value = false
  }

  function onConnectStartLeft(id: string, type: CanvasConnectNodeType) {
    connectingFrom.value = { id, type, handle: 'target' }
    connectJustSucceeded.value = false
  }

  function onPaneMouseUp(e: MouseEvent) {
    if (!connectingFrom.value) return
    const x = e.clientX
    const y = e.clientY
    const srcType = connectingFrom.value.type
    justReleasedForConnectAt.value = Date.now()
    const overNodeId = getNodeIdFromPoint(x, y)
    setTimeout(() => {
      if (connectJustSucceeded.value) { connectingFrom.value = null; connectJustSucceeded.value = false; return }
      if (!connectingFrom.value) return
      try {
        const from = connectingFrom.value
        const allowedTypes = getAllowedConnectNodeTypes(from)
        const nid = String(overNodeId || '').trim()
        if (nid && nid !== String(from.id)) {
          const node: any = deps.findNode(nid)
          const t = String(node?.type || '')
          if (allowedTypes.includes(t)) {
            const srcId = from.handle === 'target' ? nid : String(from.id)
            const tarId = from.handle === 'target' ? String(from.id) : nid
            const has = (deps.edges.value as any[]).some((ed: any) => String(ed?.source || '') === srcId && String(ed?.target || '') === tarId)
            if (!has) {
              deps.onConnectRef.value?.({ source: srcId as any, target: tarId as any })
              clearConnectHover()
              connectMenuVisible.value = false
              connectMenuOpenedAt.value = null
              justReleasedForConnectAt.value = null
              connectFromSnapshot.value = null
              connectingFrom.value = null
              return
            }
          }
        }
      } catch { }
      connectFromSnapshot.value = { ...(connectingFrom.value as any) }
      connectMenuPos.value = { x, y }
      const base: ConnectMenuItem[] = [
        { type: 'text' as const, label: deps.t('canvas.leftToolbar.newTextNode') },
        { type: 'image' as const, label: deps.t('canvas.leftToolbar.newImageNode') },
        { type: 'video' as const, label: deps.t('canvas.leftToolbar.newVideoNode') },
        { type: 'music' as const, label: deps.t('canvas.leftToolbar.newMusicNode') },
      ]
      connectMenuOptions.value = base
      const allowTypes = (connectingFrom.value?.handle === 'target')
        ? ['image']
        : (srcType === 'text' ? ['text', 'image', 'video', 'music']
          : (srcType === 'image' ? ['text', 'image', 'video', 'music'] : ['video', 'music']))
      const srcId = String(connectingFrom.value!.id)
      const existing = (deps.nodes.value as any[])
        .filter((n: any) => String(n?.id || '') !== srcId)
        .filter((n: any) => allowTypes.includes(String(n?.type || '')))
        .filter((n: any) => {
          if (connectingFrom.value?.handle === 'target') {
            return !(deps.edges.value as any[]).some((e: any) => String(e?.source || '') === String(n?.id || '') && String(e?.target || '') === srcId)
          }
          return !(deps.edges.value as any[]).some((e: any) => String(e?.source || '') === srcId && String(e?.target || '') === String(n?.id || ''))
        })
        .map((n: any) => {
          const d: any = n?.data || {}
          const t = String(n?.type || '') as any
          const label = String(d?.title || d?.content || `${t}#${String(n?.id || '').slice(-4)}`)
          const preview = t === 'image'
            ? String(d?.resultUrl || d?.content || (Array.isArray(d?.contentImages) ? d.contentImages[0] : '') || '')
            : (t === 'video' ? String(d?.content || '') : '')
          return { id: String(n?.id || ''), type: t, label, locked: !!deps.isLockedByOther(String(n?.id || '')), preview } as ExistingTargetItem
        })
        .filter((it: any) => it.type !== 'image' || !!String(it.preview || '').trim())
        .sort((a: any, b: any) => {
          if (connectingFrom.value?.handle === 'target') {
            const ca = ((deps.edgesByTarget.value[a.id] || []) as any[]).length
            const cb = ((deps.edgesByTarget.value[b.id] || []) as any[]).length
            if (cb !== ca) return cb - ca
          }
          function ts(nid: string) {
            const nd: any = (deps.findNode(nid) as any)?.data || {}
            const cand = [nd?.openTrigger, nd?.time, nd?.imgGenInfo?.time, nd?.videoGenInfo?.time, nd?.llmInfo?.time].map(v => Number(v || 0))
            return Math.max(...cand, 0)
          }
          return ts(b.id) - ts(a.id)
        })
        .slice(0, 50)
      connectExistingTargets.value = (connectingFrom.value?.handle === 'target') ? existing : []
      connectQuickQuery.value = ''
      const isLeft = connectingFrom.value?.handle === 'target'
      if (isLeft && existing.length === 0) {
        connectMenuVisible.value = false
        connectMenuOpenedAt.value = null
        justReleasedForConnectAt.value = null
        connectFromSnapshot.value = null
        connectingFrom.value = null
        return
      }
      connectMenuVisible.value = true
      connectMenuOpenedAt.value = Date.now()
      justReleasedForConnectAt.value = null
      connectingFrom.value = null
      clearConnectHover()
      nextTick(() => { if (connectFromSnapshot.value?.handle === 'target') { try { connectQuickInput.value && connectQuickInput.value.focus() } catch { } } })
    }, 0)
  }

  function createNodeFromConnectMenu(nodeType: CanvasConnectNodeType) {
    const from = connectFromSnapshot.value || connectingFrom.value
    if (!from) { connectMenuVisible.value = false; return }
    const pos = connectMenuPos.value
    if (pos) deps.lastPoint.value = { x: pos.x, y: pos.y }
    // 连线只传递上游产物，媒体节点的生成提示词留在原节点。
    const source = deps.findNode(from.id)
    const prompt = source?.type === 'text' || source?.type === 'note'
      ? String(source.data?.content || '').replace(/⟪chip:[^⟫]+⟫/g, '').trim()
      : ''
    const newId = deps.createNodeAt(nodeType, {
      content: nodeType === 'text' ? deps.t('canvas.nodes.newTextContent') : '',
      prompt,
    })
    deps.onConnectRef.value?.({ source: from.id as any, target: newId as any })
    connectMenuVisible.value = false
    connectingFrom.value = null
    connectFromSnapshot.value = null
  }

  function connectToExisting(targetId: string) {
    const from = connectFromSnapshot.value || connectingFrom.value
    if (!from) { connectMenuVisible.value = false; return }
    const srcId = String(from.id)
    if (from.handle === 'target') {
      const has = (deps.edges.value as any[]).some((e: any) => String(e?.source || '') === String(targetId) && String(e?.target || '') === srcId)
      if (!has) deps.onConnectRef.value?.({ source: String(targetId) as any, target: srcId as any })
    } else {
      const has = (deps.edges.value as any[]).some((e: any) => String(e?.source || '') === srcId && String(e?.target || '') === String(targetId))
      if (!has) deps.onConnectRef.value?.({ source: srcId as any, target: String(targetId) as any })
    }
    connectMenuVisible.value = false
    connectingFrom.value = null
    connectFromSnapshot.value = null
  }

  return {
    connectingFrom,
    connectFromSnapshot,
    connectJustSucceeded,
    connectHoverNodeId,
    connectMenuVisible,
    connectMenuPos,
    connectMenuOpenedAt,
    justReleasedForConnectAt,
    connectMenuOptions,
    connectExistingTargets,
    connectQuickQuery,
    connectQuickInput,
    clearConnectHover,
    setConnectHover,
    updateConnectHoverAt,
    onConnectStart,
    onConnectStartLeft,
    onPaneMouseUp,
    createNodeFromConnectMenu,
    connectToExisting,
  }
}
