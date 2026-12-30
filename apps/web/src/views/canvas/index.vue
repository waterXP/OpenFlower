<script setup lang="ts">
import { showErrorOnce } from '@/utils/request/feedback'
import { MediaTaskStream } from '@/api/sse/mediaTaskStream'
import { createParser } from 'eventsource-parser'
import { ref, type Ref, onMounted, watch, onBeforeUnmount, nextTick, computed, defineAsyncComponent, provide } from 'vue'
import ELK from 'elkjs/lib/elk.bundled.js'
import { useVueFlow, type Node, type Edge } from '@vue-flow/core'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import '@vue-flow/node-resizer/dist/style.css'
import { useAuthStore, useAssetStore } from '@/store'
import { useRouter } from 'vue-router'
import { useRoute } from 'vue-router'
import { useMessage } from 'naive-ui'
import { fetchCanvasCreate, fetchCanvasDetail, fetchCanvasListByTeam, fetchCanvasUpdate, fetchMoveCanvas, updateCanvasShare, fetchCanvasShareInfo, fetchCanvasPendingTasks, consumeCanvasPendingTask, confirmCanvasQuarantine, fetchLatestCanvasQuarantine, dismissCanvasQuarantine, type CanvasPendingTask } from '@/api/canvasProject'
import { fetchCanvasTemplateList, type CanvasTemplateItem } from '@/api/canvasTemplate'
import { updateCanvasTeamShareAPI, getTeamInfoAPI, getMyJoinedTeamsAPI } from '@/api/team'

import { useIsDark } from '@/hooks/useIsDark'
import { canvasFeatures } from '@/constants/canvasFeatures'
import { musicFeatures } from '@/constants/musicFeatures'
import { t } from '@/locales'
import { modelsellSupplierEditableKey, isModelsellSupplierSwitching } from '@/composables/useModelsellSuppliers'

const isDark = useIsDark()
import { createNodeTypes } from './components/nodes/nodeTypes'
import { useNodeCallbacks } from './composables/useNodeCallbacks'
import { recoverCanvasNodeVisibility } from './composables/utils/domVisibilityRecovery'
import { getResizeChangeId, isOnlyActiveResizeChanges, isResizeCommit, isResizeInProgress, resolveMediaLoadedSize } from './composables/utils/nodeResize'
import { shouldCollapseSelectionOnNodeDragStart } from './composables/utils/dragSelection'
import { createCanvasPersistenceGuard } from './composables/utils/canvasPersistenceGuard'
const LLMPanel = defineAsyncComponent(() => import('./components/panels/LLMPanel.vue'))
const ImagePanel = defineAsyncComponent(() => import('./components/panels/ImagePanel.vue'))
const VideoPanel = defineAsyncComponent(() => import('./components/panels/VideoPanel.vue'))
import { useCanvasVoice, type VoiceDraft } from './composables/useCanvasVoice'
const VoicePanel = defineAsyncComponent(() => import('./components/panels/VoicePanel.vue'))
const MusicPanel = defineAsyncComponent(() => import('./components/panels/MusicPanel.vue'))
const ImageAnglePanel = defineAsyncComponent(() => import('./components/panels/ImageAnglePanel.vue'))
import AssetManager from './components/modals/AssetManager.vue'
import CanvasHistory from './components/modals/CanvasHistory.vue'
import HistoryManager from './components/modals/HistoryManager.vue'
import type { PublishFormData } from './components/modals/PublishModal.vue'
import ImageCropperModal from './components/modals/ImageCropperModal.vue'
import ImageSplitModal, { type ImageSplitConfirmPayload } from './components/modals/ImageSplitModal.vue'
import ImageCollageModal from './components/modals/ImageCollageModal.vue'
import ImageWatermarkModal from './components/modals/ImageWatermarkModal.vue'

const collageVisible = ref(false)
const collageNodeId = ref('')
const collageImages = ref<string[]>([])
const collageInitialState = ref<any>(null)

// Watermark removal modal state
const watermarkModalVisible = ref(false)
const watermarkModalSrc = ref('')
const watermarkModalNodeId = ref('')
const CanvasBottomPanel = defineAsyncComponent(() => import('./components/panels/CanvasBottomPanel.vue'))
const CanvasSyncDebugPanel = defineAsyncComponent(() => import('./components/overlays/CanvasSyncDebugPanel.vue'))

let promptRefsApi: ReturnType<typeof useCanvasPromptRefs> | null = null
function getConnectedTextSources(targetId: string) { return promptRefsApi ? promptRefsApi.getConnectedTextSources(targetId) : [] }
function applyMergedPromptToTarget(targetId: string) { promptRefsApi?.applyMergedPromptToTarget(targetId) }
function refreshDownstreamPrompts(textNodeId: string, prevContent?: string, nextContent?: string) { promptRefsApi?.refreshDownstreamPrompts(textNodeId, prevContent, nextContent) }
function refreshAllMergedPrompts() { if (promptRefsApi) promptRefsApi.refreshAllMergedPromptsFromNodes(nodes.value as any[]) }
function getOrderedTextRefs(targetId: string) { return promptRefsApi ? promptRefsApi.getOrderedTextRefs(targetId) : [] }
function onTextRefDragStart(i: number) { promptRefsApi?.onTextRefDragStart(i) }
function onTextRefDrop(targetId: string | null, i: number) { promptRefsApi?.onTextRefDrop(targetId, i) }

const bottomPanelActiveId = computed(() => llmActiveNodeId.value || imgActiveNodeId.value || videoActiveNodeId.value || musicActiveNodeId.value)
const bottomPanelActiveType = computed(() => {
  if (llmActiveNodeId.value) return 'text'
  if (imgActiveNodeId.value) return 'image'
  if (videoActiveNodeId.value) return 'video'
  if (musicActiveNodeId.value) return 'music'
  return null
})
const llmTextRefs = computed(() => llmActiveNodeId.value ? getOrderedTextRefs(String(llmActiveNodeId.value)) : [])
const imgTextRefs = computed(() => imgActiveNodeId.value ? getOrderedTextRefs(String(imgActiveNodeId.value)) : [])
// 稳定引用：防止 focusRefs 为空时模板每次渲染创建 new []，导致 FocusPromptInput watch 死循环清空输入
const EMPTY_FOCUS_REFS: FocusChip[] = []
const imgFocusRefs = computed(() => {
  if (!imgActiveNodeId.value) return EMPTY_FOCUS_REFS
  const refs = (findNode(imgActiveNodeId.value) as any)?.data?.focusRefs
  return (Array.isArray(refs) && refs.length > 0) ? refs : EMPTY_FOCUS_REFS
})
const videoFocusRefs = computed(() => {
  if (!videoActiveNodeId.value) return EMPTY_FOCUS_REFS
  const refs = (findNode(videoActiveNodeId.value) as any)?.data?.focusRefs
  return (Array.isArray(refs) && refs.length > 0) ? refs : EMPTY_FOCUS_REFS
})
const videoTextRefs = computed(() => videoActiveNodeId.value ? getOrderedTextRefs(String(videoActiveNodeId.value)) : [])

function onCanvasMoveStart() {
  flushActivePanelParams(true)
  llmActiveNodeId.value = null
  imgActiveNodeId.value = null
  videoActiveNodeId.value = null
  musicActiveNodeId.value = null
  multiSelectToolbarVisible.value = false
}
import { useLLM } from './composables/useLLM'
import { useImageGen } from './composables/useImageGen'
import { canvasImageModelsKey, resolveImageExpansion, useCanvasImageModels } from './composables/useCanvasImageModels'
import { buildSeedreamLayerNodes, type SeedreamLayer } from './composables/utils/seedreamLayers'
import { useVideoGen } from './composables/useVideoGen'
import { createFakeProgress } from './composables/useFakeProgress'
import aiMusicApi from '@/api/aiMusic'
import ImgActionsApi from '@/api/imgActions'
import { styleMode } from '@/utils/all'
import { useNodePropagation } from './composables/useNodePropagation'
import { useCanvasKeybindings } from './composables/useCanvasKeybindings'
import { useCanvasPromptRefs } from './composables/useCanvasPromptRefs'
import { getDefaultSizeForMode } from './composables/useCanvasImageRefs'
import { useCanvasImageRefs } from './composables/useCanvasImageRefs'
import { createSeedreamImageOptions, defaultImageModel, getSeedream55Background, isDolaSeedreamModel, isSeedream55, isSeedreamImageModel, validateLatestImageReferences } from '@/views/image/imageModelCatalog'
import { DEFAULT_TEXT_MODEL, defaultTextModel } from './utils/textModel'
import { newCanvasModelDefaults } from './utils/newCanvasModelDefaults'
import { createGptImage26Options, isGptImage26Model, validateGptImage26Options } from '@/views/image/gptImage26Options'
import { useCanvasVideoRefs } from './composables/useCanvasVideoRefs'
import { buildImageMentionOptions, buildVideoMentionOptions, buildAudioMentionOptions, compileReferencePrompt, parseReferenceTokens, rewriteReferenceTokensForQueueChange, type MediaMentionOption } from './composables/useReferenceMentions'
import { useCanvasConnectMenu } from './composables/useCanvasConnectMenu'
import { orderConnectedRefs, referenceUploadPatch, removeUploadedImage, restoreVideoImages, uploadReferenceFiles, type ReferenceUpload } from './composables/utils/canvasImageReferences'
import { useCanvasConnectEdges } from './composables/useCanvasConnectEdges'
import { useCanvasInteractions } from './composables/useCanvasInteractions'
import { useYjsCollab } from './composables/useYjsCollab'
import { sanitizeNodes, sanitizeEdges, idsEqual } from './composables/utils/sanitize'
import { pickNonOverlappingCanvasPosition } from './composables/utils/orphanLayout'
import { useCanvasEdgeIndex } from './composables/useCanvasEdgeIndex'
import { useCanvasLoadingState } from './composables/useCanvasLoadingState'
import { useCanvasGraph } from './composables/useCanvasGraph'
import { useCanvasHistory } from './composables/useCanvasHistory'
import { useCanvasUndoCommands } from './composables/useCanvasUndoCommands'
import { useCanvasClipboard } from './composables/useCanvasClipboard'
import { useCanvasViewport } from './composables/useCanvasViewport'
import { useCanvasSelection } from './composables/useCanvasSelection'
import { useCanvasAssets, readMediaDuration, uploadedAudioMetadata, readAudioDurationFromUrl } from './composables/useCanvasAssets'
import { useSubjectLibrary } from './composables/useSubjectLibrary'
import { cleanUrl } from './composables/utils/cleanUrl'
import { resolveVideoModelSubmission } from '@/views/video/videoModelCatalog'
import { isSeedance20CanvasMode, isSeedance25CanvasMode, normalizeSeedance25Options, type Seedance25CanvasOptions } from './composables/utils/seedance25Canvas'
import { buildCanvasSeedanceDraftTask, buildCanvasSeedanceFinalSource } from './composables/utils/seedanceDraftCanvas'
import { createCanvasSeedanceDraftFinalHandler, createCanvasSeedanceFinalRetryHandler } from './composables/useCanvasSeedanceDraftFinal'
import { normalizeSeedanceReferenceAudioMetas, validateSeedanceReferenceAudios, type SeedanceReferenceAudioMeta } from './composables/utils/seedanceReferenceAudio'
import { mediaUploadPatch, restoreSeedanceMedia, uploadMediaReferences } from './composables/utils/canvasMediaReferences'
import { resolveConnectedAudioMetas } from './composables/utils/canvasAudioReferences'
import CommentsPanel from './components/panels/CommentsPanel.vue'
import { useCanvasCommentsStoreWithOut } from '@/stores/canvasComments'
import CanvasMultiSelectToolbar from './components/overlays/CanvasMultiSelectToolbar.vue'
import CanvasCollabOverlays from './components/overlays/CanvasCollabOverlays.vue'
import CanvasTopBar from './components/toolbar/CanvasTopBar.vue'
import CanvasSideToolbar from './components/toolbar/CanvasSideToolbar.vue'
import CanvasZoomToolbar from './components/toolbar/CanvasZoomToolbar.vue'
import CanvasShareErrorOverlay from './components/overlays/CanvasShareErrorOverlay.vue'
import CanvasImagePreview from './components/overlays/CanvasImagePreview.vue'
import CanvasVideoPreview from './components/overlays/CanvasVideoPreview.vue'
import CanvasEmptyGuide from './components/overlays/CanvasEmptyGuide.vue'
import CanvasContextMenus from './components/overlays/CanvasContextMenus.vue'
import CanvasNoteColorMenu from './components/overlays/CanvasNoteColorMenu.vue'
import CanvasEdgeDeletePopover from './components/overlays/CanvasEdgeDeletePopover.vue'
import CanvasEmptyViewportTip from './components/overlays/CanvasEmptyViewportTip.vue'
import CanvasShortcutToast from './components/overlays/CanvasShortcutToast.vue'
import CanvasTemplateGalleryModal from './components/modals/CanvasTemplateGalleryModal.vue'
import PublishToTemplateModal from './components/modals/PublishToTemplateModal.vue'
import CanvasWalletModal from './components/modals/CanvasWalletModal.vue'
import CanvasFlow from './CanvasFlow.vue'
import LayerPanel from './components/panels/LayerPanel.vue'
import { downloadCanvasImage, type CanvasImageDownloadMeta } from './utils/downloadMedia'
import { filterProjectCanvasOptions, getCanvasReturnProjectId, type CanvasSwitcherItem } from './utils/projectNavigation'
import { useFocusEdit, type FocusChip } from './composables/useFocusEdit'
import { useInpaintEdit } from './composables/useInpaintEdit'
import CanvasAgentPanel from './components/panels/CanvasAgentPanel.vue'
import { useCanvasAgent } from './agent/useCanvasAgent'
import { createCanvasAgentExecutor, type CanvasAgentCommandContext } from './agent/canvasAgentCommands'
import { createCanvasAgentNodeHandler } from './agent/canvasAgentNode'
import { mentionedMaterials, resolveMentionPrompt } from './agent/canvasAgentMentions'
import { buildCanvasAgentContext, canvasAgentNodeFingerprint } from './agent/canvasAgentContext'
import { buildCanvasAgentVideoRequest } from './agent/canvasAgentVideo'
import { fetchImagePlan } from '@/api/canvasAgent'
import { imageSeriesIntent, planImageSeries } from './agent/imageSeries'
import { plainMentionText } from './utils/mentionText'
import { buildCanvasAgentImageRequest } from './agent/canvasAgentImage'
import { fetchModelDisplayConfig, type ModelDisplayConfig, type ModelDisplayScene } from '@/api/modelDisplayConfig'
// FocusResultMenu 已迁移至 ImageNode 内部，不再作为全局覆层使用，移除死代码 import 以避免 HMR 白屏

const focusEdit = useFocusEdit()
const inpaintEdit = useInpaintEdit()
const imagePanelRef = ref<InstanceType<typeof ImagePanel> | null>(null)
const videoPanelRef = ref<InstanceType<typeof VideoPanel> | null>(null)

// 记录焦点拾取模式是从哪种面板发起的（'image'|'video'），用于回调动态分发
let _focusPickSourceType: 'image' | 'video' = 'image'

/** ImagePanel / VideoPanel 点击焦点按钮 → 进入坐标拾取模式 */
function onEnterFocusPick(sourceType?: 'image' | 'video') {
  const type = sourceType || (videoActiveNodeId.value ? 'video' : 'image')
  const activeId = type === 'video' ? videoActiveNodeId.value : imgActiveNodeId.value
  if (!activeId) return
  _focusPickSourceType = type
  const srcId = String(activeId)
  focusEdit.enterPickingMode(srcId)
  // 🔧 回灌持久层已有的 focusRefs 到 selectedChips，防止 onChipAdded 全量覆盖时丢失旧标签
  const node = findNode(srcId)
  const existingRefs = (node?.data as any)?.focusRefs || []
  if (existingRefs.length > 0) {
    focusEdit.selectedChips.value = [...existingRefs]
  }
  // 禁止 VueFlow 在拾取模式下改变非源节点的选中态，从源头消除竞态
  nodes.value.forEach((n: any) => {
    if (String(n.id) !== srcId) {
      n.selectable = false
    }
  })
  // ESC 键退出拾取模式
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      focusEdit.exitPickingMode()
      window.removeEventListener('keydown', onEsc)
    }
  }
  window.addEventListener('keydown', onEsc)
}

/** ImagePanel 点击「局部重绘」按钮 → 进入框选拾取模式 */
function onEnterInpaintPick() {
  const activeId = imgActiveNodeId.value
  if (!activeId) return
  const targetId = String(activeId)
  // 与焦点编辑互斥
  if (focusEdit.isPickingMode.value) {
    try { focusEdit.exitPickingMode() } catch { }
  }
  // 注意:不在这里清空旧选区。target 切换由 watch imgActiveNodeId 的 hydrate 处理 —— 它会自动从
  // active 节点的 data.inpaintState 读出之前保存的选区配置(若有)。
  inpaintEdit.enterPickingMode(targetId)
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      inpaintEdit.exitPickingMode()
      window.removeEventListener('keydown', onEsc)
    }
  }
  window.addEventListener('keydown', onEsc)
}



const historyVisible = ref(false)
const layerPanelVisible = ref(false)
const elk = new ELK()

const nodes: Ref<Node[]> = ref([])
const edges: Ref<Edge[]> = ref([])
const canvasWrapRef = ref<HTMLElement | null>(null)

const snapshotUrl = ref('')
const coverSetAttempted = ref(false)

const edgeIndex = useCanvasEdgeIndex(edges)
const { edgesByTarget, addEdgeIndex, removeEdgeIndex, rebuildEdgeIndex } = edgeIndex
const loadingState = useCanvasLoadingState({ nodes, edges, edgeIndex })
const { setEdgesRunningFor, updateNodeLoadingState, removeNodeLoadingState, refreshNodeLoadingMap, isNodeLoading } = loadingState

let graph: ReturnType<typeof useCanvasGraph>
let collab: ReturnType<typeof useYjsCollab> | null = null
const recentCanvasPersistEvents: Array<Record<string, any>> = []
function recordCanvasPersistEvent(event: Record<string, any>) {
  try {
    recentCanvasPersistEvents.push({
      ...event,
      canvasId: String(currentCanvasId.value || ''),
      at: new Date().toISOString(),
    })
    if (recentCanvasPersistEvents.length > 100) recentCanvasPersistEvents.splice(0, recentCanvasPersistEvents.length - 100)
  } catch {}
}
const safeSendCanvasCollabEvent = (type: string, payload: any) => {
  try {
    const nextPayload = payload && typeof payload === 'object' ? { ...payload } : payload
    if (String(type || '') === 'node_add' && nextPayload && typeof nextPayload === 'object' && !nextPayload.opId) {
      nextPayload.opId = createCanvasOpId('node_add')
    }
    const sent = !!collab?.safeSend(type as any, nextPayload)
    if (sent && String(type || '') === 'node_add') {
      const id = String(nextPayload?.id || nextPayload?.node?.id || '').trim()
      if (id) pendingPersistNodeIds.value = new Set([...Array.from(pendingPersistNodeIds.value), id])
    }
    return sent
  } catch {
  }
  return false
}

function warnCanvasSyncing(_action = '操作') {
  try { ms.warning('画布还在同步中，请稍后再操作') } catch {}
}

function warnPendingPersist() {
  try { ms.warning('新增内容还未完成服务端确认，请稍后再清空画布') } catch {}
}

function createCanvasOpId(type: string) {
  const prefix = String(type || 'op').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'op'
  return `${prefix}:${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}`
}

function cloneCanvasValue<T>(value: T): T {
  try { return JSON.parse(JSON.stringify(value)) } catch { return value }
}

function clearPendingDestructiveOp(opId: string) {
  const id = String(opId || '').trim()
  if (!id) return
  const entry = pendingDestructiveOps.get(id)
  if (!entry) return
  try { clearTimeout(entry.timer) } catch {}
  pendingDestructiveOps.delete(id)
}

function rollbackPendingDestructiveOp(opId: string, reason = 'timeout') {
  const id = String(opId || '').trim()
  const entry = pendingDestructiveOps.get(id)
  if (!entry) return
  clearPendingDestructiveOp(id)
  try {
    const existingNodeIds = new Set((nodes.value as any[]).map((node: any) => String(node?.id || '')).filter(Boolean))
    const existingEdgeIds = new Set((edges.value as any[]).map((edge: any) => String(edge?.id || '')).filter(Boolean))
    const nextNodes = [
      ...(nodes.value as any[]),
      ...entry.nodes.filter((node: any) => {
        const nodeId = String(node?.id || '')
        return nodeId && !existingNodeIds.has(nodeId)
      }),
    ]
    const withNodeIds = new Set(nextNodes.map((node: any) => String(node?.id || '')).filter(Boolean))
    const nextEdges = [
      ...(edges.value as any[]),
      ...entry.edges.filter((edge: any) => {
        const edgeId = String(edge?.id || '')
        return edgeId
          && !existingEdgeIds.has(edgeId)
          && withNodeIds.has(String(edge?.source || ''))
          && withNodeIds.has(String(edge?.target || ''))
      }),
    ]
    applyNodesAndEdges(nextNodes, nextEdges, true)
    try { updateNodeInternals(entry.nodes.map((node: any) => String(node?.id || '')).filter(Boolean)) } catch {}
    try { graph.rebuildGraphState() } catch {}
    try { ms.warning('删除未完成服务端确认，已恢复本地节点') } catch {}
    recordCanvasPersistEvent({
      eventType: 'op-rollback',
      opId: id,
      type: entry.type,
      reason,
      nodeIds: entry.nodes.map((node: any) => String(node?.id || '')).filter(Boolean),
    })
  } catch {}
}

function trackPendingDestructiveOp(input: { opId: string; type: string; nodes: any[]; edges: any[]; timeoutMs?: number }) {
  const opId = String(input?.opId || '').trim()
  if (!opId) return
  clearPendingDestructiveOp(opId)
  const timer = setTimeout(() => rollbackPendingDestructiveOp(opId, 'op-ack-timeout'), Math.max(3000, Number(input?.timeoutMs || 10000)))
  pendingDestructiveOps.set(opId, {
    opId,
    type: String(input?.type || ''),
    nodes: cloneCanvasValue(Array.isArray(input?.nodes) ? input.nodes : []),
    edges: cloneCanvasValue(Array.isArray(input?.edges) ? input.edges : []),
    timer,
  })
}

function hasPendingPersistNodes() {
  return pendingPersistNodeIds.value.size > 0
}

function hasPendingPersistNodesFor(ids: string[]) {
  const list = (ids || []).map((id) => String(id || '').trim()).filter(Boolean)
  if (!list.length) return false
  const pending = pendingPersistNodeIds.value
  return list.some((id) => pending.has(id))
}

function canPersistNodeRemoves(ids: string[]) {
  const list = (ids || []).map((id) => String(id || '').trim()).filter(Boolean)
  if (hasPendingPersistNodesFor(list)) return false
  if (!list.length || !collab?.connected?.value || !collab?.synced?.value) return false
  const doc = collab?.getDoc?.()
  if (!doc) return false
  try {
    const yNodes = doc.getMap<any>('nodes')
    return list.every((id) => yNodes.has(id))
  } catch {
    return false
  }
}

function canPersistEdgeRemove(id: string) {
  const target = String(id || '').trim()
  if (!target || !collab?.connected?.value) return false
  const doc = collab?.getDoc?.()
  if (!doc) return false
  try {
    return doc.getMap<any>('edges').has(target)
  } catch {
    return false
  }
}

function ensureGenerationNodeObserved(idInput: string, kind: 'image' | 'video' | 'music') {
  const id = String(idInput || '').trim()
  if (!id) return false
  const observed = serverObservedNodeIds.value.has(id) || !pendingPersistNodeIds.value.has(id)
  if (!observed) {
    try {
      updateNodeData(id, {
        _persistStatus: 'pending',
        _generationWaitingForNodeAck: true,
      } as any)
    } catch {}
    try { ms.warning('节点正在保存中，生成会继续执行，请勿刷新页面') } catch {}
    recordCanvasPersistEvent({
      eventType: 'generation-soft-gate',
      nodeId: id,
      kind,
      observed: false,
      pendingPersistNodeIds: Array.from(pendingPersistNodeIds.value),
    })
    return false
  }
  return true
}

function sanitizeAllNodesEdges() {
  if (visibilitySyncing.value) return
  graph.sanitizeAllNodesEdges(false)
}

function applyNodesAndEdges(nextNodes: any[], nextEdges: any[], sanitize = true) {
  graph.applyNodesAndEdges(nextNodes, nextEdges, sanitize)
}

function normalizeCanvasNodeForRender(n: any) {
  const t = String(n?.type || '')
  if (t !== 'group') return n
  const style = { ...(n?.style || {}), zIndex: -5 }
  return { ...(n || {}), zIndex: -5, style }
}
function normalizeCanvasNodesForRender(list: any[]) {
  return (Array.isArray(list) ? list : []).map((n: any) => normalizeCanvasNodeForRender(n))
}
function forceRefreshVueFlowNodes(reason: string, ids?: string[]) {
  try {
    const nextNodes = normalizeCanvasNodesForRender(nodes.value as any[])
    graph.setNodes(nextNodes as any)
    const refreshIds = Array.isArray(ids) && ids.length
      ? ids.map((id) => String(id || '')).filter(Boolean)
      : nextNodes.map((n: any) => String(n?.id || '')).filter(Boolean)
    if (refreshIds.length) {
      try { updateNodeInternals(refreshIds) } catch {}
    }
    requestAnimationFrame(() => {
      try { scheduleStuckHiddenNodeRecovery(`force-refresh:${reason}`, refreshIds) } catch {}
      try { runCanvasDomProbe(true) } catch {}
    })
    try {
      console.warn('[canvas-recover] refreshed VueFlow nodes', {
        reason,
        ids: refreshIds,
        at: new Date().toISOString(),
        nodeCount: nextNodes.length,
      })
    } catch {}
  } catch (err) {
    try { console.warn('[canvas-recover] refresh failed', { reason, err }) } catch {}
  }
}

function refreshRecoveredVueFlowNodes(ids: string[]) {
  try {
    const refreshIds = (Array.isArray(ids) ? ids : []).map((id) => String(id || '')).filter(Boolean)
    if (!refreshIds.length) return
    try { updateNodeInternals(refreshIds) } catch {}
  } catch {}
}

const router = useRouter()
const route = useRoute()
const ms = useMessage()
const currentCanvasId = ref<string | null>(null)
const persistQuarantine = ref<{
  canvasId: string
  quarantineId: string
  reason: string
  details: any
} | null>(null)
const persistConfirming = ref(false)
const pendingEmptyDeletePersistCheck = ref<{
  canvasId: string
  reason: string
  startedAt: number
} | null>(null)
const pendingPersistNodeIds = ref<Set<string>>(new Set())
const serverObservedNodeIds = ref<Set<string>>(new Set())
const lastServerObservedAt = ref<number | null>(null)
const lastServerObservedCounts = ref<{ nodes: number; edges: number } | null>(null)
const lastSnapshotSavedAt = ref<number | null>(null)
const lastSnapshotCounts = ref<{ nodes: number; edges: number } | null>(null)
const lastSnapshotSaveStages = ref<Record<string, any> | null>(null)
let postDeleteQuarantineTimers: Array<ReturnType<typeof setTimeout>> = []
const pendingEmptyDeletePersistTimeoutMs = 15 * 1000
const handledQuarantineKeys = new Map<string, number>()
const handledQuarantineTtlMs = 15 * 60 * 1000
const pendingDestructiveOps = new Map<string, {
  opId: string
  type: string
  nodes: any[]
  edges: any[]
  timer: ReturnType<typeof setTimeout>
}>()
let canvasEventsSource: AbortController | null = null
const currentTeamId = ref<number | null>(null)
const currentTeamOwnerId = ref<number | null>(null)
const currentProjectId = ref<number | null>(null)
const currentProjectName = ref<string>('')
const projectCanvasOptions = ref<CanvasSwitcherItem[]>([])
const projectCanvasLoading = ref(false)
let projectCanvasLoadSeq = 0

const { subjectLibrary, loadSubjectLibrary, extractSubjectsFromPrompt, buildViduSubjectsList, mergeViduSubjectsWithRefs, applySubjectRefToBody } = useSubjectLibrary(currentTeamId)


const { project, screenToFlowCoordinate, viewport, updateNodeData: _updateNodeData, findNode, updateNodeInternals, onPaneClick, onPaneContextMenu, onNodeContextMenu, onNodesChange, onEdgesChange, onNodeDragStart, onNodeDrag, onNodeDragStop, onNodeClick, zoomIn, zoomOut, fitView, setCenter, setViewport, zoomTo, getSelectedNodes, addSelectedNodes, removeSelectedNodes, applyNodeChanges, applyEdgeChanges } = useVueFlow()
const selectionApi = useCanvasSelection({ nodes, getSelectedNodes })
const { selectedNodes, selectedIsGroup, canGroupSelected, canUngroupSelected, showMultiSelectToolbar } = selectionApi
const multiSelectToolbarPos = ref<{ x: number; y: number } | null>(null)
const multiSelectToolbarVisible = ref(false)

let stuckHiddenRecoverRaf: number | null = null
let stuckHiddenRecoverIds: Set<string> | null = null
let stuckHiddenRecoverAll = false
let stuckHiddenRecoverReason = ''
let canvasComponentUnmounted = false
let stuckHiddenMutationObserver: MutationObserver | null = null
let stuckHiddenRecoveryPausedUntil = 0
const stuckHiddenRecoverLastWarn: Record<string, number> = {}

function pauseStuckHiddenRecovery(ms = 1200) {
  stuckHiddenRecoveryPausedUntil = Math.max(stuckHiddenRecoveryPausedUntil, Date.now() + ms)
}

function isLoadPhaseHiddenRecoveryReason(reason: string) {
  const r = String(reason || '')
  return r === 'dom-mutation'
    || r === 'nodes-change'
    || r === 'edges-change'
    || r.startsWith('force-refresh:')
}

function getCanvasNodeDom(id: string) {
  const target = String(id || '')
  if (!target) return null
  return document.querySelector(`.vue-flow__node[data-id="${cssEscapeId(target)}"]`) as HTMLElement | null
}

function recoverStuckHiddenNodes(reason: string, ids?: string[]) {
  try {
    const explicitIds = Array.isArray(ids) ? ids.map((id) => String(id || '')).filter(Boolean) : []
    const candidates = explicitIds.length
      ? explicitIds.map((id) => getCanvasNodeDom(id)).filter(Boolean) as HTMLElement[]
      : Array.from(document.querySelectorAll('.vue-flow__node')) as HTMLElement[]
    const recoveredIds: string[] = []
    for (const nodeEl of candidates) {
      const id = String(nodeEl.getAttribute('data-id') || '')
      if (!id) continue
      const externalNode = (nodes.value as any[]).find((n: any) => String(n?.id || '') === id)
      const flowNode = findNode(id) as any
      if (!recoverCanvasNodeVisibility({ nodeEl, externalNode, flowNode })) continue
      requestAnimationFrame(() => {
        try {
          if (nodeEl.style.visibility === 'visible') nodeEl.style.visibility = ''
        } catch {}
      })
      recoveredIds.push(id)
    }
    if (!recoveredIds.length) return []
    refreshRecoveredVueFlowNodes(recoveredIds)
    const key = recoveredIds.slice().sort().join('|')
    const now = Date.now()
    if (!stuckHiddenRecoverLastWarn[key] || now - stuckHiddenRecoverLastWarn[key] > 30000) {
      stuckHiddenRecoverLastWarn[key] = now
      try {
        console.warn('[canvas-recover] restored stuck hidden nodes', {
          reason,
          ids: recoveredIds,
          at: new Date().toISOString(),
        })
      } catch {}
    }
    return recoveredIds
  } catch (err) {
    try { console.warn('[canvas-recover] stuck hidden recovery failed', { reason, err }) } catch {}
    return []
  }
}

function scheduleStuckHiddenNodeRecovery(reason: string, ids?: string[]) {
  if (Date.now() < stuckHiddenRecoveryPausedUntil && isLoadPhaseHiddenRecoveryReason(reason)) return
  const nextIds = Array.isArray(ids) ? ids.map((id) => String(id || '')).filter(Boolean) : []
  if (!nextIds.length) {
    stuckHiddenRecoverAll = true
    stuckHiddenRecoverIds = null
  } else if (!stuckHiddenRecoverAll) {
    if (!stuckHiddenRecoverIds) stuckHiddenRecoverIds = new Set<string>()
    for (const id of nextIds) stuckHiddenRecoverIds.add(id)
  }
  stuckHiddenRecoverReason = reason
  if (stuckHiddenRecoverRaf !== null) return
  stuckHiddenRecoverRaf = -1
  try {
    nextTick(() => {
      if (canvasComponentUnmounted) {
        stuckHiddenRecoverRaf = null
        stuckHiddenRecoverIds = null
        stuckHiddenRecoverAll = false
        return
      }
      stuckHiddenRecoverRaf = requestAnimationFrame(() => {
        stuckHiddenRecoverRaf = null
        if (canvasComponentUnmounted) return
        const pendingIds = stuckHiddenRecoverAll ? undefined : (stuckHiddenRecoverIds ? Array.from(stuckHiddenRecoverIds) : undefined)
        stuckHiddenRecoverAll = false
        stuckHiddenRecoverIds = null
        recoverStuckHiddenNodes(stuckHiddenRecoverReason || reason, pendingIds)
      })
    })
  } catch {
    stuckHiddenRecoverRaf = null
    stuckHiddenRecoverAll = false
    recoverStuckHiddenNodes(reason, nextIds.length ? nextIds : undefined)
  }
}

function collectVueFlowNodeId(el: Element | null, ids: Set<string>) {
  if (!el) return
  try {
    const nodeEl = el.matches?.('.vue-flow__node') ? el : el.closest?.('.vue-flow__node')
    const id = String(nodeEl?.getAttribute?.('data-id') || '')
    if (id) ids.add(id)
  } catch {}
}

function collectVueFlowNodeIdsFromSubtree(el: Element, ids: Set<string>) {
  collectVueFlowNodeId(el, ids)
  try {
    el.querySelectorAll?.('.vue-flow__node').forEach((node) => collectVueFlowNodeId(node, ids))
  } catch {}
}

function startStuckHiddenNodeObserver() {
  try { stopStuckHiddenNodeObserver() } catch {}
  nextTick(() => {
    try {
      if (canvasComponentUnmounted) return
      const root = canvasWrapRef.value || document.querySelector('.vue-flow')
      if (!root) return
      stuckHiddenMutationObserver = new MutationObserver((mutations) => {
        if (canvasComponentUnmounted) return
        const ids = new Set<string>()
        let shouldScanAll = false
        for (const mutation of mutations) {
          if (mutation.type === 'attributes') {
            collectVueFlowNodeId(mutation.target as Element, ids)
          } else if (mutation.type === 'childList') {
            mutation.addedNodes.forEach((node) => {
              if (node.nodeType !== Node.ELEMENT_NODE) return
              collectVueFlowNodeIdsFromSubtree(node as Element, ids)
            })
          }
          if (ids.size > 24) {
            shouldScanAll = true
            break
          }
        }
        if (shouldScanAll) scheduleStuckHiddenNodeRecovery('dom-mutation')
        else if (ids.size) scheduleStuckHiddenNodeRecovery('dom-mutation', Array.from(ids))
      })
      stuckHiddenMutationObserver.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['style', 'class'],
      })
    } catch (err) {
      try { console.warn('[canvas-recover] hidden node observer failed', err) } catch {}
    }
  })
}

function stopStuckHiddenNodeObserver() {
  try { stuckHiddenMutationObserver?.disconnect() } catch {}
  stuckHiddenMutationObserver = null
}
let multiSelectToolbarRaf: number | null = null
const selectedGroupNode = computed(() => {
  if (!selectedIsGroup.value) return null
  return ((selectedNodes.value || [])[0] as any) || null
})
const selectedGroupBackground = computed(() => {
  const style = ((selectedGroupNode.value as any)?.style || {}) as Record<string, any>
  return String(style.background || style.backgroundColor || 'rgba(59, 130, 246, 0.08)')
})

function updateNodeData(id: string, data: any, options?: any) {
  _updateNodeData(id, data, options)
  if (data && Object.prototype.hasOwnProperty.call(data, 'isLoading')) {
    updateNodeLoadingState(String(id || ''), !!(data as any).isLoading)
  }
}
const canvasPersistence = createCanvasPersistenceGuard({
  currentCanvasId,
  nodes,
  updateNodeData,
  safeSendCanvasCollabEvent,
  getCollabState: () => ({
    connected: !!collab?.connected?.value,
    synced: !!collab?.synced?.value,
    queuedCount: 0,
  }),
  warn: (message: string) => { try { ms.warning(message) } catch {} },
})
function getCanvasPersistenceDiagnostics(nodeIdInput?: string) {
  const nodeId = String(nodeIdInput || '').trim()
  const doc = collab?.getDoc?.()
  let localDocNodeCount = 0
  let localDocEdgeCount = 0
  let localDocHasNode: boolean | null = null
  try {
    const yNodes = doc?.getMap?.('nodes')
    const yEdges = doc?.getMap?.('edges')
    localDocNodeCount = Number(yNodes?.size || 0)
    localDocEdgeCount = Number(yEdges?.size || 0)
    localDocHasNode = nodeId ? !!yNodes?.has?.(nodeId) : null
  } catch {}
  return {
    canvasId: String(currentCanvasId.value || ''),
    nodeId,
    connected: !!collab?.connected?.value,
    synced: !!collab?.synced?.value,
    vueNodeCount: (nodes.value as any[]).length,
    vueEdgeCount: (edges.value as any[]).length,
    localDocNodeCount,
    localDocEdgeCount,
    localDocHasNode,
    serverObservedNodeCount: serverObservedNodeIds.value.size,
    serverHasNode: nodeId ? serverObservedNodeIds.value.has(nodeId) : null,
    pendingPersistNodeIds: Array.from(pendingPersistNodeIds.value),
    lastServerObservedAt: lastServerObservedAt.value,
  }
}
function commitCanvasNodeUpdate(id: string, data: any, options?: { reason?: string; warnOnFailure?: boolean }) {
  const patch = { data }
  const accepted = canvasPersistence.commitNodeUpdate(id, patch, {
    reason: options?.reason,
    warnOnFailure: options?.warnOnFailure,
  })
  recordCanvasPersistEvent({
    eventType: 'node_update',
    nodeId: String(id || ''),
    reason: String(options?.reason || 'node_update'),
    accepted,
    dataKeys: data && typeof data === 'object' ? Object.keys(data) : [],
    connected: !!collab?.connected?.value,
    synced: !!collab?.synced?.value,
  })
  return accepted
}
function snapshotCanvasNodeForDebug(node: any) {
  if (!node) return null
  const data = node?.data || {}
  return {
    id: String(node?.id || ''),
    type: String(node?.type || ''),
    position: node?.position ? { x: Number(node.position.x || 0), y: Number(node.position.y || 0) } : null,
    content: data?.content || '',
    persistStatus: data?._persistStatus,
    persistError: data?._persistError,
    isLoading: data?.isLoading,
    progress: data?.progress,
    pendingResume: data?._pendingResume,
    imgTaskId: data?.imgTaskId,
    imgDbId: data?.imgDbId,
    videoGenRunId: data?.videoGenRunId,
    musicRunId: data?.musicGenInfo?.runId,
    members: Array.isArray(data?.members) ? data.members.map((id: any) => String(id || '')).filter(Boolean) : undefined,
  }
}
function getCanvasPersistDebugNode(id: string) {
  const target = String(id || '').trim()
  if (!target) return null
  return snapshotCanvasNodeForDebug(findNode(target) || (nodes.value as any[]).find((node: any) => String(node?.id || '') === target))
}
function assertNoBrokenEdgesForDebug() {
  const nodeIds = new Set((nodes.value as any[]).map((node: any) => String(node?.id || '')).filter(Boolean))
  const broken = (edges.value as any[])
    .filter((edge: any) => !nodeIds.has(String(edge?.source || '')) || !nodeIds.has(String(edge?.target || '')))
    .map((edge: any) => ({ id: String(edge?.id || ''), source: String(edge?.source || ''), target: String(edge?.target || '') }))
  return { ok: broken.length === 0, broken }
}
function dumpCanvasPersistDebug() {
  const failed = canvasPersistence.listFailed().map((node: any) => snapshotCanvasNodeForDebug(node)).filter(Boolean)
  return {
    canvasId: String(currentCanvasId.value || ''),
    connected: !!collab?.connected?.value,
    synced: !!collab?.synced?.value,
    nodeCount: (nodes.value as any[]).length,
    edgeCount: (edges.value as any[]).length,
    failedNodes: failed,
    pendingResultKeys: Array.from(processedPendingResultKeys),
    recentPersistEvents: recentCanvasPersistEvents.slice(),
    noBrokenEdges: assertNoBrokenEdgesForDebug(),
  }
}
function readCanvasSyncDebugEnabled() {
  try {
    const q = String(route.query?.debugSync || '').trim().toLowerCase()
    if (q === '1' || q === 'true' || q === 'yes') return true
    const stored = String(localStorage.getItem('canvas-sync-debug') || '').trim().toLowerCase()
    return stored === '1' || stored === 'true' || stored === 'yes'
  } catch {
    return false
  }
}
function getUiEdgeDiagnostics(list: any[]) {
  const edgesList = Array.isArray(list) ? list : []
  const idCounts = new Map<string, number>()
  const pairCounts = new Map<string, number>()
  for (let i = 0; i < edgesList.length; i++) {
    const e = edgesList[i] || {}
    const id = String(e?.id || '').trim() || `missing-id-${i}`
    const source = String(e?.source || '').trim()
    const target = String(e?.target || '').trim()
    const pair = `${source || '?'}->${target || '?'}`
    idCounts.set(id, (idCounts.get(id) || 0) + 1)
    pairCounts.set(pair, (pairCounts.get(pair) || 0) + 1)
  }
  const duplicateIds = Array.from(idCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([id, count]) => `${id} x${count}`)
  const duplicatePairs = Array.from(pairCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([pair, count]) => `${pair} x${count}`)
  return {
    total: edgesList.length,
    uniqueIds: idCounts.size,
    uniquePairs: pairCounts.size,
    duplicateIds,
    duplicatePairs,
  }
}
const syncDebugVisible = computed(() => readCanvasSyncDebugEnabled())
const syncDebugState = computed(() => {
  const doc = collab?.getDoc?.()
  let localDocNodeCount = 0
  let localDocEdgeCount = 0
  try {
    localDocNodeCount = Number(doc?.getMap?.('nodes')?.size || 0)
    localDocEdgeCount = Number(doc?.getMap?.('edges')?.size || 0)
  } catch {}
  const failedNodes = canvasPersistence.listFailed().map((node: any) => String(node?.id || '')).filter(Boolean)
  return {
    canvasId: String(currentCanvasId.value || ''),
    connected: !!collab?.connected?.value,
    synced: !!collab?.synced?.value,
    ui: {
      nodes: (nodes.value as any[]).length,
      edges: (edges.value as any[]).length,
    },
    uiEdgeDiagnostics: getUiEdgeDiagnostics(edges.value as any[]),
    localYjs: {
      nodes: localDocNodeCount,
      edges: localDocEdgeCount,
    },
    serverObserved: {
      nodes: lastServerObservedCounts.value?.nodes ?? serverObservedNodeIds.value.size,
      edges: lastServerObservedCounts.value?.edges ?? null,
      at: lastServerObservedAt.value,
    },
    snapshot: {
      nodes: lastSnapshotCounts.value?.nodes ?? null,
      edges: lastSnapshotCounts.value?.edges ?? null,
      at: lastSnapshotSavedAt.value,
      saveStages: lastSnapshotSaveStages.value,
    },
    pendingNodeIds: Array.from(pendingPersistNodeIds.value),
    failedNodeIds: failedNodes,
    quarantine: persistQuarantine.value,
    recentEvents: recentCanvasPersistEvents.slice(-20),
  }
})
function upsertAuditImageNode(input: { id?: string; url: string; position?: { x: number; y: number } }) {
  const url = String(input?.url || '').replace(/`/g, '').trim()
  if (!/^https?:\/\//i.test(url)) throw new Error('CANVAS_AUDIT_URL_MUST_BE_HTTP')
  const id = String(input?.id || `audit-image-${Date.now()}`).trim()
  const position = {
    x: Number(input?.position?.x ?? 120),
    y: Number(input?.position?.y ?? 120),
  }
  const existing = findNode(id) || (nodes.value as any[]).find((node: any) => String(node?.id || '') === id)
  if (existing) {
    const accepted = commitCanvasNodeUpdate(id, {
      title: 'P0 审计图片',
      content: url,
      contentImages: [url],
      primaryIndex: 0,
      isObjectUrl: false,
      isLoading: false,
      error: null,
      progress: 100,
    }, { reason: 'p0-audit-image-upsert' })
    moveAuditNode(id, position)
    return { id, accepted, node: getCanvasPersistDebugNode(id) }
  }
  const node = {
    id,
    type: 'image',
    position,
    style: { width: '240px' },
    data: {
      title: 'P0 审计图片',
      content: url,
      contentImages: [url],
      primaryIndex: 0,
      isObjectUrl: false,
      isLoading: false,
      error: null,
      progress: 100,
    },
  }
  graph.addNodes([node] as any[])
  const addedNode = (nodes.value as any[]).find((item: any) => String(item?.id || '') === id) || node
  const accepted = canvasPersistence.commitNodeAdd(addedNode)
  recordCanvasPersistEvent({
    eventType: 'node_add',
    nodeId: id,
    reason: 'p0-audit-image-upsert',
    accepted,
    connected: !!collab?.connected?.value,
    synced: !!collab?.synced?.value,
    diagnostics: getCanvasPersistenceDiagnostics(id),
  })
  try { console.warn('[canvas-persist] node_add diagnostics', getCanvasPersistenceDiagnostics(id)) } catch {}
  try { updateNodeInternals([id]) } catch {}
  return { id, accepted, node: getCanvasPersistDebugNode(id) }
}
function moveAuditNode(idInput: string, position: { x: number; y: number }) {
  const id = String(idInput || '').trim()
  if (!id) return { id, accepted: false, node: null }
  const x = Number(position?.x ?? 0)
  const y = Number(position?.y ?? 0)
  const nextNodes = (nodes.value as any[]).map((node: any) => String(node?.id || '') === id ? { ...node, position: { x, y } } : node)
  graph.setNodes(normalizeCanvasNodesForRender(nextNodes) as any)
  const accepted = safeSendCanvasCollabEvent('node_move', { id, x, y, immediate: true })
  recordCanvasPersistEvent({
    eventType: 'node_move',
    nodeId: id,
    reason: 'p0-audit-move',
    accepted,
    position: { x, y },
    connected: !!collab?.connected?.value,
    synced: !!collab?.synced?.value,
  })
  try { updateNodeInternals([id]) } catch {}
  return { id, accepted, node: getCanvasPersistDebugNode(id) }
}
(window as any).__canvasPersistDebug = {
  dump: dumpCanvasPersistDebug,
  getNode: getCanvasPersistDebugNode,
  upsertAuditImageNode,
  moveNode: moveAuditNode,
  assertNoBrokenEdges: assertNoBrokenEdgesForDebug,
  listFailed: () => canvasPersistence.listFailed(),
  retry: (id: string) => canvasPersistence.retryPersistNode(id),
  dumpLocalVsDoc: () => canvasPersistence.dumpLocalVsDoc(),
  diagnostics: getCanvasPersistenceDiagnostics,
}
const isPanMode = ref(false)
const nodeHeights = ref<Record<string, number>>({})
const nodeObservers: Record<string, ResizeObserver> = {}
type GroupDragMember = { id: string; x: number; y: number }
type GroupDragItem = { id: string; startX: number; startY: number; members: GroupDragMember[] }
type GroupDragState = { primaryGroupId: string; primaryStartX: number; primaryStartY: number; groups: GroupDragItem[] }
const groupDragState = ref<GroupDragState | null>(null)
const GROUP_BOUNDS_PADDING = 48
const isNodeDragging = ref(false)
const nodeDragStartPositions = new Map<string, { x: number; y: number }>()
let dragRaf: number | null = null
let pendingGroupMembers: Map<string, { x: number; y: number }> | null = null
let lastPlainNodeClickSelection: { id: string; at: number } | null = null
const plainNodeClickSelectionTtlMs = 1200
const cancelDragRaf = () => {
  if (dragRaf != null) { try { cancelAnimationFrame(dragRaf) } catch {} ; dragRaf = null }
  pendingGroupMembers = null
}
function rememberPlainNodeClickSelection(id: string, event?: MouseEvent) {
  const nodeId = String(id || '').trim()
  if (!nodeId) return
  const withMultiKey = !!event && (event.metaKey || event.ctrlKey || event.shiftKey)
  lastPlainNodeClickSelection = withMultiKey ? null : { id: nodeId, at: Date.now() }
}
function clearPlainNodeClickSelection() {
  lastPlainNodeClickSelection = null
}
function getRecentPlainNodeClickSelectionId() {
  const recent = lastPlainNodeClickSelection
  if (!recent) return null
  if (Date.now() - recent.at > plainNodeClickSelectionTtlMs) {
    lastPlainNodeClickSelection = null
    return null
  }
  return recent.id
}
function isGroupDragMemberChange(id: string, type?: string) {
  const gid = String(id || '')
  if (!gid) return false
  const g = groupDragState.value
  if (!g) return false
  const changeType = String(type || '')
  if (changeType !== 'position' && changeType !== 'dimensions') return false
  return g.groups.some((group) => group.members.some((m) => String(m.id || '') === gid))
}
let resizeInternalsRaf: number | null = null
const pendingResizeInternalIds = new Set<string>()
const resizeFramePersistTimers = new Map<string, ReturnType<typeof setTimeout>>()
function clearResizeFramePersist(id: string) {
  const target = String(id || '').trim()
  if (!target) return
  const timer = resizeFramePersistTimers.get(target)
  if (!timer) return
  clearTimeout(timer)
  resizeFramePersistTimers.delete(target)
}
function scheduleResizeFramePersist(id: string, stylePatch: Record<string, string> | null) {
  const target = String(id || '').trim()
  if (!target || !stylePatch) return
  clearResizeFramePersist(target)
  const timer = setTimeout(() => {
    resizeFramePersistTimers.delete(target)
    try { safeSendCanvasCollabEvent('node_update', { id: target, patch: { style: stylePatch } }) } catch {}
  }, 300)
  resizeFramePersistTimers.set(target, timer)
}
function commitResizeStyle(id: string, stylePatch: Record<string, string>) {
  clearResizeFramePersist(id)
  try { updateNodeInternals([id]) } catch {}
  try { safeSendCanvasCollabEvent('node_update', { id, patch: { style: stylePatch } }) } catch {}
}
function scheduleResizeNodeInternals(id: string, stylePatch: Record<string, string> | null = null) {
  const target = String(id || '').trim()
  if (!target) return
  scheduleResizeFramePersist(target, stylePatch)
  pendingResizeInternalIds.add(target)
  if (resizeInternalsRaf !== null) return
  resizeInternalsRaf = requestAnimationFrame(() => {
    resizeInternalsRaf = null
    const ids = Array.from(pendingResizeInternalIds)
    pendingResizeInternalIds.clear()
    if (ids.length) {
      try { updateNodeInternals(ids) } catch {}
    }
  })
}

function scheduleNodeChangeRecovery(changes: any[]) {
  const list = Array.isArray(changes) ? changes : []
  if (!list.length) return
  if (isOnlyActiveResizeChanges(list)) return
  const ids = new Set<string>()
  let shouldScanAll = false
  for (const change of list) {
    if (isResizeInProgress(change)) continue
    const resizeId = isResizeCommit(change) ? getResizeChangeId(change) : null
    const id = resizeId || String(change?.id || '').trim()
    if (id) ids.add(id)
    else shouldScanAll = true
  }
  if (shouldScanAll || !ids.size) scheduleStuckHiddenNodeRecovery('nodes-change')
  else scheduleStuckHiddenNodeRecovery('nodes-change', Array.from(ids))
}
const llmActiveNodeId = ref<string | null>(null)
const llmPanelPos = ref<{ x: number; y: number } | null>(null)
const llmPrompt = ref('')
const llmModel = ref(DEFAULT_TEXT_MODEL)
const isEditingText = ref(false)
const historyApi = useCanvasHistory({ nodes, edges, applyNodesAndEdges, cloneNodesForPersist })
const { pushHistory, resetHistory, pushInitialSnapshot } = historyApi
graph = useCanvasGraph({
  nodes,
  edges,
  sanitizeNodes,
  sanitizeEdges,
  idsEqual,
  edgeIndex,
  loadingState,
  changeHandlers: {
    applyNodeChanges,
    applyEdgeChanges,
    findNode,
    onNodeMove: (id, x, y) => safeSendCanvasCollabEvent('node_move', { id, x, y }),
    onEdgeRemove: (id) => safeSendCanvasCollabEvent('edge_remove', { id }),
    onEdgeAdd: (edge) => safeSendCanvasCollabEvent('edge_add', { edge }),
    updateNodeLoadingState,
    removeNodeLoadingState,
    refreshNodeLoadingMap,
    rebuildEdgeIndex,
    addEdgeIndex,
    removeEdgeIndex,
    sanitizeAllNodesEdges,
    pushHistory,
    recoverIgnoredNodeRemove: (ids: string[]) => forceRefreshVueFlowNodes('ignored-node-remove-change', ids),
    onNodeResizeFrame: (id, stylePatch) => scheduleResizeNodeInternals(id, stylePatch),
    onNodeResizeCommit: (id, stylePatch) => commitResizeStyle(id, stylePatch),
    afterEdgesChange: () => {
      nextTick(() => {
        try { refreshAllMergedPrompts() } catch {}
        // 1. Sync VideoNodes
        const vids = (nodes.value as any[]).filter((n: any) => (n as any)?.type === 'video')
        for (const v of vids) {
          const vid = v.id
          const connected = getConnectedImageRefs(vid)
          if (isSeedance25CanvasMode((findNode(vid)?.data as any)?.videoGenInfo?.mode)) syncSeedance25ConnectedMedia(vid)
          const info: any = (findNode(vid)?.data as any)?.videoGenInfo || {}

          const prevRefs = Array.isArray(info?.referenceImages) ? info.referenceImages : []
          const prevLinked = Array.isArray(info?.linkedImages) ? info.linkedImages : null
          const newLinked = connected

          const uploads = uploadedImages(vid)
          const available = [...connected, ...uploads]
          const newHead = available.includes(info.headImage) ? info.headImage : null
          const newTail = available.includes(info.tailImage) ? info.tailImage : null
          let newRefs = orderConnectedRefs(connected, prevRefs, uploads).filter(u => u !== newHead && u !== newTail)

          const mode = String(info?.mode || '')
          if (isSeedance25CanvasMode(mode) && info.videoInputType === 'head-tail') newRefs = []
          if (!uploads.length && (mode === 'viduq2-pro' || mode === 'viduq3-pro' || mode === 'wan2.5' || mode === 'wan2.6') && connected.length) {
            const h = newHead || connected[0] || null
            const t = newTail || connected[1] || null
            const newVideoGenInfo = { ...info, headImage: h, tailImage: t }
            updateNodeData(vid, { videoGenInfo: newVideoGenInfo } as any)
            try { safeSendCanvasCollabEvent('node_update', { id: vid, patch: { data: { videoGenInfo: newVideoGenInfo } } }) } catch {}
            newRefs = []
          }

          const linkedChanged = JSON.stringify(prevLinked) !== JSON.stringify(newLinked)
          if (linkedChanged) {
            const promptBefore = videoActiveNodeId.value === vid ? videoPrompt.value : String(info?.prompt || '')
            const promptAfter = rewriteReferenceTokensForQueueChange({
              prompt: promptBefore,
              kind: '图',
              beforeUrls: prevRefs,
              afterUrls: newRefs,
            })
            const newVideoGenInfo = { ...info, prompt: promptAfter, referenceImages: newRefs, linkedImages: newLinked, headImage: newHead, tailImage: newTail, time: Date.now() }
            updateNodeData(vid, { videoGenInfo: newVideoGenInfo } as any)
            try { safeSendCanvasCollabEvent('node_update', { id: vid, patch: { data: { videoGenInfo: newVideoGenInfo } } }) } catch {}
            if (videoActiveNodeId.value === vid) {
              videoPrompt.value = promptAfter
              videoRefImages.value = newRefs
              videoHeadImage.value = newHead
              videoTailImage.value = newTail
            }
          }
        }

        // 2. Sync ImageNodes
        const imgs = (nodes.value as any[]).filter((n: any) => (n as any)?.type === 'image')
        for (const img of imgs) {
          const imgId = img.id
          const connected = getConnectedImageRefs(imgId)
          const info: any = (findNode(imgId)?.data as any)?.imgGenInfo || {}

          const prevRefs = Array.isArray(info?.referenceImages) ? info.referenceImages : []
          const prevLinked = Array.isArray(info?.linkedImages) ? info.linkedImages : null
          const newLinked = connected
          const newRefs = mergeBaseImageRefs(orderConnectedRefs(connected, prevRefs, uploadedImages(imgId)), {
            styleRefs: info.styleReferenceImages, charRefs: info.characterReferenceImages, omniRefs: info.omniReferenceImages,
          })

          const linkedChanged = JSON.stringify(prevLinked) !== JSON.stringify(newLinked)
          if (linkedChanged) {
            const promptBefore = imgActiveNodeId.value === imgId ? imgPrompt.value : String(info?.prompt || '')
            const promptAfter = rewriteReferenceTokensForQueueChange({
              prompt: promptBefore,
              kind: '图',
              beforeUrls: prevRefs,
              afterUrls: newRefs,
            })
            const nextInfo = {
              ...info,
              prompt: promptAfter,
              referenceImages: newRefs,
              linkedImages: newLinked,
            }
            updateNodeData(imgId, { imgGenInfo: nextInfo } as any)
            try { safeSendCanvasCollabEvent('node_update', { id: imgId, patch: { data: { imgGenInfo: nextInfo } } }) } catch {}

            if (imgActiveNodeId.value === imgId) {
              imgPrompt.value = promptAfter
              imgRefImages.value = newRefs
            }
          }
        }
      })
    },
  },
  changePipeline: {
    filterNodesChanges: (changes: any[]) => {
      const arr = Array.isArray(changes) ? changes : []
      if (!arr.length || !groupDragState.value) return arr
      return arr.filter((c: any) => !isGroupDragMemberChange(String(c?.id || ''), String(c?.type || '')))
    },
  },
})

const undoCommands = useCanvasUndoCommands({
  nodes,
  edges,
  graph,
  safeSendCanvasCollabEvent,
  updateNodeInternals,
  afterApply: (reason: string, ids?: string[]) => {
    try { graph.rebuildGraphState() } catch {}
    try {
      for (const id of ids || []) syncConnectedDataToNode(String(id))
    } catch {}
    try { scheduleVisibilityUpdate() } catch {}
    try { scheduleStuckHiddenNodeRecovery(reason, ids) } catch {}
  },
  message: ms as any,
})
const canUndoCanvas = computed(() => undoCommands.undoPast.value.length > 0)
const canRedoCanvas = computed(() => undoCommands.undoFuture.value.length > 0)
const isMac = typeof navigator !== 'undefined' ? /Mac|iPod|iPhone|iPad/.test(navigator.platform) : false
const { spacePressed, onKeydownSpace, onKeyupSpace, onKeydownShortcuts } = useCanvasKeybindings({
  nodes,
  undoCanvas: undoCommands.undoCanvas,
  redoCanvas: undoCommands.redoCanvas,
  copySelection,
  copyNode,
  deleteSelection,
  deleteNode,
  zoomIn,
  zoomOut,
  zoomTo,
  message: ms as any,
})
const onKeydownSpaceListener = onKeydownSpace as EventListener
const onKeyupSpaceListener = onKeyupSpace as EventListener
const onKeydownShortcutsListener = onKeydownShortcuts as EventListener

const imgActiveNodeId = ref<string | null>(null)
const hideImagePanel = computed(() => {
  const id = imgActiveNodeId.value
  if (!id) return false
  const node = findNode(String(id)) as any
  const data: any = node?.data || {}
  return !!(data.cropInfo || data.expandInfo)
})
const imgKmOptions = ref<import('@/views/image/kmImageOptions').KmImageOptions>()
const imgPanelPos = ref<{ x: number; y: number } | null>(null)
const {
  imgPrompt,
  imgMode,
  imgScale,
  imgSize,
  imgBackground,
  imgQuantity,
  imgSeedreamOptions,
  imgGptImage26Options,
  lastImageDefaults,
  imgRefImages,
  imgStyleRefImages,
  imgCharRefImages,
  imgOmniRefImages,
  imgRefWeightIw,
  imgStyleWeightSw,
  imgCharWeightCw,
  imgOmniWeightOw,
  getImgListByGroup,
  setImgListByGroup,
  imgDragSource,
  onImgDragStart,
  onImgDrop,
  onImagePromptBlur,
} = useCanvasImageRefs({ imgActiveNodeId, findNode, updateNodeData, safeSendCanvasCollabEvent })

function onLLMPromptBlur() {
  const id = llmActiveNodeId.value
  if (!id) return
  flushNodeParams('text', id, true)
}

const authStore = useAuthStore()
const globalConfig = computed<Readonly<Record<string, unknown>>>(() => authStore.globalConfig || {})
function toAccel(url: string) {
  const accel = globalConfig.value.aliOssAcceleratedDomain
  if (!accel || typeof accel !== 'string') return url
  const host = /^http(s)?:\/\//.test(accel) ? accel : `https://${accel}`
  return url.replace(/(http[s]?:\/\/)[^\/\s]*/, host)
}
const videoActiveNodeId = ref<string | null>(null)
const videoPanelPos = ref<{ x: number; y: number } | null>(null)
const videoPrompt = ref('')
const videoMode = ref<string>('veo3.1')
const videoAspect = ref<string>('3:4')
const videoSeconds = ref<number>(10)
const videoSoraVersion = ref<'sora-2'|'sora-2-pro'>('sora-2')
const videoResolution = ref<'480p'|'720p'|'1080p'|'480P'|'720P'|'1080P'>('720p')
const videoWanShotType = ref<'single'|'multi'>('single')
const videoWanPromptExtend = ref<boolean>(false)
const videoWanAudioUrl = ref<string>('')
const videoRefVideos = ref<string[]>([])
const videoReferenceAudioUrls = ref<string[]>([])
const videoReferenceAudioMetas = ref<SeedanceReferenceAudioMeta[]>([])
const videoSoraHd = ref<boolean>(false)
const videoInputType = ref<'head-tail' | 'reference'>('reference')
const videoSeedanceGenerateAudio = ref<boolean>(true)
const videoSeedanceAdvancedEnabled = ref<boolean>(false)
const videoSeedanceOptions = ref<Seedance25CanvasOptions>(normalizeSeedance25Options())
function normalizeCanvasReferenceAudioMetas(input: SeedanceReferenceAudioMeta[] | undefined | null) {
  return normalizeSeedanceReferenceAudioMetas(input, isSeedance25CanvasMode(videoMode.value) ? 10 : 3)
}
function updateSeedanceOptions(value: Seedance25CanvasOptions) {
  videoSeedanceOptions.value = normalizeSeedance25Options(value)
  if (videoSeedanceOptions.value.draft && isSeedance25CanvasMode(videoMode.value)) videoResolution.value = '480p'
  updateVideoGenInfo()
}
const {
  videoRefImages,
  videoHeadImage,
  videoTailImage,
  videoDragSource,
  onVideoThumbDragStart,
  onVideoDropToHead,
  onVideoDropToTail,
  onVideoDropToRefs,
  updateVideoGenInfo,
  onVideoPromptBlur,
  isRestoring,
} = useCanvasVideoRefs({
  videoActiveNodeId,
  findNode,
  updateNodeData,
  safeSendCanvasCollabEvent,
  videoPrompt,
  videoMode,
  videoAspect,
  videoSeconds,
  videoSoraVersion,
  videoSoraHd,
  videoResolution,
  videoWanShotType,
  videoWanPromptExtend,
  videoWanAudioUrl,
  videoRefVideos,
  videoSeedanceAdvancedEnabled,
  videoReferenceAudioUrls,
  videoReferenceAudioMetas,
  videoSeedanceOptions,
  videoInputType,
  getConnectedAudioMetas: availableReferenceAudios,
  onReferenceAudiosChanged: () => { void backfillReferenceAudioDurations() },
})
const imgMediaMentionOptions = computed<MediaMentionOption[]>(() => buildImageMentionOptions(imgRefImages.value || []))
const videoMediaMentionOptions = computed<MediaMentionOption[]>(() => {
  const imageOptions = buildImageMentionOptions(videoRefImages.value || [])
  const videoOptions = buildVideoMentionOptions(videoRefVideos.value || [])
  // 全能模式下，已整理的参考音频也作为 @音频N 可提及项
  const audioOptions = (videoSeedanceAdvancedEnabled.value || isSeedance25CanvasMode(videoMode.value)) ? buildAudioMentionOptions(videoReferenceAudioUrls.value || []) : []
  return [...imageOptions, ...videoOptions, ...audioOptions]
})
const imgReferenceTokens = computed(() => parseReferenceTokens(imgPrompt.value || ''))
const videoReferenceTokens = computed(() => parseReferenceTokens(videoPrompt.value || ''))

function syncImagePromptForRefQueueChange(beforeUrls: string[], afterUrls: string[]) {
  const next = rewriteReferenceTokensForQueueChange({
    prompt: imgPrompt.value || '',
    kind: '图',
    beforeUrls,
    afterUrls,
  })
  if (next !== imgPrompt.value) imgPrompt.value = next
}

function syncVideoPromptForRefQueueChange(kind: 'image' | 'video' | 'audio', beforeUrls: string[], afterUrls: string[]) {
  const next = rewriteReferenceTokensForQueueChange({
    prompt: videoPrompt.value || '',
    kind: kind === 'video' ? '视频' : kind === 'audio' ? '音频' : '图',
    beforeUrls,
    afterUrls,
  })
  if (next !== videoPrompt.value) videoPrompt.value = next
}

function removeImageReference(group: 'ref' | 'style' | 'char' | 'omni', url: string) {
  const target = String(url || '').trim()
  const id = imgActiveNodeId.value
  if (!id || !target || editingDisabled.value || isShareView.value) return
  const beforeRefs = [...imgRefImages.value]
  if (group === 'ref' && getConnectedImageRefs(id).includes(target) && !removeIncomingReferenceEdge(id, target, 'image')) return
  const list = getImgListByGroup(group).filter((u: string) => String(u || '') !== target)
  setImgListByGroup(group, list)
  if (group === 'ref') syncImagePromptForRefQueueChange(beforeRefs, imgRefImages.value)
  if (uploadedImages(id).includes(target)) {
    commitReferenceRemoval('image', id, target)
    return
  }
  persistImageReferenceQueues()
}

function persistImageReferenceQueues() {
  const id = imgActiveNodeId.value
  if (!id) return
  const prev: any = (findNode(id as string)?.data as any)?.imgGenInfo || {}
  const nextInfo = {
    ...prev,
    prompt: imgPrompt.value,
    referenceImages: imgRefImages.value || [],
    styleReferenceImages: imgStyleRefImages.value || [],
    characterReferenceImages: imgCharRefImages.value || [],
    omniReferenceImages: imgOmniRefImages.value || [],
    time: Date.now(),
  }
  updateNodeData(id, { imgGenInfo: nextInfo } as any)
  try { safeSendCanvasCollabEvent('node_update', { id, patch: { data: { imgGenInfo: nextInfo } } }) } catch {}
}

function commitReferenceRemoval(kind: 'image' | 'video', id: string, url: string) {
  const patch = buildParamPatch(kind, id)
  const data = findNode(id)?.data
  if (!patch || !data) return
  commitCanvasNodeUpdate(id, { ...patch, uploadedReferenceImages: removeUploadedImage(data, url) }, { reason: 'reference-remove' })
}

function removeVideoReference(payload: { type: 'image' | 'video'; url: string; slot?: 'head' | 'tail' }) {
  const id = String(videoActiveNodeId.value || '')
  const target = String(payload?.url || '').trim()
  if (!id || !target || editingDisabled.value || isShareView.value) return
  const sourceType = payload.type === 'video' ? 'video' : 'image'
  const beforeRefs = payload.type === 'video' ? [...(videoRefVideos.value || [])] : [...(videoRefImages.value || [])]
  const removedIndex = beforeRefs.findIndex((u: string) => String(u || '') === target) + 1
  const connected = sourceType === 'image' ? getConnectedImageRefs(id) : getConnectedVideoRefs(id)
  if (connected.includes(target) && !removeIncomingReferenceEdge(id, target, sourceType)) return
  if (payload.slot === 'head') videoHeadImage.value = null
  if (payload.slot === 'tail') videoTailImage.value = null
  if (payload.type === 'video') {
    videoRefVideos.value = (videoRefVideos.value || []).filter((u: string) => String(u || '') !== target)
  } else {
    videoRefImages.value = (videoRefImages.value || []).filter((u: string) => String(u || '') !== target)
  }
  if (removedIndex > 0) {
    syncVideoPromptForRefQueueChange(payload.type, beforeRefs, payload.type === 'video' ? (videoRefVideos.value || []) : (videoRefImages.value || []))
  }
  if (payload.type === 'video') {
    persistUploadedMediaOrder(id, 'video')
    return
  }
  if (uploadedImages(id).includes(target) && videoHeadImage.value !== target && videoTailImage.value !== target) {
    commitReferenceRemoval('video', id, target)
    return
  }
  updateVideoGenInfo()
}

function removeIncomingReferenceEdge(targetId: string, url: string, sourceType: 'image' | 'video' | 'music') {
  if (!targetId || !url) return false
  const edge = (edges.value as any[]).find((e: any) => {
    if (String(e?.target || '') !== targetId) return false
    const src = findNode(String(e?.source || '')) as any
    if (String(src?.type || '') !== sourceType) return false
    const data: any = src?.data || {}
    if (sourceType === 'music') {
      const info = data.musicGenInfo || {}
      const urls = info.musicUrls?.length ? info.musicUrls : [info.musicUrl || data.content]
      return urls.some((value: string) => String(value || '').replace(/`/g, '').trim() === url)
    }
    const srcUrl = String(data.content || data.resultUrl || '').trim()
    return srcUrl === url
  })
  if (!edge?.id) return false
  const edgeId = String(edge.id)
  if (!canPersistEdgeRemove(edgeId)) {
    warnCanvasSyncing('edge-remove')
    return false
  }
  const sent = safeSendCanvasCollabEvent('edge_remove', { id: edgeId })
  if (!sent) {
    warnCanvasSyncing('edge-remove')
    return false
  }
  graph.removeEdgeById(edgeId)
  return true
}

function handleImageRefDrop(payload: { group: 'ref' | 'style' | 'char' | 'omni'; index?: number }) {
  const before = payload.group === 'ref' && imgDragSource.value === 'ref' ? JSON.stringify(imgRefImages.value || []) : ''
  const beforeRefs = payload.group === 'ref' ? [...(imgRefImages.value || [])] : []
  onImgDrop(payload.group, payload.index)
  if (payload.group === 'ref' && beforeRefs.length) {
    syncImagePromptForRefQueueChange(beforeRefs, imgRefImages.value || [])
  }
  persistImageReferenceQueues()
  if (payload.group === 'ref' && before && before !== JSON.stringify(imgRefImages.value || [])) {
    try { ms.success('参考图顺序已更新') } catch {}
  }
}

function handleImageRefReorder(payload: { group: 'ref'; urls: string[] }) {
  if (payload?.group !== 'ref' || !Array.isArray(payload.urls)) return
  const beforeUrls = [...(imgRefImages.value || [])]
  const before = JSON.stringify(beforeUrls)
  imgRefImages.value = payload.urls.filter(Boolean)
  syncImagePromptForRefQueueChange(beforeUrls, imgRefImages.value || [])
  persistImageReferenceQueues()
  if (before !== JSON.stringify(imgRefImages.value || [])) {
    try { ms.success('参考图顺序已更新') } catch {}
  }
}

function handleVideoRefDrop(index?: number) {
  const before = videoDragSource.value === 'refs' ? JSON.stringify(videoRefImages.value || []) : ''
  const beforeRefs = videoDragSource.value === 'refs' ? [...(videoRefImages.value || [])] : []
  onVideoDropToRefs(index)
  if (beforeRefs.length) {
    syncVideoPromptForRefQueueChange('image', beforeRefs, videoRefImages.value || [])
  }
  updateVideoGenInfo()
  if (before && before !== JSON.stringify(videoRefImages.value || [])) {
    try { ms.success('参考图顺序已更新') } catch {}
  }
}

function handleVideoRefsReorder(urls: string[]) {
  if (!Array.isArray(urls)) return
  const beforeUrls = [...(videoRefImages.value || [])]
  videoRefImages.value = urls.filter(Boolean)
  syncVideoPromptForRefQueueChange('image', beforeUrls, videoRefImages.value || [])
  updateVideoGenInfo()
}

function handleVideoRefVideosUpdate(list: string[]) {
  const beforeUrls = [...(videoRefVideos.value || [])]
  videoRefVideos.value = Array.isArray(list) ? list : []
  syncVideoPromptForRefQueueChange('video', beforeUrls, videoRefVideos.value || [])
  if (videoActiveNodeId.value) persistUploadedMediaOrder(videoActiveNodeId.value, 'video')
}

function persistUploadedMediaOrder(id: string, type: 'video' | 'audio') {
  const patch = buildVideoParamPatch(id)
  const data = findNode(id)?.data
  if (!patch || !data) return
  if (type === 'video') {
    const metas = new Map<string, SeedanceReferenceAudioMeta>((data.uploadedReferenceVideos || []).map((item: SeedanceReferenceAudioMeta) => [item.url, item]))
    const uploadedReferenceVideos = videoRefVideos.value.flatMap(url => metas.get(url) || [])
    patch.videoGenInfo.referenceVideoMetas = uploadedReferenceVideos
    commitCanvasNodeUpdate(id, { ...patch, uploadedReferenceVideos }, { reason: 'reference-update' })
  } else {
    const uploadedReferenceAudios = videoReferenceAudioMetas.value.filter(meta =>
      data.uploadedReferenceAudios?.some((item: SeedanceReferenceAudioMeta) => item.url === meta.url))
    commitCanvasNodeUpdate(id, { ...patch, uploadedReferenceAudios }, { reason: 'reference-update' })
  }
}

function syncSeedance25ConnectedMedia(id: string) {
  const data = findNode(id)?.data || {}
  const info = data.videoGenInfo || {}
  if (!isSeedance25CanvasMode(info.mode)) return
  const patch = restoreSeedanceMedia(data, getConnectedVideoRefs(id), getConnectedMusicRefMetas(id))
  const { referenceVideos: videos, referenceAudioUrls: audioUrls, referenceAudioMetas: metas } = patch
  if (JSON.stringify(info) !== JSON.stringify(patch)) {
    updateNodeData(id, { videoGenInfo: patch } as any)
    try { safeSendCanvasCollabEvent('node_update', { id, patch: { data: { videoGenInfo: patch } } }) } catch {}
  }
  if (videoActiveNodeId.value === id) {
    if (JSON.stringify(videoRefVideos.value) !== JSON.stringify(videos)) videoRefVideos.value = videos
    if (JSON.stringify(videoReferenceAudioUrls.value) !== JSON.stringify(audioUrls)) videoReferenceAudioUrls.value = audioUrls
    if (JSON.stringify(videoReferenceAudioMetas.value) !== JSON.stringify(metas)) videoReferenceAudioMetas.value = metas
    videoWanAudioUrl.value = audioUrls[0] || ''
  }
}

async function syncSeedanceAdvancedAudioFromConnections(id = videoActiveNodeId.value || '') {
  if (!id || (!videoSeedanceAdvancedEnabled.value && !isSeedance25CanvasMode(videoMode.value))) return
  const prev: any = (findNode(id)?.data as any)?.videoGenInfo || {}
  const savedUrls = Array.isArray(prev?.referenceAudioUrls) ? prev.referenceAudioUrls : videoReferenceAudioUrls.value
  const savedMetas = Array.isArray(prev?.referenceAudioMetas) ? prev.referenceAudioMetas : videoReferenceAudioMetas.value
  videoReferenceAudioMetas.value = orderConnectedAudioMetas(availableReferenceAudios(id), savedUrls, savedMetas)
  videoReferenceAudioUrls.value = videoReferenceAudioMetas.value.map((item) => item.url)
  videoWanAudioUrl.value = videoReferenceAudioUrls.value[0] || videoWanAudioUrl.value
  await backfillReferenceAudioDurations(id)
}

// 参考音频常来自音乐节点，musicGenInfo 多无 duration；用前端 Audio 元素按 URL 探测时长并回填，
// 使全能模式校验（时长未知会阻止生成）能通过。纯前端探测，不写库；回填随既有画布持久化保存。
const audioDurationProbing = new Map<string, Promise<number | undefined>>()
async function backfillReferenceAudioDurations(id = videoActiveNodeId.value || '') {
  const targets = videoReferenceAudioMetas.value.filter((m) => {
    const d = Number(m?.duration)
    return m?.url && (!Number.isFinite(d) || d <= 0)
  })
  if (!targets.length) return
  const probed = await Promise.all(targets.map(async (meta) => {
    let pending = audioDurationProbing.get(meta.url)
    if (!pending) {
      pending = readAudioDurationFromUrl(meta.url).finally(() => audioDurationProbing.delete(meta.url))
      audioDurationProbing.set(meta.url, pending)
    }
    return { url: meta.url, duration: await pending }
  }))
  const durationByUrl = new Map(probed.filter((p) => Number.isFinite(Number(p.duration)) && Number(p.duration) > 0).map((p) => [p.url, Number(p.duration)]))
  if (!durationByUrl.size) return
  // 仍是同一节点时才回填，避免切换节点后写错
  if ((videoActiveNodeId.value || '') !== id) return
  videoReferenceAudioMetas.value = videoReferenceAudioMetas.value.map((m) => {
    const d = durationByUrl.get(m.url)
    return d && (!Number.isFinite(Number(m.duration)) || Number(m.duration) <= 0) ? { ...m, duration: d } : m
  })
  updateVideoGenInfo()
}

function setSeedanceAdvancedEnabled(v: boolean) {
  videoSeedanceAdvancedEnabled.value = !!v
  if (videoSeedanceAdvancedEnabled.value) syncSeedanceAdvancedAudioFromConnections()
  updateVideoGenInfo()
}

function handleVideoReferenceAudiosUpdate(list: SeedanceReferenceAudioMeta[], uploaded = false) {
  const id = videoActiveNodeId.value
  if (!id || editingDisabled.value || isShareView.value) return
  const before = videoReferenceAudioUrls.value
  const urls = list.map(item => item.url)
  if (!uploaded) {
    const removed = before.find(url => !urls.includes(url))
    if (removed && getConnectedMusicRefs(id).includes(removed) && !removeIncomingReferenceEdge(id, removed, 'music')) return
    syncVideoPromptForRefQueueChange('audio', before, urls)
  }
  videoReferenceAudioMetas.value = list
  videoReferenceAudioUrls.value = urls
  videoWanAudioUrl.value = urls[0] || ''
  if (!uploaded) persistUploadedMediaOrder(id, 'audio')
  if (videoSeedanceAdvancedEnabled.value || isSeedance25CanvasMode(videoMode.value)) backfillReferenceAudioDurations()
}

function recordReferenceMention(kind: 'image' | 'video', option: MediaMentionOption) {
  const id = kind === 'image' ? imgActiveNodeId.value : videoActiveNodeId.value
  if (!id || !option) return
  const key = kind === 'image' ? 'imgGenInfo' : 'videoGenInfo'
  const prev: any = (findNode(id)?.data as any)?.[key] || {}
  const mention = {
    token: `@${option.token}`,
    mediaType: option.mediaType,
    sourceNodeId: option.sourceNodeId,
    url: option.url,
  }
  const prevMentions = Array.isArray(prev?.referenceMentions) ? prev.referenceMentions : []
  const nextMentions = [...prevMentions.filter((it: any) => String(it?.token || '') !== mention.token), mention]
  const nextInfo = { ...prev, referenceMentions: nextMentions, time: Date.now() }
  updateNodeData(id, { [key]: nextInfo } as any)
  try { safeSendCanvasCollabEvent('node_update', { id, patch: { data: { [key]: nextInfo } } }) } catch {}
}

function persistCompiledReferenceInfo(kind: 'image' | 'video', id: string, compiledPrompt: string, referenceMap: Record<string, string>) {
  if (!id) return
  const key = kind === 'image' ? 'imgGenInfo' : 'videoGenInfo'
  const prev: any = (findNode(id)?.data as any)?.[key] || {}
  const nextInfo = { ...prev, compiledPrompt, referenceMap, time: Date.now() }
  updateNodeData(id, { [key]: nextInfo } as any)
  try { safeSendCanvasCollabEvent('node_update', { id, patch: { data: { [key]: nextInfo } } }) } catch {}
}

type ParamFlushKind = 'text' | 'image' | 'video' | 'music'
const paramFlushTimers: Record<string, ReturnType<typeof setTimeout>> = {}
const paramFlushLastSent: Record<string, string> = {}

function paramFlushKey(kind: ParamFlushKind, id: string) {
  return `${kind}:${String(id || '')}`
}

function buildTextParamPatch(id: string) {
  if (llmActiveNodeId.value !== id) return null
  const prev: any = (findNode(id)?.data as any)?.llmInfo || {}
  return { llmInfo: { ...prev, prompt: llmPrompt.value, model: llmModel.value, time: Date.now() } }
}

function buildImageParamPatch(id: string) {
  if (imgActiveNodeId.value !== id || _imgSwitching) return null
  const prev: any = (findNode(id)?.data as any)?.imgGenInfo || {}
  return {
    imgGenInfo: {
      ...prev,
      prompt: imgPrompt.value,
      mode: imgMode.value,
      scale: imgScale.value,
      size: imgSize.value,
      ...(isSeedream55(imgMode.value) ? { background: imgBackground.value } : {}),
      quantity: imgQuantity.value,
      kmOptions: imgKmOptions.value,
      ...(isDolaSeedreamModel(imgMode.value) ? imgSeedreamOptions.value : {}),
      ...(isGptImage26Model(imgMode.value) ? { gptImage26Options: imgGptImage26Options.value } : {}),
      referenceImages: imgRefImages.value || [],
      styleReferenceImages: imgStyleRefImages.value || [],
      characterReferenceImages: imgCharRefImages.value || [],
      omniReferenceImages: imgOmniRefImages.value || [],
      refWeightIw: imgRefWeightIw.value,
      styleWeightSw: imgStyleWeightSw.value,
      characterWeightCw: imgCharWeightCw.value,
      omniWeightOw: imgOmniWeightOw.value,
      time: Date.now(),
    },
  }
}

function buildVideoParamPatch(id: string) {
  if (videoActiveNodeId.value !== id || isRestoring.value) return null
  const prev: any = (findNode(id)?.data as any)?.videoGenInfo || {}
  return {
    videoGenInfo: {
      ...prev,
      prompt: videoPrompt.value,
      headImage: videoHeadImage.value || null,
      tailImage: videoTailImage.value || null,
      referenceImages: videoRefImages.value || [],
      referenceVideos: videoRefVideos.value || [],
      shotType: videoWanShotType.value,
      promptExtend: videoWanPromptExtend.value,
      audioUrl: videoWanAudioUrl.value,
      referenceAudioUrls: videoReferenceAudioUrls.value || [],
      referenceAudioMetas: videoReferenceAudioMetas.value || [],
      seedanceAdvancedEnabled: !!videoSeedanceAdvancedEnabled.value, seedanceOptions: { ...videoSeedanceOptions.value },
      mode: videoMode.value,
      aspect: videoAspect.value,
      seconds: videoSeconds.value,
      soraVersion: videoSoraVersion.value,
      soraHd: videoSoraHd.value,
      resolution: videoResolution.value,
      videoInputType: videoInputType.value,
      time: Date.now(),
    },
  }
}

function buildMusicParamPatch(id: string) {
  const voiceInfo = findNode(id)?.data?.voiceInfo
  if (voiceInfo) return canEditAudio(id) ? { voiceInfo } : null
  if (musicActiveNodeId.value !== id) return null
  const prev: any = (findNode(id)?.data as any)?.musicGenInfo || {}
  return {
    musicGenInfo: {
      ...prev,
      title: musicTitle.value,
      prompt: musicPrompt.value,
      category: musicCategory.value,
      modelVersion: musicVersion.value === 6 ? 'v6' : musicVersion.value === 5 ? 'v5' : musicVersion.value === 4.5 ? 'v4.5' : 'v3',
      mv: musicMv.value,
      instrumental: musicInstrumental.value,
      songMood: musicSongMood.value,
      time: Date.now(),
    },
  }
}

function buildParamPatch(kind: ParamFlushKind, id: string) {
  if (kind === 'text') return buildTextParamPatch(id)
  if (kind === 'image') return buildImageParamPatch(id)
  if (kind === 'video') return buildVideoParamPatch(id)
  return buildMusicParamPatch(id)
}

function flushNodeParams(kind: ParamFlushKind, id?: string | null, force = false) {
  const targetId = String(id || '')
  if (!targetId) return
  const key = paramFlushKey(kind, targetId)
  if (paramFlushTimers[key]) {
    clearTimeout(paramFlushTimers[key])
    delete paramFlushTimers[key]
  }
  const patch = buildParamPatch(kind, targetId)
  if (!patch) return
  updateNodeData(targetId, patch as any)
  const stable = JSON.stringify(patch)
  if (!force && paramFlushLastSent[key] === stable) return
  paramFlushLastSent[key] = stable
  try { safeSendCanvasCollabEvent('node_update', { id: targetId, patch: { data: patch } }) } catch {}
}

function scheduleNodeParamFlush(kind: ParamFlushKind, id?: string | null) {
  const targetId = String(id || '')
  if (!targetId) return
  const key = paramFlushKey(kind, targetId)
  if (paramFlushTimers[key]) clearTimeout(paramFlushTimers[key])
  paramFlushTimers[key] = setTimeout(() => flushNodeParams(kind, targetId), 1000)
}

function flushActivePanelParams(force = true) {
  if (llmActiveNodeId.value) flushNodeParams('text', llmActiveNodeId.value, force)
  if (imgActiveNodeId.value) flushNodeParams('image', imgActiveNodeId.value, force)
  if (videoActiveNodeId.value) flushNodeParams('video', videoActiveNodeId.value, force)
  if (musicActiveNodeId.value) flushNodeParams('music', musicActiveNodeId.value, force)
}

promptRefsApi = useCanvasPromptRefs({
  edges,
  findNode,
  updateNodeData,
  safeSendCanvasCollabEvent,
  t,
  llmActiveNodeId,
  imgActiveNodeId,
  videoActiveNodeId,
  llmPrompt,
  imgPrompt,
  videoPrompt,
})

watch(() => videoActiveNodeId.value, (id) => { if (id) loadSubjectLibrary() })
const musicActiveNodeId = ref<string | null>(null)
const activeMusicData = computed(() => musicActiveNodeId.value ? findNode(musicActiveNodeId.value)?.data : undefined)
const voiceText = computed(() => {
  const id = musicActiveNodeId.value
  if (!id || !activeMusicData.value?.voiceInfo) return ''
  const ordered = getOrderedTextRefs(id)
  return (ordered.length ? ordered : getConnectedTextSources(id)).map(item => item.content.trim()).filter(Boolean).join('\n')
})
const musicPanelPos = ref<{ x: number; y: number } | null>(null)
const musicTitle = ref('')
const musicPrompt = ref('')
const musicCategory = ref<'现代流行'|'民谣'|'电子'|'古典'|'乡村'|'摇滚'|'爵士'|'说唱'|'Soul'|'DJ嗨曲'|'Hip-Hop'|'R&B'>('现代流行')
const musicVersion = ref<3|4.5|5|6>(6)
const musicMv = ref('chirp-hawk')
const musicInstrumental = ref(false)
const musicSongMood = ref('')
let lastVideoDefaultsInit: { mode: string; aspect: string; seconds: number; soraVersion: string; soraHd: boolean; resolution: string } = { mode: 'veo3.1', aspect: '16:9', seconds: 15, soraVersion: 'sora-2', soraHd: false, resolution: '720p' }
try { const raw = localStorage.getItem('canvas:lastVideoDefaults'); if (raw) lastVideoDefaultsInit = JSON.parse(raw) } catch {}
const lastVideoDefaults = ref(lastVideoDefaultsInit)


watch(() => videoActiveNodeId.value, (id) => {
  if (!id) return
  const info: any = (findNode(id as string)?.data as any)?.videoGenInfo || {}
  if (typeof info.prompt === 'string') videoPrompt.value = info.prompt
  if (typeof info.mode === 'string') videoMode.value = info.mode as any
  if (typeof info.aspect === 'string') videoAspect.value = info.aspect as any
  if (typeof info.seconds === 'number') videoSeconds.value = info.seconds
  if (typeof info.soraVersion === 'string') videoSoraVersion.value = info.soraVersion
  if (typeof info.soraHd === 'boolean') videoSoraHd.value = info.soraHd
  if (typeof info.resolution === 'string') videoResolution.value = info.resolution as any
  videoWanShotType.value = (typeof info.shotType === 'string' ? info.shotType : 'single') as any
  videoWanPromptExtend.value = typeof info.promptExtend === 'boolean' ? info.promptExtend : false
  if (typeof info.audioUrl === 'string') videoWanAudioUrl.value = info.audioUrl
  if (!info.audioUrl) videoWanAudioUrl.value = getConnectedMusicRefs(id)[0] || ''
  if (Array.isArray(info.referenceVideos)) videoRefVideos.value = info.referenceVideos
  videoSeedanceOptions.value = normalizeSeedance25Options(info.seedanceOptions)
  videoSeedanceAdvancedEnabled.value = typeof info.seedanceAdvancedEnabled === 'boolean' ? info.seedanceAdvancedEnabled : false
  const savedAudioUrls = Array.isArray(info.referenceAudioUrls) ? info.referenceAudioUrls : []
  const savedAudioMetas = Array.isArray(info.referenceAudioMetas) ? info.referenceAudioMetas : []
  const connectedAudioMetas = availableReferenceAudios(id)
  videoReferenceAudioMetas.value = (videoSeedanceAdvancedEnabled.value || isSeedance25CanvasMode(videoMode.value))
    ? orderConnectedAudioMetas(connectedAudioMetas, savedAudioUrls, savedAudioMetas)
    : normalizeCanvasReferenceAudioMetas(savedAudioMetas)
  videoReferenceAudioUrls.value = (videoSeedanceAdvancedEnabled.value || isSeedance25CanvasMode(videoMode.value))
    ? videoReferenceAudioMetas.value.map((item) => item.url)
    : normalizeCanvasReferenceAudioMetas(savedAudioMetas.length ? savedAudioMetas : savedAudioUrls.map((url: string) => ({ url }))).map((item) => item.url)
  if (!videoWanPromptExtend.value) videoWanShotType.value = 'single'
  videoInputType.value = (info?.videoInputType === 'head-tail' || info?.videoInputType === 'reference') ? info.videoInputType : 'reference'
})

watch(videoWanPromptExtend, (v) => {
  if (!v) videoWanShotType.value = 'single'
})
watch([videoMode, videoAspect, videoSeconds, videoSoraVersion, videoSoraHd, videoResolution], () => {
  if (isRestoring.value) {
    console.log('[DEBUG-WATCH] isRestoring is true, skipping lastVideoDefaults update')
    return
  }
  console.log('[DEBUG-WATCH] Updating lastVideoDefaults based on refs:', { mode: videoMode.value, seconds: videoSeconds.value, activeId: videoActiveNodeId.value })
  lastVideoDefaults.value = { mode: String(videoMode.value), aspect: String(videoAspect.value), seconds: Number(videoSeconds.value), soraVersion: String(videoSoraVersion.value), soraHd: !!videoSoraHd.value, resolution: String(videoResolution.value) }
  try { localStorage.setItem('canvas:lastVideoDefaults', JSON.stringify(lastVideoDefaults.value)) } catch {}
})
watch(llmPrompt, (v) => {
  const id = llmActiveNodeId.value
  if (!id) return
  const prev: any = (findNode(id as string)?.data as any)?.llmInfo || {}
  updateNodeData(id, { llmInfo: { ...prev, prompt: v, model: llmModel.value, time: Date.now() } } as any)
  scheduleNodeParamFlush('text', id)
})

// ── 防止 focusRefs 写入时反向触发 imgPrompt watch 形成环路 ──
let _imgPromptUpdating = false
// ── 防止切换图片节点时 watcher 将旧节点状态覆盖写入新节点 ──
let _imgSwitching = false

watch(imgPrompt, (v) => {
  if (_imgPromptUpdating || _imgSwitching) return  // 外部写入节点数据或切换节点时跳过
  const id = imgActiveNodeId.value
  if (!id) return
  const prev: any = (findNode(id as string)?.data as any)?.imgGenInfo || {}
  updateNodeData(id, { imgGenInfo: { ...prev, prompt: v, mode: imgMode.value, scale: imgScale.value, size: imgSize.value, referenceImages: imgRefImages.value || [], styleReferenceImages: imgStyleRefImages.value || [], characterReferenceImages: imgCharRefImages.value || [], omniReferenceImages: imgOmniRefImages.value || [], refWeightIw: imgRefWeightIw.value, styleWeightSw: imgStyleWeightSw.value, characterWeightCw: imgCharWeightCw.value, omniWeightOw: imgOmniWeightOw.value, time: Date.now() } } as any)
  scheduleNodeParamFlush('image', id)
})

watch([imgRefImages, imgStyleRefImages, imgCharRefImages, imgOmniRefImages, imgRefWeightIw, imgStyleWeightSw, imgCharWeightCw, imgOmniWeightOw], () => {
  if (_imgSwitching) return  // 切换节点时跳过，防止旧节点 refs 覆盖新节点
  const id = imgActiveNodeId.value
  if (!id) return
  const prev: any = (findNode(id as string)?.data as any)?.imgGenInfo || {}
  updateNodeData(id, {
    imgGenInfo: {
      ...prev,
      referenceImages: imgRefImages.value || [],
      styleReferenceImages: imgStyleRefImages.value || [],
      characterReferenceImages: imgCharRefImages.value || [],
      omniReferenceImages: imgOmniRefImages.value || [],
      refWeightIw: imgRefWeightIw.value,
      styleWeightSw: imgStyleWeightSw.value,
      characterWeightCw: imgCharWeightCw.value,
      omniWeightOw: imgOmniWeightOw.value,
      time: Date.now(),
    },
  } as any)
  scheduleNodeParamFlush('image', id)
})

// 方案A：退出拾取模式时恢复所有节点的可选中状态
watch(() => focusEdit.isPickingMode.value, (picking) => {
  if (!picking) {
    nodes.value.forEach((n: any) => {
      if (n.selectable === false) {
        n.selectable = true
      }
    })
  }
})

// 局部重绘 picking 模式退出时恢复 selectable（draggable 由全局 prop :nodes-draggable 控制）
watch(() => inpaintEdit.isPickingMode.value, (picking) => {
  if (!picking) {
    nodes.value.forEach((n: any) => {
      if (n.selectable === false) {
        n.selectable = true
      }
    })
  }
})

// 切换 active 图片节点时,从新节点的 data.inpaintState 回灌局部重绘配置(持久化)
// 注意：picking 模式期间不切换 —— 此时 active 可能被点击其他节点临时触发变化
watch(imgActiveNodeId, (newId) => {
  if (inpaintEdit.isPickingMode.value) return
  if (!newId) {
    inpaintEdit.hydrate('', null)
    return
  }
  const node: any = findNode(String(newId))
  const persisted = node?.data?.inpaintState || null
  inpaintEdit.hydrate(String(newId), persisted)
}, { immediate: true })

// 注册持久化回调:setSource / clearArea 时把状态写到 active 节点的 data.inpaintState
inpaintEdit.registerCallbacks({
  onAreaChanged(targetNodeId, state) {
    if (!targetNodeId) return
    updateNodeData(targetNodeId, { inpaintState: state } as any)
    try { safeSendCanvasCollabEvent('node_update', { id: targetNodeId, patch: { data: { inpaintState: state } } }) } catch { }
  },
  onAreaCleared(targetNodeId) {
    if (!targetNodeId) return
    updateNodeData(targetNodeId, { inpaintState: null } as any)
    try { safeSendCanvasCollabEvent('node_update', { id: targetNodeId, patch: { data: { inpaintState: null } } }) } catch { }
  },
})

// ✅ 重大修复：面板鬼影消失！
// 阻止在拾取模式期间（由于用户误触空白或因其它选择被清空）imgActiveNodeId 脱落而导致底部面板突然死亡。
watch(() => imgActiveNodeId.value, val => {
  if (focusEdit.isPickingMode.value && !val && focusEdit.pickingSourceNodeId.value && _focusPickSourceType === 'image') {
    nextTick(() => { imgActiveNodeId.value = focusEdit.pickingSourceNodeId.value })
  }
  // 局部重绘 picking 期间同样保护 active 节点不被清空
  if (inpaintEdit.isPickingMode.value && !val && inpaintEdit.pickingTargetNodeId.value) {
    nextTick(() => { imgActiveNodeId.value = inpaintEdit.pickingTargetNodeId.value })
  }
})
// 视频面板同等防脱落保护
watch(() => videoActiveNodeId.value, val => {
  if (focusEdit.isPickingMode.value && !val && focusEdit.pickingSourceNodeId.value && _focusPickSourceType === 'video') {
    nextTick(() => { videoActiveNodeId.value = focusEdit.pickingSourceNodeId.value })
  }
})

// ImageNode / VideoNode 直接操作 useFocusEdit 单例，回调通知 index.vue：
//   1. 命令式插入/移除输入框中的标签芯片
//   2. 将 chip 变更同步到持久层 node.data.focusRefs
focusEdit.registerCallbacks({
  onChipAdded(chip) {
    // 根据发起源动态分发到正确的面板
    const isVideo = _focusPickSourceType === 'video'
    const panelRef = isVideo ? videoPanelRef : imagePanelRef
    const nodeId = isVideo ? videoActiveNodeId.value : imgActiveNodeId.value
    panelRef.value?.insertChip(chip)
    if (nodeId) {
      _imgPromptUpdating = true
      updateNodeData(nodeId, { focusRefs: [...focusEdit.selectedChips.value] })
      nextTick(() => { _imgPromptUpdating = false })

      // 焦点编辑只建立画布依赖；参考图列表由连线同步统一维护。
      const sourceId = chip.sourceNodeId
      const targetId = nodeId
      if (sourceId && sourceId !== targetId) {
        const edgeId = `focus-${sourceId}-${targetId}`
        if (!edges.value.find((e: any) => e.id === edgeId)) {
          graph.addEdges([{ id: edgeId, source: sourceId, target: targetId } as any])
          safeSendCanvasCollabEvent('edge_add', { edge: { id: edgeId, source: sourceId, target: targetId } })
        }
        const connected = getConnectedImageRefs(targetId)
        if (isVideo) {
          const data = findNode(targetId)?.data || {}
          setVideoImages(restoreVideoImages(connected, data, videoInputType.value))
          updateVideoGenInfo()
        } else {
          const prevImageInfo: any = (findNode(targetId)?.data as any)?.imgGenInfo || {}
          const savedImageRefs = Array.isArray(prevImageInfo?.referenceImages) ? prevImageInfo.referenceImages : []
          imgRefImages.value = orderConnectedRefs(connected, savedImageRefs, uploadedImages(targetId)).filter((u: string) =>
            !imgStyleRefImages.value.includes(u) &&
            !imgCharRefImages.value.includes(u) &&
            !imgOmniRefImages.value.includes(u),
          )
          persistImageReferenceQueues()
        }
      }
    }
  },
  onChipRemoved(chipId) {
    const isVideo = _focusPickSourceType === 'video'
    const panelRef = isVideo ? videoPanelRef : imagePanelRef
    const nodeId = isVideo ? videoActiveNodeId.value : imgActiveNodeId.value
    panelRef.value?.removeChipById(chipId)
    if (nodeId) {
      _imgPromptUpdating = true
      updateNodeData(nodeId, { focusRefs: [...focusEdit.selectedChips.value] })
      nextTick(() => { _imgPromptUpdating = false })
    }
  },
})

watch(videoPrompt, (v) => {
  const id = videoActiveNodeId.value
  if (!id) return
  const prev: any = (findNode(id as string)?.data as any)?.videoGenInfo || {}
  updateNodeData(id, { videoGenInfo: { ...prev, prompt: v, headImage: videoHeadImage.value || null, tailImage: videoTailImage.value || null, referenceImages: videoRefImages.value || [], referenceVideos: videoRefVideos.value || [], shotType: videoWanShotType.value, promptExtend: videoWanPromptExtend.value, audioUrl: videoWanAudioUrl.value, referenceAudioUrls: videoReferenceAudioUrls.value || [], referenceAudioMetas: videoReferenceAudioMetas.value || [], seedanceAdvancedEnabled: !!videoSeedanceAdvancedEnabled.value, seedanceOptions: { ...videoSeedanceOptions.value }, mode: videoMode.value, aspect: videoAspect.value, seconds: videoSeconds.value, soraVersion: videoSoraVersion.value, soraHd: videoSoraHd.value, resolution: videoResolution.value, videoInputType: videoInputType.value, time: Date.now() } } as any)
  scheduleNodeParamFlush('video', id)
})

watch(musicPrompt, (v) => {
  const id = musicActiveNodeId.value
  if (!id || activeMusicData.value?.voiceInfo) return
  const prev: any = (findNode(id as string)?.data as any)?.musicGenInfo || {}
  updateNodeData(id, { musicGenInfo: { ...prev, prompt: v, title: musicTitle.value, category: musicCategory.value, modelVersion: musicVersion.value === 6 ? 'v6' : musicVersion.value === 5 ? 'v5' : musicVersion.value === 4.5 ? 'v4.5' : 'v3', mv: musicMv.value, instrumental: musicInstrumental.value, songMood: musicSongMood.value, time: Date.now() } } as any)
  scheduleNodeParamFlush('music', id)
})
const videoEls: Record<string, HTMLVideoElement | null> = {}
const imagePreviewVisible = ref(false)
const imagePreviewUrls = ref<string[]>([])
const imagePreviewIndex = ref(0)
const imagePreviewFilenameMeta = ref<CanvasImageDownloadMeta>({})
const videoPreviewVisible = ref(false)
const videoPreviewUrl = ref('')
const videoPreviewControls = ref(false)
const videoPreviewSourceId = ref<string | null>(null)
const walletModalShow = ref(false)
// const toolsActiveNodeId = ref<string | null>(null)
// const toolsActiveNodeType = ref<'image' | 'video' | null>(null)
// const toolsPanelPos = ref<{ x: number; y: number } | null>(null)



function openImagePreview(url: string | string[]) {
  const imgs = (Array.isArray(url) ? url : [url]).filter((u) => !!u)
  imagePreviewUrls.value = imgs
  imagePreviewIndex.value = 0
  imagePreviewFilenameMeta.value = getImagePreviewFilenameMeta(imgs[0])
  imagePreviewVisible.value = imgs.length > 0
}

function getImagePreviewFilenameMeta(url?: string): CanvasImageDownloadMeta {
  const target = String(url || '').trim()
  if (!target) return {}
  const matched = (nodes.value as any[]).find((node: any) => {
    const data = node?.data || {}
    if (String(data.content || '') === target) return true
    return Array.isArray(data.contentImages) && data.contentImages.some((u: any) => String(u || '') === target)
  })
  const data = matched?.data || {}
  return {
    isObjectUrl: !!data.isObjectUrl,
    prompt: String((data.imgGenInfo || {}).prompt || ''),
    title: String(data.title || ''),
  }
}

async function onImagePreviewDownload(payload: { url: string; index: number }) {
  const url = String(payload?.url || '')
  imagePreviewFilenameMeta.value = getImagePreviewFilenameMeta(url)
  await downloadCanvasImage(url, imagePreviewFilenameMeta.value)
}

function cloneNodesForPersist(list: any[]) {
  const cloned = JSON.parse(JSON.stringify(Array.isArray(list) ? list : []))
  for (const n of cloned) {
    try { delete n.hidden } catch {}
    try { if (n?.data?.ui) delete n.data.ui } catch {}
  }
  return cloned
}

const nodeMenuVisible = ref(false)
const nodeMenuPos = ref({ x: 0, y: 0 })
const nodeMenuNodeId = ref<string | null>(null)
const nodeMenuNodeType = ref<string | null>(null)
const editingTitleId = ref<string | null>(null)
const nodeEls = ref<Record<string, HTMLElement>>({})
function shouldFreezeSizeWriteDuringGroupDrag(id: string) {
  const g = groupDragState.value
  if (!g) return false
  return g.groups.some((group) => group.members.some((m) => String(m.id || '') === String(id)))
}
function registerNodeEl(id: string, el: Element | null) {
  if (nodeObservers[id]) nodeObservers[id].disconnect()
  if (!el) return
  try { nodeEls.value[id] = el as HTMLElement } catch {}
  const ro = new ResizeObserver(() => {
    const content = (el as HTMLElement).querySelector('.node-content') as HTMLElement | null
    const h = content ? content.clientHeight : (el as HTMLElement).clientHeight
    nodeHeights.value[id] = h
    try {
      const node = findNode(id) as any
      const t = (node as any)?.type
      const freezeSizeWrite = shouldFreezeSizeWriteDuringGroupDrag(id)
      if (t === 'image') {
        const img = (el as HTMLElement).querySelector('.node-content.image img') as HTMLImageElement | null
        const iw = Number(img?.naturalWidth || 0)
        const ih = Number(img?.naturalHeight || 0)
        if (iw && ih) {
          const idx = nodes.value.findIndex((n: any) => (n as any)?.id === id)
          if (idx >= 0) {
            const prev = nodes.value[idx] as any
            const prevWNum = Number(String(((prev.style || {}).width || '')).replace('px',''))
            const w = prevWNum || (el as HTMLElement).clientWidth || 240
            const nh = Math.max(60, Math.round(w * (ih / iw)))
            const prevHNum = Number(String(((prev.style || {}).height || '')).replace('px',''))
            if ((prev.style || {}).height) {
              nodeHeights.value[id] = prevHNum || nh
              return
            }
            if (freezeSizeWrite) {
              nodeHeights.value[id] = nh
              return
            }
            if (prevHNum !== nh) {
              const nextStyle = { ...((prev as any)?.style || {}), height: `${nh}px` }
              nodes.value[idx] = { ...(prev as any), style: nextStyle } as any
              nodeHeights.value[id] = nh
              updateNodeInternals([id])
              try { safeSendCanvasCollabEvent('node_update', { id, patch: { style: nextStyle } }) } catch {}
            }
          }
        }
      } else if (t === 'video') {
        const v = videoEls[id]
        const vw = Number(v?.videoWidth || 0)
        const vh = Number(v?.videoHeight || 0)
        if (vw && vh) {
          const idx = nodes.value.findIndex((n: any) => (n as any)?.id === id)
          const prev = idx >= 0 ? (nodes.value[idx] as any) : null
          const prevWNum = Number(String(((prev?.style || {}).width || '')).replace('px',''))
          const measuredW = (el as HTMLElement).clientWidth || 0
          const w = (prevWNum && prevWNum > 80) ? prevWNum : (measuredW || 360)
          if (!w || !isFinite(w)) return
          const nh = Math.max(120, Math.round(w * (vh / vw)))
          if ((prev?.style || {}).height) {
            const prevHNum = Number(String(((prev?.style || {}).height || '')).replace('px',''))
            nodeHeights.value[id] = prevHNum || nh
            return
          }
          if (freezeSizeWrite) {
            nodeHeights.value[id] = nh
            return
          }
          if (idx >= 0) {
            const prevHNum = Number(String(((prev?.style || {}).height || '')).replace('px',''))
            const nextStyle = { ...((prev as any)?.style || {}), height: `${nh}px` }
            if (!prevWNum && measuredW) nextStyle.width = `${w}px`
            if (prevHNum !== nh || (!prevWNum && measuredW)) {
              nodes.value[idx] = { ...(prev as any), style: nextStyle } as any
              nodeHeights.value[id] = nh
              updateNodeInternals([id])
              try { safeSendCanvasCollabEvent('node_update', { id, patch: { style: nextStyle } }) } catch {}
            }
          }
        }
      } else if (t === 'text') {
        const idx = nodes.value.findIndex((n: any) => (n as any)?.id === id)
        if (idx >= 0) {
          const prev = nodes.value[idx] as any
          const prevHNum = Number(String(((prev.style || {}).height || '')).replace('px',''))
          const nhRaw = Math.min(h, 600)
          const minH = (isFinite(prevHNum) && prevHNum > 0) ? prevHNum : 80
          const nh = Math.max(minH, nhRaw)
          if (freezeSizeWrite) {
            nodeHeights.value[id] = nh
            return
          }
          nodeHeights.value[id] = nh
        }
      } else if (t === 'note') {
        const idx = nodes.value.findIndex((n: any) => (n as any)?.id === id)
        if (idx >= 0) {
          const prev = nodes.value[idx] as any
          const prevHNum = Number(String(((prev.style || {}).height || '')).replace('px',''))
          const prevWNum = Number(String(((prev.style || {}).width || '')).replace('px',''))
          const measuredW = (el as HTMLElement).clientWidth || 0
          const minW = (isFinite(prevWNum) && prevWNum > 0) ? prevWNum : 220
          const w = minW || measuredW || 220
          const minH = (isFinite(prevHNum) && prevHNum > 0) ? prevHNum : 160
          const nh = Math.max(80, minH, h)
          if (freezeSizeWrite) {
            nodeHeights.value[id] = nh
            return
          }
          if (prevHNum !== nh || prevWNum !== w) {
            const nextStyle = { ...((prev as any)?.style || {}), height: `${nh}px`, width: `${w}px` }
            nodes.value[idx] = { ...(prev as any), style: nextStyle } as any
            nodeHeights.value[id] = nh
            updateNodeInternals([id])
            try { safeSendCanvasCollabEvent('node_update', { id, patch: { style: nextStyle } }) } catch {}
          }
        }
      }
    } catch {}
  })
  ro.observe(el as HTMLElement)
  nodeObservers[id] = ro
}

function computeRows(id: string) {
  let h = nodeHeights.value[id]
  if (typeof h !== 'number' || !isFinite(h)) h = 100
  const maxH = 600
  const minH = 80
  const lineH = 20
  const padding = 16
  const clamped = Math.max(minH, Math.min(h, maxH))
  const rows = Math.max(3, Math.min(Math.floor((clamped - padding) / lineH), Math.floor((maxH - padding) / lineH)))
  return rows
}

const nodeUiSyncRaf = ref<number | null>(null)
const nodeUiDirtyIds = new Set<string>()
function markNodeUiDirty(ids: string | string[]) {
  const list = Array.isArray(ids) ? ids : [ids]
  for (const id of list) {
    const key = String(id || '')
    if (key) nodeUiDirtyIds.add(key)
  }
  scheduleNodeUiSync()
}
function scheduleNodeUiSync() {
  if (nodeUiSyncRaf.value !== null) return
  nodeUiSyncRaf.value = requestAnimationFrame(() => {
    nodeUiSyncRaf.value = null
    const ids = nodeUiDirtyIds.size ? new Set(nodeUiDirtyIds) : null
    nodeUiDirtyIds.clear()
    syncNodeUiState(ids || undefined)
  })
}

function syncNodeUiState(targetIds?: Set<string>) {
  const editId = String(editingTitleId.value || '')
  for (const node of (nodes.value as any[])) {
    if (!node) continue
    const id = String((node as any).id || '')
    if (!id) continue
    if (targetIds && !targetIds.has(id)) continue
    const type = String((node as any).type || '')
    const data = (node as any).data || ((node as any).data = {})
    const prevUi = (data as any).ui || {}
    const nextUi: any = { ...prevUi }
    let changed = false
    if (type === 'text' || type === 'note') {
      const rows = computeRows(id)
      if (nextUi.rows !== rows) { nextUi.rows = rows; changed = true }
      const locked = isLockedByOther(id)
      if (nextUi.isLocked !== locked) { nextUi.isLocked = locked; changed = true }
    }
    if (type === 'text' || type === 'image' || type === 'video' || type === 'music') {
      const locked = type === 'text' ? isLockedByOther(id) : false
      const editable = editId === id && !locked
      if (nextUi.editable !== editable) { nextUi.editable = editable; changed = true }
    }
    if (changed) (data as any).ui = nextUi
  }
}

watch(nodes, (next, prev) => {
  const prevMap = new Map<string, string>()
  if (Array.isArray(prev)) {
    for (const p of prev as any[]) {
      const pid = String((p as any)?.id || '')
      if (pid) prevMap.set(pid, String((p as any)?.type || ''))
    }
  }
  const ids: string[] = []
  for (const n of (next as any[]) || []) {
    const nid = String((n as any)?.id || '')
    if (!nid) continue
    const prevType = prevMap.get(nid)
    const nextType = String((n as any)?.type || '')
    if (!prevType || prevType !== nextType || !(n as any)?.data?.ui) ids.push(nid)
  }
  if (ids.length) markNodeUiDirty(ids)
})
watch(nodeHeights, (next, prev) => {
  const ids: string[] = []
  const prevObj = (prev || {}) as Record<string, number>
  for (const id in (next || {})) {
    if (!Object.prototype.hasOwnProperty.call(next, id)) continue
    if (next[id] !== prevObj[id]) ids.push(id)
  }
  if (ids.length) markNodeUiDirty(ids)
}, { deep: true })
watch(editingTitleId, (next, prev) => {
  const ids = [String(prev || ''), String(next || '')].filter(Boolean)
  if (ids.length) markNodeUiDirty(ids)
})
const selectedNodeIdsKey = computed(() => (selectedNodes.value || []).map((n: any) => String((n as any)?.id || '')).filter(Boolean).sort().join('|'))
watch(selectedNodeIdsKey, () => scheduleMultiSelectToolbarPosition())
watch(viewport, () => scheduleMultiSelectToolbarPosition(), { deep: true })

function getSelectedNodeDomRects() {
  const ids = new Set((selectedNodes.value || []).map((n: any) => String((n as any)?.id || '')).filter(Boolean))
  if (!ids.size) return []
  const rects: DOMRect[] = []
  document.querySelectorAll('.vue-flow__node').forEach((el) => {
    const nodeEl = el as HTMLElement
    const id = String(nodeEl.getAttribute('data-id') || '').trim()
    if (!ids.has(id)) return
    const rect = nodeEl.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) rects.push(rect)
  })
  return rects
}

function updateMultiSelectToolbarPosition() {
  if (!showMultiSelectToolbar.value || isShareView.value || editingDisabled.value || isNodeDragging.value) {
    multiSelectToolbarVisible.value = false
    multiSelectToolbarPos.value = null
    return
  }
  const rects = getSelectedNodeDomRects()
  if (!rects.length) {
    multiSelectToolbarVisible.value = false
    multiSelectToolbarPos.value = null
    return
  }
  const left = Math.min(...rects.map((r) => r.left))
  const right = Math.max(...rects.map((r) => r.right))
  const top = Math.min(...rects.map((r) => r.top))
  const bottom = Math.max(...rects.map((r) => r.bottom))
  const margin = 12
  const estimatedToolbarWidth = 560
  const estimatedToolbarHeight = 52
  const minX = margin + estimatedToolbarWidth / 2
  const maxX = Math.max(minX, window.innerWidth - margin - estimatedToolbarWidth / 2)
  const x = Math.min(maxX, Math.max(minX, left + (right - left) / 2))
  const aboveY = top - estimatedToolbarHeight - margin
  const belowY = bottom + margin
  const y = aboveY >= margin ? aboveY : Math.min(window.innerHeight - estimatedToolbarHeight - margin, belowY)
  multiSelectToolbarPos.value = { x, y: Math.max(margin, y) }
  multiSelectToolbarVisible.value = true
}

function scheduleMultiSelectToolbarPosition() {
  if (multiSelectToolbarRaf != null) return
  multiSelectToolbarRaf = requestAnimationFrame(() => {
    multiSelectToolbarRaf = null
    try {
      nextTick(() => {
        requestAnimationFrame(() => updateMultiSelectToolbarPosition())
      })
    } catch {
      updateMultiSelectToolbarPosition()
    }
  })
}

function updateLLMPanelPosition() {
  const id = llmActiveNodeId.value
  if (!id) { llmPanelPos.value = null; return }
  const el = document.querySelector(`.vue-flow__node[data-id="${id}"]`) as HTMLElement | null
  if (!el) { llmPanelPos.value = null; return }
  const rect = el.getBoundingClientRect()
  llmPanelPos.value = { x: rect.left, y: rect.bottom + 8 }
}

function updateImagePanelPosition() {
  const id = imgActiveNodeId.value
  if (!id) { imgPanelPos.value = null; return }
  const el = document.querySelector(`.vue-flow__node[data-id="${id}"]`) as HTMLElement | null
  if (!el) { imgPanelPos.value = null; return }
  const rect = el.getBoundingClientRect()
  imgPanelPos.value = { x: rect.left, y: rect.bottom + 8 }
}

function updateVideoPanelPosition() {
  const id = videoActiveNodeId.value
  if (!id) { videoPanelPos.value = null; return }
  const el = document.querySelector(`.vue-flow__node[data-id="${id}"]`) as HTMLElement | null
  if (!el) { videoPanelPos.value = null; return }
  const rect = el.getBoundingClientRect()
  videoPanelPos.value = { x: rect.left, y: rect.bottom + 8 }
}

function uploadedImages(id: string): string[] {
  const uploads = findNode(id)?.data?.uploadedReferenceImages
  return Array.isArray(uploads) ? uploads : []
}

function setVideoImages(state: ReturnType<typeof restoreVideoImages>) {
  videoHeadImage.value = state.headImage
  videoTailImage.value = state.tailImage
  videoRefImages.value = state.referenceImages
}

function getConnectedImageRefs(targetId: string): string[] {
  const api = useNodePropagation({ findNode, updateNodeData, safeSendCanvasCollabEvent })
  return api.getConnectedImageRefs(edges.value as any[], targetId)
}

function getConnectedVideoRefs(targetId: string): string[] {
  const api = useNodePropagation({ findNode, updateNodeData, safeSendCanvasCollabEvent })
  return api.getConnectedVideoRefs(edges.value as any[], targetId)
}

function getConnectedFileRefs(targetId: string): string[] {
  const refs: string[] = []
  for (const e of (edges.value as any[])) {
    if (String(e?.target || '') !== String(targetId)) continue
    const src = findNode(e.source as string) as any
    const type = String((src as any)?.type || '')
    const data: any = (src as any)?.data || {}
    let url = ''
    if (type === 'image') url = data.resultUrl || data.content || ''
    else if (type === 'video') url = data.content || ''
    else if (type === 'music') {
      const info: any = data.musicGenInfo || {}
      url = info.musicUrl || (Array.isArray(info.musicUrls) ? info.musicUrls[0] : '') || data.content || ''
    }
    if (url) refs.push(String(url))
  }
  return Array.from(new Set(refs))
}

function getConnectedMusicRefs(targetId: string): string[] {
  return getConnectedMusicRefMetas(targetId).map((item) => item.url)
}

function getConnectedMusicRefMetas(targetId: string): SeedanceReferenceAudioMeta[] {
  const refs: SeedanceReferenceAudioMeta[] = []
  for (const e of (edges.value as any[])) {
    if (String(e?.target || '') !== String(targetId)) continue
    const src = findNode(e.source as string) as any
    const type = String((src as any)?.type || '')
    if (type !== 'music') continue
    const data: any = (src as any)?.data || {}
    const info: any = data.musicGenInfo || {}
    const urls = Array.isArray(info.musicUrls) && info.musicUrls.length ? info.musicUrls : [info.musicUrl || data.content || '']
    for (const raw of urls) {
      const url = String(raw || '').replace(/`/g, '').trim()
      if (!url || refs.some((item) => item.url === url)) continue
      refs.push({
        url,
        duration: Number(info.duration || info.audioDuration || data.duration || 0) || undefined,
        size: Number(info.size || info.audioSize || data.size || 0) || undefined,
        mimeType: info.mimeType || info.audioMimeType || data.mimeType || '',
        name: info.name || data.title || '',
      })
    }
  }
  return normalizeSeedanceReferenceAudioMetas(refs, isSeedance25CanvasMode((findNode(targetId)?.data as any)?.videoGenInfo?.mode) ? 10 : 3)
}

function availableReferenceAudios(id: string) {
  const data = findNode(id)?.data
  if (data?.videoGenInfo?.videoInputType === 'head-tail' && isSeedance25CanvasMode(data.videoGenInfo.mode)) return []
  return [...(data?.uploadedReferenceAudios || []), ...getConnectedMusicRefMetas(id)]
}

function orderConnectedAudioMetas(connected: SeedanceReferenceAudioMeta[], savedOrder: string[], savedMetas: SeedanceReferenceAudioMeta[] = []) {
  return resolveConnectedAudioMetas(connected, savedOrder, savedMetas, videoMode.value)
}

function mergeBaseImageRefs(next: string[], opts?: { mode?: string; styleRefs?: string[]; charRefs?: string[]; omniRefs?: string[] }) {
  const styleRefs = opts?.styleRefs || []
  const charRefs = opts?.charRefs || []
  const omniRefs = opts?.omniRefs || []
  const filtered = next.filter((u) => !!u && !styleRefs.includes(u) && !charRefs.includes(u) && !omniRefs.includes(u))
  return filtered
}

// onRemoveImageRef simplified/removed as we only rely on edge removal now




const llmApi = useLLM({
  currentCanvasId,
  updateNodeData,
  setEdgesRunningFor,
  safeSendCanvasCollabEvent,
  propagateText: (id: string, _text: string) => refreshDownstreamPrompts(id),
  getImageRefs: (nodeId: string) => {
    try {
      return getConnectedFileRefs(nodeId)
    }
    catch {
      return []
    }
  },
  refreshBalance: () => scheduleBalanceRefresh(),
})

async function sendLLM() {
  if (isModelsellSupplierSwitching()) return ms.warning('请等待供应商切换完成')
  const id = llmActiveNodeId.value
  if (!id || !llmPrompt.value) return
  flushNodeParams('text', id, true)
  await llmApi.send(id, llmModel.value, llmPrompt.value, String(currentCanvasId.value || ''))
}
function stopLLM() { const id = llmActiveNodeId.value; if (!id) return; llmApi.stop(id) }

function importSeedreamLayers(id: string, layers: SeedreamLayer[], runId: string) {
  if (editingDisabled.value || isShareView.value) return
  const source = findNode(id)
  if (!source) return
  const additions = buildSeedreamLayerNodes(source, layers, runId).filter(node => !findNode(node.id))
  if (!additions.length) return
  graph.addNodes(additions as any[])
  const accepted: any[] = []
  for (const node of additions) {
    const added = findNode(node.id) || node
    if (canvasPersistence.commitNodeAdd(added)) accepted.push(added)
    else graph.removeNodesByIds([node.id])
  }
  const acceptedGroup = accepted.find(node => node.type === 'group')
  if (acceptedGroup && accepted.length !== additions.length) {
    const members = acceptedGroup.data.members.filter((memberId: string) => !!findNode(memberId))
    updateNodeData(acceptedGroup.id, { members })
    safeSendCanvasCollabEvent('node_update', { id: acceptedGroup.id, patch: { data: { members } } })
    acceptedGroup.data = { ...acceptedGroup.data, members }
  }
  if (accepted.length) {
    undoCommands.record(accepted.map(node => ({ type: 'node.add' as const, node })))
    pushHistory()
    try { updateNodeInternals(accepted.map(node => node.id)) } catch {}
  }
  if (accepted.length !== additions.length) {
    try { ms.warning('部分图层尚未写入画布，完整拆分结果仍保留在原图片节点中') } catch {}
  }
}
const imageApi = useImageGen({ currentCanvasId, getUserId: () => String(authStore.userInfo?.id || ''), updateNodeData, setEdgesRunningFor, safeSendCanvasCollabEvent, propagateImage: (id: string) => propagateImageToConnectedImages(id), findNode, refreshBalance: () => scheduleBalanceRefresh(), onImageLayers: importSeedreamLayers })
const videoApi = useVideoGen({ currentCanvasId, getUserId: () => String(authStore.userInfo?.id || ''), updateNodeData, setEdgesRunningFor, safeSendCanvasCollabEvent, cleanUrl, onVideoGenerated: (_id: string, _url: string) => {}, findNode })

function supportsImageQuantity(mode: string) {
  return !isGptImage26Model(mode) && mode !== 'midjourney' && mode !== 'Midjourney' && mode !== 'niji' && !['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst'].includes(mode)
}

function getEffectiveImageQuantity(mode: string, quantity: unknown) {
  if (!supportsImageQuantity(mode)) return 1
  const n = Number(quantity)
  return n === 2 || n === 4 ? n : 1
}

function supportsCompiledImageRefs(mode: string) {
  // Temporarily allow all image models so nano-banana can be tested with @图N references.
  return true
}

function formatInvalidReferenceMessage(tokens: string[]) {
  const labels = (tokens || []).map((token) => String(token || '').replace(/^@/, '')).filter(Boolean)
  if (!labels.length) return '引用已不存在，请重新选择'
  return `${labels.join('、')} 已不存在，请重新选择`
}

// 只在本次生成时过滤不支持的聚焦信息，保留节点上已保存的标签。
function resolveFocusPrompt(value: string, saved: FocusChip[], supported?: boolean) {
  const selected = focusEdit.selectedChips.value
  const refs = supported ? [...(selected.length ? selected : saved)] : []
  const prompt = value.replace(/⟪chip:([^⟫]+)⟫/g, (_, id) => {
    const chip = refs.find(item => item.id === id)
    return chip ? `[${chip.label}]` : ''
  })
  return { prompt, refs }
}

const imagePlanning = ref<{ id: string; controller: AbortController } | null>(null)
function cancelImagePlan() {
  imagePlanning.value?.controller.abort()
  imagePlanning.value = null
}
watch([imgActiveNodeId, currentCanvasId, () => authStore.userInfo?.id], cancelImagePlan)
onBeforeUnmount(cancelImagePlan)

async function sendImageGen() {
  if (imagePlanning.value) return
  if (isModelsellSupplierSwitching()) return ms.warning('请等待供应商切换完成')

  const id = imgActiveNodeId.value
  if (!id || !imgPrompt.value) return
  const intent = imageSeriesIntent(imgPrompt.value)
  if (intent.discussionOnly) {
    ms.info('未提交生图任务。如需讨论方案，请使用画布助手。')
    return
  }
  flushNodeParams('image', id, true)
  const effectiveQuantity = getEffectiveImageQuantity(imgMode.value, imgQuantity.value)

  // 与面板共用模型能力判断，避免隐藏的旧选区触发重绘。
  if (
    imagePanelRef.value?.isInpaintCapableModel
    && !(isDolaSeedreamModel(imgMode.value) && imgSeedreamOptions.value.layerDecomposition)
    && inpaintEdit.area.value
    && inpaintEdit.pickingTargetNodeId.value === id
    && inpaintEdit.selectedSourceNodeId.value
    && inpaintEdit.selectedSourceUrl.value
  ) {
    const area = { ...inpaintEdit.area.value }
    const sourceUrl = String(inpaintEdit.selectedSourceUrl.value)
    const imgW = inpaintEdit.sourceImageWidth.value
    const imgH = inpaintEdit.sourceImageHeight.value
    const model = imgMode.value

    // 直接更新 active 节点（与焦点编辑 + 原 send 同模式，不创建新节点）
    ensureGenerationNodeObserved(id, 'image')
    imageApi.sendInpaint(id, sourceUrl, area, imgPrompt.value, model, imgW, imgH, String(currentCanvasId.value || ''), {
      ...(isDolaSeedreamModel(model) ? imgSeedreamOptions.value : {}),
      ...(isSeedream55(model) ? { background: imgBackground.value } : {}),
      ...(isGptImage26Model(model) ? { gptImage26Options: imgGptImage26Options.value } : {}),
      scale: imgScale.value,
      size: imgSize.value,
    })

    // 提交后仅退出 picking 模式 —— 不 clearArea,让选区数据持久化在节点 data.inpaintState 里,
    // 用户切回该节点仍能看到之前选定的区域;若要重新框选,点击「局部重绘」按钮重新进入 picking 即可
    inpaintEdit.exitPickingMode()
    return
  }

  const { prompt: finalPrompt, refs: focusRefs } = resolveFocusPrompt(imgPrompt.value, imgFocusRefs.value, imagePanelRef.value?.supportsFocusEdit)
  const compiledImageRefs = compileReferencePrompt({ prompt: finalPrompt, imageUrls: imgRefImages.value || [] })
  if (compiledImageRefs.invalidTokens.length) {
    try { ms.warning(formatInvalidReferenceMessage(compiledImageRefs.invalidTokens)) } catch {}
    return
  }
  if (compiledImageRefs.hasMediaRefs && !supportsCompiledImageRefs(imgMode.value)) {
    try { ms.warning('当前模型暂不支持 @图N 引用，请切换即梦、GPT Image 2 或 Qwen Image 2') } catch {}
    return
  }
  const sendPrompt = compiledImageRefs.prompt
  const sendRefImages = compiledImageRefs.imageUrls
  const referenceError = validateLatestImageReferences(imgMode.value, sendRefImages, imgKmOptions.value ?? imgSeedreamOptions.value)
  if (referenceError) { ms.error(referenceError); return }
  if (isGptImage26Model(imgMode.value)) {
    const error = validateGptImage26Options(imgGptImage26Options.value, sendRefImages, sendPrompt)
    if (error) { ms.error(error); return }
  }

  const original = imgPrompt.value
  const canvasId = String(currentCanvasId.value || '')
  const mode = imgMode.value
  const count = original.includes('⟪chip:') ? 0 : intent.count
  let jobs = Array.from({ length: effectiveQuantity }, () => ({ raw: original, compiled: compiledImageRefs }))
  if (count && canvasId && !focusRefs?.length && !/^(midjourney|niji|mj|v)$/i.test(mode)
    && !(isDolaSeedreamModel(mode) && imgSeedreamOptions.value.layerDecomposition)
    && !(isGptImage26Model(mode) && imgGptImage26Options.value.n > 1)) {
    const controller = new AbortController()
    imagePlanning.value = { id, controller }
    const snapshot = () => JSON.stringify(buildImageParamPatch(id), (key, value) => key === 'time' ? undefined : value)
    const before = snapshot()
    try {
      const prompts = await planImageSeries(original, count, () => fetchImagePlan({
        canvasId, prompt: plainMentionText(original), model: agentModel.value || undefined, count,
        context: { nodes: [], edges: [], selectedNodeIds: [] },
      }, controller.signal), controller.signal)
      if (controller.signal.aborted || !findNode(id) || isNodeLoading(id) || isLockedByOther(id)
        || editingDisabled.value || isShareView.value || isModelsellSupplierSwitching() || before !== snapshot()) return
      const planned = prompts?.map(raw => ({ raw, compiled: compileReferencePrompt({ prompt: raw, imageUrls: sendRefImages }) }))
      if (planned?.every(({ compiled }) => !compiled.invalidTokens.length
        && (!isGptImage26Model(mode) || !validateGptImage26Options(imgGptImage26Options.value, sendRefImages, compiled.prompt)))) {
        jobs = planned
        imgPrompt.value = planned[0].raw
        imgQuantity.value = 1
      } else {
        jobs = jobs.slice(0, 1)
        ms.info('组图规划不可用，按原提示词提交一次生成')
      }
    } catch (error) {
      if (!controller.signal.aborted) showErrorOnce(error instanceof Error ? error.message : '组图规划失败', ms)
      return
    } finally {
      if (imagePlanning.value?.controller === controller) imagePlanning.value = null
      scheduleBalanceRefresh()
    }
  }

  function submit(target: string, job: typeof jobs[number]) {
    return imageApi.send(target, job.compiled.prompt, mode, imgScale.value, imgSize.value, job.compiled.imageUrls, canvasId, {
      ...(isSeedream55(imgMode.value) ? { background: imgBackground.value } : {}),
      kmOptions: imgKmOptions.value,
      ...(isDolaSeedreamModel(imgMode.value) ? imgSeedreamOptions.value : {}),
      ...(isGptImage26Model(imgMode.value) ? { gptImage26Options: imgGptImage26Options.value } : {}),
      styleRefs: imgStyleRefImages.value,
      charRefs: imgCharRefImages.value,
      omniRefs: imgOmniRefImages.value,
      focusRefs,
      canvasNodeId: target,
      rawPrompt: job.raw,
      compiledPrompt: job.compiled.prompt,
      referenceMap: job.compiled.referenceMap,
      weights: {
        iw: imgRefWeightIw.value,
        sw: imgStyleWeightSw.value,
        cw: imgCharWeightCw.value,
        ow: imgOmniWeightOw.value,
      },
    })
  }

  // Prepare siblings before the first task writes its run ID to the source node.
  const targets = [id]
  const owner = authStore.userInfo?.id
  if (jobs.length > 1) {
    const node = findNode(id)
    if (!node) return
    const base = node as any
    const width = Number(base.dimensions?.width || parseFloat(base.style?.width) || 320)
    const gap = 20

    // Batch add nodes to avoid multiple history entries if possible, or just add one by one
    const newNodes: Node[] = []
    const newEdges: Edge[] = []

    for (let i = 1; i < jobs.length; i++) {
      const newId = createCanvasNodeId()
      const newNode: any = {
        id: newId,
        type: base.type,
        position: { x: base.position.x + (width + gap) * i, y: base.position.y },
        style: base.style,
        data: JSON.parse(JSON.stringify(base.data || {})),
      }
      try { if (newNode.data) { newNode.data.isLoading = false; newNode.data.imgGenInfo = { ...newNode.data.imgGenInfo, prompt: jobs[i].raw, time: Date.now() } } } catch {}

      newNodes.push(newNode)

      // Copy incoming edges
      const incoming = edges.value.filter((e: any) => String((e as any).target || '') === String(id))
      for (let j = 0; j < incoming.length; j++) {
        const e: any = incoming[j]
        const ne: any = { ...e, id: `e-${String((e as any).source || '')}-${newId}-${Date.now()}-${j}-${i}`, target: newId }
        newEdges.push(ne)
      }
    }

    if (newNodes.length) {
      graph.addNodes(newNodes as any[])
      for (const n of newNodes) { try { safeSendCanvasCollabEvent('node_add', { id: n.id, node: n }) } catch {} }

      if (newEdges.length) {
        graph.addEdges(newEdges as any[])
        for (const e of newEdges as any[]) { try { safeSendCanvasCollabEvent('edge_add', { edge: e }) } catch {} }
      }

      pushHistory()

      targets.push(...newNodes.map(node => node.id))
    }
  }
  if (targets.length > 1) {
    // Vue Flow indexes nodes on its next render. A premature send would lose the run ID.
    await nextTick()
    if (owner !== authStore.userInfo?.id || canvasId !== String(currentCanvasId.value || '')
      || imgActiveNodeId.value !== id || editingDisabled.value || isShareView.value) return
    if (targets.some(target => !findNode(target))) {
      ms.error('组图节点尚未就绪，未提交生图任务')
      return
    }
  }
  targets.forEach((target, i) => {
    ensureGenerationNodeObserved(target, 'image')
    void submit(target, jobs[i])
  })
}

function stopImageGen() {
  if (imagePlanning.value) return cancelImagePlan()
  if (imgActiveNodeId.value) imageApi.stop(imgActiveNodeId.value)
}

async function sendMusicGen() {
  if (!musicFeatures.sunoV6 || !canUsePlatformTools()) return
  if (isModelsellSupplierSwitching()) return ms.warning('请等待供应商切换完成')

  const id = musicActiveNodeId.value
  if (!id || activeMusicData.value?.voiceInfo) return
  flushNodeParams('music', id, true)
  const startedCanvasId = String(currentCanvasId.value || '')
  const canWrite = () => isCanvasStillCurrent(startedCanvasId)
  const t = String(musicTitle.value || '').trim()
  const p = String(musicPrompt.value || '').trim()
  const needLyrics = !musicInstrumental.value
  if (!t || (needLyrics && !p)) { try { ms.warning(needLyrics ? '请输入歌曲名称和歌词' : '请输入歌曲名称') } catch {} ; return }
  stopMusicGenerationState(id)
  const startingRunId = `starting:${Date.now()}:${Math.random().toString(36).slice(2)}`
  setActiveMusicRun(id, startingRunId)
  musicTaskCanvasIds[id] = startedCanvasId
  updateNodeData(id, { isLoading: true } as any)
  safeSendCanvasCollabEvent('node_update', { id, patch: { data: { isLoading: true } } })
  try {
    const en = (styleMode.find((s: any) => s.title === musicCategory.value)?.engTitle) || musicCategory.value
    const modelVersion = musicVersion.value === 6 ? 'v6' : musicVersion.value === 5 ? 'v5' : musicVersion.value === 4.5 ? 'v4.5' : 'v3'
    const o: any = { title: t, prompt: p, category: en, chnCatName: musicCategory.value, mv: musicMv.value, modelVersion, instrumental: musicInstrumental.value, songMood: musicSongMood.value, canvasId: startedCanvasId, canvasNodeId: id, canvasName: canvasTitle.value || '' }
    const rsp: any = await aiMusicApi.createMusic(o)
    if (!canWrite() || !isActiveMusicRun(id, startingRunId)) return
    const dbId = rsp?.id || rsp?.data?.id
    if (dbId) setActiveMusicRun(id, String(dbId))
    const musicGenInfo = { title: t, prompt: p, category: musicCategory.value, modelVersion, mv: musicMv.value, instrumental: musicInstrumental.value, songMood: musicSongMood.value, time: Date.now(), status: 'queued', runId: dbId ? String(dbId) : undefined }
    updateNodeData(id, { isLoading: true, musicGenInfo } as any)
    safeSendCanvasCollabEvent('node_update', { id, patch: { data: { isLoading: true, musicGenInfo } } })
    try {
      if (dbId) { startMusicStream(id, String(dbId), startedCanvasId) }
    } catch {}
    try { ms.success('创建任务成功') } catch {}
  } catch (e: any) {
    if (!canWrite() || !isActiveMusicRun(id, startingRunId)) return
    updateNodeData(id, { isLoading: false, error: { message: String(e?.message || '创建音乐失败') } } as any)
    safeSendCanvasCollabEvent('node_update', { id, patch: { data: { isLoading: false, error: { message: String(e?.message || '创建音乐失败') } } } })
    clearActiveMusicRunIfCurrent(id, startingRunId)
    showErrorOnce(String(e?.message || '创建音乐失败'), ms)
  }
}

// 音乐生成伪进度管理器：与图片生成共用同一套实现,在 SSE 真实进度长期为 0% 时本地补曲线
// onTick 只更新本地节点视图,不向 Yjs 高频广播;真实进度到达时再合并广播一次,降低协作流量
const musicTaskCanvasIds: Record<string, string> = {}
const musicTaskUserIds: Record<string, string> = {}
const musicSources: Record<string, MediaTaskStream> = {}
const musicActiveRunIds: Record<string, string> = {}
const musicFakeProgress = createFakeProgress({
  onTick: (id: string, v: number) => {
    const startedCanvasId = musicTaskCanvasIds[id]
    if (startedCanvasId && String(currentCanvasId.value || '') !== String(startedCanvasId)) return
    if (musicTaskUserIds[id] !== String(authStore.userInfo?.id || '')) return
    if (!hasActiveMusicRun(id)) return
    try { updateNodeData(id, { isLoading: true, progress: v } as any) } catch {}
  },
})

function isCanvasStillCurrent(startedCanvasId?: string) {
  return !startedCanvasId || String(currentCanvasId.value || '') === String(startedCanvasId || '')
}

function isActiveMusicRun(nodeId: string, runId?: string) {
  if (!runId) return !musicActiveRunIds[nodeId]
  return musicActiveRunIds[nodeId] === String(runId || '')
}

function hasActiveMusicRun(nodeId: string) {
  return !!musicActiveRunIds[nodeId]
}

function setActiveMusicRun(nodeId: string, runId: string) {
  musicActiveRunIds[nodeId] = String(runId || '')
  musicTaskUserIds[nodeId] = String(authStore.userInfo?.id || '')
}

function clearActiveMusicRunIfCurrent(nodeId: string, runId?: string) {
  if (!runId || musicActiveRunIds[nodeId] === String(runId || '')) delete musicActiveRunIds[nodeId]
}

function stopMusicGenerationState(nodeId: string) {
  try { musicFakeProgress.stop(nodeId) } catch {}
  try { musicSources[nodeId]?.close() } catch {}
  try { delete musicSources[nodeId] } catch {}
  try { delete musicTaskCanvasIds[nodeId] } catch {}
  try { delete musicTaskUserIds[nodeId] } catch {}
  try { delete musicActiveRunIds[nodeId] } catch {}
  try { setEdgesRunningFor(nodeId, false) } catch {}
}

function startMusicStream(nodeId: string, dbId: string, startedCanvasId = String(currentCanvasId.value || '')) {
  stopMusicGenerationState(nodeId)
  setActiveMusicRun(nodeId, dbId)
  musicTaskCanvasIds[nodeId] = String(startedCanvasId || '')
  const startedUserId = String(authStore.userInfo?.id || '')
  const canWrite = () => isCanvasStillCurrent(startedCanvasId) && startedUserId === String(authStore.userInfo?.id || '')
  try {
    // 启动伪进度兜底：音乐生成在排队阶段后端会持续推送 0%,需要本地补一条爬升曲线
    // cap=95 比默认 90 高,避免上游推 90% 后 fakeProgress 触顶停 tick;tau=60 控制爬升节奏
    if (!musicFakeProgress.has(nodeId)) musicFakeProgress.start(nodeId, { tau: 60, cap: 95 })

    const es = new MediaTaskStream(`/suno/stream/${encodeURIComponent(dbId)}`)
    musicSources[nodeId] = es
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data || '{}')
        const { state, progress } = data || {}
        if (!canWrite() || !isActiveMusicRun(nodeId, dbId)) {
          try { musicFakeProgress.stop(nodeId) } catch {}
          try { es.close() } catch {}
          return
        }
        if (state === 'processing') {
          const p = typeof progress === 'string' ? parseInt(String(progress).replace('%','')) : (typeof progress === 'number' ? progress : undefined)
          // 真实进度 > 0 且 < 70 时合并到伪进度(只升不降):
          //   - 0/undefined: 后端排队阶段的填充值,忽略避免覆盖本地曲线
          //   - >= 70: SUNO 上游会在生成中段直接报 90%,后续转码阶段卡 30-60s 不再推送,
          //            如果接受会让 fakeProgress 触顶停 tick,UI 锁死;改由本地伪进度走完最后一段
          if (typeof p === 'number' && !isNaN(p) && p > 0 && p < 70) {
            const merged = musicFakeProgress.bump(nodeId, p)
            updateNodeData(nodeId, { isLoading: true, progress: merged } as any)
            safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: { isLoading: true, progress: merged } } })
          }
        }
        if (state === 'failed') {
          try { musicFakeProgress.stop(nodeId) } catch {}
          const failure = { isLoading: false, error: { message: '生成失败' }, musicGenInfo: { ...((findNode(nodeId) as any)?.data?.musicGenInfo || {}), status: 'failed' } }
          updateNodeData(nodeId, failure as any)
          safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: failure } })
          clearActiveMusicRunIfCurrent(nodeId, dbId)
          try { es.close() } catch {}
          try { delete musicSources[nodeId] } catch {}
        }
      } catch {}
    }
    es.addEventListener('end', (ev: any) => {
      try {
        const payload = typeof ev?.data === 'string' ? JSON.parse(ev.data || '{}') : (ev?.data || {})
        const { state, musicUrl, musicUrls, imageUrl, imageUrls, progress } = payload || {}
        if (!canWrite() || !isActiveMusicRun(nodeId, dbId)) {
          try { musicFakeProgress.stop(nodeId) } catch {}
          try { es.close() } catch {}
          return
        }
        try { musicFakeProgress.stop(nodeId) } catch {}
        if (state === 'completed' && (musicUrl || (Array.isArray(musicUrls) && musicUrls.length))) {
          const urls = Array.isArray(musicUrls) && musicUrls.length ? musicUrls : [musicUrl]
          const cleaned = (urls || []).map((u: any) => typeof u === 'string' ? u.replace(/`/g, '').trim() : u).filter(Boolean)
          const coversSrc = Array.isArray(imageUrls) && imageUrls.length ? imageUrls : (imageUrl ? [imageUrl] : [])
          const covers = (coversSrc || []).map((u: any) => typeof u === 'string' ? u.replace(/`/g, '').trim() : u).filter(Boolean)
          const currentInfo: any = (findNode(nodeId) as any)?.data?.musicGenInfo || {}
          const nextInfo: any = { ...currentInfo, status: 'completed' }
          if (cleaned.length > 1) nextInfo.musicUrls = cleaned
          else nextInfo.musicUrl = cleaned[0]
          if (covers.length > 1) nextInfo.imageUrls = covers
          else if (covers.length === 1) nextInfo.imageUrl = covers[0]
          commitCanvasNodeUpdate(nodeId, { isLoading: false, error: null, progress: 100, musicGenInfo: nextInfo }, { reason: 'music-stream-result' })
          clearActiveMusicRunIfCurrent(nodeId, dbId)
        } else if (state === 'completed') {
          const p = typeof progress === 'string' ? parseInt(String(progress).replace('%','')) : (typeof progress === 'number' ? progress : 100)
          const currentInfo: any = (findNode(nodeId) as any)?.data?.musicGenInfo || {}
          const nextInfo: any = { ...currentInfo, status: 'completed' }
          commitCanvasNodeUpdate(nodeId, { isLoading: false, error: null, progress: p, musicGenInfo: nextInfo }, { reason: 'music-stream-result' })
          clearActiveMusicRunIfCurrent(nodeId, dbId)
        } else if (state === 'failed') {
          const reason = typeof (payload as any)?.message === 'string' ? (payload as any).message : '生成失败'
          const failure = { isLoading: false, error: { message: reason }, musicGenInfo: { ...((findNode(nodeId) as any)?.data?.musicGenInfo || {}), status: 'failed' } }
          updateNodeData(nodeId, failure as any)
          safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: failure } })
          clearActiveMusicRunIfCurrent(nodeId, dbId)
        }
      } catch {}
      try { es.close() } catch {}
      try { delete musicSources[nodeId] } catch {}
    })
    es.onerror = () => {
      if (canWrite() && isActiveMusicRun(nodeId, dbId)) {
        try { musicFakeProgress.stop(nodeId) } catch {}
      }
      try { es.close() } catch {}
      try { delete musicSources[nodeId] } catch {}
    }
  } catch {}
}

function onTextFocus(id: string) {
  try {
    const n = findNode(id) as any
    if (String(n?.type) === 'text') isEditingText.value = true
  } catch {}
}

function onTextBlur(id: string) {
  try {
    const n = findNode(id) as any
    if (String(n?.type) === 'text') isEditingText.value = false
  } catch {}
  try {
    const node = findNode(id) as any
    const data: any = (node as any)?.data || {}
    const patch: any = { data: { title: data.title, content: data.content } }
    if (data.llmInfo) patch.data.llmInfo = data.llmInfo
    if (data.ui) patch.data.ui = data.ui
    safeSendCanvasCollabEvent('node_update', { id, patch })
  } catch {}
  releaseLock(id)
}

function startEditTitle(id: string) {
  if (isLockedByOther(id)) return
  editingTitleId.value = id
  acquireLock(id)
}

function commitEditTitle(id: string, e: FocusEvent) {
  const el = e.target as HTMLElement
  const newTitle = (el?.innerText || '').trim()
  updateNodeData(id, { title: newTitle } as any)
  try {
    const patch = { data: { title: newTitle } }
    safeSendCanvasCollabEvent('node_update', { id, patch })
  } catch {}
  editingTitleId.value = null
  releaseLock(id)
}

function clearAll() {
  if (editingDisabled.value || isShareView.value || persistQuarantine.value) return
  if (hasPendingPersistNodes()) {
    warnPendingPersist()
    return
  }
  const opId = createCanvasOpId('canvas_clear')
  const prevNodes = cloneCanvasValue(nodes.value)
  const prevEdges = cloneCanvasValue(edges.value)
  const sent = safeSendCanvasCollabEvent('canvas_clear', { opId })
  if (!sent) {
    warnCanvasSyncing('clear')
    return
  }
  trackPendingDestructiveOp({ opId, type: 'canvas_clear', nodes: prevNodes, edges: prevEdges })
  applyNodesAndEdges([], [], false)
}

function syncEdgeRunningWithNodes() {
  pauseStuckHiddenRecovery(800)
  scheduleVisibilityUpdate()
  refreshNodeLoadingMap()
}

async function checkPendingNodes(isColdStart = false) {
  try {
    const allNodes = (nodes.value as any[])
    let delayIdx = 0
    for (const p of allNodes) {
      try {
        const nid = (p as any)?.id as string
        const typ = (p as any)?.type
        const d: any = (p as any)?.data || {}
        if (!d?.isLoading && !d?._pendingResume) continue
        // 错开每个节点的恢复时机（每隔300ms），避免页面初始化时同时建立大量 SSE 连接
        const staggerDelay = delayIdx * 300
        delayIdx++
        if (typ === 'video') {
          const runId = String(d?.videoGenRunId || '')
          if (runId) {
            setTimeout(() => { try { setEdgesRunningFor(nid, true) } catch {} ; videoApi.resume(nid, runId) }, staggerDelay)
          }
        } else if (typ === 'image') {
          const tid = String(d?.imgTaskId || '')
          const did = Number(d?.imgDbId || 0)
          if (tid || did) {
            setTimeout(() => {
              try { setEdgesRunningFor(nid, true) } catch {}
              if (tid) { imageApi.resumeByTask(nid, tid) }
              else if (did) { imageApi.resumeByDbId(nid, did) }
            }, staggerDelay)
          }
        } else if (typ === 'music') {
          const runId = String(d?.musicGenInfo?.runId || '')
          if (runId) {
            setTimeout(() => {
              try { setEdgesRunningFor(nid, true) } catch {}
              startMusicStream(nid, runId)
            }, staggerDelay)
          }
        } else if (typ === 'text' && isColdStart) {
          // LLM 任务与 HTTP 连接同生死，页面刷新后服务端已结束（chatProcess finally res.end()）
          // 方案A: 无法恢复，直接清除 isLoading
          // 方案C: 根据 llmInfo.time 判断是"中断"还是"超时"，提供更准确的提示
          const taskTime = Number(d?.llmInfo?.time || 0)
          const elapsed = taskTime ? Date.now() - taskTime : Infinity
          const TEN_MINUTES = 10 * 60 * 1000
          const msg = elapsed > TEN_MINUTES ? '生成超时，请重新生成' : '生成中断，请重新生成'
          try { updateNodeData(nid, { isLoading: false, error: { message: msg } } as any) } catch {}
          try { setEdgesRunningFor(nid, false) } catch {}
          try { safeSendCanvasCollabEvent('node_update', { id: nid, patch: { data: { isLoading: false, error: { message: msg } } } }) } catch {}
        }
      } catch {}
    }
    schedulePendingRecovery([delayIdx * 300 + 200], true)
  } catch {}
}

function normalizePendingUrls(value: any): string[] {
  const urls: string[] = []
  const push = (u: any) => {
    const url = typeof u === 'string' ? u.replace(/`/g, '').trim() : ''
    if (url && !urls.includes(url)) urls.push(url)
  }
  const walk = (v: any) => {
    if (!v) return
    if (typeof v === 'string') { push(v); return }
    if (Array.isArray(v)) { v.forEach(walk); return }
    if (typeof v === 'object') {
      push(v.url)
      push(v.imageUrl)
      push(v.image_url)
      push(v.videoUrl)
      push(v.video_url)
      push(v.musicUrl)
      push(v.music_url)
      walk(v.imageUrls)
      walk(v.imgUrls)
      walk(v.musicUrls)
      walk(v.images)
    }
  }
  walk(value)
  return urls
}

function pendingErrorMessage(task: CanvasPendingTask) {
  return String(task.error || '生成失败，请稍后重试')
}

function pendingTaskTime(task: CanvasPendingTask) {
  const t = Date.parse(String((task as any)?.updatedAt || ''))
  if (!Number.isNaN(t)) return t
  const idNum = Number((task as any)?.dbId || 0)
  return Number.isFinite(idNum) ? idNum : 0
}

function dedupePendingTasks(rows: CanvasPendingTask[]) {
  const latest = new Map<string, CanvasPendingTask>()
  for (const task of rows || []) {
    const key = `${String(task?.type || '')}:${String(task?.canvasNodeId || '')}`
    if (!String(task?.type || '') || !String(task?.canvasNodeId || '')) continue
    const prev = latest.get(key)
    if (!prev || pendingTaskTime(task) >= pendingTaskTime(prev)) latest.set(key, task)
  }
  return Array.from(latest.values()).sort((a, b) => pendingTaskTime(b) - pendingTaskTime(a))
}

const processedPendingResultKeys = new Set<string>()

function buildPendingResultKey(task: CanvasPendingTask, resultUrl: string) {
  const type = String(task?.type || '').trim()
  const nodeId = String(task?.canvasNodeId || '').trim()
  const taskKey = String(task?.dbId || task?.taskId || '').trim()
  const url = String(resultUrl || '').replace(/`/g, '').trim()
  return `${type}:${nodeId}:${taskKey}:${url}`
}

function isPendingResultAlreadyApplied(task: CanvasPendingTask, d: any, resultUrl: string) {
  const url = String(resultUrl || '').replace(/`/g, '').trim()
  if (!url) return false
  const isFinal = d?.isLoading === false && Number(d?.progress || 0) === 100 && d?._pendingResume === false
  if (!isFinal) return false
  const type = String(task?.type || '')
  if (type === 'music') {
    const info = d?.musicGenInfo || {}
    const urls = Array.isArray(info.musicUrls) ? info.musicUrls : []
    return String(d?.content || '').replace(/`/g, '').trim() === url
      || String(info.musicUrl || '').replace(/`/g, '').trim() === url
      || urls.some((item: any) => String(item || '').replace(/`/g, '').trim() === url)
  }
  return String(d?.content || '').replace(/`/g, '').trim() === url
}

async function consumePendingTaskResult(task: CanvasPendingTask, resultKey: string) {
  try {
    await consumeCanvasPendingTask({
      canvasId: String(task?.canvasId || currentCanvasId.value || ''),
      type: task.type,
      dbId: task.dbId,
      taskId: task.taskId,
      canvasNodeId: task.canvasNodeId,
      resultKey,
    })
    try {
      console.debug('[canvas-pending] consume accepted', {
        canvasId: String(task?.canvasId || currentCanvasId.value || ''),
        type: task.type,
        nodeId: task.canvasNodeId,
        dbId: task.dbId,
        taskId: task.taskId,
        resultKey,
      })
    } catch {}
    return true
  } catch (error) {
    try {
      console.warn('[canvas-pending] consume failed', {
        canvasId: String(task?.canvasId || currentCanvasId.value || ''),
        type: task.type,
        nodeId: task.canvasNodeId,
        dbId: task.dbId,
        taskId: task.taskId,
        resultKey,
        error,
      })
    } catch {}
    return false
  }
}

function buildOrphanPendingNode(task: CanvasPendingTask, ordinal = 0) {
  const id = String(task?.canvasNodeId || '').trim()
  const type = String(task?.type || '') as 'image' | 'video' | 'music'
  if (!id || task.status !== 'success') return null
  if (!['image', 'video', 'music'].includes(type)) return null
  const result = task.result || {}
  const urls = normalizePendingUrls(result)
  const base = lastPoint.value || { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  const projectedBase = project(base)
  const pos = pickNonOverlappingCanvasPosition({
    base: projectedBase,
    existing: nodes.value as any[],
    ordinal,
  })
  const style = { width: '240px' }
  if (type === 'image') {
    const url = urls[0]
    if (!url) return null
    return {
      id,
      type,
      position: { x: pos.x, y: pos.y },
      style,
      data: {
        title: '生成图片',
        content: url,
        contentImages: urls.length ? urls : [url],
        primaryIndex: 0,
        isObjectUrl: false,
        isLoading: false,
        error: null,
        progress: 100,
        imgDbId: task.dbId ? Number(task.dbId) : undefined,
        imgTaskId: task.taskId || undefined,
        imgGenInfo: {
          prompt: String(result?.extend?.prompt || result?.messageInfo?.prompt || ''),
          mode: String(result?.extend?.mode || ''),
          scale: '',
          size: '',
          referenceImages: [],
          styleReferenceImages: [],
          characterReferenceImages: [],
          omniReferenceImages: [],
          refWeightIw: 1,
          styleWeightSw: 0,
          characterWeightCw: 0,
          omniWeightOw: 0,
          time: pendingTaskTime(task) || Date.now(),
        },
        multiAngle: defaultImageAngleValue(),
      },
    }
  }
  if (type === 'video') {
    const url = String(result.videoUrl || result.video_url || urls[0] || '').replace(/`/g, '').trim()
    if (!url) return null
    return {
      id,
      type,
      position: { x: pos.x, y: pos.y },
      style,
      data: {
        title: '生成视频',
        content: url,
        coverUrl: String(result.coverUrl || result.cover_url || '').replace(/`/g, '').trim(),
        isObjectUrl: false,
        isLoading: false,
        progress: 100,
        error: null,
        videoGenRunId: String(task.dbId || task.taskId || ''),
        seedanceDraftTask: buildCanvasSeedanceDraftTask(id, String(task.dbId || task.taskId || ''), { ...result, status: 'completed' }, null, String(authStore.userInfo?.id || '')),
        seedanceFinalSource: buildCanvasSeedanceFinalSource(id, result),
      },
    }
  }
  const musicUrls = normalizePendingUrls(result.musicUrls || result.musicUrl || result)
  const musicUrl = musicUrls[0]
  if (!musicUrl) return null
  return {
    id,
    type,
    position: { x: pos.x, y: pos.y },
    style,
    data: {
      title: String(result.title || '生成音乐'),
      content: musicUrl,
      isLoading: false,
      progress: 100,
      error: null,
      musicGenInfo: {
        runId: String(task.dbId || ''),
        status: 'completed',
        musicUrl,
        musicUrls,
        imageUrl: normalizePendingUrls(result.imageUrls || result.imageUrl)[0] || '',
        videoUrl: String(result.videoUrl || result.video_url || ''),
        title: String(result.title || ''),
      },
    },
  }
}

function recoverOrphanPendingTaskNode(task: CanvasPendingTask, ordinal = 0) {
  try {
    const targetId = String(task?.canvasNodeId || '').trim()
    if (!targetId) return false
    const hasDanglingEdge = (edges.value as any[]).some((e: any) => String(e?.source || '') === targetId || String(e?.target || '') === targetId)
    const status = String(task?.status || '')
    if (!hasDanglingEdge && status !== 'success') return false
    const node = buildOrphanPendingNode(task, ordinal)
    if (!node) return false
    const id = String(node.id || '')
    if (!id || findNode(id)) return false
    graph.addNodes([node] as any[])
    const addedNode = (nodes.value as any[]).find((n: any) => String(n.id || '') === id) || node
    safeSendCanvasCollabEvent('node_add', { id, node: addedNode })
    try { updateNodeInternals([id]) } catch {}
    try {
      console.warn('[canvas pending] restored orphan generated node', {
        canvasId: String(currentCanvasId.value || ''),
        id,
        type: String(task.type || ''),
        dbId: String(task.dbId || ''),
        at: new Date().toISOString(),
      })
    } catch {}
    return true
  } catch {
    return false
  }
}

let pendingRecoveryInFlight = false
let lastPendingRecoveryAt = 0
let lastPendingRecoveryCanvasId = ''
const pendingRecoveryTimers: ReturnType<typeof setTimeout>[] = []
function clearPendingRecoveryTimers() {
  while (pendingRecoveryTimers.length) {
    const timer = pendingRecoveryTimers.pop()
    if (timer) clearTimeout(timer)
  }
}
function schedulePendingRecovery(delays: number[] = [0], force = false) {
  const scheduledCanvasId = String(currentCanvasId.value || '')
  if (!scheduledCanvasId || isShareView.value) return
  for (const delay of delays) {
    const timer = setTimeout(() => {
      if (String(currentCanvasId.value || '') !== scheduledCanvasId) return
      recoverCanvasPendingTasks(force)
    }, Math.max(0, delay))
    pendingRecoveryTimers.push(timer)
  }
}

const onBeforeUnloadHandler = (event?: BeforeUnloadEvent) => {
  try { saveCanvasViewportNow() } catch {}
  try { flushActivePanelParams(true) } catch {}
  if (persistQuarantine.value && event) {
    event.preventDefault()
    event.returnValue = ''
  }
}

async function recoverCanvasPendingTasks(force = false) {
  const cid = String(currentCanvasId.value || '')
  if (!cid || isShareView.value) return
  const now = Date.now()
  if (pendingRecoveryInFlight) return
  if (!force && lastPendingRecoveryCanvasId === cid && now - lastPendingRecoveryAt < 1500) return
  pendingRecoveryInFlight = true
  lastPendingRecoveryCanvasId = cid
  lastPendingRecoveryAt = now
  try {
    const rowsRaw: any = await fetchCanvasPendingTasks({ canvasId: cid })
    const allRows: CanvasPendingTask[] = Array.isArray(rowsRaw) ? rowsRaw : (Array.isArray(rowsRaw?.data) ? rowsRaw.data : [])
    const rows = dedupePendingTasks(allRows)
    let delayIdx = 0
    let orphanCount = 0
    for (const task of rows) {
      try {
        if (String(task.canvasId || '') !== cid) continue
        const nid = String(task.canvasNodeId || '')
        if (!nid) continue
        const node = findNode(nid) as any
        if (!node) {
          orphanCount++
          if (recoverOrphanPendingTaskNode(task, orphanCount - 1)) delayIdx++
          continue
        }
        const d: any = node.data || {}
        const status = String(task.status || 'pending')
        const result = task.result || {}
        const staggerDelay = delayIdx * 300
        delayIdx++
          if (task.type === 'image') {
            const matchesCurrentTask = (!d.imgTaskId && !d.imgDbId)
              || (!!task.taskId && String(d.imgTaskId || '') === String(task.taskId))
              || (!!task.dbId && Number(d.imgDbId || 0) === Number(task.dbId))
            if (status === 'success') {
              if (!matchesCurrentTask) continue
              const urls = normalizePendingUrls(result)
              const url = urls[0] || String(d.content || d.resultUrl || '')
              if (!url) continue
              const resultKey = buildPendingResultKey(task, url)
              if (processedPendingResultKeys.has(resultKey)) {
                try { console.debug('[canvas-pending] skip already applied', { canvasId: cid, nodeId: nid, type: task.type, resultKey, reason: 'processed' }) } catch {}
                continue
              }
              if (isPendingResultAlreadyApplied(task, d, url)) {
                try { imageApi.settle(nid) } catch {}
                try { setEdgesRunningFor(nid, false) } catch {}
                processedPendingResultKeys.add(resultKey)
                try { console.debug('[canvas-pending] skip already applied', { canvasId: cid, nodeId: nid, type: task.type, resultKey, reason: 'node-final' }) } catch {}
                await consumePendingTaskResult(task, resultKey)
                continue
              }
              try { imageApi.settle(nid) } catch {}
              const patch = { title: '生成图片', content: url, contentImages: urls.length ? urls : [url], primaryIndex: 0, isObjectUrl: false, isLoading: false, error: null, progress: 100, _pendingResume: false }
            setEdgesRunningFor(nid, false)
            if (commitCanvasNodeUpdate(nid, patch, { reason: 'pending-image-result' })) {
              processedPendingResultKeys.add(resultKey)
              await consumePendingTaskResult(task, resultKey)
              try { propagateImageToConnectedImages(nid) } catch {}
            }
            } else if (status === 'failed') {
              if (!matchesCurrentTask) continue
              try { imageApi.settle(nid) } catch {}
              const patch = { isLoading: false, error: { message: pendingErrorMessage(task) }, _pendingResume: false }
            updateNodeData(nid, patch as any)
            setEdgesRunningFor(nid, false)
            safeSendCanvasCollabEvent('node_update', { id: nid, patch: { data: patch } })
            } else {
              if (!matchesCurrentTask && d.isLoading) continue
              const patch: any = { isLoading: true, error: null }
            if (task.taskId && !d.imgTaskId) patch.imgTaskId = task.taskId
            if (task.dbId && !d.imgDbId) patch.imgDbId = Number(task.dbId)
            updateNodeData(nid, patch)
            safeSendCanvasCollabEvent('node_update', { id: nid, patch: { data: patch } })
            const shouldResume = !d.isLoading || (task.taskId && String(d.imgTaskId || '') !== String(task.taskId)) || (task.dbId && Number(d.imgDbId || 0) !== Number(task.dbId))
            if (shouldResume) {
              setTimeout(() => {
                try { setEdgesRunningFor(nid, true) } catch {}
                if (task.taskId) imageApi.resumeByTask(nid, String(task.taskId))
                else if (task.dbId) imageApi.resumeByDbId(nid, Number(task.dbId))
              }, staggerDelay)
            }
          }
          } else if (task.type === 'video') {
            const matchesCurrentTask = !d.videoGenRunId || String(d.videoGenRunId || '') === String(task.dbId || '')
            if (status === 'success') {
              if (!matchesCurrentTask) continue
              const url = String(result.videoUrl || result.video_url || normalizePendingUrls(result)[0] || '').replace(/`/g, '').trim()
              const finalUrl = url || String(d.content || '').replace(/`/g, '').trim()
              if (!finalUrl) continue
              const coverUrl = String(result.coverUrl || result.cover_url || '').replace(/`/g, '').trim()
            const resultKey = buildPendingResultKey(task, finalUrl)
            if (processedPendingResultKeys.has(resultKey)) {
              try { console.debug('[canvas-pending] skip already applied', { canvasId: cid, nodeId: nid, type: task.type, resultKey, reason: 'processed' }) } catch {}
              continue
            }
            if (isPendingResultAlreadyApplied(task, d, finalUrl)) {
              try { videoApi.settle(nid, String(task.dbId || task.taskId || '')) } catch {}
              try { setEdgesRunningFor(nid, false) } catch {}
              processedPendingResultKeys.add(resultKey)
              try { console.debug('[canvas-pending] skip already applied', { canvasId: cid, nodeId: nid, type: task.type, resultKey, reason: 'node-final' }) } catch {}
              await consumePendingTaskResult(task, resultKey)
              continue
            }
            try { videoApi.settle(nid, String(task.dbId || task.taskId || '')) } catch {}
            const patch = { title: '生成视频', content: finalUrl, coverUrl, isObjectUrl: false, isLoading: false, progress: 100, error: null, _pendingResume: false,
              videoGenRunId: String(task.dbId || task.taskId || ''),
              seedanceDraftTask: buildCanvasSeedanceDraftTask(nid, String(task.dbId || task.taskId || ''), { ...result, status: 'completed' }, d.seedanceDraftTask, String(authStore.userInfo?.id || '')),
              seedanceFinalSource: buildCanvasSeedanceFinalSource(nid, result, d.seedanceFinalSource) }
            setEdgesRunningFor(nid, false)
            if (commitCanvasNodeUpdate(nid, patch, { reason: 'pending-video-result' })) {
              processedPendingResultKeys.add(resultKey)
              await consumePendingTaskResult(task, resultKey)
            }
            } else if (status === 'failed') {
              if (!matchesCurrentTask) continue
              try { videoApi.settle(nid, String(task.dbId || task.taskId || '')) } catch {}
              const patch = { isLoading: false, error: { message: pendingErrorMessage(task) }, _pendingResume: false }
            updateNodeData(nid, patch as any)
            setEdgesRunningFor(nid, false)
            safeSendCanvasCollabEvent('node_update', { id: nid, patch: { data: patch } })
            } else {
              const runId = String(task.dbId || task.taskId || '')
              if (!runId) continue
              if (!matchesCurrentTask && d.isLoading) continue
              const patch: any = { isLoading: true, error: null }
            if (!d.videoGenRunId) patch.videoGenRunId = runId
            updateNodeData(nid, patch)
            safeSendCanvasCollabEvent('node_update', { id: nid, patch: { data: patch } })
            if (!d.isLoading || String(d.videoGenRunId || '') !== runId) {
              setTimeout(() => { try { setEdgesRunningFor(nid, true) } catch {}; videoApi.resume(nid, runId) }, staggerDelay)
            }
          }
          } else if (task.type === 'music') {
            const currentInfo: any = d.musicGenInfo || {}
            const taskRunId = String(task.dbId || '')
            const matchesCurrentTask = !currentInfo.runId || !taskRunId || String(currentInfo.runId || '') === taskRunId
            if (status === 'success') {
              if (!matchesCurrentTask) continue
              const urls = normalizePendingUrls(result.musicUrls || result.musicUrl || result)
              if (!urls.length) continue
              const finalUrl = urls[0]
              const resultKey = buildPendingResultKey(task, finalUrl)
              if (processedPendingResultKeys.has(resultKey)) {
                try { console.debug('[canvas-pending] skip already applied', { canvasId: cid, nodeId: nid, type: task.type, resultKey, reason: 'processed' }) } catch {}
                continue
              }
              if (isPendingResultAlreadyApplied(task, d, finalUrl)) {
                try { clearActiveMusicRunIfCurrent(nid, taskRunId) } catch {}
                try { setEdgesRunningFor(nid, false) } catch {}
                processedPendingResultKeys.add(resultKey)
                try { console.debug('[canvas-pending] skip already applied', { canvasId: cid, nodeId: nid, type: task.type, resultKey, reason: 'node-final' }) } catch {}
                await consumePendingTaskResult(task, resultKey)
                continue
              }
              const covers = normalizePendingUrls(result.imageUrls || result.imageUrl)
              const nextInfo: any = { ...currentInfo, status: 'completed', time: currentInfo.time || Date.now() }
            if (urls.length > 1) nextInfo.musicUrls = urls
            else nextInfo.musicUrl = urls[0]
            if (covers.length > 1) nextInfo.imageUrls = covers
            else if (covers.length === 1) nextInfo.imageUrl = covers[0]
            const patch = { isLoading: false, error: null, progress: 100, musicGenInfo: nextInfo, _pendingResume: false }
              setEdgesRunningFor(nid, false)
              if (commitCanvasNodeUpdate(nid, patch, { reason: 'pending-music-result' })) {
                processedPendingResultKeys.add(resultKey)
                await consumePendingTaskResult(task, resultKey)
                clearActiveMusicRunIfCurrent(nid, taskRunId)
              }
            } else if (status === 'failed') {
              if (!matchesCurrentTask) continue
              const patch = { isLoading: false, error: { message: pendingErrorMessage(task) }, musicGenInfo: { ...currentInfo, status: 'failed' }, _pendingResume: false }
              updateNodeData(nid, patch as any)
              setEdgesRunningFor(nid, false)
              safeSendCanvasCollabEvent('node_update', { id: nid, patch: { data: patch } })
              clearActiveMusicRunIfCurrent(nid, taskRunId)
            } else {
              const runId = taskRunId
              if (!runId) continue
              if (!matchesCurrentTask && d.isLoading) continue
              const patch: any = { isLoading: true, error: null, musicGenInfo: { ...currentInfo, runId, status: status === 'processing' ? 'processing' : 'queued' } }
            updateNodeData(nid, patch)
            safeSendCanvasCollabEvent('node_update', { id: nid, patch: { data: patch } })
            if (!d.isLoading || String(currentInfo.runId || '') !== runId) {
              setTimeout(() => { try { setEdgesRunningFor(nid, true) } catch {}; startMusicStream(nid, runId, cid) }, staggerDelay)
            }
          }
        }
      } catch {}
    }
    if ((import.meta as any).env?.DEV && (rows.length || orphanCount)) {
      console.debug('[canvas pending] recovered', { count: rows.length, orphanCount })
    }
  } catch {}
  finally {
    pendingRecoveryInFlight = false
  }
}

let canvasLoadSeq = 0
let canvasViewportRestoreTimer: ReturnType<typeof setTimeout> | null = null

function scheduleCanvasViewportRestore(reason = 'schedule', delay = 0) {
  const cid = String(currentCanvasId.value || '')
  if (!cid) return
  if (canvasViewportRestoreDone) return
  if (canvasViewportRestoreTimer) clearTimeout(canvasViewportRestoreTimer)
  canvasViewportRestoreTimer = setTimeout(() => {
    canvasViewportRestoreTimer = null
    if (String(currentCanvasId.value || '') !== cid) return
    try { console.debug('[canvas-viewport] scheduled restore', { reason, canvasId: cid }) } catch {}
    restoreSavedCanvasViewportOrFit()
  }, Math.max(0, delay))
}

async function loadCanvasById(canvasIdRaw: any, opts: { resetConnection?: boolean; coldStart?: boolean } = {}) {
  const qid = String(canvasIdRaw || '').trim()
  const loadSeq = ++canvasLoadSeq
  pauseStuckHiddenRecovery(2500)
  isShareView.value = false
  if (!authStore.isLogin) { authStore.setLoginDialog(true); initialLoading.value = false; return }
  if (opts.resetConnection) {
    try { closeCollabStream() } catch {}
  }
  clearPendingRecoveryTimers()
  try { if (canvasViewportSaveTimer) { clearTimeout(canvasViewportSaveTimer); canvasViewportSaveTimer = null } } catch {}
  try { if (canvasViewportRestoreTimer) { clearTimeout(canvasViewportRestoreTimer); canvasViewportRestoreTimer = null } } catch {}
  clearPostDeleteQuarantineChecks()
  shareError.value = false
  persistQuarantine.value = null
  lastServerObservedAt.value = null
  lastServerObservedCounts.value = null
  lastSnapshotSavedAt.value = null
  lastSnapshotCounts.value = null
  lastSnapshotSaveStages.value = null
  pendingPersistNodeIds.value = new Set()
  serverObservedNodeIds.value = new Set()
  canvasViewportRestoreDone = false
  initialLoading.value = true
  if (qid) {
    currentCanvasId.value = qid
    currentProjectId.value = null
    currentProjectName.value = ''
    projectCanvasOptions.value = []
    const isNew = (() => { const v = String(route.query?.new || '').trim().toLowerCase(); return v === '1' || v === 'true' })()
    if (isNew) { initialLoading.value = false }
    try {
      let rsp: any
      rsp = await fetchCanvasDetail({ canvasId: qid })
      if (loadSeq !== canvasLoadSeq || String(currentCanvasId.value || '') !== qid) return
      try { const tsa = rsp?.teamShareActive ?? rsp?.data?.teamShareActive; teamShareActive.value = !!tsa } catch {}
      try { const ce = rsp?.canEdit ?? rsp?.data?.canEdit; editingDisabled.value = !ce } catch {}
      try { const own = (rsp?.isOwner ?? rsp?.data?.isOwner) as any; if (typeof own !== 'undefined') isOwner.value = !!own; else { const ownerId = Number(rsp?.userId ?? rsp?.data?.userId ?? 0); isOwner.value = ownerId === Number(authStore.userInfo?.id || 0) } } catch {}
      const title = rsp?.title || rsp?.data?.title || ''
      try { snapshotUrl.value = String(rsp?.snapshotUrl ?? rsp?.data?.snapshotUrl ?? '') } catch {}
      coverSetAttempted.value = !!snapshotUrl.value
      try { teamBalanceInfo.value = (rsp?.teamBalance || rsp?.data?.teamBalance) || null } catch {}
      try { currentTeamId.value = Number(rsp?.teamId ?? rsp?.data?.teamId ?? 0) || null } catch {}
      if (title) canvasTitle.value = title
      try { canvasDescription.value = String(rsp?.description ?? rsp?.data?.description ?? '') } catch {}
      try { canvasWorkUrl.value = String(rsp?.workUrl ?? rsp?.data?.workUrl ?? '') } catch {}
      try {
        const t = rsp?.tags || rsp?.data?.tags || []
        canvasTags.value = Array.isArray(t) ? t : (typeof t === 'string' ? t.split(',') : [])
      } catch {}
      try { canvasCategory.value = String(rsp?.category ?? rsp?.data?.category ?? '') } catch {}
      // 解析画布所属项目信息（面包屑导航用）
      try {
        const projectData = rsp?.canvasProject || rsp?.data?.canvasProject
        if (projectData && projectData.id) {
          currentProjectId.value = Number(projectData.id)
          currentProjectName.value = String(projectData.name || '')
        }
      } catch {}
      // 初次加载不再使用 REST 内容还原画布，避免随后 Yjs 同步覆盖造成闪动
      // 交由协作层 synced 事件统一设置 nodes/edges 与历史快照
      try {
        if (!currentTeamId.value || !currentTeamOwnerId.value) {
          const info = await getTeamInfoAPI<any>()
          const t = (info as any)?.team || (info as any)?.data?.team || {}
          const tid = Number(((info as any)?.teamId) || ((info as any)?.data?.teamId) || t?.id || 0)
          const ownerId = Number(((info as any)?.ownerId) || ((info as any)?.data?.ownerId) || (t?.ownerId) || ((info as any)?.owner?.id) || ((info as any)?.data?.owner?.id) || 0)
          if (loadSeq !== canvasLoadSeq || String(currentCanvasId.value || '') !== qid) return
          if (tid) currentTeamId.value = tid
          if (ownerId) currentTeamOwnerId.value = ownerId
        }
      } catch {}
      try {
        if (!currentTeamId.value || !currentTeamOwnerId.value) {
          const jr = await getMyJoinedTeamsAPI<any>()
          const rows: any[] = (jr as any)?.rows || (jr as any)?.data?.rows || []
          const first = rows[0] || {}
          const tid = Number(first.teamId || (first.team?.id) || 0)
          const ownerId = Number((first.owner?.id) || (first.team?.ownerId) || 0)
          if (loadSeq !== canvasLoadSeq || String(currentCanvasId.value || '') !== qid) return
          if (tid) currentTeamId.value = tid
          if (ownerId) currentTeamOwnerId.value = ownerId
        }
      } catch {}
      await loadProjectCanvasOptions()
    } catch {
      if (loadSeq !== canvasLoadSeq || String(currentCanvasId.value || '') !== qid) return
      projectCanvasOptions.value = []
      shareError.value = true
      applyNodesAndEdges([], [], false)
      resetHistory({ nodes: [], edges: [], ts: Date.now() } as any)
    }
  } else {
    currentCanvasId.value = null
    currentProjectId.value = null
    currentProjectName.value = ''
    projectCanvasOptions.value = []
    initialLoading.value = false
    stopCanvasQuarantineMonitor()
  }
  setTimeout(() => { if (qid && loadSeq === canvasLoadSeq && !shareError.value && String(currentCanvasId.value || '') === qid) { openCollabStream() } }, 400)
  setTimeout(() => { if (qid && loadSeq === canvasLoadSeq && !shareError.value && String(currentCanvasId.value || '') === qid) startCanvasQuarantineMonitor(qid) }, 800)
  setTimeout(() => { try { if (qid && loadSeq === canvasLoadSeq && initialLoading.value && String(currentCanvasId.value || '') === qid) initialLoading.value = false } catch {} }, 2500)
  setTimeout(() => { if (qid && loadSeq === canvasLoadSeq && String(currentCanvasId.value || '') === qid) checkPendingNodes(!!opts.coldStart) }, 1000)
  setTimeout(() => { if (qid && loadSeq === canvasLoadSeq && String(currentCanvasId.value || '') === qid) checkLatestCanvasQuarantine(qid) }, 1200)
  setTimeout(() => { if (qid && loadSeq === canvasLoadSeq && String(currentCanvasId.value || '') === qid) scheduleCanvasViewportRestore('load-canvas', 0) }, 650)
  setTimeout(() => { if (qid && loadSeq === canvasLoadSeq && String(currentCanvasId.value || '') === qid) scheduleCanvasViewportRestore('load-canvas-late', 0) }, 1400)
}

onMounted(async () => {
  try { window.addEventListener('beforeunload', onBeforeUnloadHandler) } catch {}
  try { window.addEventListener('focus', onWindowFocus) } catch {}
  try { document.addEventListener('visibilitychange', onDocumentVisibilityChange) } catch {}
  await loadCanvasById(route.query?.canvasId, { coldStart: true })
})

watch(() => route.query?.canvasId, async (next, prev) => {
  const nextId = String(next || '').trim()
  const prevId = String(prev || '').trim()
  if (nextId === prevId) return
  try { saveCanvasViewportNow('canvas-switch') } catch {}
  await loadCanvasById(nextId, { resetConnection: true, coldStart: true })
})

onUnmounted(() => {
  clearPostDeleteQuarantineChecks()
  stopCanvasQuarantineMonitor()
  try { window.removeEventListener('focus', onWindowFocus) } catch {}
  try { document.removeEventListener('visibilitychange', onDocumentVisibilityChange) } catch {}
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
})



const lastPoint = ref<{ x: number; y: number } | null>(null)
const connectingFrom = ref<{ id: string; type: 'text' | 'image' | 'video' | 'music'; handle: 'source' | 'target' } | null>(null)
const connectFromSnapshot = ref<{ id: string; type: 'text' | 'image' | 'video' | 'music'; handle: 'source' | 'target' } | null>(null)
const connectJustSucceeded = ref(false)
const onConnectRef = ref<((connection: { source: any; target: any }) => void) | null>(null)
// 模板市场
const templateGalleryVisible = ref(false)
const templateList = ref<CanvasTemplateItem[]>([])
onMounted(async () => {
  if (!authStore.isLogin) return
  try {
    const rsp = await fetchCanvasTemplateList()
    const list = 'list' in rsp ? rsp.list : rsp.data?.list
    templateList.value = Array.isArray(list) ? list : []
  } catch {
    templateList.value = []
  }
})
function openTemplateGallery() {
  if (templateList.value.length) templateGalleryVisible.value = true
}
async function onSelectTemplate(tpl: CanvasTemplateItem) {
  if (!tpl?.id) return
  templateGalleryVisible.value = false
  router.push({ path: '/canvas/preview', query: { templateId: String(tpl.id) } })
}

// 发布到模板
const publishTemplateVisible = ref(false)
function openPublishTemplateModal() {
  publishTemplateVisible.value = true
}

const {
  connectMenuVisible,
  connectMenuPos,
  connectMenuOpenedAt,
  justReleasedForConnectAt,
  connectMenuOptions,
  connectExistingTargets,
  clearConnectHover,
  updateConnectHoverAt,
  onConnectStart,
  onConnectStartLeft,
  onPaneMouseUp,
  createNodeFromConnectMenu,
  connectToExisting,
} = useCanvasConnectMenu({
  nodes,
  edges,
  edgesByTarget: edgesByTarget as any,
  findNode,
  isLockedByOther,
  t,
  onConnectRef,
  createNodeAt,
  lastPoint,
  connectingFromRef: connectingFrom,
  connectFromSnapshotRef: connectFromSnapshot,
  connectJustSucceededRef: connectJustSucceeded,
  onHoverChange: (prev, next) => {
    if (prev) { try { nodeEls.value[prev]?.classList.remove('connect-hover-target') } catch {} }
    if (next) { try { nodeEls.value[next]?.classList.add('connect-hover-target') } catch {} }
  },
})

function onCanvasMouseUp(e: MouseEvent) {
  onPaneMouseUp(e)
  scheduleMultiSelectToolbarPosition()
}

const canvasMouseDownAt = ref<{ x: number; y: number } | null>(null)
function onCanvasMouseDown(e: MouseEvent) {
  canvasMouseDownAt.value = { x: e.clientX, y: e.clientY }
  const target = e.target as Element | null
  const nodeEl = target?.closest?.('.vue-flow__node')
  if (!nodeEl || e.metaKey || e.ctrlKey || e.shiftKey) clearPlainNodeClickSelection()
}

function onRootCanvasClick(e: MouseEvent) {
  const start = canvasMouseDownAt.value
  canvasMouseDownAt.value = null
  if (start) {
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.hypot(dx, dy) > 4) return
  }
  onCanvasClick(e)
}

const { onConnect } = useCanvasConnectEdges({
  graph,
  findNode,
  updateNodeData,
  safeSendCanvasCollabEvent,
  applyMergedPromptToTarget,
  mergeBaseImageRefs,
  edges,
  syncConnectedDataToNode,
  connectJustSucceeded,
  connectingFrom,
  clearConnectHover,
  recordEdgeAdd: undoCommands.recordEdgeAdd,
})
onConnectRef.value = onConnect


function updateLastPoint(e: MouseEvent) {
  lastPoint.value = { x: e.clientX, y: e.clientY }
  scheduleSendCursor()
  try {
    if (connectingFrom.value) updateConnectHoverAt(e.clientX, e.clientY)
    else clearConnectHover()
  } catch {}
}
const { viewportHasNodes, visibilitySyncing, scheduleVisibilityUpdate } = useCanvasViewport({
  canvasWrapRef,
  nodes,
  edges,
  viewport,
  getPinnedNodeIds: () => {
    const ids: string[] = []
    if (llmActiveNodeId.value) ids.push(String(llmActiveNodeId.value))
    if (imgActiveNodeId.value) ids.push(String(imgActiveNodeId.value))
    if (videoActiveNodeId.value) ids.push(String(videoActiveNodeId.value))
    if (musicActiveNodeId.value) ids.push(String(musicActiveNodeId.value))
    if (connectingFrom.value?.id) ids.push(String(connectingFrom.value.id))
    if (connectFromSnapshot.value?.id) ids.push(String(connectFromSnapshot.value.id))
    return ids
  },
})
const platformTools = computed(() => !authStore.userInfo?.km)
const canUsePlatformTools = () => platformTools.value && !editingDisabled.value && !isShareView.value
const userBalance = computed(() => authStore.userBalance)
const teamBalanceInfo = ref<any>(null)
let balanceRefreshTimer: ReturnType<typeof setTimeout> | null = null
function scheduleBalanceRefresh(delay = 250) {
  if (!platformTools.value) return
  if (balanceRefreshTimer) clearTimeout(balanceRefreshTimer)
  balanceRefreshTimer = setTimeout(async () => {
    balanceRefreshTimer = null
    try { await authStore.getUserBalance() } catch {}
    if (!canvasFeatures.teamBalance || !teamBalanceInfo.value || !currentCanvasId.value) return
    try {
      const rsp: any = await fetchCanvasDetail({ canvasId: String(currentCanvasId.value) })
      teamBalanceInfo.value = (rsp?.teamBalance || rsp?.data?.teamBalance) || null
    } catch {}
  }, delay)
}
const sumMjCount = computed(() => {
  const tb = teamBalanceInfo.value
  if (tb) return tb.sumDrawMjCount
  return userBalance.value.sumDrawMjCount
})
const powerTooltip = computed(() => {
  const tb = teamBalanceInfo.value
  const sum = sumMjCount.value ?? 0
  const exp = tb ? tb.expirationTime : userBalance.value.expirationTime
  const mem = tb ? tb.memberDrawMjCount : userBalance.value.memberDrawMjCount
  if (tb) {
    // 团队算力
    if (exp) {
      const base = t('canvas.toolbar.teamPowerWithExpiry', { sum, mem, exp })
      return t('canvas.toolbar.teamPowerTooltip', { sum: base })
    } else {
      return t('canvas.toolbar.teamPowerTooltip', { sum: `${sum}算力` })
    }
  } else {
    // 个人算力
    if (exp) {
      return t('canvas.toolbar.teamPowerWithExpiry', { sum, mem, exp })
    } else {
      return `${sum}算力`
    }
  }
})
const canvasTitle = ref(t('canvas.leftToolbar.untitledCanvas'))
const editingCanvasTitle = ref(false)
async function updateCanvasTitle() {
  if (isShareView.value || !currentCanvasId.value) { editingCanvasTitle.value = false; return }
  try { await fetchCanvasUpdate({ canvasId: String(currentCanvasId.value), title: canvasTitle.value }) } catch {}
  editingCanvasTitle.value = false
}

// 返回所属项目的画布列表
function handleGoProject() {
  if (!confirmLeaveWithUnsavedCanvas()) return
  // 使用 sessionStorage 存储团队 ID 和项目 ID，确保返回时能正确切换团队并选中项目
  if (currentTeamId.value) {
    sessionStorage.setItem('returnToTeamId', String(currentTeamId.value))
  }
  sessionStorage.setItem('returnToProjectId', getCanvasReturnProjectId(currentProjectId.value))
  router.push('/projects')
}

async function loadProjectCanvasOptions() {
  const teamId = Number(currentTeamId.value || 0)
  const loadSeq = ++projectCanvasLoadSeq
  if (!teamId) {
    projectCanvasOptions.value = []
    projectCanvasLoading.value = false
    return
  }

  projectCanvasLoading.value = true
  try {
    const res: any = await fetchCanvasListByTeam({ teamId, page: 1, size: 100 })
    if (loadSeq !== projectCanvasLoadSeq) return
    const rows = res?.rows || res?.data?.rows || res?.data?.list || res?.list || []
    const filtered = filterProjectCanvasOptions(Array.isArray(rows) ? rows : [], currentProjectId.value)
    projectCanvasOptions.value = filtered
      .map((canvas: any) => {
        const canvasId = String(canvas?.canvasId || canvas?.id || '')
        if (!canvasId) return null
        return {
          canvasId,
          title: String(canvas?.title || t('canvas.leftToolbar.untitledCanvas') || '未命名画布'),
          updatedAt: canvas?.updatedAt ? String(canvas.updatedAt) : undefined,
          snapshotUrl: canvas?.snapshotUrl ? String(canvas.snapshotUrl) : undefined,
          canvasProjectId: canvas?.canvasProjectId == null ? null : Number(canvas.canvasProjectId),
        }
      })
      .filter(item => item !== null)
  } catch {
    if (loadSeq === projectCanvasLoadSeq)
      projectCanvasOptions.value = []
  } finally {
    if (loadSeq === projectCanvasLoadSeq)
      projectCanvasLoading.value = false
  }
}

function handleSelectCanvas(canvasId: string) {
  const target = String(canvasId || '').trim()
  if (!target || target === String(currentCanvasId.value || '')) return
  if (!confirmLeaveWithUnsavedCanvas()) return
  router.push({ path: '/canvas', query: { canvasId: target } })
}

async function handleCreateCanvasFromSwitcher() {
  const teamId = Number(currentTeamId.value || 0)
  if (!teamId) return
  try {
    const cr: any = await fetchCanvasCreate({ teamId } as any)
    const canvasId = cr?.canvasId || cr?.data?.canvasId
    if (!canvasId) return
    if (currentProjectId.value) {
      await fetchMoveCanvas({ canvasId, canvasProjectId: Number(currentProjectId.value) })
    }
    await loadProjectCanvasOptions()
  } catch {}
}

function confirmLeaveWithUnsavedCanvas() {
  if (!persistQuarantine.value) return true
  return window.confirm('当前画布未保存成功，离开后可能丢失当前更改。确定要离开吗？')
}

function clearPendingEmptyDeletePersistCheck(canvasIdInput?: string) {
  const canvasId = String(canvasIdInput || '').trim()
  if (canvasId && pendingEmptyDeletePersistCheck.value?.canvasId !== canvasId) return
  pendingEmptyDeletePersistCheck.value = null
}

function canvasQuarantineKey(canvasId: string, quarantineId: string) {
  const cid = String(canvasId || '').trim()
  const qid = String(quarantineId || '').trim()
  return cid && qid ? `${cid}:${qid}` : ''
}

function pruneHandledQuarantines(now = Date.now()) {
  try {
    for (const [key, ts] of handledQuarantineKeys) {
      if (now - Number(ts || 0) > handledQuarantineTtlMs) handledQuarantineKeys.delete(key)
    }
  } catch {}
}

function rememberHandledQuarantine(canvasId: string, quarantineId: string) {
  const key = canvasQuarantineKey(canvasId, quarantineId)
  if (!key) return
  const now = Date.now()
  pruneHandledQuarantines(now)
  handledQuarantineKeys.set(key, now)
}

function isHandledQuarantine(canvasId: string, quarantineId: string) {
  const key = canvasQuarantineKey(canvasId, quarantineId)
  if (!key) return false
  pruneHandledQuarantines()
  return handledQuarantineKeys.has(key)
}

function onCanvasPersistEvent(evt: any) {
  const type = String(evt?.type || '')
  const payload = evt?.payload || {}
  if (type === 'canvas/persist:update-observed') {
    const canvasId = String(payload?.canvasId || '')
    if (!canvasId || canvasId !== String(currentCanvasId.value || '')) return true
    const nodeIds = Array.isArray(payload?.nodeIds) ? payload.nodeIds.map((id: any) => String(id || '')).filter(Boolean) : []
    serverObservedNodeIds.value = new Set(nodeIds)
    lastServerObservedAt.value = Number(payload?.observedAt || evt?.time || Date.now())
    lastServerObservedCounts.value = {
      nodes: Number(payload?.nodeCount ?? nodeIds.length),
      edges: Number(payload?.edgeCount ?? 0),
    }
    const pending = new Set(pendingPersistNodeIds.value)
    for (const id of nodeIds) {
      if (!pending.has(id)) continue
      pending.delete(id)
      try { canvasPersistence.markNodeObserved(id) } catch {}
    }
    pendingPersistNodeIds.value = pending
    try {
      console.debug('[canvas-persist] update observed', {
        canvasId,
        nodeCount: Number(payload?.nodeCount || nodeIds.length),
        edgeCount: Number(payload?.edgeCount || 0),
        baselineExpanded: !!payload?.baselineExpanded,
        pendingPersistNodeIds: Array.from(pending),
      })
    } catch {}
    recordCanvasPersistEvent({
      eventType: 'server-update-observed',
      nodeCount: Number(payload?.nodeCount ?? nodeIds.length),
      edgeCount: Number(payload?.edgeCount ?? 0),
      pendingPersistNodeIds: Array.from(pending),
      source: String(payload?.source || ''),
    })
    return true
  }
  if (type === 'canvas/persist:snapshot-saved') {
    const canvasId = String(payload?.canvasId || '')
    if (!canvasId || canvasId !== String(currentCanvasId.value || '')) return true
    clearPendingEmptyDeletePersistCheck(canvasId)
    lastServerObservedAt.value = Number(payload?.savedAt || evt?.time || Date.now())
    lastSnapshotSavedAt.value = Number(payload?.savedAt || evt?.time || Date.now())
    lastSnapshotCounts.value = {
      nodes: Number(payload?.nodeCount ?? 0),
      edges: Number(payload?.edgeCount ?? 0),
    }
    lastSnapshotSaveStages.value = payload?.saveStages && typeof payload.saveStages === 'object'
      ? payload.saveStages
      : null
    const nodeIds = Array.isArray(payload?.nodeIds) ? payload.nodeIds.map((id: any) => String(id || '')).filter(Boolean) : []
    if (nodeIds.length) {
      serverObservedNodeIds.value = new Set(nodeIds)
      lastServerObservedCounts.value = {
        nodes: Number(payload?.nodeCount ?? nodeIds.length),
        edges: Number(payload?.edgeCount ?? 0),
      }
      const pending = new Set(pendingPersistNodeIds.value)
      for (const id of nodeIds) {
        if (!pending.has(id)) continue
        pending.delete(id)
        try { canvasPersistence.markNodeObserved(id) } catch {}
      }
      pendingPersistNodeIds.value = pending
    }
    try { console.debug('[canvas-persist] snapshot saved', payload) } catch {}
    recordCanvasPersistEvent({
      eventType: 'server-snapshot-saved',
      nodeCount: Number(payload?.nodeCount ?? 0),
      edgeCount: Number(payload?.edgeCount ?? 0),
      saveStages: lastSnapshotSaveStages.value,
      savedAt: lastSnapshotSavedAt.value,
    })
    return true
  }
  if (type === 'canvas/persist:op-ack') {
    const canvasId = String(payload?.canvasId || '')
    if (!canvasId || canvasId !== String(currentCanvasId.value || '')) return true
    const opId = String(payload?.opId || '').trim()
    if (opId) {
      if (payload?.accepted === false) rollbackPendingDestructiveOp(opId, 'op-rejected')
      else clearPendingDestructiveOp(opId)
    }
    if (String(payload?.type || '') === 'node_add') {
      const nodeIds = Array.isArray(payload?.nodeIds) ? payload.nodeIds.map((id: any) => String(id || '')).filter(Boolean) : []
      const pending = new Set(pendingPersistNodeIds.value)
      for (const id of nodeIds) {
        if (!pending.has(id)) continue
        pending.delete(id)
        try { canvasPersistence.markNodeObserved(id) } catch {}
      }
      pendingPersistNodeIds.value = pending
      if (nodeIds.length) serverObservedNodeIds.value = new Set([...Array.from(serverObservedNodeIds.value), ...nodeIds])
    }
    try { console.debug('[canvas-persist] op ack', payload) } catch {}
    recordCanvasPersistEvent({
      eventType: 'server-op-ack',
      opId,
      type: String(payload?.type || ''),
      accepted: payload?.accepted !== false,
    })
    return true
  }
  if (type !== 'canvas/persist:quarantine') return false
  const canvasId = String(payload?.canvasId || '')
  if (!canvasId || canvasId !== String(currentCanvasId.value || '')) return true
  clearPendingEmptyDeletePersistCheck(canvasId)
  const quarantineId = String(payload?.quarantineId || '')
  if (isHandledQuarantine(canvasId, quarantineId)) return true
  if (persistQuarantine.value?.canvasId === canvasId && persistQuarantine.value?.quarantineId === quarantineId) {
    persistQuarantine.value = {
      ...persistQuarantine.value,
      reason: String(payload?.reason || persistQuarantine.value.reason || 'quarantine'),
      details: payload?.details || persistQuarantine.value.details || {},
    }
    return true
  }
  persistQuarantine.value = {
    canvasId,
    quarantineId,
    reason: String(payload?.reason || 'quarantine'),
    details: payload?.details || {},
  }
  recordCanvasPersistEvent({
    eventType: 'server-quarantine',
    quarantineId: String(payload?.quarantineId || ''),
    reason: String(payload?.reason || 'quarantine'),
    details: payload?.details || {},
  })
  try { ms.warning('当前画布未保存成功，请确认是否保存当前版本') } catch {}
  return true
}

async function checkLatestCanvasQuarantine(canvasIdInput = String(currentCanvasId.value || '')) {
  const canvasId = String(canvasIdInput || '').trim()
  if (!canvasId) return false
  try {
    const rsp: any = await fetchLatestCanvasQuarantine({ canvasId })
    if (String(currentCanvasId.value || '') !== canvasId) return false
    const q = rsp?.quarantine || rsp?.data?.quarantine
    if (!q?.quarantineId) return false
    const quarantineId = String(q.quarantineId || '')
    if (isHandledQuarantine(canvasId, quarantineId)) return false
    if (persistQuarantine.value?.canvasId === canvasId && persistQuarantine.value?.quarantineId === quarantineId) return true
    pendingEmptyDeletePersistCheck.value = null
    persistQuarantine.value = {
      canvasId,
      quarantineId,
      reason: String(q.reason || 'quarantine'),
      details: q.details || { currentNodeCount: q.nodeCount, currentEdgeCount: q.edgeCount },
    }
    try { ms.warning('当前画布未保存成功，请确认是否保存当前版本') } catch {}
    return true
  } catch {}
  return false
}

function stopCanvasEventsStream() {
  if (!canvasEventsSource) return
  canvasEventsSource.abort()
  canvasEventsSource = null
}

function canvasEventsUrl(canvasId: string) {
  const base = String((import.meta as any).env?.VITE_GLOB_API_URL || '').replace(/\/$/, '')
  const path = `${base}/canvas/events`
  const url = new URL(path, window.location.origin)
  url.searchParams.set('canvasId', canvasId)
  return url.toString()
}

function startCanvasEventsStream(canvasIdInput = String(currentCanvasId.value || '')) {
  const canvasId = String(canvasIdInput || '').trim()
  stopCanvasEventsStream()
  if (!canvasId || !authStore.token) return
  const source = new AbortController()
  canvasEventsSource = source
  const connect = async () => {
    try {
      const response = await fetch(canvasEventsUrl(canvasId), {
        headers: { Accept: 'text/event-stream', Authorization: `Bearer ${authStore.token}` },
        signal: source.signal,
      })
      if (response.status === 401 || response.status === 403) return
      if (!response.ok || !response.body) throw new Error('连接画布事件流失败')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      const parser = createParser(event => {
        if (event.type !== 'event' || (event.event && event.event !== 'message')) return
        try { onCanvasPersistEvent(JSON.parse(event.data)) } catch {}
      })
      try {
        while (!source.signal.aborted) {
          const { done, value } = await reader.read()
          if (done) break
          parser.feed(decoder.decode(value, { stream: true }))
        }
      } finally { reader.releaseLock() }
    } catch {}
    if (canvasEventsSource === source && !source.signal.aborted) {
      const timer = setTimeout(() => {
        source.signal.removeEventListener('abort', cancelRetry)
        if (canvasEventsSource === source && !source.signal.aborted) void connect()
      }, 3000)
      const cancelRetry = () => clearTimeout(timer)
      source.signal.addEventListener('abort', cancelRetry, { once: true })
    }
  }
  void connect()
}

function checkLatestCanvasQuarantineOnFocus() {
  const canvasId = String(currentCanvasId.value || '').trim()
  if (!canvasId || persistQuarantine.value) return
  ensureCanvasEventsStream(canvasId)
  checkLatestCanvasQuarantine(canvasId)
}

function onDocumentVisibilityChange() {
  if (typeof document !== 'undefined' && document.hidden) return
  checkLatestCanvasQuarantineOnFocus()
}

function onWindowFocus() {
  checkLatestCanvasQuarantineOnFocus()
}

function ensureCanvasEventsStream(canvasIdInput = String(currentCanvasId.value || '')) {
  const canvasId = String(canvasIdInput || '').trim()
  if (!canvasId) return
  if (!canvasEventsSource || String(currentCanvasId.value || '') !== canvasId) {
    startCanvasEventsStream(canvasId)
  }
}

function stopCanvasQuarantineMonitor() {
  stopCanvasEventsStream()
}

function startCanvasQuarantineMonitor(canvasIdInput = String(currentCanvasId.value || '')) {
  const canvasId = String(canvasIdInput || '').trim()
  if (!canvasId) return
  startCanvasEventsStream(canvasId)
  setTimeout(() => {
    if (String(currentCanvasId.value || '') !== canvasId) {
      return
    }
    if (persistQuarantine.value) return
    checkLatestCanvasQuarantine(canvasId)
  }, 1200)
}

function clearPostDeleteQuarantineChecks() {
  try {
    for (const timer of postDeleteQuarantineTimers) clearTimeout(timer)
  } catch {}
  postDeleteQuarantineTimers = []
  clearPendingEmptyDeletePersistCheck()
}

function schedulePostDeleteQuarantineCheck(reason = 'node-delete-empty') {
  const canvasId = String(currentCanvasId.value || '').trim()
  if (!canvasId) return
  clearPostDeleteQuarantineChecks()
  pendingEmptyDeletePersistCheck.value = { canvasId, reason, startedAt: Date.now() }
  try { ms.warning('正在确认空画布是否已保存') } catch {}
  postDeleteQuarantineTimers = [800, 2500, 6000].map((delay) => setTimeout(() => {
    if (String(currentCanvasId.value || '') !== canvasId || persistQuarantine.value) return
    try { console.debug('[canvas-persist] check latest quarantine after empty delete', { reason, delay, canvasId }) } catch {}
    checkLatestCanvasQuarantine(canvasId)
  }, delay))
  postDeleteQuarantineTimers.push(setTimeout(() => {
    if (String(currentCanvasId.value || '') !== canvasId || persistQuarantine.value) return
    clearPendingEmptyDeletePersistCheck(canvasId)
    try { console.debug('[canvas-persist] empty delete quarantine check ended without a pending quarantine', { canvasId, reason }) } catch {}
  }, pendingEmptyDeletePersistTimeoutMs))
}

async function confirmCurrentQuarantine() {
  const q = persistQuarantine.value
  if (!q || persistConfirming.value) return
  if (hasPendingPersistNodes()) {
    warnPendingPersist()
    return
  }
  persistConfirming.value = true
  try {
    await confirmCanvasQuarantine({
      canvasId: q.canvasId,
      quarantineId: q.quarantineId,
      confirmEmpty: q.details?.currentNodeCount !== undefined && Number(q.details.currentNodeCount) === 0,
    })
    rememberHandledQuarantine(q.canvasId, q.quarantineId)
    persistQuarantine.value = null
    pendingEmptyDeletePersistCheck.value = null
    try { ms.success('当前画布版本已保存') } catch {}
    await loadCanvasById(q.canvasId, { resetConnection: true, coldStart: true })
  } catch (e: any) {
    try { ms.error(String(e?.message || '保存当前版本失败')) } catch {}
  } finally {
    persistConfirming.value = false
  }
}

async function reloadCanonicalCanvas() {
  const cid = String(currentCanvasId.value || '')
  if (!cid) return
  const q = persistQuarantine.value
  if (q?.quarantineId) rememberHandledQuarantine(q.canvasId, q.quarantineId)
  persistQuarantine.value = null
  pendingEmptyDeletePersistCheck.value = null
  if (q?.quarantineId) {
    try {
      await dismissCanvasQuarantine({ canvasId: q.canvasId, quarantineId: q.quarantineId })
    } catch {}
  }
  loadCanvasById(cid, { resetConnection: true, coldStart: true })
}

const canvasWorkUrl = ref('') // New ref for work video URL
const canvasDescription = ref('') // New ref for canvas description

const isShareView = ref(false)
const teamShareActive = ref(false)
const sharePanelShow = ref(false)
const canvasTags = ref<string[]>([])
const canvasCategory = ref('')
const isOwner = ref(false)
// 取消成员列表：团队共享开启后默认全体成员可见
const sharePreviewActive = ref(false)
const sharePreviewId = ref('')
const sharePreviewUrl = ref('')
const sharePreviewLoading = ref(false)
function genShareId() {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,6)}`
}
async function loadPreviewShareInfo() {
  if (!currentCanvasId.value) return
  try {
    const rsp: any = await fetchCanvasShareInfo({ canvasId: String(currentCanvasId.value) })
    const active = !!(rsp?.shareActive ?? rsp?.data?.shareActive)
    const sid = String(rsp?.shareId ?? rsp?.data?.shareId ?? '')
    let surl = String(rsp?.shareUrl ?? rsp?.data?.shareUrl ?? '')
    if (!surl && sid) surl = `${location.origin}/canvas/preview?canvasId=${String(currentCanvasId.value || '')}&share=${sid}`
    sharePreviewActive.value = active
    sharePreviewId.value = sid
    sharePreviewUrl.value = surl
    sharePreviewUrl.value = surl
    // Load workUrl if available (from detail API typically, but here we might need to fetch it if not present)
    // For now, let's assume we fetch detail or update this when we load the canvas.
    // Since we are in the editor, we might need to ensure workUrl is populated.
    // Let's rely on the fact that when we load canvas data we should have it.
    // Use a separate fetch to be sure if not already available.
    try {
       const detail = await fetchCanvasDetail({ canvasId: String(currentCanvasId.value) }) as any
       if (detail.success || detail.canvasId) {
          const d = detail.data || detail
          canvasWorkUrl.value = d.workUrl || ''
          canvasDescription.value = d.description || ''
       }
    } catch {}
  } catch {}
}
async function ensureShareId(retries = 6, intervalMs = 500) {
  for (let i = 0; i < retries; i++) {
    await new Promise(r => setTimeout(r, intervalMs))
    await loadPreviewShareInfo()
    if (sharePreviewId.value || sharePreviewUrl.value) return true
  }
  return false
}
async function onTogglePreviewShare(v: boolean) {
  if (!currentCanvasId.value) return
  try {
    sharePreviewLoading.value = v
    let sidToSend = ''
    let urlToSend = ''
    if (v) {
      sidToSend = sharePreviewId.value || genShareId()
      urlToSend = sharePreviewUrl.value || `${location.origin}/canvas/preview?canvasId=${String(currentCanvasId.value || '')}&share=${sidToSend}`
    }
    const rsp: any = await updateCanvasShare({ canvasId: String(currentCanvasId.value), shareActive: v, shareId: sidToSend || undefined, shareUrl: urlToSend || undefined })
    const active = !!(rsp?.shareActive ?? rsp?.data?.shareActive ?? v)
    const sid = String(rsp?.shareId ?? rsp?.data?.shareId ?? sharePreviewId.value)
    const surl = String(rsp?.shareUrl ?? rsp?.data?.shareUrl ?? sharePreviewUrl.value)
    sharePreviewActive.value = active
    sharePreviewId.value = sid
    sharePreviewUrl.value = surl
    if (sharePreviewActive.value && !(sharePreviewId.value || sharePreviewUrl.value)) { await ensureShareId() }
  } catch {}
  sharePreviewLoading.value = false
}
// Handler for the public toggle - automatically generates share link when enabled
async function onPublicToggle(v: boolean) {
  // When enabling public, also enable share and generate link
  if (v && !sharePreviewActive.value) {
    await onTogglePreviewShare(true)
  }
}
// ========== 发布 Modal ==========
const publishModalShow = ref(false)
const publishInitialData = computed<PublishFormData>(() => ({
  title: canvasTitle.value || '未命名作品',
  description: canvasDescription.value || '',
  isPublic: sharePreviewActive.value,
  coverUrl: snapshotUrl.value || '',
  workUrl: canvasWorkUrl.value || '',
  category: canvasCategory.value || '',
  tags: [...canvasTags.value]
}))

function openPublishModal() {
  publishModalShow.value = true
  sharePanelShow.value = false
}

async function handlePublishSubmit(data: PublishFormData) {
  if (!currentCanvasId.value) return
  try {
    sharePreviewLoading.value = true

    const updateData: any = { canvasId: String(currentCanvasId.value) }

    // 更新所有字段
    canvasTitle.value = data.title
    updateData.title = data.title

    snapshotUrl.value = data.coverUrl
    updateData.snapshotUrl = data.coverUrl

    canvasDescription.value = data.description
    updateData.description = data.description

    canvasWorkUrl.value = data.workUrl
    updateData.workUrl = data.workUrl

    canvasCategory.value = data.category
    updateData.category = data.category

    canvasTags.value = [...data.tags]
    updateData.tags = data.tags

    await fetchCanvasUpdate(updateData)

    // 更新分享状态
    if (data.isPublic !== sharePreviewActive.value) {
      await onTogglePreviewShare(data.isPublic)
    }

    ms.success(t('canvas.toolbar.publishSuccess'))
    publishModalShow.value = false
  } catch (e) {
    ms.error(t('canvas.toolbar.publishFailed'))
  } finally {
    sharePreviewLoading.value = false
  }
}

function buildPreviewLink() {
  const origin = location.origin
  if (sharePreviewUrl.value) return String(sharePreviewUrl.value)
  return `${origin}/canvas/preview?canvasId=${String(currentCanvasId.value || '')}&share=${sharePreviewId.value}`
}
async function copyPreviewLink() {
  const link = buildPreviewLink()
  try { await navigator.clipboard.writeText(link); ms.success(t('canvas.leftToolbar.previewLinkCopied')) } catch {}
}
const shareError = ref(false)
const initialLoading = ref(true)
const showEmptyViewportTip = computed(() => !initialLoading.value && (nodes.value || []).length > 0 && !viewportHasNodes.value)
const editingDisabled = ref(false)
provide(modelsellSupplierEditableKey, computed(() => !initialLoading.value && !editingDisabled.value && (
  !teamShareActive.value || !currentTeamId.value || Number(currentTeamOwnerId.value) === Number(authStore.userInfo?.id)
)))
const clientId = ref(`c_${Math.random().toString(36).slice(2,8)}_${Date.now()}`)
const commentsStore = useCanvasCommentsStoreWithOut()
const collabRef = useYjsCollab({ currentCanvasId, clientId, project, updateNodeInternals, nodes, edges, shareActive: teamShareActive, editingDisabled, lastPoint, viewer: { username: String(authStore.userInfo?.username || ''), avatar: String(authStore.userInfo?.avatar || '') }, onEvent: (evt: any) => { if (onCanvasPersistEvent(evt)) return; try { commentsStore.applySseEvent(evt) } catch {} }, graph: { applyNodesAndEdges: graph.applyNodesAndEdges, addNodes: graph.addNodes, addEdges: graph.addEdges, removeNodesByIds: graph.removeNodesByIds, removeEdgeById: graph.removeEdgeById } })
collab = collabRef
const commentsVisible = ref(false)
const commentNodeIds = computed(() => nodes.value.filter(node => node.type === 'comment').map(node => String(node.id)))
const unresolvedCommentCount = computed(() => commentNodeIds.value.filter(id => commentsStore.unresolvedNodeIds.has(id)).length)

function fitViewToContent() {
  const apply = () => {
    try {
      fitView({ includeHiddenNodes: true, padding: 0.2 } as any)
    } catch {
      try { fitView() } catch {}
    }
  }
  apply()
  requestAnimationFrame(() => apply())
  setTimeout(() => apply(), 120)
  setTimeout(() => apply(), 350)
}

const CANVAS_VIEWPORT_STORAGE_PREFIX = 'rocket-canvas-viewport:'
let canvasViewportRestoreDone = false
let canvasViewportSaveTimer: ReturnType<typeof setTimeout> | null = null
let canvasViewportApplyingUntil = 0

function canvasViewportStorageKey(canvasId = String(currentCanvasId.value || '')) {
  const id = String(canvasId || '').trim()
  return id ? `${CANVAS_VIEWPORT_STORAGE_PREFIX}${id}` : ''
}

function readSavedCanvasViewport(canvasId = String(currentCanvasId.value || '')) {
  try {
    const key = canvasViewportStorageKey(canvasId)
    if (!key) return null
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    const x = Number(parsed?.x)
    const y = Number(parsed?.y)
    const zoom = Number(parsed?.zoom)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom)) return null
    if (zoom < 0.05 || zoom > 8) return null
    return { x, y, zoom }
  } catch {
    return null
  }
}

function saveCanvasViewportNow(reason = 'manual') {
  try {
    const key = canvasViewportStorageKey()
    if (!key) return
    const v = viewport.value as any
    const x = Number(v?.x)
    const y = Number(v?.y)
    const zoom = Number(v?.zoom)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom)) return
    localStorage.setItem(key, JSON.stringify({ x, y, zoom, updatedAt: Date.now() }))
    try { console.debug('[canvas-viewport] saved viewport', { reason, key, x, y, zoom }) } catch {}
  } catch {}
}

function scheduleCanvasViewportSave() {
  if (!canvasViewportRestoreDone || initialLoading.value || !currentCanvasId.value) return
  if (Date.now() < canvasViewportApplyingUntil) return
  if (canvasViewportSaveTimer) clearTimeout(canvasViewportSaveTimer)
  canvasViewportSaveTimer = setTimeout(() => {
    canvasViewportSaveTimer = null
    saveCanvasViewportNow('viewport-watch')
  }, 300)
}

function onCanvasViewportChangeEnd() {
  saveCanvasViewportNow('viewport-change-end')
}

function onCanvasPaneReady() {
  scheduleCanvasViewportRestore('pane-ready', 0)
}

function restoreSavedCanvasViewportOrFit() {
  if (canvasViewportRestoreDone) return
  canvasViewportRestoreDone = true
  canvasViewportApplyingUntil = Date.now() + 1000
  const saved = readSavedCanvasViewport()
  if (saved) {
    try { console.debug('[canvas-viewport] restore saved viewport', saved) } catch {}
    const apply = async () => {
      try {
        await setViewport(saved as any, { duration: 0 } as any)
        const current = viewport.value as any
        const dx = Math.abs(Number(current?.x || 0) - saved.x)
        const dy = Math.abs(Number(current?.y || 0) - saved.y)
        const dz = Math.abs(Number(current?.zoom || 0) - saved.zoom)
        return dx < 1 && dy < 1 && dz < 0.001
      } catch {
        return false
      }
    }
    void apply()
    requestAnimationFrame(() => { void apply() })
    setTimeout(() => { void apply() }, 80)
    setTimeout(() => { void apply() }, 250)
    return
  }
  try { console.debug('[canvas-viewport] no saved viewport, fit view') } catch {}
  fitViewToContent()
  setTimeout(() => { canvasViewportApplyingUntil = Math.max(canvasViewportApplyingUntil, Date.now() + 250) }, 0)
}

async function resolveCommentNode(nodeId: string, threadId: number | string) {
  try {
    await commentsStore.updateThread(threadId, { resolved: true })
  } catch {}
  try {
    const d = (window as any).$dialog
    if (d && d.warning) {
      d.warning({ title: t('canvas.nodes.confirmDelete'), content: t('canvas.nodes.deleteCommentWarning'), positiveText: t('canvas.nodes.deleteText'), negativeText: t('canvas.nodes.keepText'), onPositiveClick: () => { try { deleteNode(nodeId) } catch {} } })
    }
  } catch {}
}

function removeCommentNode(nodeId: string) { try { deleteNode(nodeId) } catch {} }

async function focusCommentNode(nodeId: string) {
  if (!findNode(nodeId)) return false
  const fitted = await fitView({ nodes: [nodeId], padding: 0.2, maxZoom: 1.5 }).catch(() => false)
  if (!fitted) layerFocusNode(nodeId)
  updateNodeData(nodeId, { openTrigger: Date.now() })
  return true
}

async function onLocateThread(threadId: number | string) {
  const thread = commentsStore.threads.find(item => String(item.id) === String(threadId))
  if (!thread) return
  const nodeId = 'nodeId' in thread ? thread.nodeId : undefined
  if ((typeof nodeId === 'string' || typeof nodeId === 'number') && await focusCommentNode(String(nodeId))) return
  await setCenter(Number(thread.x || 0), Number(thread.y || 0), { zoom: viewport.value.zoom, duration: 300 })
}

async function onLocateNode(nodeId: string) {
  if (await focusCommentNode(nodeId)) commentsVisible.value = false
}

function setupUndo() {
  try { undoCommands.clearUndoHistory() } catch {}
}
const remoteCursors = collabRef.remoteCursors
const nodeLocks = collabRef.nodeLocks
const collabViewers = collabRef.collabViewers
const collabSynced = (collabRef as any).synced
const collabConnected = (collabRef as any).connected
watch(nodeLocks, (next, prev) => {
  const ids: string[] = []
  const prevObj = (prev || {}) as Record<string, string>
  const nextObj = (next || {}) as Record<string, string>
  for (const id in nextObj) {
    if (nextObj[id] !== prevObj[id]) ids.push(id)
  }
  for (const id in prevObj) {
    if (!(id in nextObj)) ids.push(id)
  }
  if (ids.length) markNodeUiDirty(ids)
}, { deep: true })
watch(collabSynced, (v)=>{
  try {
    if (v) {
      pauseStuckHiddenRecovery(1200)
      setupUndo()
      graph.rebuildGraphState()
      scheduleVisibilityUpdate()
      resetHistory({ nodes: nodes.value, edges: edges.value, ts: Date.now() } as any)
      initialLoading.value = false
      scheduleCanvasViewportRestore('collab-synced', 0)
      setTimeout(() => { checkPendingNodes(false) }, 1000)
      schedulePendingRecovery([0, 1200, 3000], true)
    }
  } catch {}
}, { immediate: true })
watch([collabSynced, currentCanvasId, () => (nodes.value || []).length], ([synced, cid, nodeCount]) => {
  try {
    if (!synced || !cid || Number(nodeCount || 0) <= 0) return
    nextTick(() => {
      requestAnimationFrame(() => scheduleCanvasViewportRestore('synced-node-count', 0))
    })
  } catch {}
}, { immediate: true })
watch([nodes, edges], ([ns, es])=>{ try { const nlen = Array.isArray(ns) ? ns.length : 0; const elen = Array.isArray(es) ? es.length : 0; if (nlen > 0 || elen > 0) initialLoading.value = false } catch {} })
watch(() => nodes.value.length, syncEdgeRunningWithNodes)
watch(() => (edges.value || []).length, () => { try { scheduleVisibilityUpdate() } catch {} })
watch(viewport, () => {
  try { scheduleVisibilityUpdate() } catch {}
  try { scheduleCanvasViewportSave() } catch {}
}, { deep: true })
const netOnline = ref<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true)
function onOnline() { netOnline.value = true }
function onOffline() { netOnline.value = false }
const netWeak = ref<boolean>(false)
function setupNetInfo() {
  try {
    const c: any = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection
    if (!c) return
    const assess = () => {
      const et = String(c.effectiveType || '')
      const dl = Number(c.downlink || 0)
      netWeak.value = et.includes('2g') || et.includes('slow-2g') || dl < 0.5
    }
    assess()
    c.addEventListener?.('change', assess)
  } catch {}
}
watch([netOnline, collabConnected], ([online], [prevOnline])=>{
  try {
    if (!online) {
      ms.warning('网络已断开，联网后数据会自动同步')
    } else {
      if (prevOnline === false && online === true) {
        ms.success('连接已恢复，数据自动同步')
      }
      try { setTimeout(() => { checkPendingNodes(false) }, 300) } catch {}
    }
  } catch {}
})
watch(netWeak, (v)=>{ try { if (v) ms.warning('当前网络较弱，协作可能延时') } catch {} })
const collabViewerMap = computed(() => { const m: Record<string, any> = {}; for (const v of collabViewers.value || []) { m[String(v.id || v.clientId || '')] = v } ; return m })
function scheduleSendCursor() { collabRef.scheduleSendCursor() }
function openCollabStream() { pauseStuckHiddenRecovery(2500); collabRef.open() }
function closeCollabStream() { collabRef.close() }

let canvasDomProbeTimer: ReturnType<typeof setInterval> | null = null
const canvasDomProbeLastWarn: Record<string, number> = {}
function cssEscapeId(id: string) {
  try {
    const esc = (window as any)?.CSS?.escape
    if (typeof esc === 'function') return esc(id)
  } catch {}
  return id.replace(/["\\]/g, '\\$&')
}
function logCanvasDomProbe(kind: string, id: string, payload: any, force = false) {
  const key = `${kind}:${id}`
  const now = Date.now()
  if (!force && canvasDomProbeLastWarn[key] && now - canvasDomProbeLastWarn[key] < 60000) return
  canvasDomProbeLastWarn[key] = now
  try {
    console.warn(`[canvas-dom-probe] ${kind}`, payload)
  } catch {}
}
function buildCanvasProbeSnapshot(id: string, externalNode: any, flowNode: any, dom: Element | null) {
  const connectedEdges = (edges.value as any[])
    .filter((e: any) => String(e?.source || '') === id || String(e?.target || '') === id)
    .map((e: any) => ({
      id: String(e?.id || ''),
      source: String(e?.source || ''),
      target: String(e?.target || ''),
      hidden: !!e?.hidden,
      class: e?.class,
      animated: !!e?.animated,
    }))
  return {
    id,
    at: new Date().toISOString(),
    canvasId: String(currentCanvasId.value || ''),
    type: String(externalNode?.type || flowNode?.type || ''),
    domExists: !!dom,
    externalExists: !!externalNode,
    flowExists: !!flowNode,
    externalHidden: !!externalNode?.hidden,
    flowHidden: !!flowNode?.hidden,
    layerHidden: !!externalNode?.data?.ui?.isHidden,
    connectedEdgeCount: connectedEdges.length,
    connectedEdges,
    externalPosition: externalNode?.position,
    flowPosition: flowNode?.position,
    externalDimensions: externalNode?.dimensions,
    flowDimensions: flowNode?.dimensions,
    externalStyle: externalNode?.style,
    flowStyle: flowNode?.style,
    dataKeys: Object.keys(externalNode?.data || {}),
    flowDataKeys: Object.keys(flowNode?.data || {}),
    viewport: { ...(viewport.value || {}) },
    collabSynced: !!collabSynced?.value,
    collabConnected: !!collabConnected?.value,
    pendingRecoveryInFlight,
    lastPendingRecoveryAt,
    lastPendingRecoveryCanvasId,
    nodeCount: (nodes.value || []).length,
    edgeCount: (edges.value || []).length,
  }
}
function runCanvasDomProbe(force = false) {
  try {
    const list = Array.isArray(nodes.value) ? (nodes.value as any[]) : []
    if (!list.length) return
    for (const externalNode of list) {
      const id = String(externalNode?.id || '')
      if (!id) continue
      const flowNode = findNode(id) as any
      const dom = document.querySelector(`.vue-flow__node[data-id="${cssEscapeId(id)}"]`)
      const layerHidden = !!externalNode?.data?.ui?.isHidden
      const topHidden = !!externalNode?.hidden || !!flowNode?.hidden
      const connectedCount = (edges.value as any[]).filter((e: any) => String(e?.source || '') === id || String(e?.target || '') === id).length
      const domRect = dom ? (dom as HTMLElement).getBoundingClientRect() : null
      const stuckHidden = !!dom && !layerHidden && !topHidden && domRect && domRect.width > 0 && domRect.height > 0 && getComputedStyle(dom as HTMLElement).visibility === 'hidden'

      if (!flowNode && connectedCount > 0) {
        logCanvasDomProbe('external-node-has-edges-but-vueflow-node-missing', id, buildCanvasProbeSnapshot(id, externalNode, flowNode, dom), force)
        continue
      }
      if (stuckHidden) {
        logCanvasDomProbe('visible-node-stuck-hidden', id, buildCanvasProbeSnapshot(id, externalNode, flowNode, dom), force)
        continue
      }
      if (flowNode && !dom && !layerHidden && !topHidden && connectedCount > 0) {
        logCanvasDomProbe('vueflow-node-has-edges-but-dom-missing', id, buildCanvasProbeSnapshot(id, externalNode, flowNode, dom), force)
        continue
      }
      if (flowNode && !dom && !layerHidden && String(externalNode?.type || flowNode?.type || '') === 'image') {
        logCanvasDomProbe('image-node-dom-missing', id, buildCanvasProbeSnapshot(id, externalNode, flowNode, dom), force)
        continue
      }
      if (!layerHidden && topHidden) {
        logCanvasDomProbe('top-level-hidden-without-layer-hidden', id, buildCanvasProbeSnapshot(id, externalNode, flowNode, dom), force)
      }
    }
  } catch (err) {
    try { console.warn('[canvas-dom-probe] probe failed', err) } catch {}
  }
}
function logCanvasNodeRemoveChangeProbe(changes: any[]) {
  try {
    const arr = Array.isArray(changes) ? changes : []
    const removes = arr.filter((c: any) => c?.type === 'remove')
    if (!removes.length) return
    const active = document.activeElement as HTMLElement | null
    console.warn('[canvas-node-change-probe] remove change received', {
      at: new Date().toISOString(),
      canvasId: String(currentCanvasId.value || ''),
      removeIds: removes.map((c: any) => String(c?.id || '')).filter(Boolean),
      changes: arr,
      selectedExternalIds: (nodes.value as any[]).filter((n: any) => !!n?.selected).map((n: any) => String(n?.id || '')),
      selectedVueFlowIds: ((getSelectedNodes.value || []) as any[]).map((n: any) => String(n?.id || '')),
      activeElement: active
        ? {
            tag: active.tagName,
            className: active.className,
            id: active.id,
            text: String(active.textContent || '').slice(0, 80),
          }
        : null,
      stack: new Error('canvas node remove change stack').stack,
    })
    setTimeout(() => runCanvasDomProbe(true), 0)
    setTimeout(() => runCanvasDomProbe(true), 250)
  } catch (err) {
    try { console.warn('[canvas-node-change-probe] failed', err) } catch {}
  }
}
function startCanvasDomProbe() {
  try {
    ;(window as any).__canvasProbe = () => runCanvasDomProbe(true)
    ;(window as any).__canvasRecoverHidden = () => recoverStuckHiddenNodes('manual')
    ;(window as any).__canvasViewportProbe = () => {
      const canvasId = String(currentCanvasId.value || '')
      const key = canvasViewportStorageKey(canvasId)
      const raw = key ? localStorage.getItem(key) : null
      const snapshot = {
        canvasId,
        key,
        current: { ...((viewport.value || {}) as any) },
        saved: raw ? JSON.parse(raw) : null,
        restoreDone: canvasViewportRestoreDone,
        synced: !!collabSynced?.value,
        nodeCount: (nodes.value || []).length,
      }
      console.warn('[canvas-viewport] probe', snapshot)
      return snapshot
    }
    ;(window as any).__canvasProbeNode = (id: string) => {
      const target = String(id || '')
      const externalNode = (nodes.value as any[]).find((n: any) => String(n?.id || '') === target)
      const flowNode = findNode(target) as any
      const dom = document.querySelector(`.vue-flow__node[data-id="${cssEscapeId(target)}"]`)
      const snapshot = buildCanvasProbeSnapshot(target, externalNode, flowNode, dom)
      console.warn('[canvas-dom-probe] manual-node', snapshot)
      return snapshot
    }
  } catch {}
  if (canvasDomProbeTimer) return
  canvasDomProbeTimer = setInterval(() => runCanvasDomProbe(false), 5000)
}
function stopCanvasDomProbe() {
  if (canvasDomProbeTimer) {
    clearInterval(canvasDomProbeTimer)
    canvasDomProbeTimer = null
  }
  try { delete (window as any).__canvasProbe } catch {}
  try { delete (window as any).__canvasRecoverHidden } catch {}
  try { delete (window as any).__canvasViewportProbe } catch {}
  try { delete (window as any).__canvasProbeNode } catch {}
}
function isLockedByOther(id: string) { return collabRef.isLockedByOther(id) }
function acquireLock(id: string) { collabRef.acquireLock(id) }
function releaseLock(id: string) { collabRef.releaseLock(id) }
function getNodeRect(id: string) {
  const el = nodeEls.value[id]
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}
function uidColor(uid: string) {
  const colors = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6']
  let sum = 0; for (let i=0;i<uid.length;i++) sum += uid.charCodeAt(i)
  return colors[sum % colors.length]
}
function releaseAllMyLocks() {
  try {
    const me = String(clientId.value)
    const m = (nodeLocks.value || {}) as Record<string,string>
    for (const k in m) { if (String(m[k]) === me) { try { releaseLock(String(k)) } catch {} } }
  } catch {}
}


const noteColorMenuVisible = ref(false)
const noteColorMenuPos = ref<{ x: number; y: number } | null>(null)
const noteColorTargetId = ref<string | null>(null)
const noteColorPalettes = ['#FFF3A3','#FFDCA6','#FFC7B2','#CDECB6','#BEE3F8','#D7CCE7','#D9E3F0','#F5CFE3','#F7E7C1','#CFECE8']
const currentNoteColor = computed(() => { const id = String(noteColorTargetId.value || ''); const node = id ? (findNode(id) as any) : null; return String((node?.data?.color) || '#FFF8B3') })
const noteColorMenuAnim = ref(false)
function openNoteColorMenu(id: string) {
  try {
    const r = getNodeRect(id)
    const top = r ? (r.top - 58) : (window.innerHeight / 2 - 58)
    const left = r ? (r.left + r.width / 2 - 150) : (window.innerWidth / 2 - 150)
    noteColorMenuPos.value = { x: left, y: top }
    noteColorTargetId.value = id
    noteColorMenuVisible.value = true
    noteColorMenuAnim.value = false
    setTimeout(() => { noteColorMenuAnim.value = true }, 0)
  } catch { noteColorMenuVisible.value = true }
}
function chooseNoteColor(hex: string) {
  const id = String(noteColorTargetId.value || '')
  if (!id) { noteColorMenuVisible.value = false; return }
  updateNodeData(id, { color: hex } as any)
  try { safeSendCanvasCollabEvent('node_update', { id, patch: { data: { color: hex } } }) } catch {}
  noteColorMenuVisible.value = false
  noteColorMenuAnim.value = false
}

function updateNodeStyle(id: string, patch: Record<string, any>) {
  const idx = nodes.value.findIndex((n: any) => String((n as any)?.id || '') === id)
  if (idx < 0) return
  const prev = nodes.value[idx] as any
  const nextStyle = { ...((prev as any)?.style || {}), ...(patch || {}) }
  const nextNodes = [...(nodes.value as any[])]
  nextNodes[idx] = { ...(prev as any), style: nextStyle } as any
  graph.setNodes(normalizeCanvasNodesForRender(nextNodes) as any)
  try { updateNodeInternals([id]) } catch {}
  try { scheduleVisibilityUpdate() } catch {}
  try { safeSendCanvasCollabEvent('node_update', { id, patch: { style: nextStyle } }) } catch {}
}

function onSelectedGroupColor(style: { backgroundColor: string; borderColor: string; borderWidth: string; borderStyle: string }) {
  const id = String((selectedGroupNode.value as any)?.id || '')
  if (!id) return
  const borderWidth = String(style.borderWidth || '2px')
  const borderStyle = String(style.borderStyle || 'solid')
  const borderColor = String(style.borderColor || '')
  updateNodeStyle(id, {
    ...style,
    background: style.backgroundColor,
    border: [borderWidth, borderStyle, borderColor].filter(Boolean).join(' '),
  })
}

function selectGroupOnly(id: string) {
  setCanvasSelection([id])
}

function setCanvasSelection(ids: string[]) {
  const idSet = new Set((Array.isArray(ids) ? ids : []).map((v) => String(v || '')).filter(Boolean))
  try {
    const currentSelected = (getSelectedNodes.value || []) as any[]
    if (currentSelected.length) removeSelectedNodes(currentSelected)
  } catch {}
  if (idSet.size) {
    try {
      const targets = Array.from(idSet).map((id) => findNode(id) || (nodes.value as any[]).find((n: any) => String((n as any)?.id || '') === id)).filter(Boolean) as any[]
      if (targets.length) addSelectedNodes(targets)
    } catch {}
  }
  let changed = false
  const nextNodes = (nodes.value as any[]).map((n: any) => {
    const nid = String((n as any)?.id || '')
    const selected = idSet.has(nid)
    if (!!(n as any)?.selected === selected) return n
    changed = true
    return { ...(n as any), selected }
  }) as any
  if (changed) graph.setNodes(normalizeCanvasNodesForRender(nextNodes))
}

function clearCanvasSelection() {
  clearPlainNodeClickSelection()
  try {
    const currentSelected = (getSelectedNodes.value || []) as any[]
    if (currentSelected.length) removeSelectedNodes(currentSelected)
  } catch {}
  let changed = false
  const nextNodes = (nodes.value as any[]).map((n: any) => {
    if (!(n as any)?.selected) return n
    changed = true
    return { ...(n as any), selected: false }
  }) as any
  if (changed) graph.setNodes(normalizeCanvasNodesForRender(nextNodes))
  multiSelectToolbarVisible.value = false
  multiSelectToolbarPos.value = null
}

function addCanvasSelection(id: string) {
  clearPlainNodeClickSelection()
  const currentIds = ((getSelectedNodes.value || []) as any[])
    .map((n: any) => String((n as any)?.id || ''))
    .filter(Boolean)
  setCanvasSelection(Array.from(new Set([...currentIds, id])))
}

function onShareClick() { if (isShareView.value || !isOwner.value) return; sharePanelShow.value = !sharePanelShow.value; if (sharePanelShow.value) { loadPreviewShareInfo() } }
// 已移除成员级共享开关
async function syncTeamShareToServer() {
  if (isShareView.value || !currentCanvasId.value || !isOwner.value) return
  try { await updateCanvasTeamShareAPI<any>({ canvasId: String(currentCanvasId.value), active: teamShareActive.value }) } catch {}
}
watch(teamShareActive, (v)=>{ if (isShareView.value || !currentCanvasId.value) return; syncTeamShareToServer() })

const menuVisible = ref(false)
const menuPos = ref({ x: 0, y: 0 })
const { edgeDelete, resetPanelState, onCanvasClick, deleteEdgeViaPopover } = useCanvasInteractions({
  releaseAllMyLocks,
  graph,
  llmActiveNodeId,
  llmPanelPos,
  imgActiveNodeId,
  imgPanelPos,
  videoActiveNodeId,
  videoPanelPos,
  musicActiveNodeId,
  musicPanelPos,
  menuVisible,
  nodeMenuVisible,
  noteColorMenuVisible,
  connectMenuVisible,
  connectMenuOpenedAt,
  connectingFrom,
  connectFromSnapshot,
  justReleasedForConnectAt,
  clearCanvasSelection,
  extraReset: () => {
    flushActivePanelParams(true)
    imageAngleNodeId.value = null
    imageAngleImageUrl.value = null
    // 退出焦点模式：清会话层，不动持久层 node.data.focusRefs
    focusEdit.selectedChips.value = []
    if (focusEdit.isPickingMode.value) {
      focusEdit.exitPickingMode()
    }
  },
  pushHistory,
  safeSendCanvasCollabEvent,
  getEdgeById: (id: string) => (edges.value as any[]).find((e: any) => String((e as any)?.id || '') === String(id)),
  recordEdgeRemove: undoCommands.recordEdgeRemove,
})
function onContextMenu(e: MouseEvent) {
  e.preventDefault()
  const target = e.target as HTMLElement
  const isOnControls = !!target.closest('.vue-flow__controls')
  const isOnMinimap = !!target.closest('.vue-flow__minimap')
  const isOnNode = !!target.closest('.vue-flow__node')
  const isOnEdge = !!target.closest('.vue-flow__edge')
  const isOnHandle = !!target.closest('.vue-flow__handle')
  if (isOnControls || isOnMinimap || isOnNode || isOnEdge || isOnHandle) return
  menuPos.value = { x: e.clientX, y: e.clientY }
  lastPoint.value = { x: e.clientX, y: e.clientY }
  menuVisible.value = true
}

function closeMenu() {
  menuVisible.value = false
}

function onWheel(e: WheelEvent) {
  const isCmd = e.metaKey || e.ctrlKey
  if (!isCmd) return
  e.preventDefault()
  e.stopPropagation()
  if (e.deltaY < 0) zoomIn()
  else zoomOut()
}
function createCanvasNodeId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
function createNodeAt(type: 'text' | 'image' | 'video' | 'comment' | 'note' | 'music', payload: { title?: string; content?: string; prompt?: string; threadId?: string | number; resolved?: boolean; count?: number; avatar?: string; openTrigger?: number; color?: string; voice?: boolean }, opts?: { screenPos?: { x: number; y: number }; flowPos?: { x: number; y: number }; customId?: string }) {
  const id = String(opts?.customId || createCanvasNodeId())
  const defaults = newCanvasModelDefaults(authStore.userInfo.km?.models, lastImageDefaults.value, lastVideoDefaults.value?.mode || 'veo3.1')
  // flowPos 已是 flow 坐标（调用方在同步阶段算好，避免异步漂移）；否则把屏幕坐标用 screenToFlowCoordinate 换算
  // 注意：必须用 screenToFlowCoordinate（会扣除画布容器 DOM 偏移），不能用 project（只做 viewport 变换、漏减偏移导致落点偏移）
  const base = (opts?.screenPos || lastPoint.value) || { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  const pos = opts?.flowPos || screenToFlowCoordinate({ x: base.x, y: base.y })
  const defaultStyle = (type === 'image' || type === 'video' || type === 'music') ? { width: '240px' } : (type === 'comment' ? { width: '24px', height: '24px' } : (type === 'note' ? { width: '220px', height: '160px' } : { width: '240px', height: '240px' }))
  const newNode: any = {
    id,
    type,
    position: { x: pos.x, y: pos.y },
    style: defaultStyle,
    data: {
      title: payload.title || (type === 'text' ? t('canvas.nodes.text') : type === 'image' ? t('canvas.nodes.image') : type === 'video' ? t('canvas.nodes.video') : type === 'music' ? t('canvas.nodes.music') : type === 'note' ? t('canvas.nodes.note') : t('canvas.nodes.comment')),
      content: (type === 'note') ? ((payload.content && String(payload.content).trim() !== '') ? payload.content as any : t('canvas.nodes.enterContent')) : (payload.content || ''),
      ...(type === 'note' ? { color: payload.color || '#FFF8B3' } : {}),
      ...(type === 'comment' ? { threadId: payload.threadId, resolved: !!payload.resolved, count: Number(payload.count || 0), avatar: payload.avatar || '', openTrigger: payload.openTrigger } : {}),
      ...(type === 'video' ? { videoGenInfo: { prompt: payload.prompt || '', headImage: null, tailImage: null, referenceImages: [], referenceVideos: [], shotType: 'single', promptExtend: false, audioUrl: '', mode: defaults.video, aspect: (lastVideoDefaults.value?.aspect || '16:9'), seconds: Number((lastVideoDefaults.value?.seconds ?? 15)), resolution: (lastVideoDefaults.value?.resolution || '720p'), soraVersion: (lastVideoDefaults.value?.soraVersion || 'sora-2'), soraHd: !!(lastVideoDefaults.value?.soraHd || false), videoInputType: 'reference', time: Date.now() } } : {}),
      ...(type === 'image' ? { imgGenInfo: { prompt: payload.prompt || '', ...defaults.image, referenceImages: [], styleReferenceImages: [], characterReferenceImages: [], omniReferenceImages: [], refWeightIw: 1, styleWeightSw: 0, characterWeightCw: 0, omniWeightOw: 0, time: Date.now() }, multiAngle: defaultImageAngleValue() } : {}),
      ...(type === 'text' ? { llmInfo: { prompt: payload.prompt || '', model: defaults.text, time: Date.now() } } : {}),
      ...(type === 'music' && payload.voice ? { voiceInfo: {}, musicGenInfo: {} }
        : type === 'music' ? { musicGenInfo: { title: '', prompt: payload.prompt || '', musicUrl: payload.content || '', category: t('canvas.nodes.musicCategory.modern'), modelVersion: 'v6', mv: 'chirp-hawk', time: Date.now() } } : {}),
    },
  }
  graph.addNodes([newNode] as any[])
  // 强制将新节点置顶：重新计算排除自身后的最大 zIndex，然后对 nodes.value 中新节点强制赋值
  // 目的是防止 VueFlow 内部 applyNodeChanges(add change) 或 sanitizeAllNodesEdges 覆盖刚分配的 zIndex
  try {
    const othersMaxZ = (nodes.value as any[])
      .filter((n: any) => String((n as any).id || '') !== id)
      .map((n: any) => Number((n as any).style?.zIndex ?? (n as any).zIndex ?? 0))
    const topZ = othersMaxZ.length > 0 ? Math.max(...othersMaxZ) + 1 : 2
    nodes.value = (nodes.value as any[]).map((n: any) => {
      if (String((n as any).id || '') !== id) return n
      return { ...n, zIndex: topZ, style: { ...((n as any).style || {}), zIndex: topZ } }
    }) as any
  } catch {}
  // 从 nodes.value 取出已由 addNodes 分配了最终 zIndex 的节点版本，保证协同端 Yjs 存储也携带 zIndex
  const addedNode = (nodes.value as any[]).find((n: any) => String(n.id || '') === id) || newNode
  const added = canvasPersistence.commitNodeAdd(addedNode)
  try { console.warn('[canvas-persist] node_add diagnostics', getCanvasPersistenceDiagnostics(id)) } catch {}
  recordCanvasPersistEvent({
    eventType: 'node_add',
    nodeId: id,
    reason: 'create-node',
    accepted: added,
    diagnostics: getCanvasPersistenceDiagnostics(id),
  })
  if (!added) {
    try { graph.removeNodesByIds([id]) } catch {}
    const pending = new Set(pendingPersistNodeIds.value)
    pending.delete(id)
    pendingPersistNodeIds.value = pending
    try { updateNodeInternals([id]) } catch {}
    return id
  }
  pushHistory()
  undoCommands.recordNodeAdd(addedNode)
  try {
    setTimeout(() => {
      syncConnectedDataToNode(id)
      if (type === 'comment') { try { updateNodeData(id, { openTrigger: Date.now() } as any) } catch {} }
    }, 0)
  } catch {}
  return id
}

function addTextNode() {
  const p = { x: menuPos.value.x, y: menuPos.value.y }
  createNodeAt('text', { content: t('canvas.nodes.newTextContent') }, { screenPos: p })
  closeMenu()
}
function addImageNode() {
  const p = { x: menuPos.value.x, y: menuPos.value.y }
  createNodeAt('image', { content: '' }, { screenPos: p })
  closeMenu()
}
function addVideoNode() {
  const p = { x: menuPos.value.x, y: menuPos.value.y }
  createNodeAt('video', { content: '' }, { screenPos: p })
  closeMenu()
}

function addAudioNode() {
  const p = { x: menuPos.value.x, y: menuPos.value.y }
  createNodeAt('music', { content: '' }, { screenPos: p })
  closeMenu()
}

function addNoteNode() {
  const p = { x: menuPos.value.x, y: menuPos.value.y }
  createNodeAt('note', { content: '', color: '#FFF8B3' }, { screenPos: p })
  closeMenu()
}

async function addCommentNode() {
  if (!currentCanvasId.value) { closeMenu(); return }
  const base = { x: menuPos.value.x, y: menuPos.value.y }
  const pos = project(base)
  try {
    const nid = `cm_${Date.now()}`
    const rsp: any = await commentsStore.createThread(String(currentCanvasId.value), pos.x, pos.y, nid)
    const threadId = (rsp?.id ?? rsp?.threadId ?? rsp?.data?.id ?? rsp?.data?.threadId) as any
    createNodeAt('comment', { threadId, resolved: false, count: 0, avatar: String(authStore.userInfo?.avatar || ''), openTrigger: Date.now() }, { screenPos: base, customId: nid })
  } finally { closeMenu() }
}

function addImageNodeCenter() {
  const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  createNodeAt('image', { content: '' }, { screenPos: center })
}

function addTextNodeCenter() {
  const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  createNodeAt('text', { content: t('canvas.nodes.newTextContent') }, { screenPos: center })
}

const onSeedanceFinal = createCanvasSeedanceDraftFinalHandler({
  findNode,
  getUserId: () => String(authStore.userInfo?.id || ''),
  getCanvasId: () => String(currentCanvasId.value || ''),
  createFinalNode: (sourceId, prompt) => {
    const rect = getNodeRect(sourceId)
    const screenPos = rect ? { x: rect.left + rect.width + 36, y: rect.top + 12 } : { x: window.innerWidth / 2 + 180, y: window.innerHeight / 2 }
    return createNodeAt('video', { title: '正式视频 · 1080p', content: '', prompt }, { screenPos })
  },
  updateNodeData,
  sendNodeUpdate: (id, patch) => safeSendCanvasCollabEvent('node_update', { id, patch: { data: patch } }),
  ensureObserved: id => ensureGenerationNodeObserved(id, 'video'),
  sendBuilt: videoApi.sendBuilt,
  warn: message => { try { ms.warning(message) } catch {} },
})
const onSeedanceFinalRetry = createCanvasSeedanceFinalRetryHandler({
  findNode,
  getUserId: () => String(authStore.userInfo?.id || ''),
  getCanvasId: () => String(currentCanvasId.value || ''),
  ensureObserved: id => ensureGenerationNodeObserved(id, 'video'),
  sendBuilt: videoApi.sendBuilt,
  warn: message => { try { ms.warning(message) } catch {} },
})

function addVideoNodeCenter() {
  const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  createNodeAt('video', { content: '' }, { screenPos: center })
}

function addVideoHdFlowCenter() {
  if (!canvasFeatures.videoEnhance || !canUsePlatformTools()) return
  const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  const sourcePos = { x: center.x - 220, y: center.y }
  const textPos = { x: center.x + 220, y: center.y }
  createNodeAt('video', { content: '' }, { screenPos: sourcePos })
  createNodeAt('text', { content: t('canvas.nodes.videoEnhanceGuide') }, { screenPos: textPos })
}

function getTranscriptionPrompt(type: 'image' | 'video' | 'music') {
  if (type === 'image') return t('canvas.leftToolbar.imageToTextPrompt')
  if (type === 'video') return t('canvas.leftToolbar.videoToTextPrompt')
  return t('canvas.leftToolbar.audioToTextPrompt')
}

function runConnectedTextFromFileSource(sourceId: string, sourceType: 'image' | 'video' | 'music') {
  const targets = (edges.value as any[]).filter((e: any) => String(e?.source || '') === String(sourceId)).map((e: any) => String(e?.target || ''))
  if (!targets.length) return
  for (const tid of targets) {
    const node = findNode(tid) as any
    if (!node || String((node as any)?.type || '') !== 'text') continue
    const data: any = (node as any)?.data || {}
    if (data.isLoading) continue
    const prev: any = data.llmInfo || {}
    const prompt = String(prev.prompt || '').trim() || getTranscriptionPrompt(sourceType)
    const model = String(prev.model || DEFAULT_TEXT_MODEL)
    const next = { ...prev, prompt, model, time: Date.now() }
    updateNodeData(tid, { llmInfo: next } as any)
    if (llmActiveNodeId.value === tid) llmPrompt.value = prompt
    try { safeSendCanvasCollabEvent('node_update', { id: tid, patch: { data: { llmInfo: next } } }) } catch {}
    try { llmApi.send(tid, model, prompt, String(currentCanvasId.value || '')) } catch {}
  }
}

// Crop and expansion result nodes have a toolbar even when the image panel is hidden.
const canvasImageModels = useCanvasImageModels(() => {
  const { id, km } = authStore.userInfo
  if (!authStore.isLogin || !id || !currentCanvasId.value || km?.unavailable) return ''
  return `${id}:${km?.corpId || ''}:${currentCanvasId.value}`
})
provide(canvasImageModelsKey, canvasImageModels)
const imageExpansion = computed(() => editingDisabled.value || isShareView.value ? null : resolveImageExpansion(canvasImageModels.value))

const { onDrop, onUploadImage, onImageSegment, onImageUpscale, onImageCrop, onImageExpand, uploadBlobToConfiguredStorage, onVideoHd, onUploadVideo, onUploadAudio, cleanupPollingTimers, runMediaTool, getMediaToolState } = useCanvasAssets({
  canUsePlatformTools,
  getImageExpansion: () => imageExpansion.value,
  currentCanvasId,
  route,
  nodes,
  edges,
  updateNodeData,
  updateNodeInternals,
  findNode,
  createNodeAt,
  getNodeRect,
  screenToFlowCoordinate,
  onConnect,
  propagateImageToConnectedImages,
  runConnectedTextFromFileSource,
  safeSendCanvasCollabEvent,
  commitNodeUpdate: commitCanvasNodeUpdate,
  toAccel,
  ms,
})

watch(currentCanvasId, cleanupPollingTimers, { flush: 'sync' })

const uploadingSlots = ref<Record<string, ReferenceUpload['slot']>>({})

async function uploadPanelReferences(kind: 'image' | 'video', { files, slot, limit }: ReferenceUpload) {
  const active = kind === 'image' ? imgActiveNodeId : videoActiveNodeId
  const id = active.value
  const canvasId = String(currentCanvasId.value || '')
  const loadSeq = canvasLoadSeq
  if (!id || !canvasId || uploadingSlots.value[id] || editingDisabled.value || isShareView.value || isNodeLoading(id)) return
  const key = kind === 'image' ? 'imgGenInfo' : 'videoGenInfo'
  flushNodeParams(kind, id, true)
  const initial = findNode(id)?.data?.[key]
  if (!initial) return
  const { mode, videoInputType: inputType } = initial
  const isMedia = slot === 'video' || slot === 'audio'
  if (isMedia && (kind !== 'video' || inputType === 'head-tail')) return
  const upload = (file: File) => uploadBlobToConfiguredStorage(file, file.name, canvasId)
  uploadingSlots.value[id] = slot
  try {
    const result = slot === 'video' || slot === 'audio'
      ? { slot, items: await uploadMediaReferences(slot, files, initial, limit, upload, readMediaDuration) } as const
      : { slot, urls: await uploadReferenceFiles(files, slot === 'ref' ? limit - (initial.referenceImages?.length || 0) : 1, upload) } as const
    if (loadSeq !== canvasLoadSeq || canvasId !== String(currentCanvasId.value)) return
    const node = findNode(id)
    if (!node || node.type !== kind || editingDisabled.value || isShareView.value) return
    if (isLockedByOther(id)) return ms.warning(t('canvas.leftToolbar.nodeBeingEdited'))
    const info = node.data[key]
    if (!info || info.mode !== mode || info.videoInputType !== inputType || isNodeLoading(id)
      || (isMedia && info.seedanceAdvancedEnabled !== initial.seedanceAdvancedEnabled)) {
      ms.warning('节点设置已更改，请重新选择素材')
      return
    }
    if (result.items) {
      const patch = mediaUploadPatch(node.data, result.slot, result.items, limit)
      commitCanvasNodeUpdate(id, patch, { reason: 'reference-upload' })
      if (active.value !== id) return
      if (result.slot === 'video') videoRefVideos.value = patch.videoGenInfo.referenceVideos || []
      else handleVideoReferenceAudiosUpdate(patch.videoGenInfo.referenceAudioMetas || [], true)
      return
    }
    const patch = referenceUploadPatch(kind, node.data, result.slot, result.urls, limit)
    commitCanvasNodeUpdate(id, patch, { reason: 'reference-upload' })
    if (active.value !== id) return
    if (patch.imgGenInfo) imgRefImages.value = patch.imgGenInfo.referenceImages || []
    else {
      if (slot !== 'ref') videoInputType.value = 'head-tail'
      setVideoImages(restoreVideoImages(getConnectedImageRefs(id), patch))
    }
  } catch (error) {
    if (loadSeq === canvasLoadSeq) ms.error(error instanceof Error ? error.message : t('canvas.assetManager.uploadFailed'))
  } finally {
    delete uploadingSlots.value[id]
  }
}

type ImageAngleValue = { horizontal_angle: number; vertical_angle: number; zoom: number }
const defaultImageAngleValue = (): ImageAngleValue => ({ horizontal_angle: 20, vertical_angle: 20, zoom: 5 })
function normalizeImageAngleValue(input?: Partial<ImageAngleValue> | null): ImageAngleValue {
  const base = input || {}
  const rawH = Number((base as any).horizontal_angle ?? 20)
  const rawV = Number((base as any).vertical_angle ?? 20)
  const rawZ = Number((base as any).zoom ?? 5)
  const h = ((rawH % 360) + 360) % 360
  const v = Math.max(-30, Math.min(90, rawV))
  const z = Math.max(0, Math.min(10, rawZ))
  return { horizontal_angle: Math.round(h * 10) / 10, vertical_angle: Math.round(v * 10) / 10, zoom: Math.round(z * 10) / 10 }
}

const imageAngleVisible = ref(false)
const imageAngleNodeId = ref<string | null>(null)
const imageAngleValue = ref<ImageAngleValue>(defaultImageAngleValue())
const imageAngleImageUrl = ref<string | null>(null)

const cropperVisible = ref(false)
const cropperSource = ref('')
const cropperNodeId = ref<string | null>(null)
const cropperTitle = ref('')
const cropperMode = ref<'crop' | 'expand'>('crop')
watch(imageExpansion, () => {
  if (cropperMode.value === 'expand') cropperVisible.value = false
})

const splitterVisible = ref(false)
const splitterSource = ref('')
const splitterNodeId = ref<string | null>(null)
const splitterTitle = ref('')

function openImageCropper(id: string) {
  const node = findNode(id) as any
  const data = (node?.data || {}) as any
  let src = String(data.content || '')
  if (!src) {
    const imgs = Array.isArray(data.contentImages) ? data.contentImages : []
    const idx = Number.isFinite(Number(data.primaryIndex)) ? Number(data.primaryIndex) : 0
    src = String(imgs[idx] || imgs[0] || '')
  }
  if (!src) { try { ms.warning(t('canvas.cropper.noImage')) } catch {} ; return }
  cropperNodeId.value = id
  cropperSource.value = src
  cropperTitle.value = String((node?.data || {}).title || '')
  cropperMode.value = 'crop'
  cropperVisible.value = true
}

function openImageExpander(id: string) {
  if (!imageExpansion.value) return
  const node = findNode(id) as any
  if (!node || node.data?.isLoading || node.data?.uploading) return
  const src = getImageNodeSource(node)
  if (!src) { try { ms.warning(t('canvas.cropper.noImage')) } catch {} ; return }
  cropperNodeId.value = id
  cropperSource.value = src
  cropperTitle.value = String((node?.data || {}).title || '')
  cropperMode.value = 'expand'
  cropperVisible.value = true
}

function openImageSplitter(id: string) {
  const node = findNode(id) as any
  const data = (node?.data || {}) as any
  let src = String(data.content || '')
  if (!src) {
    const imgs = Array.isArray(data.contentImages) ? data.contentImages : []
    const idx = Number.isFinite(Number(data.primaryIndex)) ? Number(data.primaryIndex) : 0
    src = String(imgs[idx] || imgs[0] || '')
  }
  if (!src) { try { ms.warning(t('canvas.nodes.noImage')) } catch {} ; return }
  splitterNodeId.value = id
  splitterSource.value = src
  splitterTitle.value = String((node?.data || {}).title || '')
  splitterVisible.value = true
}

function openRemoveWatermark(id: string) {
  if (!canUsePlatformTools()) return
  const node = findNode(id) as any
  const data = (node?.data || {}) as any
  let src = String(data.content || '')
  if (!src) {
    const imgs = Array.isArray(data.contentImages) ? data.contentImages : []
    const idx = Number.isFinite(Number(data.primaryIndex)) ? Number(data.primaryIndex) : 0
    src = String(imgs[idx] || imgs[0] || '')
  }
  if (!src) { try { ms.warning(t('canvas.nodes.noImage')) } catch {} ; return }
  watermarkModalNodeId.value = id
  watermarkModalSrc.value = src
  watermarkModalVisible.value = true
}

function getImageNodeSource(node: any) {
  const data = (node?.data || {}) as any
  let src = String(data.content || '')
  if (!src) {
    const imgs = Array.isArray(data.contentImages) ? data.contentImages : []
    const idx = Number.isFinite(Number(data.primaryIndex)) ? Number(data.primaryIndex) : 0
    src = String(imgs[idx] || imgs[0] || '')
  }
  return src
}

function openImageAnglePanel(id: string) {
  if (!canUsePlatformTools()) return
  const node = findNode(id) as any
  if (!node || String(node?.type || '') !== 'image') return
  const src = getImageNodeSource(node)
  if (!src) { try { ms.warning(t('canvas.nodes.noImage')) } catch {} ; return }
  const storedRaw = (node?.data || {}).multiAngle || (node?.data || {}).multi_angle
  const stored = normalizeImageAngleValue(storedRaw)
  imageAngleNodeId.value = id
  imageAngleValue.value = stored
  imageAngleImageUrl.value = src
  imageAngleVisible.value = true
  if (!storedRaw) {
    updateNodeData(id, { multiAngle: stored } as any)
    try { safeSendCanvasCollabEvent('node_update', { id, patch: { data: { multiAngle: stored } } }) } catch {}
  }
}

// 查找已有的下级拼图节点（通过标题判断）
function findExistingCollageNode(sourceId: string): string | null {
  const collageTitle = t('canvas.nodes.collage')
  const connected = (edges.value as any[])
    .filter(e => String(e?.source) === sourceId)
    .map(e => String(e?.target))
  for (const tid of connected) {
    const tNode = findNode(tid) as any
    if (tNode?.type === 'image' && String(tNode?.data?.title || '').includes(collageTitle)) {
      return tid
    }
  }
  return null
}

function openImageCollage(id: string) {
  const node = findNode(id) as any
  if (!node || String(node?.type || '') !== 'image') return

  const collageTitle = t('canvas.nodes.collage')

  // 新增：判断当前节点是否是拼图节点（通过标题判断）
  if (String(node?.data?.title || '').includes(collageTitle)) {
    // 收集上游图片
    const upstreamImages: string[] = []
    const sources = (edges.value as any[])
      .filter(e => String(e?.target) === id)
      .map(e => String(e?.source))
    for (const sid of sources) {
      const sNode = findNode(sid) as any
      if (sNode?.type === 'image') {
        const url = getImageNodeSource(sNode)
        if (url) upstreamImages.push(url)
      }
    }
    // 直接打开编辑弹窗
    collageInitialState.value = null
    collageImages.value = upstreamImages.length ? upstreamImages : []
    collageNodeId.value = id
    collageVisible.value = true
    return
  }

  const src = getImageNodeSource(node)
  if (!src) {
    try { ms.warning(t('canvas.nodes.noImage')) } catch {}
    return
  }

  // 需求1：检查是否已有下级拼图节点
  const existingCollageNodeId = findExistingCollageNode(id)
  if (existingCollageNodeId) {
    // 收集所有上级节点的图片
    const upstreamImages: string[] = []
    const sources = (edges.value as any[])
      .filter(e => String(e?.target) === existingCollageNodeId)
      .map(e => String(e?.source))
    for (const sid of sources) {
      const sNode = findNode(sid) as any
      if (sNode?.type === 'image') {
        const url = getImageNodeSource(sNode)
        if (url) upstreamImages.push(url)
      }
    }
    // 复用已有节点，打开编辑弹窗（需求2：始终使用初始状态）
    collageInitialState.value = null
    collageImages.value = upstreamImages.length ? upstreamImages : [src]
    collageNodeId.value = existingCollageNodeId
    collageVisible.value = true
    return
  }

  // 无下级拼图节点：创建新节点
  const rect = getNodeRect(id)
  const base = rect ? { x: rect.left + rect.width + 50, y: rect.top + 12 } : { x: window.innerWidth / 2 + 180, y: window.innerHeight / 2 }

  const newId = createNodeAt('image', { title: t('canvas.nodes.collage'), content: '' }, { screenPos: base })
  updateNodeInternals([newId])

  // Connect original to new
  try { onConnect({ source: id, target: newId } as any) } catch {}

  collageInitialState.value = null
  collageImages.value = [src]
  collageNodeId.value = newId
  collageVisible.value = true
}

async function onCollageConfirm(payload: { url: string; state: any }) {
  const { url } = payload
  const id = collageNodeId.value
  if (!id) return
  // 需求2：不再保存 collageState，每次打开都是初始状态
  commitCanvasNodeUpdate(id, { content: url, isLoading: false }, { reason: 'collage-result' })
  collageVisible.value = false
}

async function onWatermarkConfirm(payload: { areas: Array<{ x: number; y: number; w: number; h: number }>; nodeId: string; imageWidth: number; imageHeight: number }) {
  if (!canUsePlatformTools()) return
  const { areas, nodeId, imageWidth, imageHeight } = payload
  if (!nodeId || !areas.length) return
  watermarkModalVisible.value = false

  await runMediaTool(nodeId, 'image', async ({ src, canvasId, addResult }) => {
    const rsp: any = await ImgActionsApi.modifyPic({
      type: 'watermark', imageUrl: src, areas, imageWidth, imageHeight, canvasId,
    })
    const data = rsp?.data ?? rsp
    const resultUrl = data?.imageURL || data?.modifyImageUrl || data?.url
    if (!resultUrl) throw new Error('去水印失败')
    const newId = addResult(t('canvas.nodes.removeWatermark'), resultUrl)
    if (newId) commitCanvasNodeUpdate(newId, { content: resultUrl }, { reason: 'watermark-result' })
  })
}

function openImageAngleFromNodeMenu() {
  const id = String(nodeMenuNodeId.value || '')
  if (!id) return
  nodeMenuVisible.value = false
  openImageAnglePanel(id)
}

async function setImageAsCoverFromNodeMenu() {
  const id = String(nodeMenuNodeId.value || '')
  if (!id) return
  nodeMenuVisible.value = false
  const node = findNode(id) as any
  const d: any = node?.data || {}
  const imgs = Array.isArray(d.contentImages) ? d.contentImages : []
  const url = String(imgs[0] || d.content || '').trim()
  if (!url) { ms.warning(t('canvas.nodes.setAsCoverNoImage')); return }
  const cid = String(currentCanvasId.value || '')
  if (!cid) return
  try {
    snapshotUrl.value = url
    await fetchCanvasUpdate({ canvasId: cid, snapshotUrl: url })
    ms.success(t('canvas.nodes.setAsCoverSuccess'))
  } catch {
    ms.error(t('canvas.nodes.setAsCoverError'))
  }
}

function updateImageAngleValue(next: ImageAngleValue) {
  const id = String(imageAngleNodeId.value || '')
  if (!id) { imageAngleValue.value = normalizeImageAngleValue(next); return }
  const normalized = normalizeImageAngleValue(next)
  imageAngleValue.value = normalized
  updateNodeData(id, { multiAngle: normalized } as any)
  try { safeSendCanvasCollabEvent('node_update', { id, patch: { data: { multiAngle: normalized } } }) } catch {}
}

async function onImageAngleConfirm(payload: ImageAngleValue) {
  if (!canUsePlatformTools()) return
  const sourceId = String(imageAngleNodeId.value || '')
  if (!sourceId) return
  const params = normalizeImageAngleValue(payload)
  setImageAngleVisible(false)
  await runMediaTool(sourceId, 'image', async ({ src, canvasId, addResult }) => {
    const sourceInfo = { sourceId, sourceUrl: src, ...params, time: Date.now() }
    const rsp: any = await ImgActionsApi.addMultiAngle({
      image_url: src,
      horizontal_angle: params.horizontal_angle,
      vertical_angle: params.vertical_angle,
      zoom: params.zoom,
      canvasId,
    })
    const data = rsp?.data ?? rsp
    const images = Array.isArray(data?.data?.images) ? data.data.images : []
    const imgs: string[] = []
    for (const it of images) {
      const u = typeof it === 'string' ? it : (it?.url || it?.image_url || '')
      if (u) imgs.push(u)
    }
    const url = data?.imageUrl || data?.image || data?.url || imgs[0] || data?.rawImageUrl || ''
    if (!url) throw new Error('多角度生成失败')
    const newId = addResult(t('canvas.nodes.multiAngleResult'), url)
    if (!newId) return
    const next: any = {
      title: t('canvas.nodes.multiAngleResult'),
      content: url,
      contentImages: imgs.length ? imgs : undefined,
      primaryIndex: imgs.length ? 0 : undefined,
      isObjectUrl: false,
      isLoading: false,
      progress: null,
      multiAngleSource: sourceInfo,
      multiAngleResponse: data,
    }
    commitCanvasNodeUpdate(newId, next as any, { reason: 'multi-angle-result' })
    try { updateNodeInternals([newId]) } catch {}
    try { propagateImageToConnectedImages(newId) } catch {}
    try { ms.success(t('canvas.nodes.multiAngleSuccess')) } catch {}
  })
}

function setImageAngleVisible(v: boolean) {
  imageAngleVisible.value = v
  if (!v) {
    imageAngleNodeId.value = null
    imageAngleImageUrl.value = null
  }
}

function clampInt(v: any, min = 0, max = 999999) {
  const n = Math.round(Number(v || 0))
  if (!Number.isFinite(n)) return min
  return Math.max(min, Math.min(max, n))
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((b) => {
        if (b) resolve(b)
        else reject(new Error('toBlob-failed'))
      }, type, quality)
    } catch (e) {
      reject(e)
    }
  })
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image-load-failed'))
    img.src = src
  })
}

async function tryFetchBlob(url: string) {
  try {
    const rsp = await fetch(url, { mode: 'cors' })
    if (!rsp.ok) return null
    return await rsp.blob()
  } catch {
    return null
  }
}

async function onSplitConfirm(payload: ImageSplitConfirmPayload) {
  const sourceId = splitterNodeId.value
  const src = splitterSource.value
  splitterVisible.value = false
  if (!sourceId || !src) return

  const rows = clampInt(payload?.rows, 1, 20)
  const cols = clampInt(payload?.cols, 1, 20)
  const outerInset = clampInt(payload?.outerInset, 0, 99999)
  const tileInset = clampInt(payload?.tileInset, 0, 99999)
  const outputType = (payload?.outputType === 'jpeg') ? 'jpeg' : 'png'
  const mime = outputType === 'jpeg' ? 'image/jpeg' : 'image/png'
  const quality = Math.max(0.1, Math.min(1, Number(payload?.outputQuality ?? 0.9)))

  let objUrl = ''
  let img: HTMLImageElement | null = null
  try {
    const blob = await tryFetchBlob(src)
    if (blob) objUrl = URL.createObjectURL(blob)
    img = await loadImage(objUrl || src)
  } catch (e: any) {
    try { ms.error(t('canvas.split.loadFailed')) } catch {}
    try { if (objUrl) URL.revokeObjectURL(objUrl) } catch {}
    return
  }

  try {
    const sw = Number(img?.naturalWidth || 0)
    const sh = Number(img?.naturalHeight || 0)
    if (!(sw > 0 && sh > 0)) { try { ms.error(t('canvas.split.loadFailed')) } catch {} ; return }

    const innerX = outerInset
    const innerY = outerInset
    const innerW = sw - outerInset * 2
    const innerH = sh - outerInset * 2
    if (!(innerW > 2 && innerH > 2)) { try { ms.warning(t('canvas.split.invalidInset')) } catch {} ; return }

    const rect = getNodeRect(sourceId)
    const start = rect ? { x: rect.left + rect.width + 36, y: rect.top + 12 } : { x: window.innerWidth / 2 + 180, y: window.innerHeight / 2 }
    const stepX = 260
    const stepY = 260

    const ext = outputType === 'jpeg' ? 'jpg' : 'png'

    const tileW = innerW / cols
    const tileH = innerH / rows
    const createdIds: string[] = []
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = innerX + Math.round(c * tileW) + tileInset
        const y0 = innerY + Math.round(r * tileH) + tileInset
        const x1 = innerX + Math.round((c + 1) * tileW) - tileInset
        const y1 = innerY + Math.round((r + 1) * tileH) - tileInset
        const w = Math.max(0, x1 - x0)
        const h = Math.max(0, y1 - y0)
        if (!(w > 2 && h > 2)) continue

        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) continue
        ctx.drawImage(img, x0, y0, w, h, 0, 0, w, h)

        const blob = await canvasToBlob(canvas, mime, outputType === 'jpeg' ? quality : undefined)
        const title = `图片分块${r * cols + c + 1}`
        const nodeId = createNodeAt('image', { title: title, content: '' }, { screenPos: { x: start.x + c * stepX, y: start.y + r * stepY } })
        createdIds.push(nodeId)
        try { updateNodeData(nodeId, { isLoading: true, uploading: true, progress: null } as any) } catch {}
        try { updateNodeInternals([nodeId]) } catch {}
        try { safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: { isLoading: true, uploading: true, progress: null } } }) } catch {}
        try { onConnect({ source: sourceId, target: nodeId } as any) } catch {}

        let url = ''
        try {
          url = await uploadBlobToConfiguredStorage(blob, `${title}.${ext}`, String(currentCanvasId.value || ''))
        } catch {
          try { ms.warning(t('canvas.cropper.uploadFailed')) } catch {}
        }

        const splitInfo = { sourceId, sourceUrl: src, rows, cols, row: r, col: c, index: r * cols + c, outerInset, tileInset, outputType, outputQuality: quality, time: Date.now() }
        const next: any = {
          title,
          content: url || URL.createObjectURL(blob),
          isObjectUrl: !url,
          isLoading: false,
          uploading: false,
          progress: null,
          splitInfo,
        }
        try { updateNodeData(nodeId, next as any) } catch {}
        try { updateNodeInternals([nodeId]) } catch {}
        try { safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: next } }) } catch {}
      }
    }

    if (!createdIds.length) { try { ms.warning(t('canvas.split.noTiles')) } catch {} ; return }
    try { ms.success(t('canvas.split.success', { n: createdIds.length })) } catch {}
  } catch (e: any) {
    try { ms.error(t('canvas.split.failed')) } catch {}
  } finally {
    try { if (objUrl) URL.revokeObjectURL(objUrl) } catch {}
  }
}

async function onCropConfirm(payload: { blob: Blob; info: Record<string, any> }) {
  const sourceId = cropperNodeId.value
  const mode = cropperMode.value
  cropperVisible.value = false
  if (!sourceId) return
  if (mode === 'expand') {
    const result = await onImageExpand(sourceId, payload.blob, payload.info)
    if (!result || result.expansion !== imageExpansion.value) return
    const { id, refUrl, quality, ratio, expansion } = result
    void imageApi.send(id, expansion.prompt, expansion.model, ratio, quality, [refUrl], String(currentCanvasId.value || ''), {
      kmOptions: expansion.kmOptions, canvasNodeId: id,
    })
    return
  }
  await onImageCrop(sourceId, payload.blob, payload.info)
}

function createFileToTextNodes(type: 'image' | 'video' | 'music') {
  const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  const sourcePos = { x: center.x - 220, y: center.y }
  const textPos = { x: center.x + 220, y: center.y }
  const sourceId = createNodeAt(type, { content: '' }, { screenPos: sourcePos }) as any
  const textId = createNodeAt('text', { content: '' }, { screenPos: textPos }) as any
  try {
    const node = findNode(String(textId)) as any
    const prev: any = (node as any)?.data?.llmInfo || {}
    const prompt = getTranscriptionPrompt(type)
    const model = String(prev.model || DEFAULT_TEXT_MODEL)
    const next = { ...prev, prompt, model, time: Date.now() }
    updateNodeData(String(textId), { llmInfo: next } as any)
    if (llmActiveNodeId.value === String(textId)) llmPrompt.value = prompt
    safeSendCanvasCollabEvent('node_update', { id: String(textId), patch: { data: { llmInfo: next } } })
  } catch {}
  try { onConnect({ source: String(sourceId), target: String(textId) } as any) } catch {}
}

function addVideoToTextNodes() { createFileToTextNodes('video') }
function addImageToTextNodes() { createFileToTextNodes('image') }
function addAudioToTextNodes() { createFileToTextNodes('music') }

function showDevFeatureTip(feature: string) {
  try { ms.warning(t('canvas.nodes.featureInDevelopment', { feature })) } catch {}
}

function canEditAudio(id: string) {
  return !editingDisabled.value && !isShareView.value && !isLockedByOther(id)
}

const voiceScope = () => [currentCanvasId.value, canvasLoadSeq, authStore.userInfo?.id].join(':')
const voiceTasks = useCanvasVoice({
  current: (id, scope) => !canvasComponentUnmounted && scope === voiceScope() && canEditAudio(id) && !!findNode(id)?.data?.voiceInfo,
  save: (blob, filename) => uploadBlobToConfiguredStorage(blob, filename, String(currentCanvasId.value)),
  commit: (id, patch) => {
    commitCanvasNodeUpdate(id, patch, { reason: 'voice-result' })
    scheduleBalanceRefresh()
  },
  error: message => ms.error(message),
})

function editVoice(draft: VoiceDraft) {
  const id = musicActiveNodeId.value
  if (!id || !activeMusicData.value?.voiceInfo || !canEditAudio(id) || voiceTasks.pending.has(id)) return
  updateNodeData(id, { voiceInfo: draft })
  scheduleNodeParamFlush('music', id)
}

function generateVoice(draft: VoiceDraft, payload: Record<string, unknown>) {
  const id = musicActiveNodeId.value
  if (!id || !activeMusicData.value?.voiceInfo || !canEditAudio(id) || voiceTasks.pending.has(id)) return
  if (isModelsellSupplierSwitching()) return ms.warning('请等待供应商切换完成')
  ensureGenerationNodeObserved(id, 'music')
  editVoice(draft)
  flushNodeParams('music', id, true)
  void voiceTasks.generate(id, draft, payload, voiceScope())
}

async function addVoiceNodeCenter() {
  if (editingDisabled.value || isShareView.value) return
  const zoom = viewport.value?.zoom || 1
  const center = { x: window.innerWidth / 2 - 120 * zoom, y: Math.max(50, (window.innerHeight - 300) / 2 - 80 * zoom) }
  const id = createNodeAt('music', { title: t('canvas.leftToolbar.voiceNode'), voice: true }, { screenPos: center })
  // Vue Flow receives the new nodes through CanvasFlow on the next render.
  await nextTick()
  if (!findNode(id)?.data?.voiceInfo || !canEditAudio(id)) return
  flushActivePanelParams()
  resetPanelState()
  setCanvasSelection([id])
  acquireLock(id)
  musicActiveNodeId.value = id
}

function addMusicNodeCenter() {
  if (editingDisabled.value || isShareView.value) return
  const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  createNodeAt('music', { title: t('canvas.leftToolbar.audioNode'), content: '' }, { screenPos: center })
}

function addNoteNodeCenter() {
  const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  createNodeAt('note', { content: '', color: '#FFF8B3' }, { screenPos: center })
}

async function addCommentNodeCenter() {
  if (!currentCanvasId.value) return
  const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  const pos = project({ x: center.x, y: center.y })
  const nid = `cm_${Date.now()}`
  const rsp: any = await commentsStore.createThread(String(currentCanvasId.value), pos.x, pos.y, nid)
  const threadId = (rsp?.id ?? rsp?.threadId ?? rsp?.data?.id ?? rsp?.data?.threadId) as any
  createNodeAt('comment', { threadId, resolved: false, count: 0, avatar: String(authStore.userInfo?.avatar || ''), openTrigger: Date.now() }, { screenPos: center, customId: nid })
}

/* ===== Layer Panel Handlers ===== */
function layerFocusNode(id: string, duration = 300) {
  const node = findNode(id) as any
  if (!node) return
  // Use computedPosition (absolute coords) with fallback to position (relative)
  const pos = node.computedPosition || node.position || { x: 0, y: 0 }
  const x = Number(pos.x || 0)
  const y = Number(pos.y || 0)
  const w = Number(node.dimensions?.width || 120)
  const h = Number(node.dimensions?.height || 120)
  // Pan to center of node WITHOUT changing zoom using explicit zoom
  try { setCenter(x + w / 2, y + h / 2, { zoom: viewport.value.zoom, duration }) } catch {}
}

function onLayerReorder(orderedIds: string[]) {
  // Build a lookup for the new z-index values (top of list = highest z-index = frontmost layer)
  const zMap = new Map<string, number>()
  let maxZ = 1000
  for (const id of orderedIds) {
    const node = nodes.value.find((n: any) => String((n as any).id || '') === id) as any
    if (!node || node.type === 'group') continue
    zMap.set(id, maxZ--)
  }
  if (!zMap.size) return

  // Modify nodes.value directly — this is the true data source that VueFlow renders from.
  // findNode() returns VueFlow's internal derived copy; modifying it does NOT affect the DOM
  // because the internal copy is rebuilt from nodes.value on every setNodes() call.
  nodes.value = (nodes.value as any[]).map(n => {
    const id = String((n as any).id || '')
    if (!zMap.has(id)) return n
    const newZ = zMap.get(id)!
    return { ...n, zIndex: newZ, style: { ...((n as any).style || {}), zIndex: newZ } }
  }) as any

  // Persist to Yjs for collaboration & refresh
  for (const [id] of zMap.entries()) {
    const n = (nodes.value as any[]).find((x: any) => String((x as any).id || '') === id) as any
    if (!n) continue
    try { safeSendCanvasCollabEvent('node_update', { id, patch: { style: n.style } }) } catch {}
  }
}

function onLayerToggleVisibility(id: string, hidden: boolean) {
  const gnode = findNode(id) as any
  if (!gnode) return
  const ui = { ...(gnode?.data?.ui || {}), isHidden: hidden }
  updateNodeData(id, { ui })
  const idx = nodes.value.findIndex((n: any) => String(n.id || '') === id)
  if (idx >= 0) {
    const nextNodes = [...(nodes.value as any[])]
    nextNodes[idx] = { ...gnode, hidden } as any
    graph.setNodes(normalizeCanvasNodesForRender(nextNodes) as any)
  }
  try { safeSendCanvasCollabEvent('node_update', { id, patch: { data: { ui } } }) } catch {}
}


function onLayerSelectNode(id: string) {
  setCanvasSelection([id])
  // Wait for VueFlow to process the selection change, then pan
  setTimeout(() => layerFocusNode(id), 100)
}

let layerHoveredId: string | null = null
function onLayerHover(id: string | null) {
  // Remove previous hover
  if (layerHoveredId) {
    try {
      const prevEl = nodeEls.value[layerHoveredId]
      if (prevEl) {
        const wrapper = prevEl.closest('.vue-flow__node') as HTMLElement
        if (wrapper) wrapper.classList.remove('layer-hover')
      }
    } catch {}
  }
  layerHoveredId = id
  // Add new hover
  if (id) {
    try {
      const el = nodeEls.value[id]
      if (el) {
        const wrapper = el.closest('.vue-flow__node') as HTMLElement
        if (wrapper) wrapper.classList.add('layer-hover')
      }
    } catch {}
  }
}
/* ===== End Layer Panel Handlers ===== */

onMounted(async () => {
  canvasComponentUnmounted = false
  window.addEventListener('paste', handlePasteListener)
  window.addEventListener('keydown', onKeydownSpaceListener)
  window.addEventListener('keyup', onKeyupSpaceListener)
  window.addEventListener('keydown', onKeydownShortcutsListener)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  setupNetInfo()
  startCanvasDomProbe()
  startStuckHiddenNodeObserver()
  onNodesChange((changes: any) => {
    try {
      logCanvasNodeRemoveChangeProbe(changes as any[])
      graph.handleNodesChange(changes as any[])
      scheduleMultiSelectToolbarPosition()
      scheduleNodeChangeRecovery(changes as any[])
    } catch {}
  })
  onEdgesChange((changes: any) => {
    try {
      graph.handleEdgesChange(changes as any[])
      scheduleStuckHiddenNodeRecovery('edges-change')
    } catch {}
  })
})
  onNodeClick(({ event, node }) => {
    const id = String(node.id)
    const nodeType = String((node as any).type || '')

    // ── 焦点编辑坐标拾取拦截 ──
    if (focusEdit.isPickingMode.value) {
      // 只对 image 类型节点执行元素提取
      if (nodeType === 'image' && id !== focusEdit.pickingSourceNodeId.value) {
        const imageUrl = String((node as any)?.data?.content || '')
        if (imageUrl) {
          const evt = event as MouseEvent
          const nodeEl = document.querySelector(`.vue-flow__node[data-id="${id}"]`) as HTMLElement | null
          const contentEl = nodeEl?.querySelector('.node-content.image') as HTMLElement | null
          if (contentEl && evt) {
            const rect = contentEl.getBoundingClientRect()
            let relX = Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width))
            let relY = Math.max(0, Math.min(1, (evt.clientY - rect.top) / rect.height))
            const imgEl = contentEl.querySelector('img.z-10') as HTMLImageElement | null
            if (imgEl) {
              const imgRect = imgEl.getBoundingClientRect()
              if (imgRect.width > 0 && imgRect.height > 0) {
                relX = Math.max(0, Math.min(1, (evt.clientX - imgRect.left) / imgRect.width))
                relY = Math.max(0, Math.min(1, (evt.clientY - imgRect.top) / imgRect.height))
              }
            }
            focusEdit.extractAtPoint(id, imageUrl, relX, relY)
          }
	      }
	    }
	    // 拾取模式下，无论点击什么类型的节点，都拦截，不执行后续面板激活逻辑
      scheduleStuckHiddenNodeRecovery('focus-pick-node-click', [id])
	    return
	  }
    // ── 焦点编辑拦截结束 ──


    const evt = event as MouseEvent | undefined
    if (isLockedByOther(id)) { try { ms.warning(t('canvas.leftToolbar.nodeBeingEdited')) } catch {} ; return }
    try { flushActivePanelParams(true) } catch {}
    try { releaseAllMyLocks() } catch {}
    try { acquireLock(id) } catch {}
    graph.clearEdgeSelected()
    graph.setEdgesSelectedFor(id, true)
    nodeMenuVisible.value = false
    menuVisible.value = false
    const withMultiKey = !!evt && ((evt as MouseEvent).metaKey || (evt as MouseEvent).ctrlKey || (evt as MouseEvent).shiftKey)
    if (!withMultiKey && String((node as any).type || '') !== 'group') {
      setCanvasSelection([id])
    }
    rememberPlainNodeClickSelection(id, evt)
    if ((node as any).type === 'group') {
      if (!withMultiKey) {
        setCanvasSelection([id])
      }
      llmActiveNodeId.value = null
      llmPanelPos.value = null
      imgActiveNodeId.value = null
      imgPanelPos.value = null
      videoActiveNodeId.value = null
	      videoPanelPos.value = null
	      musicActiveNodeId.value = null
      scheduleStuckHiddenNodeRecovery('group-node-click', [id])
	      return
	    } else if ((node as any).type === 'text') {
      llmActiveNodeId.value = node.id
      updateLLMPanelPosition()
      const info: any = (findNode(node.id)?.data as any)?.llmInfo
      llmPrompt.value = info?.prompt || ''
      llmModel.value = info?.model || DEFAULT_TEXT_MODEL
      imgActiveNodeId.value = null
      imgPanelPos.value = null
      videoActiveNodeId.value = null
      videoPanelPos.value = null
      musicActiveNodeId.value = null
    } else if ((node as any).type === 'image') {
      _imgSwitching = true  // 切换开始：禁用 watcher 写回
      imgActiveNodeId.value = node.id
      updateImagePanelPosition()

      // 焦点编辑：清空会话层，FocusPromptInput 改读持久层 node.data.focusRefs
      focusEdit.selectedChips.value = []

      try {
        const info: any = (findNode(node.id)?.data as any)?.imgGenInfo || {}
        imgPrompt.value = info?.prompt || ''
        imgMode.value = info?.mode || lastImageDefaults.value.mode
        imgBackground.value = isSeedream55(imgMode.value) ? getSeedream55Background(info?.background) : 'auto'
        if (isSeedream55(imgMode.value) || isDolaSeedreamModel(imgMode.value)) {
          imgSize.value = info?.size || getDefaultSizeForMode(imgMode.value)
          imgScale.value = info?.scale || '1:1'
        } else if (isSeedreamImageModel(imgMode.value)) {
          imgSize.value = (info?.size as any) || (lastImageDefaults.value?.size as any) || getDefaultSizeForMode(imgMode.value)
          imgScale.value = (info?.scale as any) || (lastImageDefaults.value?.scale as any) || '16:9'
        } else if (imgMode.value === 'nano-banana-pro') {
          const validBananaSizes = ['1K', '2K', '4K']
          const savedSize = (info?.size as any) || ''
          imgSize.value = validBananaSizes.includes(savedSize) ? savedSize : '2K'
          imgScale.value = (info?.scale as any) || (lastImageDefaults.value?.scale as any) || '1:1'
        } else if (imgMode.value === 'nano-banana' || imgMode.value === 'gemini-nano-banana-2.1') {
          const validBananaSizes = ['1K', '2K', '4K']
          const savedSize = (info?.size as any) || ''
          imgSize.value = validBananaSizes.includes(savedSize) ? savedSize : '1K'
          imgScale.value = (info?.scale as any) || (lastImageDefaults.value?.scale as any) || '1:1'
        } else {
          imgScale.value = (info?.scale as any) || (lastImageDefaults.value?.scale as any) || '1:1'
        }
        imgSeedreamOptions.value = createSeedreamImageOptions(imgMode.value, isDolaSeedreamModel(imgMode.value) ? info : undefined)
        imgKmOptions.value = info.kmOptions
        imgGptImage26Options.value = createGptImage26Options(isGptImage26Model(imgMode.value) ? info.gptImage26Options : undefined)
        const prevStyleRefs = Array.isArray(info?.styleReferenceImages) ? info.styleReferenceImages : []
        const prevCharRefs = Array.isArray(info?.characterReferenceImages) ? info.characterReferenceImages : []
        const prevOmniRefs = Array.isArray(info?.omniReferenceImages) ? info.omniReferenceImages : []
        imgRefWeightIw.value = typeof info?.refWeightIw === 'number' ? info.refWeightIw : 1
        imgStyleWeightSw.value = typeof info?.styleWeightSw === 'number' ? info.styleWeightSw : 0
        imgCharWeightCw.value = typeof info?.characterWeightCw === 'number' ? info.characterWeightCw : 0
        imgOmniWeightOw.value = typeof info?.omniWeightOw === 'number' ? info.omniWeightOw : 0
        imgQuantity.value = getEffectiveImageQuantity(imgMode.value, info?.quantity)
        const conns = getConnectedImageRefs(node.id)
        const styleRefs = prevStyleRefs.slice(0, 5)
        const charRefs = prevCharRefs.slice(0, 5)
        const omniRefs = prevOmniRefs.slice(0, 1)
        const savedBaseRefs = Array.isArray(info?.referenceImages) ? info.referenceImages : []
        const baseMerged = orderConnectedRefs(conns, savedBaseRefs, uploadedImages(node.id)).filter((u: string) => !styleRefs.includes(u) && !charRefs.includes(u) && !omniRefs.includes(u))
        imgRefImages.value = baseMerged
        imgStyleRefImages.value = styleRefs
        imgCharRefImages.value = charRefs
        imgOmniRefImages.value = omniRefs
      } catch {
        imgPrompt.value = ''
        imgMode.value = lastImageDefaults.value.mode
        imgBackground.value = 'auto'
        imgSeedreamOptions.value = createSeedreamImageOptions(imgMode.value)
        imgKmOptions.value = undefined
        imgGptImage26Options.value = createGptImage26Options()
        imgScale.value = (lastImageDefaults.value?.scale as any) || '1:1'
        imgSize.value = (lastImageDefaults.value?.size as any) || getDefaultSizeForMode(imgMode.value)
        imgRefImages.value = orderConnectedRefs(getConnectedImageRefs(node.id), [])
        imgStyleRefImages.value = []
        imgCharRefImages.value = []
        imgOmniRefImages.value = []
        imgRefWeightIw.value = 1
        imgStyleWeightSw.value = 0
        imgCharWeightCw.value = 0
        imgOmniWeightOw.value = 0
        imgQuantity.value = 1
      }
      // 用 nextTick 延迟恢复：Vue 3 watch 回调是 flush:'pre'（异步），
      // 必须等 watcher 执行完毕后再恢复，否则同步恢复会在 watcher 执行前就把标志位清掉
      nextTick(() => { _imgSwitching = false })
      llmActiveNodeId.value = null
      llmPanelPos.value = null
      videoActiveNodeId.value = null
      videoPanelPos.value = null
      musicActiveNodeId.value = null
    } else if ((node as any).type === 'video') {
      activateVideoNodePanel(id, evt)
    } else if ((node as any).type === 'music') {
      const isVoice = !!node.data?.voiceInfo
      musicActiveNodeId.value = canEditAudio(id) && (isVoice || platformTools.value) ? id : null
      if (!isVoice && musicActiveNodeId.value) {
        const info: any = (findNode(node.id)?.data as any)?.musicGenInfo || {}
        musicTitle.value = info?.title || ''
        musicPrompt.value = info?.prompt || ''
        musicCategory.value = (info?.category as any) || '现代流行'
        // 新创作统一使用 v6/chirp-hawk,旧作品保留原有版本记录。
        // 旧节点持久化的 modelVersion/mv 不再回读,统一用最新默认
        musicVersion.value = 6
        musicMv.value = 'chirp-hawk'
        musicInstrumental.value = !!info?.instrumental
        musicSongMood.value = info?.songMood || ''
      }
      llmActiveNodeId.value = null
      llmPanelPos.value = null
      imgActiveNodeId.value = null
      imgPanelPos.value = null
      videoActiveNodeId.value = null
      videoPanelPos.value = null
	    }
    scheduleStuckHiddenNodeRecovery('node-click', [id])
	  })
  onPaneClick(() => {
    resetPanelState()
    clearCanvasSelection()
    clearPlainNodeClickSelection()
  })
  onPaneContextMenu((e: MouseEvent) => {
    menuPos.value = { x: e.clientX, y: e.clientY }
    lastPoint.value = { x: e.clientX, y: e.clientY }
    menuVisible.value = true
  })
  onNodeContextMenu(({ event, node }) => {
    nodeMenuNodeId.value = node.id
    nodeMenuNodeType.value = String((node as any)?.type || '')
    if (isLockedByOther(String(node.id))) { try { ms.warning(t('canvas.leftToolbar.nodeBeingEdited')) } catch {} ; return }
    nodeMenuPos.value = { x: (event as MouseEvent).clientX, y: (event as MouseEvent).clientY }
    nodeMenuVisible.value = true
  })
  const buildGroupDragItem = (groupNode: any): GroupDragItem | null => {
    const gid = String(groupNode?.id || '')
    if (!gid || String(groupNode?.type || '') !== 'group') return null
    const members = Array.isArray((groupNode as any)?.data?.members)
      ? (groupNode as any).data.members.map((m: any) => String(m || '')).filter((v: string) => !!v)
      : []
    const list: GroupDragMember[] = []
    for (const mid of members) {
      const mnode = findNode(String(mid)) as any
      if (!mnode) continue
      list.push({ id: String(mid), x: Number(mnode?.position?.x || 0), y: Number(mnode?.position?.y || 0) })
    }
    return {
      id: gid,
      startX: Number(groupNode?.position?.x || 0),
      startY: Number(groupNode?.position?.y || 0),
      members: list,
    }
  }
  onNodeDragStart(({ node }) => {
    const id = String(node.id)
    if (String(node?.type || '') !== 'group') {
      const selectedIds = ((selectedNodes.value || []) as any[])
        .map((n: any) => String((n as any)?.id || ''))
        .filter(Boolean)
      if (shouldCollapseSelectionOnNodeDragStart({
        nodeId: id,
        selectedIds,
        lastPlainNodeClickId: getRecentPlainNodeClickSelectionId(),
        explicitMultiSelectActive: false,
      })) {
        setCanvasSelection([id])
      }
    }
    isNodeDragging.value = true
    nodeDragStartPositions.set(id, { x: Number(node?.position?.x || 0), y: Number(node?.position?.y || 0) })
    multiSelectToolbarVisible.value = false
    acquireLock(id)
    if (String(node?.type || '') === 'group') {
      const currentGroupNode = (findNode(id) as any) || node
      let groupNodes = ((selectedNodes.value || []) as any[])
        .filter((n: any) => String((n as any)?.type || '') === 'group')
        .map((n: any) => (findNode(String((n as any)?.id || '')) as any) || n)
      if (!groupNodes.some((n: any) => String((n as any)?.id || '') === id)) groupNodes = [currentGroupNode]
      const groups = groupNodes.map((n: any) => buildGroupDragItem(n)).filter(Boolean) as GroupDragItem[]
      groupDragState.value = groups.length
        ? { primaryGroupId: id, primaryStartX: Number(node?.position?.x || 0), primaryStartY: Number(node?.position?.y || 0), groups }
        : null
      setCanvasSelection(groupNodes.map((n: any) => String((n as any)?.id || '')).filter(Boolean))
    } else {
      groupDragState.value = null
    }
    scheduleVisibilityUpdate()
  })
  const flushDrag = () => {
    if (dragRaf != null) { try { cancelAnimationFrame(dragRaf) } catch {} ; dragRaf = null }
    const updates = pendingGroupMembers
    pendingGroupMembers = null
    if (!updates || !updates.size) return
    const nextNodes = (nodes.value as any[]).map((n: any) => {
      const nid = String((n as any)?.id || '')
      const p = updates.get(nid)
      if (!p) return n
      return { ...(n as any), position: { x: Number(p.x || 0), y: Number(p.y || 0) } }
    }) as any
    graph.setNodes(normalizeCanvasNodesForRender(nextNodes))
    const movedIds = Array.from(updates.keys()).map((id) => String(id || '')).filter(Boolean)
    if (movedIds.length) {
      try { updateNodeInternals(movedIds) } catch {}
      try { scheduleVisibilityUpdate() } catch {}
    }
    for (const [mid, pos] of updates.entries()) {
      try { safeSendCanvasCollabEvent('node_move', { id: String(mid), x: Number(pos.x || 0), y: Number(pos.y || 0) }) } catch {}
    }
  }
  onNodeDrag(({ node }) => {
    const id = String(node.id)
    if (isLockedByOther(id)) return
    const px = Number(node?.position?.x || 0)
    const py = Number(node?.position?.y || 0)
    const g = groupDragState.value
    if (g && g.primaryGroupId === id) {
      const dx = px - g.primaryStartX
      const dy = py - g.primaryStartY
      if (dx !== 0 || dy !== 0) {
        const updates = new Map<string, { x: number; y: number }>()
        for (const group of g.groups) {
          for (const m of group.members) {
            if (isLockedByOther(String(m.id))) continue
            updates.set(String(m.id), { x: Number(m.x || 0) + dx, y: Number(m.y || 0) + dy })
          }
        }
        pendingGroupMembers = updates.size ? updates : null
      } else {
        pendingGroupMembers = null
      }
      if (dragRaf == null) {
        dragRaf = requestAnimationFrame(() => {
          dragRaf = null
          flushDrag()
        })
      }
    }
  })
  onNodeDragStop(({ node }) => {
    const id = String(node.id)
    try { flushDrag() } catch {}
    isNodeDragging.value = false
    releaseLock(id)
    try {
      const px = Number(node?.position?.x || 0)
      const py = Number(node?.position?.y || 0)
      const before = nodeDragStartPositions.get(id)
      safeSendCanvasCollabEvent('node_move', { id, x: px, y: py, immediate: true })
      if (before) undoCommands.recordNodeMove(id, before, { x: px, y: py })
    } catch {}
    nodeDragStartPositions.delete(id)
    if (groupDragState.value && groupDragState.value.primaryGroupId === id) {
      const groups = groupDragState.value.groups.slice()
      const sentGroupIds = new Set<string>([id])
      for (const group of groups) {
        try {
          const gnode = findNode(group.id) as any
          const gx = Number(gnode?.position?.x || 0)
          const gy = Number(gnode?.position?.y || 0)
          if (!sentGroupIds.has(group.id)) {
            safeSendCanvasCollabEvent('node_move', { id: group.id, x: gx, y: gy, immediate: true })
            sentGroupIds.add(group.id)
          }
        } catch {}
      }
      const finalMemberIds = Array.from(new Set(groups.flatMap((group) => group.members.map((m) => String(m.id || '')).filter(Boolean))))
      for (const mid of finalMemberIds) {
        try {
          const mnode = findNode(mid) as any
          if (!mnode) continue
          const mx = Number(mnode?.position?.x || 0)
          const my = Number(mnode?.position?.y || 0)
          safeSendCanvasCollabEvent('node_move', { id: mid, x: mx, y: my, immediate: true })
        } catch {}
      }
      for (const group of groups) {
        try { updateGroupBounds(String(group.id)) } catch {}
      }
      const memberIds = finalMemberIds
      if (memberIds.length) {
        try { updateNodeInternals(memberIds) } catch {}
      }
      groupDragState.value = null
    }
    if (String(node?.type || '') !== 'group') {
      try {
        const targetGroup = getGroupForNode(id)
        if (targetGroup) addNodeToGroup(id, String((targetGroup as any)?.id || ''))
      } catch {}
      try {
        const affected = (nodes.value as any[])
          .filter((n: any) => String((n as any)?.type || '') === 'group')
          .filter((g: any) => Array.isArray((g as any)?.data?.members) && (g as any).data.members.map((m: any) => String(m || '')).includes(id))
          .map((g: any) => String((g as any)?.id || ''))
        for (const gid of affected) updateGroupBounds(gid)
      } catch {}
	    }
	    scheduleVisibilityUpdate()
	    scheduleMultiSelectToolbarPosition()
    scheduleStuckHiddenNodeRecovery('node-drag-stop', [id])
	  })
  window.addEventListener('resize', updateLLMPanelPosition)
  window.addEventListener('resize', updateImagePanelPosition)
  window.addEventListener('resize', updateVideoPanelPosition)
  window.addEventListener('resize', scheduleVisibilityUpdate)
  window.addEventListener('resize', scheduleMultiSelectToolbarPosition)
  pushInitialSnapshot()

watch(initialLoading, (v) => {
  if (!v) {
    try {
      nextTick(() => {
        requestAnimationFrame(() => {
          if (collabSynced?.value) { try { performance.mark('canvas:paint') } catch {} ; setTimeout(() => { try { performance.mark('canvas:interactive') } catch {} }, 400) }
  })
})
    } catch {}
  }
})
onBeforeUnmount(() => {
  canvasLoadSeq++
  canvasComponentUnmounted = true
  try {
    if (resizeInternalsRaf !== null) cancelAnimationFrame(resizeInternalsRaf)
    resizeInternalsRaf = null
    pendingResizeInternalIds.clear()
    for (const timer of resizeFramePersistTimers.values()) clearTimeout(timer)
    resizeFramePersistTimers.clear()
  } catch {}
  try { saveCanvasViewportNow() } catch {}
  try { flushActivePanelParams(true) } catch {}
  window.removeEventListener('paste', handlePasteListener)
  window.removeEventListener('keydown', onKeydownSpaceListener)
  window.removeEventListener('keyup', onKeyupSpaceListener)
  window.removeEventListener('keydown', onKeydownShortcutsListener)
  window.removeEventListener('resize', updateLLMPanelPosition)
  window.removeEventListener('resize', updateImagePanelPosition)
  window.removeEventListener('resize', updateVideoPanelPosition)
  window.removeEventListener('resize', scheduleVisibilityUpdate)
  window.removeEventListener('resize', scheduleMultiSelectToolbarPosition)
  try { window.removeEventListener('beforeunload', onBeforeUnloadHandler) } catch {}
  try { stopCanvasDomProbe() } catch {}
  try { stopStuckHiddenNodeObserver() } catch {}
  try { if (stuckHiddenRecoverRaf !== null && stuckHiddenRecoverRaf > 0) cancelAnimationFrame(stuckHiddenRecoverRaf) } catch {}
  stuckHiddenRecoverRaf = null
  stuckHiddenRecoverIds = null
  stuckHiddenRecoverAll = false
  try { if (canvasViewportSaveTimer) { clearTimeout(canvasViewportSaveTimer); canvasViewportSaveTimer = null } } catch {}
  try { cleanupPollingTimers() } catch {}
  try { clearPendingRecoveryTimers() } catch {}
  try { Object.keys(paramFlushTimers).forEach((key) => { clearTimeout(paramFlushTimers[key]); delete paramFlushTimers[key] }) } catch {}
  try { if (balanceRefreshTimer) clearTimeout(balanceRefreshTimer) } catch {}
  try { cancelDragRaf() } catch {}
  try { if (multiSelectToolbarRaf != null) cancelAnimationFrame(multiSelectToolbarRaf) } catch {}
  closeCollabStream()
})

function setVideoEl(id: string, el: HTMLVideoElement | null) {
  if (!el) { try { delete videoEls[id] } catch {} ; return }
  videoEls[id] = el
}

function onVideoMouseEnter(id: string) {
  try {
    if (videoEls[id]) {
      videoEls[id]!.loop = true
      videoEls[id]!.muted = true
      videoEls[id]!.volume = 0
      try { videoEls[id]!.currentTime = Math.min(videoEls[id]!.currentTime || 0, 0.1) } catch {}
      const p = videoEls[id]!.play?.()
      if (p && typeof p.then === 'function') p.catch(() => {})
    }
  } catch {}
}

function onVideoMouseLeave(id: string) {
  try {
    if (videoEls[id]) {
      videoEls[id]!.loop = false
      videoEls[id]!.pause?.()
    }
  } catch {}
}

function onVideoLoaded(id: string, e?: Event) {
  const nodeEl = document.querySelector(`.vue-flow__node[data-id="${id}"]`) as HTMLElement | null
  const v = videoEls[id]
  const vw = Number(v?.videoWidth || 0)
  const vh = Number(v?.videoHeight || 0)
  if (!nodeEl || !vw || !vh) { updateNodeInternals([id]); scheduleStuckHiddenNodeRecovery('video-loaded', [id]); return }
  const width = nodeEl.clientWidth || 360
  const h = Math.max(120, Math.round(width * (vh / vw)))
  const idx = nodes.value.findIndex((n: any) => (n as any)?.id === id)
  if (idx >= 0) {
    const prev = nodes.value[idx]
    const prevStyle = ((prev as any)?.style || {}) as Record<string, any>
    if (prevStyle.height) {
      const prevHNum = Number(String(prevStyle.height || '').replace('px', ''))
      try { nodeHeights.value[id] = prevHNum || h } catch {}
      updateNodeInternals([id])
      scheduleStuckHiddenNodeRecovery('video-loaded', [id])
      return
    }
    nodes.value[idx] = { ...(prev as any), style: { ...prevStyle, height: `${h}px` } } as any
  }
  try { nodeHeights.value[id] = h } catch {}
  updateNodeInternals([id])
  scheduleStuckHiddenNodeRecovery('video-loaded', [id])
}

function extractFocusPointFromImageNode(id: string, event?: MouseEvent) {
  const node = findNode(id) as any
  const imageUrl = String(node?.data?.content || '')
  if (!imageUrl || !event) return
  const nodeEl = document.querySelector(`.vue-flow__node[data-id="${id}"]`) as HTMLElement | null
  const contentEl = nodeEl?.querySelector('.node-content.image') as HTMLElement | null
  if (!contentEl) return
  const rect = contentEl.getBoundingClientRect()
  let relX = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
  let relY = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
  const imgEl = contentEl.querySelector('img.z-10') as HTMLImageElement | null
  if (imgEl) {
    const imgRect = imgEl.getBoundingClientRect()
    if (imgRect.width > 0 && imgRect.height > 0) {
      relX = Math.max(0, Math.min(1, (event.clientX - imgRect.left) / imgRect.width))
      relY = Math.max(0, Math.min(1, (event.clientY - imgRect.top) / imgRect.height))
    }
  }
  focusEdit.extractAtPoint(id, imageUrl, relX, relY)
}

function activateImageNodePanel(id: string, event?: MouseEvent) {
  const node = findNode(id) as any
  if (!node) return false
  if (focusEdit.isPickingMode.value) {
    if (String(node?.type || '') === 'image' && id !== focusEdit.pickingSourceNodeId.value) {
      extractFocusPointFromImageNode(id, event)
    }
    return false
  }
  if (isLockedByOther(id)) { try { ms.warning(t('canvas.leftToolbar.nodeBeingEdited')) } catch {} ; return false }
  try { releaseAllMyLocks() } catch {}
  try { acquireLock(id) } catch {}
  graph.clearEdgeSelected()
  graph.setEdgesSelectedFor(id, true)
  nodeMenuVisible.value = false
  menuVisible.value = false
  const withMultiKey = !!event && (event.metaKey || event.ctrlKey || event.shiftKey)
  if (withMultiKey) addCanvasSelection(id)
  else setCanvasSelection([id])
  rememberPlainNodeClickSelection(id, event)

  _imgSwitching = true
  imgActiveNodeId.value = id
  updateImagePanelPosition()
  focusEdit.selectedChips.value = []

  try {
    const info: any = (findNode(id)?.data as any)?.imgGenInfo || {}
    imgPrompt.value = info?.prompt || ''
    imgMode.value = info?.mode || lastImageDefaults.value.mode
    imgBackground.value = isSeedream55(imgMode.value) ? getSeedream55Background(info?.background) : 'auto'
    if (isSeedream55(imgMode.value) || isDolaSeedreamModel(imgMode.value)) {
      imgSize.value = info?.size || getDefaultSizeForMode(imgMode.value)
      imgScale.value = info?.scale || '1:1'
    } else if (isSeedreamImageModel(imgMode.value)) {
      imgSize.value = (info?.size as any) || (lastImageDefaults.value?.size as any) || getDefaultSizeForMode(imgMode.value)
      imgScale.value = (info?.scale as any) || (lastImageDefaults.value?.scale as any) || '16:9'
    } else if (imgMode.value === 'nano-banana-pro') {
      const validBananaSizes = ['1K', '2K', '4K']
      const savedSize = (info?.size as any) || ''
      imgSize.value = validBananaSizes.includes(savedSize) ? savedSize : '2K'
      imgScale.value = (info?.scale as any) || (lastImageDefaults.value?.scale as any) || '1:1'
    } else if (imgMode.value === 'nano-banana' || imgMode.value === 'gemini-nano-banana-2.1') {
      const validBananaSizes = ['1K', '2K', '4K']
      const savedSize = (info?.size as any) || ''
      imgSize.value = validBananaSizes.includes(savedSize) ? savedSize : '1K'
      imgScale.value = (info?.scale as any) || (lastImageDefaults.value?.scale as any) || '1:1'
    } else {
      imgScale.value = (info?.scale as any) || (lastImageDefaults.value?.scale as any) || '1:1'
    }
    imgSeedreamOptions.value = createSeedreamImageOptions(imgMode.value, isDolaSeedreamModel(imgMode.value) ? info : undefined)
    imgKmOptions.value = info.kmOptions
    imgGptImage26Options.value = createGptImage26Options(isGptImage26Model(imgMode.value) ? info.gptImage26Options : undefined)
    const prevStyleRefs = Array.isArray(info?.styleReferenceImages) ? info.styleReferenceImages : []
    const prevCharRefs = Array.isArray(info?.characterReferenceImages) ? info.characterReferenceImages : []
    const prevOmniRefs = Array.isArray(info?.omniReferenceImages) ? info.omniReferenceImages : []
    imgRefWeightIw.value = typeof info?.refWeightIw === 'number' ? info.refWeightIw : 1
    imgStyleWeightSw.value = typeof info?.styleWeightSw === 'number' ? info.styleWeightSw : 0
    imgCharWeightCw.value = typeof info?.characterWeightCw === 'number' ? info.characterWeightCw : 0
    imgOmniWeightOw.value = typeof info?.omniWeightOw === 'number' ? info.omniWeightOw : 0
    imgQuantity.value = getEffectiveImageQuantity(imgMode.value, info?.quantity)
    const conns = getConnectedImageRefs(id)
    const styleRefs = prevStyleRefs.slice(0, 5)
    const charRefs = prevCharRefs.slice(0, 5)
    const omniRefs = prevOmniRefs.slice(0, 1)
    const savedBaseRefs = Array.isArray(info?.referenceImages) ? info.referenceImages : []
    const baseMerged = orderConnectedRefs(conns, savedBaseRefs, uploadedImages(id)).filter((u: string) => !styleRefs.includes(u) && !charRefs.includes(u) && !omniRefs.includes(u))
    imgRefImages.value = baseMerged
    imgStyleRefImages.value = styleRefs
    imgCharRefImages.value = charRefs
    imgOmniRefImages.value = omniRefs
  } catch {
    imgPrompt.value = ''
    imgMode.value = lastImageDefaults.value.mode
    imgBackground.value = 'auto'
    imgSeedreamOptions.value = createSeedreamImageOptions(imgMode.value)
    imgKmOptions.value = undefined
    imgGptImage26Options.value = createGptImage26Options()
    imgScale.value = (lastImageDefaults.value?.scale as any) || '1:1'
    imgSize.value = (lastImageDefaults.value?.size as any) || getDefaultSizeForMode(imgMode.value)
    imgRefImages.value = orderConnectedRefs(getConnectedImageRefs(id), [])
    imgStyleRefImages.value = []
    imgCharRefImages.value = []
    imgOmniRefImages.value = []
    imgRefWeightIw.value = 1
    imgStyleWeightSw.value = 0
    imgCharWeightCw.value = 0
    imgOmniWeightOw.value = 0
    imgQuantity.value = 1
  }
  nextTick(() => { _imgSwitching = false })
  llmActiveNodeId.value = null
  llmPanelPos.value = null
  videoActiveNodeId.value = null
  videoPanelPos.value = null
  musicActiveNodeId.value = null
  return true
}

function onImageClick(id: string, event?: MouseEvent) {
  activateImageNodePanel(id, event)
  scheduleStuckHiddenNodeRecovery('image-click', [id])
}

function activateVideoNodePanel(id: string, event?: MouseEvent) {
  const node = findNode(id) as any
  if (!node) return false
  if (isLockedByOther(id)) { try { ms.warning(t('canvas.leftToolbar.nodeBeingEdited')) } catch {} ; return false }
  const withMultiKey = !!event && (event.metaKey || event.ctrlKey || event.shiftKey)
  if (!withMultiKey && videoActiveNodeId.value === id) {
    graph.clearEdgeSelected()
    graph.setEdgesSelectedFor(id, true)
    nodeMenuVisible.value = false
    menuVisible.value = false
    setCanvasSelection([id])
    rememberPlainNodeClickSelection(id, event)
    updateVideoPanelPosition()
    return true
  }
  try { releaseAllMyLocks() } catch {}
  try { acquireLock(id) } catch {}
  graph.clearEdgeSelected()
  graph.setEdgesSelectedFor(id, true)
  nodeMenuVisible.value = false
  menuVisible.value = false
  if (withMultiKey) addCanvasSelection(id)
  else setCanvasSelection([id])
  rememberPlainNodeClickSelection(id, event)
  // A final render inherits its creative input from the draft. Its toolbar has a dedicated retry.
  if (node.data?.seedanceFinalSource?.nodeId === id) {
    flushActivePanelParams(true)
    videoActiveNodeId.value = null
    videoPanelPos.value = null
    return true
  }
  console.log(`[DEBUG-SWITCH] Switching to video node: ${id}. isRestoring = true. current videoActiveNodeId: ${videoActiveNodeId.value}`)
  videoActiveNodeId.value = id
  updateVideoPanelPosition()
  isRestoring.value = true
  try {
    const info: any = (findNode(id)?.data as any)?.videoGenInfo || {}
    videoPrompt.value = info?.prompt || ''
    videoMode.value = (info?.mode as any) || (lastVideoDefaults.value?.mode as any) || 'veo3.1'
    videoAspect.value = (info?.aspect as any) || (lastVideoDefaults.value?.aspect as any) || '16:9'
    videoSeconds.value = (typeof info?.seconds === 'number' ? info.seconds : (lastVideoDefaults.value?.seconds ?? 10)) as any
    videoSoraVersion.value = (info?.soraVersion as any) || (lastVideoDefaults.value?.soraVersion as any) || 'sora-2'
    videoSoraHd.value = (typeof info?.soraHd === 'boolean' ? info.soraHd : !!lastVideoDefaults.value?.soraHd)
    if (videoMode.value === 'sora2') { videoSoraHd.value = false }
    videoResolution.value = (info?.resolution as any) || (lastVideoDefaults.value?.resolution as any) || '720p'
    if ((videoMode.value === 'minimax-hailuo-2.3' || videoMode.value === 'minimax-hailuo-2.3-fast') && videoSeconds.value === 10 && videoResolution.value === '1080P') {
      videoResolution.value = '768P' as any
    }
    videoWanShotType.value = (info?.shotType as any) || 'single'
    videoWanPromptExtend.value = typeof info?.promptExtend === 'boolean' ? info.promptExtend : false
    videoWanAudioUrl.value = info?.audioUrl || (getConnectedMusicRefs(id)[0] || '')
    const savedRefVideos = Array.isArray(info?.referenceVideos) ? info.referenceVideos : []
    const connRefVideos = getConnectedVideoRefs(id)
    videoRefVideos.value = Array.from(new Set([...savedRefVideos, ...connRefVideos]))
    videoSeedanceOptions.value = normalizeSeedance25Options(info.seedanceOptions)
    videoSeedanceAdvancedEnabled.value = typeof info?.seedanceAdvancedEnabled === 'boolean' ? info.seedanceAdvancedEnabled : false
    const savedAudioUrls = Array.isArray(info?.referenceAudioUrls) ? info.referenceAudioUrls : []
    const savedAudioMetas = Array.isArray(info?.referenceAudioMetas) ? info.referenceAudioMetas : []
    const connectedAudioMetas = availableReferenceAudios(id)
    videoReferenceAudioMetas.value = (videoSeedanceAdvancedEnabled.value || isSeedance25CanvasMode(videoMode.value))
      ? orderConnectedAudioMetas(connectedAudioMetas, savedAudioUrls, savedAudioMetas)
      : normalizeCanvasReferenceAudioMetas(savedAudioMetas.length ? savedAudioMetas : savedAudioUrls.map((url: string) => ({ url })))
    videoReferenceAudioUrls.value = videoReferenceAudioMetas.value.map((item) => item.url)
    if (videoSeedanceAdvancedEnabled.value || isSeedance25CanvasMode(videoMode.value)) backfillReferenceAudioDurations(id)
    videoSeedanceGenerateAudio.value = typeof info?.seedanceGenerateAudio === 'boolean' ? info.seedanceGenerateAudio : true

    videoInputType.value = info.videoInputType === 'head-tail' ? 'head-tail' : 'reference'
    setVideoImages(restoreVideoImages(getConnectedImageRefs(id), node.data || {}, videoInputType.value))
  } catch (err: any) {
    console.log(`[DEBUG-SWITCH] Failed to parse videoGenInfo for ${id}, falling back to defaults`, err)
    videoPrompt.value = ''
    videoMode.value = (lastVideoDefaults.value?.mode as any) || 'veo3.1'
    videoAspect.value = (lastVideoDefaults.value?.aspect as any) || '16:9'
    videoSeconds.value = (lastVideoDefaults.value?.seconds as any) ?? 10
    videoSoraVersion.value = (lastVideoDefaults.value?.soraVersion as any) || 'sora-2'
    videoSoraHd.value = !!lastVideoDefaults.value?.soraHd
    if (videoMode.value === 'sora2') { videoSoraHd.value = false }
    videoResolution.value = (lastVideoDefaults.value?.resolution as any) || '720p'
    if ((videoMode.value === 'minimax-hailuo-2.3' || videoMode.value === 'minimax-hailuo-2.3-fast') && videoSeconds.value === 10 && videoResolution.value === '1080P') {
      videoResolution.value = '768P' as any
    }
    videoWanShotType.value = 'single'
    videoWanPromptExtend.value = false
    videoWanAudioUrl.value = getConnectedMusicRefs(id)[0] || ''
    videoRefVideos.value = getConnectedVideoRefs(id)
    videoSeedanceAdvancedEnabled.value = false
    videoSeedanceOptions.value = normalizeSeedance25Options()
    videoReferenceAudioMetas.value = []
    videoReferenceAudioUrls.value = []
    videoSeedanceGenerateAudio.value = true

    videoHeadImage.value = null
    videoTailImage.value = null
	    videoRefImages.value = orderConnectedRefs(getConnectedImageRefs(id), [])
  }
  isRestoring.value = false
  console.log(`[DEBUG-SWITCH] isRestoring = false for ${id}, calling updateVideoGenInfo`)
  updateVideoGenInfo()
  llmActiveNodeId.value = null
  llmPanelPos.value = null
  imgActiveNodeId.value = null
  imgPanelPos.value = null
  musicActiveNodeId.value = null
  return true
}

function onVideoClick(id: string, event?: MouseEvent) {
  activateVideoNodePanel(id, event)
  scheduleStuckHiddenNodeRecovery('video-click', [id])
  try {
    if (videoEls[id]) {
      videoEls[id]!.muted = false
      videoEls[id]!.volume = 1
      const p = videoEls[id]!.play?.()
      if (p && typeof p.then === 'function') p.catch(() => {})
    }
  } catch {}
}

function openVideoPreview(payload: string | { id: string; url: string }) {
  if (typeof payload === 'string') {
    videoPreviewUrl.value = payload
    videoPreviewSourceId.value = null
  } else {
    videoPreviewUrl.value = payload.url
    videoPreviewSourceId.value = payload.id
  }
  videoPreviewVisible.value = true
  try { videoPreviewControls.value = false } catch {}
}


function buildSnapshotUrl(url: string, timeMs: number) {
  if (!url) return ''
  const base = url.split('?')[0]
  return `${base}?x-oss-process=video/snapshot,t_${Math.max(0, Math.floor(timeMs))},f_jpg,m_fast`
}

async function onVideoSnapshot(payload: { sourceId?: string | null; timeMs: number }) {
  const sourceId = String(payload.sourceId || videoPreviewSourceId.value || '')
  if (!sourceId) return
  const node = findNode(sourceId) as any
  const src = String((node?.data || {}).content || videoPreviewUrl.value || '').trim()
  if (!src) { try { ms.warning(t('canvas.nodes.noVideo')) } catch {} ; return }
  const snapshotUrl = buildSnapshotUrl(src, payload.timeMs)
  if (!snapshotUrl) return
  try {
    const rsp = await fetch(snapshotUrl)
    if (!rsp.ok) throw new Error('抽帧失败')
    const blob = await rsp.blob()
    const filename = `snapshot-${Date.now()}.jpg`
    const uploadedUrl = await uploadBlobToConfiguredStorage(blob, filename, String(currentCanvasId.value || ''))
    const rect = getNodeRect(sourceId)
    const base = rect ? { x: rect.left + rect.width + 36, y: rect.top + 12 } : { x: window.innerWidth / 2 + 180, y: window.innerHeight / 2 }
    const newId = createNodeAt('image', { title: t('canvas.nodes.snapshot'), content: uploadedUrl }, { screenPos: base })
    try { updateNodeInternals([newId]) } catch {}
    try { safeSendCanvasCollabEvent('node_add', { id: newId, node: findNode(newId) }) } catch {}
    try { onConnect({ source: sourceId, target: newId } as any) } catch {}
    try { ms.success(t('canvas.toolbar.snapshotSuccess')) } catch {}
    videoPreviewVisible.value = false
  } catch (e: any) {
    try { ms.error(String(e?.message || '抽帧失败')) } catch {}
  }
}


async function addActiveNodeContentToAssets(nodeId?: string, nodeType?: 'image' | 'video' | 'text') {
  const id = nodeId
  const type = nodeType
  if (!id || !type) return
  const node = findNode(id) as any
  const url = String((node?.data || {}).content || '').trim()
  if (!url) { try { (window as any).$message?.info('该节点暂无内容') } catch {} ; return }
  const store = useAssetStore()
  const myId = Number(authStore.userInfo?.id || 0)
  const owner = Number(currentTeamOwnerId.value || 0)
  const tid = Number(currentTeamId.value || 0)
  const shouldToTeam = !!tid && (teamShareActive.value || (owner && myId === owner))
  const category = type==='image' ? 'image' : (type==='video' ? 'video' : 'prompt')
  await store.addFromNode({ nodeId: id, type, category: category as any, url, title: String((node?.data || {}).title || ''), nodeType: type, teamId: shouldToTeam ? tid : undefined })
}

function stopVideoGen() { const id = videoActiveNodeId.value; if (!id) return; videoApi.stop(id) }

async function sendVideoGen(payload?: any) {
  if (isModelsellSupplierSwitching()) return ms.warning('请等待供应商切换完成')

  const id = videoActiveNodeId.value; if (!id) return;
  const requestCanvasId = currentCanvasId.value
  const isSeedance25 = isSeedance25CanvasMode(videoMode.value)
  if (!videoPrompt.value.trim() && !(isSeedance25 && (videoRefImages.value.length || videoRefVideos.value.length || videoReferenceAudioUrls.value.length || videoHeadImage.value || videoTailImage.value || videoWanAudioUrl.value || getConnectedMusicRefs(id).length || getConnectedVideoRefs(id).length))) return;
  if (isSeedance25) {
    syncSeedance25ConnectedMedia(id)
    if (videoInputType.value !== 'head-tail') await syncSeedanceAdvancedAudioFromConnections(id)
    await nextTick()
    if (videoActiveNodeId.value !== id || currentCanvasId.value !== requestCanvasId) return
    if (!payload?.body) {
      payload = videoPanelRef.value?.buildRequest?.()
      if (!payload?.body) return
    }
  }
  flushNodeParams('video', id, true)
  ensureGenerationNodeObserved(id, 'video')

  const { prompt, refs: videoFocusRefsData } = resolveFocusPrompt(videoPrompt.value, videoFocusRefs.value, videoPanelRef.value?.supportsFocusEdit)
  let finalVideoPrompt = prompt
  // ★ 焦点编辑：追加英文焦点指令（与图片生成 useImageGen.ts 保持一致）
  if (videoFocusRefsData.length > 0) {
    const labels = [...new Set(videoFocusRefsData.map((r: any) => r.label).filter(Boolean))]
    if (labels.length > 0) {
      const focusInstruction = labels.length === 1
        ? `(Focus on the "${labels[0]}" area of the reference image, apply the modifications specifically to this element)`
        : `(Focus on these areas of the reference image: ${labels.map(l => `"${l}"`).join(', ')}. Apply modifications specifically to these elements)`
      finalVideoPrompt = `${finalVideoPrompt} ${focusInstruction}`
    }
  }

  const subjects = extractSubjectsFromPrompt(finalVideoPrompt, subjectLibrary.value || [])
  const subjectRef = subjects.length ? (subjects[0].images && subjects[0].images[0] ? String(subjects[0].images[0]) : '') : ''
  const isViduMode = String(videoMode.value || '').startsWith('viduq2') || String(videoMode.value || '').startsWith('viduq3')
  const subjectsList = isViduMode ? buildViduSubjectsList(subjects) : []
  const isSeedance20Mode = isSeedance20CanvasMode(videoMode.value)
  const seedanceFrames = (isSeedance20Mode || isSeedance25) && videoInputType.value === 'head-tail'
  const compiledVideoRefs = (isSeedance20Mode || isSeedance25)
    ? compileReferencePrompt({ prompt: finalVideoPrompt, imageUrls: seedanceFrames ? [] : videoRefImages.value || [], videoUrls: seedanceFrames ? [] : videoRefVideos.value || [], audioUrls: seedanceFrames ? [] : (videoSeedanceAdvancedEnabled.value || isSeedance25) ? (videoReferenceAudioUrls.value || []) : [] })
    : null
  if (compiledVideoRefs?.invalidTokens.length) {
    try { ms.warning(formatInvalidReferenceMessage(compiledVideoRefs.invalidTokens)) } catch {}
    return
  }
  if (compiledVideoRefs) finalVideoPrompt = compiledVideoRefs.prompt
  if (payload && payload.body) {
    payload.catalogModel = String(videoMode.value || '')
    // ★ 将占位符替换后的 prompt 回写到 payload 的所有提示词字段
    if (finalVideoPrompt !== videoPrompt.value) {
      payload.body.user_prompt = finalVideoPrompt
      payload.body.cnPrompt = finalVideoPrompt
      payload.body.enPrompt = finalVideoPrompt
    }
    if (isViduMode && subjectsList.length) {
      const refImages = Array.isArray(payload.body?.images) ? payload.body.images : []
      const mergedSubjects = refImages.length ? mergeViduSubjectsWithRefs(subjectsList, refImages) : subjectsList
      payload.body.subjectsList = mergedSubjects
    } else if (!isViduMode && subjectRef) {
      applySubjectRefToBody(payload.body, subjectRef)
    }
    // ★ wan2.7: 发送前实时从连线获取参考视频，补充到 payload
    if (String(videoMode.value || '') === 'wan2.7') {
      const connVideos = getConnectedVideoRefs(id).filter(Boolean)
      if (connVideos.length > 0 && !Array.isArray(payload.body.reference_video_urls)) {
        payload.body.reference_video_urls = connVideos
        // 重新推断模型
        const hasRefImgs = Array.isArray(payload.body.images) && payload.body.images.length > 0
        const hasHead = !!payload.body.first_frame_url
        if (connVideos.length === 1 && !hasRefImgs && !hasHead) {
          payload.body.model = 'wan2.7-videoedit'
        } else {
          payload.body.model = 'wan2.7-r2v'
        }
      }
    }
    // Grok only accepts one input video; read connections again at submit time
    // so a newly connected video is not missed by stale panel state.
    const isGrokMode = payload.mode === 'grokModel'
      || payload.body.mode === 'grokModel'
      || String(payload.body.model || '').startsWith('grok-imagine-video')
    if (isGrokMode) {
      const existingVideos = Array.isArray(payload.body.reference_video_urls)
        ? payload.body.reference_video_urls.map((url: any) => String(url || '').trim()).filter(Boolean)
        : []
      const connectedVideos = getConnectedVideoRefs(id).map(url => String(url || '').trim()).filter(Boolean)
      const grokVideos = Array.from(new Set([...existingVideos, ...connectedVideos])).slice(0, 1)
      if (grokVideos.length) payload.body.reference_video_urls = grokVideos
      else delete payload.body.reference_video_urls
    }
    if (isSeedance25) {
      payload.body.user_prompt = finalVideoPrompt
      payload.body.cnPrompt = finalVideoPrompt
      payload.body.enPrompt = finalVideoPrompt
      const headTail = videoInputType.value === 'head-tail'
      if (!headTail) {
        payload.body.images = compiledVideoRefs?.imageUrls || videoRefImages.value
        payload.body.reference_video_urls = Array.from(new Set([...(compiledVideoRefs?.videoUrls || videoRefVideos.value), ...getConnectedVideoRefs(id)]))
        const videoMetas = findNode(id)?.data?.videoGenInfo?.referenceVideoMetas
        if (videoMetas?.length) payload.body.reference_video_metas = videoMetas
        payload.body.reference_audio_urls = compiledVideoRefs?.audioUrls || videoReferenceAudioUrls.value
        payload.body.reference_audio_metas = videoReferenceAudioMetas.value
      }
    }
    if (isSeedance20Mode && !seedanceFrames) {
      if (videoSeedanceAdvancedEnabled.value) await syncSeedanceAdvancedAudioFromConnections(id)
      if (videoActiveNodeId.value !== id || currentCanvasId.value !== requestCanvasId) return
      if (compiledVideoRefs) {
        payload.body.user_prompt = finalVideoPrompt
        payload.body.cnPrompt = finalVideoPrompt
        payload.body.enPrompt = finalVideoPrompt
        payload.body.images = compiledVideoRefs.imageUrls
        payload.body.reference_video_urls = compiledVideoRefs.videoUrls.slice(0, 3)
        if (!payload.body.images.length) delete payload.body.images
        if (!payload.body.reference_video_urls.length) delete payload.body.reference_video_urls
      } else {
        const connVideos = getConnectedVideoRefs(id).filter(Boolean)
        const existingVids = Array.isArray(payload.body.reference_video_urls) ? payload.body.reference_video_urls : []
        const mergedVids = Array.from(new Set([...existingVids, ...connVideos])).slice(0, 3)
        if (mergedVids.length > 0) payload.body.reference_video_urls = mergedVids
      }
      if (videoSeedanceAdvancedEnabled.value) {
        const audioMetas = normalizeCanvasReferenceAudioMetas(videoReferenceAudioMetas.value)
        const hasVisualReference = !!((Array.isArray(payload.body.images) && payload.body.images.length) || (Array.isArray(payload.body.reference_video_urls) && payload.body.reference_video_urls.length) || payload.body.head_image || payload.body.tail_image)
        const audioValidation = validateSeedanceReferenceAudios(audioMetas, { hasVisualReference })
        if (!audioValidation.ok) {
          try { ms.warning(audioValidation.message) } catch {}
          return
        }
        delete payload.body.audio_url
        if (audioMetas.length) {
          payload.body.reference_audio_urls = audioMetas.map((item) => item.url)
          payload.body.reference_audio_metas = audioMetas
          payload.body.seedance_advanced_enabled = true
        }
      } else {
        const seedanceAudioUrl = String(videoWanAudioUrl.value || getConnectedMusicRefs(id)[0] || '').trim()
        if (seedanceAudioUrl) payload.body.audio_url = seedanceAudioUrl
        delete payload.body.reference_audio_urls
        delete payload.body.reference_audio_metas
      }
    }
    // ★ 焦点芯片：将 sourceUrl（源图片）注入到参考图字段
    const chipImages = videoFocusRefsData.map((c: any) => String(c.sourceUrl || '')).filter(Boolean)
    if (chipImages.length > 0 && !seedanceFrames) {
      if (Array.isArray(payload.body.images)) {
        // 模型已有 images 数组（vidu, seedance, keling, veo 等）：追加到末尾
        const existingSet = new Set(payload.body.images)
        chipImages.forEach((u: string) => { if (!existingSet.has(u)) payload.body.images.push(u) })
      } else {
        // 没有 images 数组：初始化数组并设置 image_url 兜底
        payload.body.images = [...chipImages]
        if (!payload.body.image_url && !payload.body.first_frame_url) {
          payload.body.image_url = chipImages[0]
        }
      }
    }
    updateVideoGenInfo()
    if (compiledVideoRefs) persistCompiledReferenceInfo('video', id, finalVideoPrompt, compiledVideoRefs.referenceMap)
    await videoApi.sendBuilt(id, payload, String(currentCanvasId.value || ''))
    return
  }
  if (videoMode.value === 'wan2.6') {
    const refVideos = getConnectedVideoRefs(id).filter(Boolean)
    const audioRefs = getConnectedMusicRefs(id).filter(Boolean)
    const hasHead = !!videoHeadImage.value
    // 参考图来源：videoRefImages（UI 拖入）+ 焦点芯片 sourceUrl
    const chipImagesWan = videoFocusRefsData.map((c: any) => String(c.sourceUrl || '')).filter(Boolean)
    const wanRefImages = [...(videoRefImages.value || []), ...chipImagesWan].filter(Boolean).filter((u: string, i: number, arr: string[]) => arr.indexOf(u) === i)
    const hasRefImages = wanRefImages.length > 0
    const hasRefVideos = refVideos.length > 0
    const body: any = {
      user_prompt: finalVideoPrompt,
      cnPrompt: finalVideoPrompt,
      enPrompt: finalVideoPrompt,
      model: 'wan2.6-t2v',
      duration: videoSeconds.value,
      resolution: String(videoResolution.value || '720P').toUpperCase(),
      aspect_ratio: videoAspect.value,
      shot_type: videoWanShotType.value,
      prompt_extend: videoWanPromptExtend.value,
      audio_url: audioRefs[0] ? String(audioRefs[0] || '').trim() : '',
    }
    if (hasRefVideos) {
      body.model = 'wan2.6-r2v'
      body.reference_video_urls = refVideos
    } else if (hasHead) {
      // 首帧优先：走 first_frame_url（首帧驱动）
      body.model = 'wan2.6-i2v'
      body.first_frame_url = String(videoHeadImage.value || '').trim()
    } else if (hasRefImages) {
      // 参考图：标签管理参考图 / 焦点芯片来源图，走 img_url（参考图模式）
      body.model = 'wan2.6-i2v'
      body.img_url = wanRefImages[0]
    } else {
      body.model = 'wan2.6-t2v'
    }
    body.mode = 'wanModel'
    if (isViduMode && subjectsList.length) {
      body.subjectsList = subjectsList
    } else if (!isViduMode && subjectRef) {
      applySubjectRefToBody(body, subjectRef)
    }
    updateVideoGenInfo()
    await videoApi.sendBuilt(id, { mode: 'wanModel', catalogModel: String(videoMode.value || ''), body }, String(currentCanvasId.value || ''))
    return
  }
  const refs = getConnectedImageRefs(id); const list = videoRefImages.value && videoRefImages.value.length ? videoRefImages.value : refs;
  const refLimit = (videoMode.value === 'sora2') ? 1 : ((String(videoMode.value || '').startsWith('viduq2') || String(videoMode.value || '').startsWith('viduq3')) ? 7 : ((videoMode.value === 'seedance-lite' || videoMode.value === 'seedance-pro') ? 4 : 5))
  const mergedList = (!isViduMode && subjectRef) ? [subjectRef, ...list] : list
  // ★ 焦点芯片：将 sourceUrl 追加到参考图列表
  const chipImagesForSend = videoFocusRefsData.map((c: any) => String(c.sourceUrl || '')).filter(Boolean)
  const mergedWithChips = [...mergedList, ...chipImagesForSend]
  const finalList = mergedWithChips.filter(Boolean).filter((u,i,arr)=>arr.indexOf(u)===i).slice(0, refLimit)
  const baseOpts: any = videoMode.value === 'sora2' ? { soraVersion: videoSoraVersion.value, hd: videoSoraHd.value } : {};
  if (videoMode.value.startsWith('seedance')) baseOpts.resolution = videoResolution.value;
  if (videoMode.value.startsWith('veo3.1')) baseOpts.resolution = videoResolution.value;
  if (videoMode.value.startsWith('wan2.')) baseOpts.resolution = String(videoResolution.value || '720P').toUpperCase();
  if (videoMode.value.startsWith('viduq2') || videoMode.value.startsWith('viduq3')) {
    baseOpts.resolution = videoResolution.value;
    baseOpts.viduHasHead = !!videoHeadImage.value;
    if (subjectsList.length) {
      baseOpts.subjectsList = finalList.length ? mergeViduSubjectsWithRefs(subjectsList, finalList) : subjectsList;
    }
  }
  const seedance20RefVideos = isSeedance20Mode ? (compiledVideoRefs?.videoUrls || videoRefVideos.value || []) : []
  updateVideoGenInfo()
  if (compiledVideoRefs) persistCompiledReferenceInfo('video', id, finalVideoPrompt, compiledVideoRefs.referenceMap)
  if (isSeedance20Mode) {
    const seedanceResolution = ['seedance-2.0-fast', 'seedance-2.0-mini'].includes(videoMode.value) && String(videoResolution.value || '').toLowerCase() === '1080p' ? '720p' : (videoResolution.value || '720p')
    const body: any = {
      user_prompt: finalVideoPrompt,
      cnPrompt: finalVideoPrompt,
      enPrompt: finalVideoPrompt,
      model: resolveVideoModelSubmission(videoMode.value).model,
      ratio: videoAspect.value,
      aspect_ratio: videoAspect.value,
      duration: videoSeconds.value,
      seconds: videoSeconds.value,
      resolution: seedanceResolution,
      generate_audio: !!videoSeedanceGenerateAudio.value,
      mode: 'seedanceModel',
    }
    const imgs = compiledVideoRefs ? compiledVideoRefs.imageUrls : finalList
    if (imgs.length) body.images = imgs
    const vids = (seedance20RefVideos || []).filter(Boolean).slice(0, 3)
    if (vids.length) body.reference_video_urls = vids
    if (seedanceFrames) {
      if (videoHeadImage.value) body.head_image = videoHeadImage.value
      if (videoTailImage.value) body.tail_image = videoTailImage.value
    } else if (videoSeedanceAdvancedEnabled.value) {
      await syncSeedanceAdvancedAudioFromConnections(id)
      if (videoActiveNodeId.value !== id || currentCanvasId.value !== requestCanvasId) return
      const audioMetas = normalizeCanvasReferenceAudioMetas(videoReferenceAudioMetas.value)
      const hasVisualReference = !!(imgs.length || vids.length || body.head_image || body.tail_image)
      const audioValidation = validateSeedanceReferenceAudios(audioMetas, { hasVisualReference })
      if (!audioValidation.ok) {
        try { ms.warning(audioValidation.message) } catch {}
        return
      }
      if (audioMetas.length) {
        body.reference_audio_urls = audioMetas.map((item) => item.url)
        body.reference_audio_metas = audioMetas
        body.seedance_advanced_enabled = true
      }
    } else {
      const seedanceAudioUrl = String(videoWanAudioUrl.value || getConnectedMusicRefs(id)[0] || '').trim()
      if (seedanceAudioUrl) body.audio_url = seedanceAudioUrl
    }
    await videoApi.sendBuilt(id, { mode: 'seedanceModel', catalogModel: String(videoMode.value || ''), body }, String(currentCanvasId.value || ''))
    return
  }
  await videoApi.send(id, finalVideoPrompt, videoMode.value as Parameters<typeof videoApi.send>[2], videoAspect.value, videoSeconds.value, finalList, baseOpts as any, String(currentCanvasId.value || ''))
}

// 显式函数：仅在用户主动切换模型时调用，避免恢复节点数据时触发参数覆盖
function applyVideoModelDefaults(m: string) {
  if (isSeedance25CanvasMode(m)) { videoSeconds.value = -1; videoAspect.value = 'adaptive'; videoResolution.value = '720p'; videoSeedanceOptions.value = normalizeSeedance25Options(); videoSeedanceAdvancedEnabled.value = true }
  if (m.startsWith('veo3.1')) { videoSeconds.value = 8; videoResolution.value = '720p' }
  if (m === 'seedance-lite' || m === 'seedance-pro') { videoSeconds.value = 5; videoResolution.value = '720p' }
  if (m === 'wan2.6') { videoSeconds.value = 5; videoResolution.value = '720P' as any }
  if (m && m.startsWith('wan2.') && m !== 'wan2.6') { videoSeconds.value = 5; videoResolution.value = '480P' as any }
  if (m === 'happyhorse') { videoSeconds.value = 5; videoResolution.value = '1080P' as any }
  if (m && m.startsWith('viduq2')) { videoSeconds.value = 5; videoResolution.value = '720p' }
  if (m === 'minimax-hailuo-2.3') { videoSeconds.value = 6; videoResolution.value = '768P' as any }
  if (m === 'minimax-hailuo-2.3-fast') { videoSeconds.value = 6; videoResolution.value = '768P' as any }
  if (m && m.startsWith('kling-')) { videoSeconds.value = 5 }
  if (!isSeedance25CanvasMode(m) && m !== 'wan2.6' && m !== 'wan2.7' && m !== 'happyhorse' && !isSeedance20CanvasMode(m)) { videoRefVideos.value = []; videoWanShotType.value = 'single'; videoWanPromptExtend.value = false; videoWanAudioUrl.value = '' }
  // VideoPanel corrects unsupported input modes. Keep the current queue until then.
  const id = videoActiveNodeId.value
  if (id) {
    setVideoImages(restoreVideoImages(getConnectedImageRefs(id), findNode(id)?.data || {}, videoInputType.value))
    updateVideoGenInfo()
    if (isSeedance25CanvasMode(m)) syncSeedance25ConnectedMedia(id)
  }
}

function onVideoInputTypeChange(v: 'head-tail' | 'reference') {
  videoInputType.value = v
  const id = videoActiveNodeId.value
  if (!id) return
  setVideoImages(restoreVideoImages(getConnectedImageRefs(id), findNode(id)?.data || {}, v))
  if (v === 'head-tail' && isSeedance25CanvasMode(videoMode.value)) {
    videoAspect.value = 'adaptive'
    videoRefVideos.value = []
    videoReferenceAudioUrls.value = []
    videoReferenceAudioMetas.value = []
    videoWanAudioUrl.value = ''
  }
  flushNodeParams('video', id, true)
  if (v === 'reference') syncSeedance25ConnectedMedia(id)
}

function onMediaLoaded(id: string) {
  requestAnimationFrame(() => {
    const nodeEl = document.querySelector(`.vue-flow__node[data-id="${id}"]`) as HTMLElement | null
    const img = nodeEl ? (nodeEl.querySelector('.node-content.image img') as HTMLImageElement | null) : null
    const iw = Number(img?.naturalWidth || 0)
    const ih = Number(img?.naturalHeight || 0)
    if (!nodeEl || !iw || !ih) { updateNodeInternals([id]); scheduleStuckHiddenNodeRecovery('image-loaded', [id]); return }
    const idx = nodes.value.findIndex((n: any) => (n as any)?.id === id)
    if (idx >= 0) {
      const prev = nodes.value[idx] as any
      const size = resolveMediaLoadedSize({
        prevStyle: (prev as any)?.style || {},
        naturalWidth: iw,
        naturalHeight: ih,
        measuredWidth: nodeEl.clientWidth || 0,
        fallbackWidth: 240,
        minHeight: 120,
      })
      if (!size) {
        updateNodeInternals([id])
        scheduleStuckHiddenNodeRecovery('image-loaded', [id])
        return
      }
      if (size.changed) nodes.value[idx] = { ...(prev as any), style: size.style } as any
      try { nodeHeights.value[id] = size.height } catch {}
      updateNodeInternals([id])
      scheduleStuckHiddenNodeRecovery('image-loaded', [id])
      return
    }
    updateNodeInternals([id])
    scheduleStuckHiddenNodeRecovery('image-loaded', [id])
  })
  trySetCoverFromFirstImage()
}

async function trySetCoverFromFirstImage() {
  if (coverSetAttempted.value) return
  if (!currentCanvasId.value) return
  try {
    const firstImage = (nodes.value as any[]).find(n => String((n as any).type || '') === 'image') as any
    if (!firstImage) return
    const d: any = (firstImage || {}).data || {}
    const url = String(d.content || (Array.isArray(d.contentImages) ? d.contentImages[0] : '') || '').trim()
    if (!url) return
    await fetchCanvasUpdate({ canvasId: String(currentCanvasId.value), snapshotUrl: url })
    snapshotUrl.value = url
    coverSetAttempted.value = true
  } catch {}
}

const assetManagerVisible = ref(false)
const assetManagerTargetId = ref<string | null>(null)
const assetManagerTypeFilter = ref<'image'|'video'|'text'|'audio'|null>(null)
const assetManagerInitialTab = ref<'recent'|'team'|'mine'|'public'>('recent')
const assetManagerInitialCreate = ref(false)
const assetManagerInitialCategory = ref<'image'|'video'|'audio'|'prompt'|'role'|'scene'|'prop'|null>(null)
const canvasUploadInputRef = ref<HTMLInputElement | null>(null)
function openAssetManager(targetNodeId?: string | null, type: 'image'|'video'|'text'|'audio'|null = null) {
  assetManagerTargetId.value = targetNodeId || null
  assetManagerTypeFilter.value = type
  assetManagerInitialTab.value = 'recent'
  assetManagerInitialCreate.value = false
  assetManagerInitialCategory.value = null
  assetManagerVisible.value = true
}

function openUploadAssetManager() {
  canvasUploadInputRef.value?.click()
}

async function onCanvasUploadFileFromMenu(ev: Event) {
  const input = ev.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (!file) return
  const mime = String(file.type || '').toLowerCase()
  const type = mime.startsWith('audio/') ? 'music' : mime.startsWith('video/') ? 'video' : 'image'
  const base = menuPos.value || lastPoint.value || { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  const startedCanvasId = String(currentCanvasId.value || '')
  const flowPos = screenToFlowCoordinate({ x: base.x, y: base.y })
  try {
    const audioMeta = type === 'music' ? await uploadedAudioMetadata(file) : undefined
    const url = await uploadBlobToConfiguredStorage(file, file.name || (type === 'image' ? 'image.png' : type === 'video' ? 'video.mp4' : 'audio.mp3'), startedCanvasId || 'unknown')
    const title = file.name || (type === 'image' ? t('canvas.nodes.image') : type === 'video' ? t('canvas.nodes.video') : t('canvas.nodes.audio'))
    if (String(currentCanvasId.value || '') !== startedCanvasId) return
    const nodeId = createNodeAt(type as any, { title, content: url }, { flowPos })
    const patch: any = { title, content: url, isObjectUrl: false }
    if (type === 'music') patch.musicGenInfo = { musicUrl: url, musicUrls: [url], ...audioMeta, time: Date.now() }
    updateNodeData(nodeId, patch as any)
    try { updateNodeInternals([nodeId]) } catch {}
    if (type === 'image') { try { propagateImageToConnectedImages(nodeId) } catch {} }
    if (type === 'music') { try { runConnectedTextFromFileSource(nodeId, 'music') } catch {} }
    try { safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: patch } }) } catch {}
    try { ms.success(t('canvas.assetManager.uploadSuccess')) } catch {}
  } catch {
    try { ms.error(t('canvas.assetManager.uploadFailed')) } catch {}
  } finally {
    if (input) input.value = ''
  }
}

function openAssetManagerFromNodeMenu() {
  const id = String(nodeMenuNodeId.value || '')
  if (!id) return
  const node = findNode(id) as any
  const tp = String((node as any)?.type || '')
  const t = tp === 'video' ? 'video' : (tp === 'image' ? 'image' : (tp === 'text' ? 'text' : (tp === 'music' ? 'audio' : null)))
  openAssetManager(id, t as any)
}

function normalizeAssetNodeType(raw: any, fallbackAssetType?: 'image'|'video'|'text'|'audio'|null) {
  const t = String(raw || '').toLowerCase()
  if (t === 'image' || t === 'img') return 'image'
  if (t === 'video') return 'video'
  if (t === 'music' || t === 'audio') return 'music'
  if (fallbackAssetType === 'audio') return 'music'
  if (fallbackAssetType === 'video') return 'video'
  if (fallbackAssetType === 'image') return 'image'
  return 'text'
}

function applyPromptToNode(nodeId: string, prompt: string, nodeTypeHint?: string | null, assetId?: string) {
  const node = findNode(nodeId) as any
  if (!node) return
  const nodeType = normalizeAssetNodeType(nodeTypeHint || (node as any)?.type, (node as any)?.type as any)
  const patch: any = {}
  if (assetId) patch.assetId = assetId
  if (nodeType === 'image') {
    const prev: any = (node as any)?.data?.imgGenInfo || {}
    patch.imgGenInfo = { ...prev, prompt, time: Date.now() }
    if (imgActiveNodeId.value === nodeId) imgPrompt.value = prompt
  } else if (nodeType === 'video') {
    const prev: any = (node as any)?.data?.videoGenInfo || {}
    patch.videoGenInfo = { ...prev, prompt, time: Date.now() }
    if (videoActiveNodeId.value === nodeId) videoPrompt.value = prompt
  } else if (nodeType === 'music') {
    const prev: any = (node as any)?.data?.musicGenInfo || {}
    patch.musicGenInfo = { ...prev, prompt, time: Date.now() }
    if (musicActiveNodeId.value === nodeId) musicPrompt.value = prompt
  } else {
    const prev: any = (node as any)?.data?.llmInfo || {}
    patch.llmInfo = { ...prev, prompt, time: Date.now() }
    patch.content = prompt
    if (llmActiveNodeId.value === nodeId) llmPrompt.value = prompt
  }
  updateNodeData(nodeId, patch as any)
  try { safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: patch } }) } catch {}
}

function onAssetSelected(it: { id: string; type: 'image'|'video'|'text'|'audio'; url: string; title?: string; category?: 'image'|'audio'|'video'|'prompt'|'role'|'scene'|'prop'|null; nodeType?: string | null; source?: any }) {
  const nid = assetManagerTargetId.value
  const isPrompt = String(it.category || '').toLowerCase() === 'prompt'
  const promptNodeType = isPrompt ? normalizeAssetNodeType((it as any)?.nodeType || (it as any)?.source?.nodeType, it.type) : null

  const buildDefaultTitle = (nt: string | null) => {
    if (nt === 'image') return t('canvas.nodes.image')
    if (nt === 'video') return t('canvas.nodes.video')
    if (nt === 'music') return t('canvas.nodes.music')
    return t('canvas.nodes.assetCategory.prompt')
  }

  if (!nid) {
    const center = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    if (isPrompt) {
      const targetNodeType = promptNodeType || normalizeAssetNodeType(null, it.type)
      const nodeTypeForCreate = targetNodeType === 'music' ? 'music' : targetNodeType
      const defaultTitle = buildDefaultTitle(targetNodeType)
      const newId = createNodeAt(nodeTypeForCreate as any, { title: it.title || defaultTitle, content: nodeTypeForCreate === 'text' ? it.url : '' }, { screenPos: center })
      applyPromptToNode(newId, it.url, targetNodeType, String(it.id))
      // 将提示词同步到对应面板的输入框
      if (targetNodeType === 'image') { imgActiveNodeId.value = newId; imgPrompt.value = it.url; applyPromptToNode(newId, it.url, targetNodeType, String(it.id)) }
      else if (targetNodeType === 'video') { videoActiveNodeId.value = newId; videoPrompt.value = it.url; applyPromptToNode(newId, it.url, targetNodeType, String(it.id)) }
      else if (targetNodeType === 'music') { musicActiveNodeId.value = newId; musicPrompt.value = it.url; applyPromptToNode(newId, it.url, targetNodeType, String(it.id)) }
      else { llmActiveNodeId.value = newId; llmPrompt.value = it.url; applyPromptToNode(newId, it.url, targetNodeType, String(it.id)) }
      try { const s = useAssetStore(); s.markUsed(String(it.id)) } catch {}
      try { (window as any).$message?.success('已插入节点') } catch {}
      assetManagerVisible.value = false
      return
    }
    const targetType = it.type==='audio' ? 'music' : it.type
    const defaultTitle = it.type==='image' ? t('canvas.nodes.image') : (it.type==='video' ? t('canvas.nodes.video') : (it.type==='audio' ? t('canvas.nodes.audio') : (it.category==='role'?t('canvas.nodes.assetCategory.role'):it.category==='scene'?t('canvas.nodes.assetCategory.scene'):it.category==='prop'?t('canvas.nodes.assetCategory.prop'):t('canvas.nodes.assetCategory.prompt'))))
    createNodeAt(targetType as any, { title: it.title || defaultTitle, content: it.url }, { screenPos: center })
    try { const s = useAssetStore(); s.markUsed(String(it.id)) } catch {}
    try { (window as any).$message?.success('已插入节点') } catch {}
    assetManagerVisible.value = false
    return
  }
  if (isPrompt) {
    applyPromptToNode(nid, it.url, promptNodeType || (findNode(nid as string) as any)?.type, String(it.id))
    try { const s = useAssetStore(); s.markUsed(String(it.id)) } catch {}
    try { (window as any).$message?.success('已填充提示词') } catch {}
    assetManagerVisible.value = false
    return
  }
  const d: any = (findNode(nid as string)?.data as any) || {}
  const defaultTitle = it.type==='image' ? t('canvas.nodes.image') : (it.type==='video' ? t('canvas.nodes.video') : (it.type==='audio' ? t('canvas.nodes.audio') : (it.category==='role'?t('canvas.nodes.assetCategory.role'):it.category==='scene'?t('canvas.nodes.assetCategory.scene'):it.category==='prop'?t('canvas.nodes.assetCategory.prop'):t('canvas.nodes.assetCategory.prompt'))))
  updateNodeData(nid, { content: it.url, title: it.title || d.title || defaultTitle, assetId: it.id } as any)
  try { const s = useAssetStore(); s.markUsed(String(it.id)) } catch {}
  try { (window as any).$message?.success('已切换资产内容') } catch {}
}

const historyManagerVisible = ref(false)
function openHistoryManager() { historyManagerVisible.value = true }
function onCreateFromHistory(it: { id: string|number; type: 'image'|'video'|'music'; url: string; title?: string }) {
  const center = lastPoint.value || { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  const defaultTitle = it.type === 'image' ? t('canvas.nodes.image') : it.type === 'video' ? t('canvas.nodes.video') : t('canvas.nodes.music')
  createNodeAt(it.type, { title: defaultTitle, content: it.url, prompt: it.title || '' }, { screenPos: center })
  try { (window as any).$message?.success('已插入节点') } catch {}
}

watch(() => videoMode.value, (m) => {
  if (m === 'sora2') {
    videoAspect.value = '16:9'
    videoSeconds.value = 15
    videoSoraVersion.value = 'sora-2'
    videoSoraHd.value = false
    updateVideoGenInfo()
  }
})

watch(() => imgMode.value, (m, previous) => {
  if (!_imgSwitching) imgKmOptions.value = undefined
  if (!_imgSwitching && isSeedream55(m)) imgBackground.value = 'auto'
  if (!_imgSwitching) imgGptImage26Options.value = createGptImage26Options(isGptImage26Model(m) && isGptImage26Model(previous) ? imgGptImage26Options.value : undefined)
  if (!_imgSwitching) imgSeedreamOptions.value = createSeedreamImageOptions(m, isDolaSeedreamModel(m) ? imgSeedreamOptions.value : undefined)
  if (m === 'midjourney' || m === 'Midjourney' || m === 'niji') {
    imgStyleRefImages.value = (imgStyleRefImages.value || []).slice(0, 5)
    imgCharRefImages.value = (imgCharRefImages.value || []).slice(0, 5)
    imgOmniRefImages.value = (imgOmniRefImages.value || []).slice(0, 1)
  }
  if (!supportsImageQuantity(m)) {
    imgQuantity.value = 1
  }
})

watch(() => llmModel.value, () => {
  const id = llmActiveNodeId.value
  if (!id) return
  updateNodeData(id, { llmInfo: { prompt: llmPrompt.value, model: llmModel.value, time: Date.now() } } as any)
  scheduleNodeParamFlush('text', id)
})

watch([imgMode, imgScale, imgSize, imgBackground, imgSeedreamOptions, imgGptImage26Options, imgKmOptions], () => {
  const id = imgActiveNodeId.value
  if (!id) return
  const prev: any = (findNode(id as string)?.data as any)?.imgGenInfo || {}
  const next = {
    ...prev,
    prompt: imgPrompt.value,
    mode: imgMode.value,
    scale: imgScale.value,
    size: imgSize.value,
    ...(isSeedream55(imgMode.value) ? { background: imgBackground.value } : {}),
    kmOptions: imgKmOptions.value,
    ...(isDolaSeedreamModel(imgMode.value) ? imgSeedreamOptions.value : {}),
    ...(isGptImage26Model(imgMode.value) ? { gptImage26Options: imgGptImage26Options.value } : {}),
    referenceImages: imgRefImages.value || [],
    styleReferenceImages: imgStyleRefImages.value || [],
    characterReferenceImages: imgCharRefImages.value || [],
    omniReferenceImages: imgOmniRefImages.value || [],
    refWeightIw: imgRefWeightIw.value,
    styleWeightSw: imgStyleWeightSw.value,
    characterWeightCw: imgCharWeightCw.value,
    omniWeightOw: imgOmniWeightOw.value,
    time: Date.now(),
  }
  updateNodeData(id, { imgGenInfo: next } as any)
  scheduleNodeParamFlush('image', id)
})

watch([videoMode, videoAspect, videoSeconds, videoSoraVersion, videoSoraHd, videoResolution, videoWanShotType, videoWanPromptExtend, videoWanAudioUrl, videoRefVideos, videoSeedanceAdvancedEnabled, videoReferenceAudioUrls, videoReferenceAudioMetas, videoSeedanceOptions], () => {
  const id = videoActiveNodeId.value
  if (!id || isRestoring.value) return
  scheduleNodeParamFlush('video', id)
})

watch([musicTitle, musicCategory, musicVersion, musicMv, musicInstrumental, musicSongMood], () => {
  const id = musicActiveNodeId.value
  if (!id) return
  const patch = buildMusicParamPatch(id)
  if (!patch) return
  updateNodeData(id, patch as any)
  scheduleNodeParamFlush('music', id)
})

 const propagationApi = useNodePropagation({ findNode, updateNodeData, safeSendCanvasCollabEvent })

function propagateImageToConnectedImages(imageNodeId: string) {
  propagationApi.propagateImage(edges.value as any[], imageNodeId)
  // 把本次传播下游节点的最新参考图同步到 active 面板本地 ref，
  // 避免 watcher（imgRefImages / videoRefImages 相关）把陈旧的本地值写回 node.data，
  // 进而污染 linkedImages，导致下一轮 propagate 把旧 url 误认为 manual 而保留。
  const isDownstreamOf = (activeId: string) => (edges.value as any[]).some((e: any) => e.source === imageNodeId && e.target === activeId)

  const imgActive = imgActiveNodeId.value
  if (imgActive && isDownstreamOf(imgActive)) {
    const info: any = (findNode(imgActive)?.data as any)?.imgGenInfo || {}
    const refs: string[] = Array.isArray(info?.referenceImages) ? info.referenceImages : []
    imgRefImages.value = refs
  }

  const videoActive = videoActiveNodeId.value
  if (videoActive && isDownstreamOf(videoActive)) {
    const info: any = (findNode(videoActive)?.data as any)?.videoGenInfo || {}
    const refs: string[] = Array.isArray(info?.referenceImages) ? info.referenceImages : []
    const head: string | null = info?.headImage ?? null
    const tail: string | null = info?.tailImage ?? null
    const inputType = videoInputType.value
    if (inputType === 'reference') {
      videoRefImages.value = refs.filter((u: string) => u !== (head || '') && u !== (tail || ''))
    } else {
      videoHeadImage.value = head
      videoTailImage.value = tail
      videoRefImages.value = isSeedance25CanvasMode(videoMode.value) || isSeedance20CanvasMode(videoMode.value) ? [] : refs.filter((u: string) => u !== (head || '') && u !== (tail || ''))
    }
  }
}

function syncConnectedDataToNode(targetId: string) {
  syncSeedance25ConnectedMedia(targetId)
  const node = findNode(targetId as string) as any
  if (!node) return
  const textSources = getConnectedTextSources(String(targetId))
  const hasMultiText = textSources.length > 1
  const linkedText = textSources[0]?.content.trim()
  if ((node as any)?.type === 'text') {
    if (hasMultiText) { applyMergedPromptToTarget(String(targetId)); return }
    const prev: any = (node as any)?.data?.llmInfo || {}
    if (linkedText) updateNodeData(targetId, { llmInfo: { ...prev, prompt: linkedText, time: Date.now() } } as any)
    return
  }
  const images = edges.value.filter(edge => edge.target === targetId)
    .map(edge => findNode(edge.source)).filter(source => source?.type === 'image')
    .map(source => String(source?.data?.resultUrl || source?.data?.content || '').trim()).filter(Boolean)
  if ((node as any)?.type === 'image') {
    const prev: any = (node as any)?.data?.imgGenInfo || {}
    const normalizedRefs = mergeBaseImageRefs(orderConnectedRefs(images, prev.referenceImages, uploadedImages(targetId)), {
      mode: prev?.mode,
      styleRefs: Array.isArray(prev?.styleReferenceImages) ? prev.styleReferenceImages : [],
      charRefs: Array.isArray(prev?.characterReferenceImages) ? prev.characterReferenceImages : [],
      omniRefs: Array.isArray(prev?.omniReferenceImages) ? prev.omniReferenceImages : [],
    })
    const patch: any = { imgGenInfo: { ...prev, time: Date.now() } }
    if (normalizedRefs.length || prev.linkedImages?.length) patch.imgGenInfo.referenceImages = normalizedRefs
    if (imgActiveNodeId.value === targetId && uploadedImages(targetId).length) imgRefImages.value = normalizedRefs
    if (linkedText && !hasMultiText) patch.imgGenInfo.prompt = linkedText
    updateNodeData(targetId, patch as any)
    if (hasMultiText) applyMergedPromptToTarget(String(targetId))
    return
  }
  if ((node as any)?.type === 'video') {
    const prev: any = (node as any)?.data?.videoGenInfo || {}
    if (videoActiveNodeId.value === targetId && uploadedImages(targetId).length) {
      setVideoImages(restoreVideoImages(images, node.data, videoInputType.value))
    }
    if (String(prev?.mode || '') === 'wan2.6') return
    if (linkedText && !hasMultiText) {
      const newVideoGenInfo = { ...prev, prompt: linkedText, time: Date.now() }
      updateNodeData(targetId, { videoGenInfo: newVideoGenInfo } as any)
      try { safeSendCanvasCollabEvent('node_update', { id: targetId, patch: { data: { videoGenInfo: newVideoGenInfo } } }) } catch {}
    }
    if (hasMultiText) applyMergedPromptToTarget(String(targetId))
    return
  }
}

const clipboard = useCanvasClipboard({
  nodes,
  edges,
  getSelectedNodes: () => (getSelectedNodes.value || []) as any[],
  findNode,
  project,
  lastPoint,
  nodeMenuPos,
  updateNodeInternals,
  addNodes: graph.addNodes,
  addEdges: graph.addEdges,
  safeSendCanvasCollabEvent,
  canPersistStructuralOps: () => !!collab?.connected?.value && !!collab?.synced?.value,
  warnStructuralPersistenceNotReady: () => warnCanvasSyncing('paste'),
  pushHistory,
  recordNodeAdd: undoCommands.recordNodeAdd,
  recordEdgeAdd: undoCommands.recordEdgeAdd,
  recordUndoCommands: undoCommands.record,
  createNodeAt,
  cleanUrl,
})

const getSelectedNodesForOps = clipboard.getSelectedNodesForOps

function copyNode(id: string) {
  clipboard.copyNode(id)
  nodeMenuVisible.value = false
}

function copySelection() {
  clipboard.copySelection()
}

async function pasteNode(id: string) {
  await clipboard.pasteNode()
  nodeMenuVisible.value = false
}

function duplicateNode(id: string) {
  clipboard.duplicateNode(id)
  nodeMenuVisible.value = false
}

const handlePaste = clipboard.handlePaste
const handlePasteListener = ((e: Event) => handlePaste(e as ClipboardEvent)) as EventListener

const downloadableSelectedCount = computed(() => clipboard.getDownloadableSelectedCount())
const assetSavableSelectedCount = computed(() => {
  return (getSelectedNodesForOps() || []).filter((n: any) => {
    const type = String((n as any)?.type || '')
    if (type !== 'image' && type !== 'video' && type !== 'text') return false
    return !!String((n as any)?.data?.content || '').trim()
  }).length
})

function onCopySelectedNodes() {
  clipboard.copySelectionWithToast(ms as any)
}

async function onBatchDownloadSelectedNodes() {
  await clipboard.batchDownloadSelectedNodes(ms as any)
}

async function onSaveSelectedNodesToAssets() {
  if (editingDisabled.value || isShareView.value) return
  const selected = (getSelectedNodesForOps() || []) as any[]
  const candidates = selected
    .filter((n: any) => {
      const type = String((n as any)?.type || '')
      return (type === 'image' || type === 'video' || type === 'text') && !!String((n as any)?.data?.content || '').trim()
    })
    .map((n: any) => ({ id: String((n as any)?.id || ''), type: String((n as any)?.type || '') as 'image' | 'video' | 'text' }))
    .filter((n) => !!n.id)
  if (!candidates.length) {
    try { ms.warning(t('canvas.multiSelectToolbar.noAssetSavable')) } catch {}
    return
  }
  let saved = 0
  for (const item of candidates) {
    try {
      await addActiveNodeContentToAssets(item.id, item.type)
      saved += 1
    } catch {}
  }
  if (saved > 0) {
    try { ms.success(t('canvas.multiSelectToolbar.savedAssets', { count: saved })) } catch {}
  } else {
    try { ms.error(t('canvas.multiSelectToolbar.saveAssetsFailed')) } catch {}
  }
}

async function saveSelectedNodesToAssetsFromMenu() {
  closeMenu()
  await onSaveSelectedNodesToAssets()
}

function undoCanvasFromMenu() {
  closeMenu()
  undoCommands.undoCanvas()
}

function redoCanvasFromMenu() {
  closeMenu()
  undoCommands.redoCanvas()
}

async function pasteCanvasFromMenu() {
  nodeMenuPos.value = { x: menuPos.value.x, y: menuPos.value.y }
  await pasteNode('')
  closeMenu()
}

function onMultiSelectPanelClick(e?: MouseEvent) {
  const target = e?.target as HTMLElement | null
  if (!target) return
  if (target.closest('button') || target.closest('.n-popover')) return
  onCopySelectedNodes()
}

function parsePx(v: any): number | null {
  if (typeof v === 'number' && isFinite(v)) return v
  const s = String(v || '').trim()
  if (!s) return null
  const m = s.match(/^(-?\d+(?:\.\d+)?)px$/)
  if (m) return Number(m[1])
  const n = Number(s)
  return isFinite(n) ? n : null
}

function getNodeSizeInFlow(id: string) {
  const z = Number(viewport.value.zoom || 1) || 1
  const rect = getNodeRect(id)
  const node: any = findNode(id) as any
  const type = String(node?.type || '')
  const defaultsByType: Record<string, { w: number; h: number }> = {
    text: { w: 240, h: 240 },
    note: { w: 240, h: 160 },
    image: { w: 240, h: 240 },
    video: { w: 360, h: 240 },
    music: { w: 240, h: 140 },
    comment: { w: 240, h: 140 },
  }
  const def = defaultsByType[type] || { w: 240, h: 200 }
  const styleW = parsePx(node?.style?.width)
  const styleH = parsePx(node?.style?.height)
  const rectW = rect && rect.width >= 4 ? (rect.width / z) : null
  const rectH = rect && rect.height >= 4 ? (rect.height / z) : null
  const measuredH = Number(nodeHeights.value[id] || 0)
  let w = Math.max(styleW || 0, rectW || 0)
  let h = Math.max(styleH || 0, rectH || 0, measuredH || 0)
  if (!w || !isFinite(w) || w < 40) w = def.w
  if (!h || !isFinite(h) || h < 40) h = def.h
  return { width: w, height: h }
}

function getSelectedEditableNodes() {
  const selected: any[] = getSelectedNodesForOps()
  const editable: any[] = []
  const lockedIds: string[] = []
  for (const n of selected) {
    const id = String((n as any)?.id || '')
    if (!id) continue
    if (isLockedByOther(id)) { lockedIds.push(id); continue }
    editable.push(n)
  }
  return { selected, editable, lockedIds }
}

function getCanvasNodeById(id: string) {
  const target = String(id || '')
  if (!target) return null
  return (findNode(target) || (nodes.value as any[]).find((n: any) => String((n as any)?.id || '') === target) || null) as any
}

function getGroupMemberIds(groupNode: any) {
  return Array.isArray(groupNode?.data?.members)
    ? groupNode.data.members.map((m: any) => String(m || '')).filter((v: string) => !!v)
    : []
}

function getGroupsContainingNode(id: string) {
  const target = String(id || '')
  if (!target) return []
  return (nodes.value as any[]).filter((n: any) => {
    if (String((n as any)?.type || '') !== 'group') return false
    return getGroupMemberIds(n).includes(target)
  }) as any[]
}

type LayoutBox = { id: string; x: number; y: number; w: number; h: number }

function getGroupBoundsPatchFromBoxes(groupId: string, boxes: LayoutBox[]) {
  if (!groupId || !boxes.length) return null
  const idx = nodes.value.findIndex((n: any) => String((n as any)?.id || '') === groupId)
  if (idx < 0) return null
  const prev = nodes.value[idx] as any
  const prevStyle = (prev as any)?.style || {}
  const minX = Math.min(...boxes.map((b) => b.x))
  const minY = Math.min(...boxes.map((b) => b.y))
  const maxX = Math.max(...boxes.map((b) => b.x + b.w))
  const maxY = Math.max(...boxes.map((b) => b.y + b.h))
  const padding = GROUP_BOUNDS_PADDING
  const gx = minX - padding
  const gy = minY - padding
  const gw = Math.max(120, maxX - minX + padding * 2)
  const gh = Math.max(120, maxY - minY + padding * 2)
  const nextStyle = { ...prevStyle, width: `${gw}px`, height: `${gh}px` }
  const nextPos = { x: gx, y: gy }
  const posChanged = Number(prev?.position?.x || 0) !== gx || Number(prev?.position?.y || 0) !== gy
  const sizeChanged = String(prevStyle?.width || '') !== `${gw}px` || String(prevStyle?.height || '') !== `${gh}px`
  if (!posChanged && !sizeChanged) return null
  return { id: groupId, position: nextPos, style: nextStyle }
}

function getBoxesAfterPatches(boxes: LayoutBox[], patches: Record<string, { x: number; y: number }>) {
  return boxes.map((box) => {
    const patch = patches[String(box.id)]
    if (!patch) return box
    return {
      ...box,
      x: Number(patch.x ?? box.x),
      y: Number(patch.y ?? box.y),
    }
  })
}

function applyNodePositionPatches(patches: Record<string, { x: number; y: number }>, groupPatch?: { id: string; position: { x: number; y: number }; style: Record<string, any> } | null) {
  const ids = Object.keys(patches || {})
  if (!ids.length && !groupPatch) return
  const idSet = new Set(ids.map(String))
  const nextNodes = (nodes.value as any[]).map((n: any) => {
    const id = String((n as any)?.id || '')
    if (groupPatch && id === groupPatch.id) {
      return { ...(n as any), position: groupPatch.position, style: groupPatch.style }
    }
    if (!idSet.has(id)) return n
    const p = patches[id]
    const nx = Number(p?.x ?? (n as any)?.position?.x ?? 0)
    const ny = Number(p?.y ?? (n as any)?.position?.y ?? 0)
    return { ...(n as any), position: { x: nx, y: ny } }
  }) as any
  graph.setNodes(normalizeCanvasNodesForRender(nextNodes))
  for (const id of ids) {
    const p = patches[String(id)]
    try { safeSendCanvasCollabEvent('node_move', { id: String(id), x: Number(p.x || 0), y: Number(p.y || 0) }) } catch {}
  }
  if (groupPatch) {
    try { updateNodeInternals([groupPatch.id]) } catch {}
    try { safeSendCanvasCollabEvent('node_update', { id: groupPatch.id, patch: { position: groupPatch.position, style: groupPatch.style } }) } catch {}
  }
}

function alignSelectedNodes(mode: 'left' | 'right' | 'top' | 'bottom') {
  if (editingDisabled.value || isShareView.value) return
  const { selected, editable, lockedIds } = getSelectedEditableNodes()
  if ((selected || []).length <= 1) return
  if ((editable || []).length <= 1) {
    if (lockedIds.length) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: lockedIds.length })) } catch {} }
    return
  }
  const boxes = editable.map((n: any) => {
    const id = String((n as any)?.id || '')
    const x = Number((n as any)?.position?.x || 0)
    const y = Number((n as any)?.position?.y || 0)
    const s = getNodeSizeInFlow(id)
    return { id, x, y, w: s.width, h: s.height }
  })
  const minLeft = Math.min(...boxes.map((b) => b.x))
  const maxRight = Math.max(...boxes.map((b) => b.x + b.w))
  const minTop = Math.min(...boxes.map((b) => b.y))
  const maxBottom = Math.max(...boxes.map((b) => b.y + b.h))
  const patches: Record<string, { x: number; y: number }> = {}
  for (const b of boxes) {
    if (mode === 'left') patches[b.id] = { x: minLeft, y: b.y }
    else if (mode === 'right') patches[b.id] = { x: maxRight - b.w, y: b.y }
    else if (mode === 'top') patches[b.id] = { x: b.x, y: minTop }
    else if (mode === 'bottom') patches[b.id] = { x: b.x, y: maxBottom - b.h }
  }
  applyNodePositionPatches(patches)
  if (lockedIds.length) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: lockedIds.length })) } catch {} }
}

defineExpose({ clearAll, alignSelectedNodes })

function getLayoutNodesFromSelection() {
  const selected: any[] = getSelectedNodesForOps()
  const lockedIds: string[] = []
  let groupId: string | null = null
  let candidates: any[] = selected

  if (selected.length === 1 && String((selected[0] as any)?.type || '') === 'group') {
    groupId = String((selected[0] as any)?.id || '')
    if (groupId && isLockedByOther(groupId)) {
      lockedIds.push(groupId)
      return { selected, editable: [], lockedIds, groupId }
    }
    const members = Array.isArray((selected[0] as any)?.data?.members)
      ? (selected[0] as any).data.members.map((m: any) => String(m || '')).filter((v: string) => !!v)
      : []
    candidates = members.map((id: string) => findNode(id)).filter(Boolean)
  }

  const editable: any[] = []
  for (const n of candidates) {
    const id = String((n as any)?.id || '')
    if (!id) continue
    if (String((n as any)?.type || '') === 'group') continue
    if (isLockedByOther(id)) { lockedIds.push(id); continue }
    editable.push(n)
  }

  return { selected, editable, lockedIds, groupId }
}

function distributeSelectedNodes(axis: 'horizontal' | 'vertical') {
  if (editingDisabled.value || isShareView.value) return
  const { selected, editable, lockedIds, groupId } = getLayoutNodesFromSelection()
  if ((selected || []).length <= 1 && !groupId) return
  if ((editable || []).length <= 1) {
    if (lockedIds.length) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: lockedIds.length })) } catch {} }
    return
  }
  const boxes = editable.map((n: any) => {
    const id = String((n as any)?.id || '')
    const x = Number((n as any)?.position?.x || 0)
    const y = Number((n as any)?.position?.y || 0)
    const s = getNodeSizeInFlow(id)
    return { id, x, y, w: s.width, h: s.height }
  })
  const gap = 32
  let patches: Record<string, { x: number; y: number }> = {}
  if (axis === 'horizontal') {
    const sorted = [...boxes].sort((a, b) => a.x - b.x)
    const minLeft = Math.min(...sorted.map((b) => b.x))
    const minTop = Math.min(...sorted.map((b) => b.y))
    let cur = minLeft
    for (const b of sorted) {
      patches[b.id] = { x: cur, y: minTop }
      cur += b.w + gap
    }
  } else {
    const sorted = [...boxes].sort((a, b) => a.y - b.y)
    const minLeft = Math.min(...sorted.map((b) => b.x))
    const minTop = Math.min(...sorted.map((b) => b.y))
    let cur = minTop
    for (const b of sorted) {
      patches[b.id] = { x: minLeft, y: cur }
      cur += b.h + gap
    }
  }
  const groupPatch = groupId ? getGroupBoundsPatchFromBoxes(groupId, getBoxesAfterPatches(boxes, patches)) : null
  applyNodePositionPatches(patches, groupPatch)
  if (lockedIds.length) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: lockedIds.length })) } catch {} }
}

async function autoLayoutSelectedNodes() {
  if (editingDisabled.value || isShareView.value) return
  const { selected, editable, lockedIds, groupId } = getLayoutNodesFromSelection()
  if ((selected || []).length <= 1 && !groupId) return
  if ((editable || []).length <= 1) {
    if (lockedIds.length) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: lockedIds.length })) } catch {} }
    return
  }
  const layoutNodes = (editable || []).filter((n: any) => String((n as any)?.type || '') !== 'group')
  if (layoutNodes.length <= 1) {
    if (lockedIds.length) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: lockedIds.length })) } catch {} }
    return
  }
  const boxes = layoutNodes.map((n: any) => {
    const id = String(n?.id || '')
    const x = Number(n?.position?.x || 0)
    const y = Number(n?.position?.y || 0)
    const s = getNodeSizeInFlow(id)
    return { id, x, y, w: s.width, h: s.height }
  })
  const anchorX = Math.min(...boxes.map((b) => b.x))
  const anchorY = Math.min(...boxes.map((b) => b.y))
  const nodeIdSet = new Set(boxes.map((b) => b.id))
  const elkNodes = boxes.map((b) => ({ id: b.id, width: b.w, height: b.h }))
  const elkEdges = (edges.value as any[])
    .filter((e: any) => nodeIdSet.has(String((e as any)?.source || '')) && nodeIdSet.has(String((e as any)?.target || '')))
    .map((e: any, idx: number) => ({
      id: String((e as any)?.id || `edge-${idx}`),
      sources: [String((e as any)?.source || '')],
      targets: [String((e as any)?.target || '')],
    }))
  try {
    const layout = await elk.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': 'RIGHT',
        'elk.layered.spacing.nodeNodeBetweenLayers': '56',
        'elk.spacing.nodeNode': '40',
        'elk.edgeRouting': 'ORTHOGONAL',
      },
      children: elkNodes,
      edges: elkEdges,
    })
    const patches: Record<string, { x: number; y: number }> = {}
    const children = Array.isArray(layout?.children) ? layout.children : []
    for (const child of children as any[]) {
      const id = String(child?.id || '')
      if (!id) continue
      patches[id] = {
        x: anchorX + Number(child?.x || 0),
        y: anchorY + Number(child?.y || 0),
      }
    }
    const groupPatch = groupId ? getGroupBoundsPatchFromBoxes(groupId, getBoxesAfterPatches(boxes, patches)) : null
    applyNodePositionPatches(patches, groupPatch)
  } catch {
    try { ms.warning(t('canvas.multiSelectToolbar.autoLayoutFailed')) } catch {}
  }

  if (lockedIds.length) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: lockedIds.length })) } catch {} }
}

function groupSelectedNodes() {
  if (editingDisabled.value || isShareView.value) return
  if (!collab?.connected?.value) {
    try { ms.warning('画布还在连接中，请稍后再成组') } catch {}
    return
  }
  const { selected, editable, lockedIds } = getSelectedEditableNodes()
  if ((selected || []).length <= 1) return
  const groupableById = new Map<string, any>()
  const absorbedGroupIds = new Set<string>()
  const skippedLockedIds = new Set<string>(lockedIds)
  const addGroupMembers = (groupNode: any) => {
    const gid = String(groupNode?.id || '')
    if (!gid) return
    if (isLockedByOther(gid)) {
      skippedLockedIds.add(gid)
      return
    }
    absorbedGroupIds.add(gid)
    for (const mid of getGroupMemberIds(groupNode)) {
      const member = getCanvasNodeById(mid)
      if (!member) continue
      const memberId = String(member?.id || '')
      if (!memberId || String(member?.type || '') === 'group' || member?.parentNode) continue
      if (isLockedByOther(memberId)) {
        skippedLockedIds.add(memberId)
        continue
      }
      groupableById.set(memberId, member)
    }
  }
  for (const n of editable || []) {
    const id = String((n as any)?.id || '')
    if (!id) continue
    if (String((n as any)?.type || '') === 'group') {
      addGroupMembers(n)
      continue
    }
    const containingGroups = getGroupsContainingNode(id)
    if (containingGroups.length) {
      for (const group of containingGroups) addGroupMembers(group)
      continue
    }
    const fresh = getCanvasNodeById(id) || n
    if (String(fresh?.type || '') === 'group' || fresh?.parentNode) continue
    groupableById.set(id, fresh)
  }
  const groupable = Array.from(groupableById.values())
  if (groupable.length <= 1) {
    if (skippedLockedIds.size) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: skippedLockedIds.size })) } catch {} }
    return
  }
  const zoom = Number(viewport.value?.zoom || 1) || 1
  const absMap = new Map<string, { x: number; y: number; w: number; h: number }>()
  const boxes = groupable.map((n: any) => {
    const id = String((n as any)?.id || '')
    const rect = getNodeRect(id)
    if (rect) {
      const abs = project({ x: rect.left, y: rect.top })
      const w = Math.max(40, rect.width / zoom)
      const h = Math.max(40, rect.height / zoom)
      absMap.set(id, { x: abs.x, y: abs.y, w, h })
      return { id, x: abs.x, y: abs.y, w, h }
    }
    const x = Number((n as any)?.position?.x || 0)
    const y = Number((n as any)?.position?.y || 0)
    const s = getNodeSizeInFlow(id)
    absMap.set(id, { x, y, w: s.width, h: s.height })
    return { id, x, y, w: s.width, h: s.height }
  })
  const minX = Math.min(...boxes.map((b) => b.x))
  const minY = Math.min(...boxes.map((b) => b.y))
  const maxX = Math.max(...boxes.map((b) => b.x + b.w))
  const maxY = Math.max(...boxes.map((b) => b.y + b.h))
  const padding = GROUP_BOUNDS_PADDING
  const gx = minX - padding
  const gy = minY - padding
  const gw = Math.max(120, maxX - minX + padding * 2)
  const gh = Math.max(120, maxY - minY + padding * 2)
  const groupId = `group-${Date.now()}`
  const groupNode: any = {
    id: groupId,
    type: 'group',
    zIndex: -5,
    position: { x: gx, y: gy },
    style: {
      width: `${gw}px`,
      height: `${gh}px`,
      background: 'rgba(59, 130, 246, 0.08)',
      border: '1px solid rgba(255, 255, 255, 0.22)',
      borderRadius: '16px',
      zIndex: -5,
    },
    data: { title: '', ui: { editable: !editingDisabled.value && !isShareView.value } },
    selected: true,
  }
  const groupIds = new Set(groupable.map((n: any) => String((n as any)?.id || '')))
  groupNode.data = { ...(groupNode.data || {}), members: Array.from(groupIds) }
  if (absorbedGroupIds.size && !collab?.synced?.value) {
    try { ms.warning('画布还在同步中，请稍后再重组成组') } catch {}
    return
  }
  for (const gid of absorbedGroupIds) {
    try {
      const sent = safeSendCanvasCollabEvent('node_remove', { id: gid })
      if (!sent) {
        try { ms.warning('画布还在同步中，请稍后再重组成组') } catch {}
        return
      }
    } catch {
      try { ms.warning('画布还在同步中，请稍后再重组成组') } catch {}
      return
    }
  }
  const added = safeSendCanvasCollabEvent('node_add', { id: groupId, node: groupNode })
  if (!added) {
    try { ms.warning('画布还在同步中，请稍后再成组') } catch {}
    return
  }
  const nextNodes = [
    groupNode,
    ...(nodes.value as any[]).filter((n: any) => !absorbedGroupIds.has(String((n as any)?.id || ''))).map((n: any) => {
      if (!(n as any)?.selected) return n
      return { ...(n as any), selected: false }
    }),
  ] as any
  const nextEdges = (edges.value as any[]).filter((e: any) => !absorbedGroupIds.has(String((e as any)?.source || '')) && !absorbedGroupIds.has(String((e as any)?.target || ''))) as any
  applyNodesAndEdges(nextNodes, nextEdges)
  setCanvasSelection([groupId])
  try { updateNodeInternals([groupId, ...Array.from(groupIds)]) } catch {}
  pushHistory()
  if (skippedLockedIds.size) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: skippedLockedIds.size })) } catch {} }
}

function ungroupSelectedNodes() {
  if (editingDisabled.value || isShareView.value) return
  const selected = getSelectedNodesForOps()
  let groupIds = selected.filter((n: any) => String((n as any)?.type || '') === 'group').map((n: any) => String((n as any)?.id || ''))
  if (!groupIds.length) {
    const selectedIds = new Set(selected.map((n: any) => String((n as any)?.id || '')).filter((v: string) => !!v))
    const matched = (nodes.value as any[]).filter((n: any) => {
      if (String((n as any)?.type || '') !== 'group') return false
      const members = Array.isArray((n as any)?.data?.members) ? (n as any).data.members.map((m: any) => String(m || '')) : []
      return members.some((m: string) => selectedIds.has(m))
    })
    groupIds = matched.map((n: any) => String((n as any)?.id || ''))
  }
  if (!groupIds.length) return
  const lockedIds: string[] = []
  const removedGroupIds = new Set<string>()
  const groupMembersById = new Map<string, string[]>()
  for (const gid of groupIds) {
    if (isLockedByOther(gid)) { lockedIds.push(gid); continue }
    const gnode: any = findNode(gid) as any
    if (!gnode) continue
    removedGroupIds.add(gid)
    const members = Array.isArray((gnode as any)?.data?.members) ? (gnode as any).data.members.map((m: any) => String(m || '')) : []
    groupMembersById.set(gid, members)
  }
  if (!removedGroupIds.size) return
  const persistedGroupIds = new Set<string>()
  for (const gid of removedGroupIds) {
    try {
      const sent = safeSendCanvasCollabEvent('node_remove', { id: gid })
      if (sent) persistedGroupIds.add(gid)
    } catch {}
  }
  if (!persistedGroupIds.size) {
    try { ms.warning('画布还在同步中，请稍后再取消分组') } catch {}
    return
  }
  const selectedMemberIds = new Set<string>()
  for (const gid of persistedGroupIds) {
    for (const mid of groupMembersById.get(gid) || []) selectedMemberIds.add(String(mid || ''))
  }
  const nextNodes = (nodes.value as any[])
    .filter((n: any) => {
      const id = String((n as any)?.id || '')
      return id && selectedMemberIds.has(id)
    })
    .map((n: any) => ({ ...(n as any), selected: true }))
  const nextSelectedNodes = (nodes.value as any[]).filter((n: any) => !persistedGroupIds.has(String((n as any)?.id || ''))).map((n: any) => {
    const id = String((n as any)?.id || '')
    const next = nextNodes.find((x) => String((x as any)?.id || '') === id)
    return next || n
  }) as any
  const nextEdges = (edges.value as any[]).filter((e: any) => !persistedGroupIds.has(String((e as any)?.source || '')) && !persistedGroupIds.has(String((e as any)?.target || ''))) as any
  applyNodesAndEdges(nextSelectedNodes, nextEdges)
  setCanvasSelection(nextNodes.map((n: any) => String((n as any)?.id || '')).filter(Boolean))
  for (const n of nextNodes) {
    const id = String((n as any)?.id || '')
    try { updateNodeInternals([id]) } catch {}
  }
  pushHistory()
  if (lockedIds.length) { try { ms.warning(t('canvas.multiSelectToolbar.lockedSkipped', { count: lockedIds.length })) } catch {} }
}

function updateGroupBounds(groupId: string) {
  const gnode: any = findNode(groupId) as any
  if (!gnode || String(gnode?.type || '') !== 'group') return
  const members = Array.isArray(gnode?.data?.members)
    ? gnode.data.members.map((m: any) => String(m || '')).filter((v: string) => !!v)
    : []
  if (!members.length) return
  const boxes = members
    .map((id: string) => {
      const n: any = findNode(id) as any
      if (!n) return null
      const x = Number(n?.position?.x || 0)
      const y = Number(n?.position?.y || 0)
      const s = getNodeSizeInFlow(id)
      return { id, x, y, w: s.width, h: s.height }
    })
    .filter(Boolean) as Array<{ id: string; x: number; y: number; w: number; h: number }>
  if (!boxes.length) return
  const minX = Math.min(...boxes.map((b) => b.x))
  const minY = Math.min(...boxes.map((b) => b.y))
  const maxX = Math.max(...boxes.map((b) => b.x + b.w))
  const maxY = Math.max(...boxes.map((b) => b.y + b.h))
  const padding = GROUP_BOUNDS_PADDING
  const gx = minX - padding
  const gy = minY - padding
  const gw = Math.max(120, maxX - minX + padding * 2)
  const gh = Math.max(120, maxY - minY + padding * 2)
  const idx = nodes.value.findIndex((n: any) => String((n as any)?.id || '') === groupId)
  if (idx < 0) return
  const prev = nodes.value[idx] as any
  const prevStyle = (prev as any)?.style || {}
  const nextStyle = { ...prevStyle, width: `${gw}px`, height: `${gh}px` }
  const nextPos = { x: gx, y: gy }
  const posChanged = Number(prev?.position?.x || 0) !== gx || Number(prev?.position?.y || 0) !== gy
  const sizeChanged = String(prevStyle?.width || '') !== `${gw}px` || String(prevStyle?.height || '') !== `${gh}px`
  if (!posChanged && !sizeChanged) return
  nodes.value[idx] = { ...(prev as any), position: nextPos, style: nextStyle } as any
  try { updateNodeInternals([groupId]) } catch {}
  try { safeSendCanvasCollabEvent('node_update', { id: groupId, patch: { position: nextPos, style: nextStyle } }) } catch {}
}

function getGroupForNode(id: string) {
  const node: any = findNode(id) as any
  if (!node) return null
  const pos = node.position || { x: 0, y: 0 }
  const size = getNodeSizeInFlow(id)
  const leftN = Number(pos.x || 0)
  const topN = Number(pos.y || 0)
  const rightN = leftN + size.width
  const bottomN = topN + size.height
  const groups = (nodes.value as any[]).filter((n: any) => String((n as any)?.type || '') === 'group')
  for (const g of groups) {
    const gid = String((g as any)?.id || '')
    if (!gid) continue
    const gpos = (g as any)?.position || { x: 0, y: 0 }
    const gwRaw = (g as any)?.style?.width
    const ghRaw = (g as any)?.style?.height
    const gw = typeof gwRaw === 'string' ? parseFloat(gwRaw) : Number(gwRaw || 0)
    const gh = typeof ghRaw === 'string' ? parseFloat(ghRaw) : Number(ghRaw || 0)
    if (!gw || !gh) continue
    const left = Number(gpos.x || 0)
    const top = Number(gpos.y || 0)
    const right = left + gw
    const bottom = top + gh
    const fullyInside = leftN >= left && topN >= top && rightN <= right && bottomN <= bottom
    if (fullyInside) return g
  }
  return null
}

function addNodeToGroup(nodeId: string, groupId: string) {
  if (!nodeId || !groupId) return
  const gidx = nodes.value.findIndex((n: any) => String((n as any)?.id || '') === String(groupId))
  if (gidx < 0) return
  const prev = nodes.value[gidx] as any
  const members = Array.isArray(prev?.data?.members) ? prev.data.members.map((m: any) => String(m || '')) : []
  if (members.includes(String(nodeId))) return
  const nextMembers = [...members, String(nodeId)]
  const nextData = { ...((prev as any)?.data || {}), members: nextMembers }
  const nextNodes = [...(nodes.value as any[])]
  nextNodes[gidx] = { ...(prev as any), data: nextData } as any
  graph.setNodes(normalizeCanvasNodesForRender(nextNodes) as any)
  try { safeSendCanvasCollabEvent('node_update', { id: String(groupId), patch: { data: { members: nextMembers } } }) } catch {}
  try { updateGroupBounds(String(groupId)) } catch {}
  try { ms.success('已加入分组') } catch {}
}

function deleteNode(id: string) {
  const node = (nodes.value as any[]).find((n: any) => String((n as any)?.id || '') === String(id)) as any
  if (!node) return
  if (undoCommands.isUndoProtectedNode(node)) {
    try { ms.warning('运行中的任务节点不会被删除') } catch {}
    return
  }
  const relatedEdges = (edges.value as any[]).filter((e: any) => String((e as any)?.source || '') === String(id) || String((e as any)?.target || '') === String(id))
  if (!canPersistNodeRemoves([id])) {
    if (hasPendingPersistNodes()) warnPendingPersist()
    else warnCanvasSyncing('node-delete')
    return
  }
  const opId = createCanvasOpId('node_remove')
  const sent = safeSendCanvasCollabEvent('node_remove', { id, opId })
  if (!sent) {
    warnCanvasSyncing('node-delete')
    return
  }
  trackPendingDestructiveOp({ opId, type: 'node_remove', nodes: [node], edges: relatedEdges })
  graph.removeNodesByIds([id])
  if ((nodes.value as any[]).length === 0) schedulePostDeleteQuarantineCheck('node-delete-empty')
  scheduleStuckHiddenNodeRecovery('node-delete')
  nodeMenuVisible.value = false
  pushHistory()
  undoCommands.recordNodeRemove(node, relatedEdges)
}

function deleteSelection() {
  const ids: string[] = getSelectedNodesForOps().map((n: any) => String((n as any)?.id || '')).filter((x: string) => !!x)
  if (!ids.length) return
  const selectedNodesForDelete = (nodes.value as any[]).filter((n: any) => ids.includes(String((n as any)?.id || ''))) as any[]
  const protectedIds = new Set(selectedNodesForDelete.filter((n: any) => undoCommands.isUndoProtectedNode(n)).map((n: any) => String((n as any)?.id || '')))
  const editableNodes = selectedNodesForDelete.filter((n: any) => !protectedIds.has(String((n as any)?.id || '')))
  const editableIds = editableNodes.map((n: any) => String((n as any)?.id || '')).filter(Boolean)
  if (protectedIds.size) {
    try { ms.warning('运行中的任务节点已跳过') } catch {}
  }
  if (!editableIds.length) return
  const idSet = new Set(editableIds)
  const relatedEdges = (edges.value as any[]).filter((e: any) => idSet.has(String((e as any)?.source || '')) || idSet.has(String((e as any)?.target || '')))
  if (!canPersistNodeRemoves(editableIds)) {
    if (hasPendingPersistNodes()) warnPendingPersist()
    else warnCanvasSyncing('selection-delete')
    return
  }
  const opId = createCanvasOpId('node_remove')
  const sent = safeSendCanvasCollabEvent('node_remove', { ids: editableIds, opId })
  if (!sent) {
    warnCanvasSyncing('selection-delete')
    return
  }
  trackPendingDestructiveOp({ opId, type: 'node_remove', nodes: editableNodes, edges: relatedEdges })
  graph.removeNodesByIds(editableIds)
  if ((nodes.value as any[]).length === 0) schedulePostDeleteQuarantineCheck('selection-delete-empty')
  scheduleStuckHiddenNodeRecovery('selection-delete')
  nodeMenuVisible.value = false
  pushHistory()
  undoCommands.record(editableNodes.map((node: any) => ({
    type: 'node.remove' as const,
    node,
    edges: relatedEdges.filter((e: any) => String((e as any)?.source || '') === String((node as any)?.id || '') || String((e as any)?.target || '') === String((node as any)?.id || '')),
  })))
}

function getTextContent(id: string) {
  const node = findNode(id) as any
  return String((node?.data as any)?.content || '')
}

const nodeCallbacks = useNodeCallbacks({
  updateNodeData,
  updateNodeInternals,
  safeSendCanvasCollabEvent,
  refreshDownstreamPrompts,
  propagateImageToConnectedImages,
  getTextContent,
  openNoteColorMenu,
  selectGroupOnly,
  onTextFocus,
  onTextBlur,
  onConnectStart,
  onConnectStartLeft,
  startEditTitle,
  commitEditTitle,
  onUploadImage,
  onImageClick,
  onMediaLoaded,
  openImagePreview,
  onImageSegment,
  onImageUpscale,
  onImageCrop: openImageCropper,
  onImageExpand: openImageExpander,
  onImageSplit: openImageSplitter,
  onImageAngle: openImageAnglePanel,
  onImageCollage: openImageCollage,
  onRemoveWatermark: openRemoveWatermark,
  addActiveNodeContentToAssets,
  onUploadVideo,
  onVideoLoaded,
  onVideoMouseEnter,
  onVideoMouseLeave,
  onVideoClick,
  openVideoPreview,
  onVideoHd,
  onSeedanceFinal,
  onSeedanceFinalRetry,
  setVideoEl,
  onUploadAudio: (id, event) => { if (canEditAudio(id)) void onUploadAudio(id, event) },
  resolveCommentNode,
  removeCommentNode,
  deleteNode,
  runConnectedTextFromFileSource,
})

const nodeTypes = createNodeTypes({
  canEditAudio,
  voicePending: id => voiceTasks.pending.has(id),
  getMediaToolState,
  canExpandImage: () => !!imageExpansion.value,
  callbacks: nodeCallbacks,
  registerNodeEl,
  getUserId: () => String(authStore.userInfo?.id || ''),
})
// The Agent writes through the same incremental collaboration and task paths as manual edits.
const agentCatalogs = ref<Record<ModelDisplayScene, ModelDisplayConfig[]>>({ chat: [], image: [], video: [] })
const agentModelsLoading = ref(false)
const agentModelOptions = computed(() => agentCatalogs.value.chat.map(item => ({
  label: item.displayName || item.model, value: item.model,
  vision: item.capabilities?.isMultimodal === true || item.capabilities?.isArbitraryMultimodal === true,
})))
const agentSelectedCount = computed(() => (nodes.value as any[]).filter(node => node.selected).length)
const agentObservedNodes = new Map<string, string>()
const agentCreatedNodes = new Set<string>()
function agentIdentity() { return { userId: String(authStore.userInfo?.id || ''), canvasId: String(currentCanvasId.value || '') } }
function assertAgentReady() {
  if (!agentIdentity().userId || !currentCanvasId.value) throw new Error('请先登录并打开画布')
  if (isShareView.value || editingDisabled.value) throw new Error('当前画布不可编辑')
  if (!collab?.connected.value || !collab?.synced.value || initialLoading.value || persistQuarantine.value) throw new Error('请等待画布同步完成后再使用助手')
}
function rememberAgentNode(id: string) {
  const node = findNode(id) as any
  if (node) agentObservedNodes.set(id, canvasAgentNodeFingerprint(node))
}
function agentWriteData(id: string, patch: Record<string, any>) {
  if (!safeSendCanvasCollabEvent('node_update', { id, patch: { data: patch } })) throw new Error('画布修改未写入协作状态')
  updateNodeData(id, patch)
  rememberAgentNode(id)
}
function agentModelFor(type: 'text' | 'image' | 'video', requested: string | undefined, previous: string) {
  const options = agentCatalogs.value[type === 'text' ? 'chat' : type]
  const available = options.map(item => item.model)
  const value = requested || (available.includes(previous) ? previous
    : authStore.userInfo.km || type === 'video' ? available[0]
    : type === 'text' ? defaultTextModel(available) : defaultImageModel(available))
  const config = options.find(item => item.model === value)
  if (!config) throw new Error('该生成模型未启用，请在模型配置中检查')
  return config
}
async function runAgentGeneration(id: string, input: { prompt: string; model?: string }, context: CanvasAgentCommandContext) {
  context.assertCurrent()
  if (isModelsellSupplierSwitching()) throw new Error('请等待供应商切换完成')
  const node = findNode(id) as any
  const data = node?.data || {}
  if (data.voiceInfo) throw new Error('请在音色节点中生成配音')
  const canvasId = context.canvasId
  const imageRefs = getConnectedImageRefs(id)
  const mentioned = mentionedMaterials(context.mentions, sourceId => {
    const source = findNode(sourceId) as any
    if (!source || agentObservedNodes.get(sourceId) !== canvasAgentNodeFingerprint(source)) throw new Error('引用素材已发生变化，请重新发送指令')
    return source
  }, id)
  if (node.type === 'text' || node.type === 'music') {
    input = { ...input, prompt: resolveMentionPrompt(input.prompt, mentioned, []) }
  }
  if (node.type === 'text') {
    const config = agentModelFor('text', input.model, String(data.llmInfo?.model || ''))
    await llmApi.send(id, config.model, input.prompt, canvasId, { requireOutput: true, propagateText: false, isCurrent: () => agentIdentity().userId === context.userId && agentIdentity().canvasId === canvasId })
  } else if (node.type === 'image') {
    const info = data.imgGenInfo || {}
    const config = agentModelFor('image', input.model, String(info.mode || ''))
    const request = buildCanvasAgentImageRequest({ nodeId: id, model: config.model, prompt: input.prompt, nodeData: data, imageRefs, mentioned, maxRefImages: config.capabilities?.maxRefImages })
    ensureGenerationNodeObserved(id, 'image')
    await imageApi.send(id, request.prompt, config.model, request.scale, request.size, request.referenceImages, canvasId, { ...request.options, propagateImage: false, returnAfterSubmit: context.imageSeries })
  } else if (node.type === 'video') {
    const config = agentModelFor('video', input.model, String(data.videoGenInfo?.mode || ''))
    const payload = buildCanvasAgentVideoRequest({ model: config.model, config, nodeData: data, prompt: input.prompt, imageRefs, mentioned, videoRefs: getConnectedVideoRefs(id), audioRefs: getConnectedMusicRefs(id), resetModelParameters: agentCreatedNodes.has(id) || config.model !== data.videoGenInfo?.mode })
    agentWriteData(id, payload.nodeDataPatch)
    ensureGenerationNodeObserved(id, 'video')
    await videoApi.sendBuilt(id, { mode: payload.mode, body: payload.body, catalogModel: payload.catalogModel }, canvasId)
  } else if (node.type === 'music') {
    if (!platformTools.value) throw new Error('暂未开放')
    const info = data.musicGenInfo || {}
    const startingId = `agent:${context.runId}:${context.actionId}`
    const title = String(info.title || data.title || '画布配乐')
    const category = String(info.category || '现代流行')
    const mv = String(info.mv || 'chirp-hawk')
    const modelVersion = String(info.modelVersion || 'v6')
    if (!musicFeatures.sunoV6 && (modelVersion === 'v6' || mv === 'chirp-hawk')) throw new Error('Suno v6 暂未开放')
    const instrumental = !!info.instrumental
    agentWriteData(id, { isLoading: true, error: null, musicGenInfo: { ...info, title, prompt: input.prompt, status: 'submitting', runId: startingId } })
    setActiveMusicRun(id, startingId)
    musicTaskCanvasIds[id] = canvasId
    try {
      const response: any = await aiMusicApi.createMusic({ title, prompt: input.prompt, category: (styleMode.find((item: any) => item.title === category)?.engTitle) || category, chnCatName: category, mv, modelVersion, instrumental, songMood: info.songMood, canvasId, canvasNodeId: id, canvasName: canvasTitle.value } as any)
      if (String(currentCanvasId.value || '') !== canvasId || agentIdentity().userId !== context.userId) return { message: '生成请求已提交，已离开原画布' }
      const taskId = String(response?.id || response?.data?.id || '')
      if (!taskId) throw new Error('未收到音乐任务编号，请查看任务记录后重试')
      agentWriteData(id, { musicGenInfo: { ...info, title, prompt: input.prompt, mv, modelVersion, instrumental, category, status: 'queued', runId: taskId } })
      startMusicStream(id, taskId, canvasId)
    } catch (error) {
      if (String(currentCanvasId.value || '') === canvasId && agentIdentity().userId === context.userId) {
        agentWriteData(id, { isLoading: false, error: { message: error instanceof Error ? error.message : '音乐提交失败' }, musicGenInfo: { ...((findNode(id) as any)?.data?.musicGenInfo || info), status: 'failed' } })
        clearActiveMusicRunIfCurrent(id, startingId)
      }
      throw error
    }
  }
  if (String(currentCanvasId.value || '') !== canvasId || agentIdentity().userId !== context.userId) return { message: '生成请求已提交，已离开原画布' }
  const result = (findNode(id) as any)?.data || {}
  agentCreatedNodes.delete(id)
  rememberAgentNode(id)
  scheduleBalanceRefresh()
  if (result.error) throw new Error(String(result.error?.message || result.error || '生成失败'))
  const taskId = String(result.currentGenerationRunId || result.imgGenRunId || result.videoGenRunId || result.musicGenInfo?.runId || '')
  if (!result.isLoading && !result.content) throw new Error('未确认生成任务，请查看节点状态后再试')
  return { taskId: taskId || undefined, message: result.isLoading ? '生成请求已提交，结果会更新到画布节点' : '生成完成，结果已写入节点' }
}
const agentExecutor = createCanvasAgentExecutor({
  getState: () => ({ ...agentIdentity(), editable: !isShareView.value && !editingDisabled.value && !persistQuarantine.value, syncReady: !!collab?.connected.value && !!collab?.synced.value && !initialLoading.value }),
  getNode: id => findNode(id) as any,
  isNodeLocked: isLockedByOther,
  isNodeBusy: id => undoCommands.isUndoProtectedNode(findNode(id)),
  assertWritable: (action, ids) => {
    if (action.type === 'select_nodes') return
    for (const id of ids) {
      const node = findNode(id) as any
      const before = agentObservedNodes.get(id)
      if (before && node && before !== canvasAgentNodeFingerprint(node)) throw new Error('节点在助手思考期间已发生变化，请重新发送指令')
    }
  },
  createNode: createCanvasAgentNodeHandler({
    create: input => {
      const rightmost = (nodes.value as any[]).reduce((right, node) => Math.max(right, Number(node.position?.x || 0) + Number(node.dimensions?.width || 320)), -420)
      return createNodeAt(input.nodeType, { title: input.title, content: input.content }, { flowPos: { x: input.x ?? rightmost + 100, y: input.y ?? 0 } })
    },
    findNode,
    onCreated: id => {
      agentCreatedNodes.add(id)
      rememberAgentNode(id)
    },
  }),
  updateNode: (id, patch, context) => {
    context.assertCurrent()
    const before = { ...((findNode(id) as any)?.data || {}) }
    agentWriteData(id, patch)
    undoCommands.recordNodeData(id, before, patch)
    pushHistory()
  },
  moveNode: (id, position, context) => {
    context.assertCurrent()
    const before = { ...(findNode(id) as any).position }
    if (!safeSendCanvasCollabEvent('node_move', { id, ...position, immediate: true })) throw new Error('移动未写入协作状态')
    graph.setNodes((nodes.value as any[]).map(node => node.id === id ? { ...node, position } : node))
    undoCommands.recordNodeMove(id, before, position)
    rememberAgentNode(id)
  },
  connectNodes: (source, target, context) => {
    context.assertCurrent()
    if (edges.value.some(edge => edge.source === source && edge.target === target)) return
    if (['note', 'group', 'comment'].includes(String((findNode(source) as any)?.type)) || ['note', 'group', 'comment'].includes(String((findNode(target) as any)?.type))) throw new Error('该节点类型不支持生成连线')
    const edge: Edge = { id: createCanvasOpId('agent-edge'), source, target }
    if (!safeSendCanvasCollabEvent('edge_add', { edge })) throw new Error('连线未写入协作状态')
    graph.addEdges([edge])
    undoCommands.recordEdgeAdd(edge)
    // Reference inputs are resolved from live edges when generating. Avoid implicit writes
    // to downstream prompts, which would bypass per-node conflict checks and undo records.
    rememberAgentNode(source); rememberAgentNode(target)
  },
  deleteNode: (id, context) => { context.assertCurrent(); deleteNode(id); if (findNode(id)) throw new Error('节点暂不能删除，请等待同步或任务结束'); agentObservedNodes.delete(id) },
  generate: runAgentGeneration,
  selectNodes: (ids, context) => { context.assertCurrent(); const wanted = new Set(ids); (nodes.value as any[]).forEach(node => { node.selected = wanted.has(node.id) }) },
})
const canvasAgent = useCanvasAgent({
  getIdentity: agentIdentity,
  getModelIds: () => agentModelOptions.value.map(option => option.value),
  isKm: () => !!authStore.userInfo.km,
  seriesModel: (prompt, references) => {
    const available = agentCatalogs.value.image.filter(item =>
      !/^(midjourney|niji|mj|v)$/i.test(item.model) && (item.capabilities?.maxRefImages ?? Infinity) >= references)
    const requested = available.find(item => prompt.includes(item.model) || (item.displayName && prompt.includes(item.displayName)))
    const model = requested?.model || defaultImageModel(available.map(item => item.model), !!authStore.userInfo.km)
    if (!model) throw new Error('没有支持当前参考图数量的可用图片模型')
    return model
  },
  executor: agentExecutor,
  assertReady: assertAgentReady,
  confirmReferenceChanges: changes => window.confirm(`助手准备改动引用的原节点\n\n${changes.join('\n')}\n\n确定继续吗？`),
  getContext: mentions => {
    agentObservedNodes.clear()
    nodes.value.forEach(node => rememberAgentNode(node.id))
    return buildCanvasAgentContext(nodes.value as any[], edges.value as any[], mentions)
  },
  refreshBalance: () => scheduleBalanceRefresh(),
})
const { open: agentOpen, busy: agentBusy, loading: agentHistoryLoading, phase: agentPhase, messages: agentMessages, model: agentModel } = canvasAgent
watch(() => `${agentIdentity().userId}:${agentIdentity().canvasId}`, () => { agentObservedNodes.clear(); agentCreatedNodes.clear() })
let agentCatalogEpoch = 0
watch([agentOpen, () => agentIdentity().userId], async ([opened]) => {
  const loadEpoch = ++agentCatalogEpoch
  if (!opened) return
  commentsVisible.value = false
  agentModelsLoading.value = true
  try {
    const scenes: ModelDisplayScene[] = ['chat', 'image', 'video']
    const responses = await Promise.all(scenes.map(scene => fetchModelDisplayConfig(scene)))
    if (loadEpoch !== agentCatalogEpoch) return
    responses.forEach((response, index) => {
      const items = Array.isArray(response.data) ? response.data : []
      agentCatalogs.value[scenes[index]] = items.filter(item => (item.enabled === true || Number(item.enabled) === 1) && (item.visible === true || Number(item.visible) === 1))
    })
  } catch (error) {
    if (loadEpoch === agentCatalogEpoch) { agentCatalogs.value = { chat: [], image: [], video: [] }; ms.error(error instanceof Error ? error.message : '读取助手模型失败') }
  } finally { if (loadEpoch === agentCatalogEpoch) agentModelsLoading.value = false }
})
</script>

<template>
  <div class="w-full h-full" @mousedown="onCanvasMouseDown" @mousemove="updateLastPoint" @contextmenu="onContextMenu" @wheel="onWheel" @mouseup="onCanvasMouseUp" @click="onRootCanvasClick" @dragover.prevent @dragenter.prevent @drop.prevent="onDrop">
  <div ref="canvasWrapRef" class="w-full h-full relative bg-gray-50 dark:bg-[#0a0a0a]" :class="{ 'drag-mode': spacePressed || isPanMode, 'focus-picking': focusEdit.isPickingMode.value, 'inpaint-picking': inpaintEdit.isPickingMode.value, 'is-node-dragging': isNodeDragging }">
      <div v-if="initialLoading" class="fixed inset-0 z-[2000] flex items-center justify-center bg-white/80 dark:bg-black/50">
        <n-spin size="large" description="正在加载画布..." />
      </div>
      <div v-if="pendingEmptyDeletePersistCheck && !persistQuarantine" class="fixed left-1/2 top-16 z-[2100] w-[min(720px,calc(100vw-32px))] -translate-x-1/2 rounded-md border border-sky-300 bg-sky-50 px-4 py-3 text-sky-950 shadow-lg dark:border-sky-500/40 dark:bg-[#0b2230] dark:text-sky-100">
        <div class="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div class="min-w-0">
            <div class="text-sm font-semibold">正在确认清空结果</div>
            <div class="mt-1 text-xs leading-5 opacity-90">
              你刚刚删除了所有节点，系统正在等待保存校验结果，避免异常覆盖已保存版本。
            </div>
          </div>
          <n-spin size="small" />
        </div>
      </div>
      <div v-if="persistQuarantine" class="fixed left-1/2 top-16 z-[2100] w-[min(720px,calc(100vw-32px))] -translate-x-1/2 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 shadow-lg dark:border-amber-500/40 dark:bg-[#2a210b] dark:text-amber-100">
        <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div class="min-w-0">
            <div class="text-sm font-semibold">检测到疑似异常清空，已暂时拦截</div>
            <div class="mt-1 text-xs leading-5 opacity-90">
              当前画布仍显示已保存版本。系统发现一次大量节点消失，正在等待你确认是否这是主动清空。
              <span v-if="persistQuarantine.details">
                节点数 {{ persistQuarantine.details.baselineNodeCount ?? '—' }} → {{ persistQuarantine.details.currentNodeCount ?? '—' }}。
              </span>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <n-button size="small" type="primary" :loading="persistConfirming" @click="confirmCurrentQuarantine">确认清空并保存</n-button>
            <n-button size="small" quaternary @click="reloadCanonicalCanvas">撤销清空，保留已保存版本</n-button>
          </div>
        </div>
      </div>
      <div v-if="editingDisabled" class="fixed inset-0 z-[2000] flex items-center justify-center bg-black/40 backdrop-blur-sm">
        <div class="px-6 py-4 rounded-lg bg-white dark:bg-[#1f2430] border border-[#e5e7eb] dark:border-[#353944] text-gray-700 dark:text-gray-200 shadow-lg">
          <div class="text-sm">您的编辑权限已被创建者移除</div>
        </div>
      </div>
      <CanvasFlow
        v-model:nodes="nodes"
        v-model:edges="edges"
        :apply-default="false"
        @connect="onConnect"
        @pane-ready="onCanvasPaneReady"
        @move-start="onCanvasMoveStart"
        :select-nodes-on-drag="!isEditingText && !inpaintEdit.isPickingMode.value"
        :elements-selectable="true"
        :selection-key-code="(spacePressed || isPanMode || inpaintEdit.isPickingMode.value) ? null : true"
        :multi-selection-key-code="['Control','Meta']"
        :pan-activation-key-code="'Space'"
        :pan-on-drag="isPanMode"
        :zoom-on-scroll="false"
        :pan-on-scroll="!isEditingText"
        :only-render-visible-elements="false"
        :pan-on-scroll-speed="1"
        :nodes-draggable="!isEditingText && !inpaintEdit.isPickingMode.value"
        :delete-key-code="null"
        :min-zoom="0.1"
        :connection-radius="20"
        :connection-mode="'strict'"
        :node-types="nodeTypes"
        :is-dark="isDark"
        @viewport-change-end="onCanvasViewportChangeEnd"
      />
      <CanvasSyncDebugPanel
        v-if="syncDebugVisible"
        :state="syncDebugState"
      />
      <CanvasMultiSelectToolbar
        :show="multiSelectToolbarVisible && showMultiSelectToolbar && !isShareView && !editingDisabled"
        :position="multiSelectToolbarPos"
        :is-group-selection="selectedIsGroup"
        :group-background="selectedGroupBackground"
        :can-group="canGroupSelected"
        :can-ungroup="canUngroupSelected"
        :can-download="downloadableSelectedCount > 0"
        :can-save-assets="assetSavableSelectedCount > 0"
        @panel-click="onMultiSelectPanelClick"
        @copy="onCopySelectedNodes"
        @save-assets="onSaveSelectedNodesToAssets"
        @batch-download="onBatchDownloadSelectedNodes"
        @group="groupSelectedNodes"
        @ungroup="ungroupSelectedNodes"
        @group-color="onSelectedGroupColor"
        @auto-layout="autoLayoutSelectedNodes"
        @distribute="distributeSelectedNodes"
      />
      <CanvasCollabOverlays
        :remote-cursors="remoteCursors"
        :viewport="viewport"
        :collab-viewer-map="collabViewerMap"
        :node-locks="nodeLocks"
        :client-id="clientId"
        :get-node-rect="getNodeRect"
        :uid-color="uidColor"
      />
      <!-- 全局焦点编辑容器已下放到 ImageNode 内部原生缩放跟随，这里仅保留提示条 -->
      <!-- 焦点编辑：顶部轻提示 -->
      <Transition name="focus-tip">
        <div v-if="focusEdit.isPickingMode.value" class="focus-picking-tip">
          <div class="tip-title">焦点编辑</div>
          <div class="tip-subtitle">点击其他图片节点以提取元素</div>
        </div>
      </Transition>

      <!-- 局部重绘：顶部轻提示 -->
      <Transition name="focus-tip">
        <div v-if="inpaintEdit.isPickingMode.value" class="inpaint-picking-tip">
          <div class="tip-title">局部重绘</div>
          <div class="tip-subtitle">请在其他图片节点上框选要重绘的区域，ESC 退出</div>
        </div>
      </Transition>
      <CanvasTopBar
        :agent-visible="agentOpen"
        @toggle-agent="agentOpen = !agentOpen"
        @open-history-manager="openHistoryManager"
        :title="canvasTitle"
        :editing="editingCanvasTitle"
        :project-id="currentProjectId"
        :project-name="currentProjectName"
        :current-canvas-id="currentCanvasId"
        :canvas-switcher-items="projectCanvasOptions"
        :canvas-switcher-loading="projectCanvasLoading"
        :sum-mj-count="sumMjCount"
        :team-balance-info="teamBalanceInfo"
        :power-tooltip="powerTooltip"
        :unresolved-comment-count="unresolvedCommentCount"
        :comments-visible="commentsVisible"
        :is-share-view="isShareView"
        :is-owner="isOwner"
        :share-panel-show="sharePanelShow"
        :team-share-active="teamShareActive"
        :share-preview-loading="sharePreviewLoading"
        :publish-modal-show="publishModalShow"
        :publish-initial-data="publishInitialData"
        :preview-link="buildPreviewLink()"
        @update:title="(v:string)=>canvasTitle=v"
        @start-edit="editingCanvasTitle = true"
        @commit-edit="updateCanvasTitle"
        @go-project="handleGoProject"
        @select-canvas="handleSelectCanvas"
        @create-canvas="handleCreateCanvasFromSwitcher"
        @toggle-comments="commentsVisible = !commentsVisible"
        @update:share-panel-show="(v:boolean)=>sharePanelShow=v"
        @share-click="onShareClick"
        @update:team-share-active="(v:boolean)=>teamShareActive=v"
        @sync-team-share="syncTeamShareToServer"
        @open-publish="openPublishModal"
        @open-publish-template="openPublishTemplateModal"
        @update:publish-modal-show="(v:boolean)=>publishModalShow=v"
        @submit-publish="handlePublishSubmit"
        @public-toggle="onPublicToggle"
        @copy-link="copyPreviewLink"
      />
      <CanvasAgentPanel
        :key="`${agentIdentity().userId}:${currentCanvasId || ''}`"
        :open="agentOpen && !isShareView"
        :busy="agentBusy || agentHistoryLoading || agentModelsLoading"
        :phase="agentModelsLoading ? '正在读取可用模型' : agentPhase"
        :messages="agentMessages"
        :model="agentModel"
        :models="agentModelOptions"
        :selected-count="agentSelectedCount"
        :nodes="nodes"
        :readonly="editingDisabled || isShareView"
        @close="agentOpen = false"
        @send="canvasAgent.send"
        @stop="canvasAgent.stop()"
        @clear="canvasAgent.clear"
        @update:model="agentModel = $event"
      />
    </div>



    <AssetManager
      :show="assetManagerVisible"
      :typeFilter="assetManagerTypeFilter"
      :teamId="currentTeamId"
      :isOwner="isOwner"
      :initial-tab="assetManagerInitialTab"
      :initial-create="assetManagerInitialCreate"
      :initial-category="assetManagerInitialCategory"
      @update:show="(v:boolean)=>assetManagerVisible=v"
      @select="onAssetSelected"
    />
    <input
      ref="canvasUploadInputRef"
      type="file"
      class="hidden"
      accept="image/*,video/*,audio/*"
      @change="onCanvasUploadFileFromMenu"
    />
    <CanvasShareErrorOverlay :share-error="shareError" />
    <Teleport to="body">
      <CanvasImagePreview
        :visible="imagePreviewVisible"
        :urls="imagePreviewUrls"
        :initial-index="imagePreviewIndex"
        :filename-meta="imagePreviewFilenameMeta"
        @close="imagePreviewVisible = false"
        @download="onImagePreviewDownload"
      />
      <CanvasVideoPreview
        :visible="videoPreviewVisible"
        :url="videoPreviewUrl"
        :controls="videoPreviewControls"
        :sourceId="videoPreviewSourceId"
        @close="videoPreviewVisible = false"
        @toggle-controls="(v:boolean)=>videoPreviewControls = v"
        @snapshot="onVideoSnapshot"
      />
    </Teleport>
    <CanvasWalletModal v-if="platformTools" :show="walletModalShow" @update:show="(v:boolean)=>walletModalShow=v" />
    <CanvasSideToolbar
      :platform-tools="platformTools"
      :is-pan-mode="isPanMode"
      :space-pressed="spacePressed"
      :has-templates="templateList.length > 0"
      @add-text="addTextNodeCenter"
      @add-video-to-text="addVideoToTextNodes"
      @add-image-to-text="addImageToTextNodes"
      @add-audio-to-text="addAudioToTextNodes"
      @add-note="addNoteNodeCenter"
      @add-image="addImageNodeCenter"
      @add-video="addVideoNodeCenter"
      @add-video-hd="addVideoHdFlowCenter"
      @show-dev-tip="showDevFeatureTip"
      @add-voice="addVoiceNodeCenter"
      @add-music="addMusicNodeCenter"
      @open-template-gallery="openTemplateGallery"
      @open-asset-manager="() => openAssetManager(null, null)"
      @add-comment="addCommentNodeCenter"
      @toggle-pan-mode="isPanMode = !isPanMode"
      :layer-panel-visible="layerPanelVisible"
      @toggle-layer-panel="layerPanelVisible = !layerPanelVisible"
    />

    <CanvasZoomToolbar
      :zoom="viewport?.zoom || 1"
      :is-mac="isMac"
      @zoom-in="zoomIn()"
      @zoom-out="zoomOut()"
      @fit-view="fitViewToContent()"
      @zoom-to="(v:number)=>zoomTo(v)"
    />

    <CanvasTemplateGalleryModal
      :show="templateGalleryVisible"
      :templates="templateList"
      @update:show="(v:boolean)=>templateGalleryVisible=v"
      @select-template="onSelectTemplate"
    />

    <PublishToTemplateModal
      :show="publishTemplateVisible"
      :canvas-id="String(currentCanvasId || '')"
      :initial-title="String(canvasTitle || '')"
      :initial-description="String(canvasDescription || '')"
      :initial-cover-url="String(snapshotUrl || '')"
      @update:show="(v:boolean)=>publishTemplateVisible=v"
    />
    <CanvasHistory :show="historyVisible" :canvasId="String(currentCanvasId||'')" @update:show="(v:boolean)=>historyVisible=v" @restore="(snap)=>collabRef.restoreFromSnapshot(snap.state)" />
    <HistoryManager :show="historyManagerVisible" @update:show="(v:boolean)=>historyManagerVisible=v" @create="onCreateFromHistory" />
    <ImageAnglePanel :show="imageAngleVisible" :value="imageAngleValue" :image-url="imageAngleImageUrl" @update:show="setImageAngleVisible" @update:value="updateImageAngleValue" @confirm="onImageAngleConfirm" />
    <ImageCropperModal
      :show="cropperVisible" :src="cropperSource" :title="cropperTitle" :mode="cropperMode"
      :expand-qualities="imageExpansion?.qualities" :expand-ratios="imageExpansion?.ratios"
      @update:show="(v:boolean)=>cropperVisible=v" @confirm="onCropConfirm"
    />
    <ImageSplitModal :show="splitterVisible" :src="splitterSource" :title="splitterTitle" @update:show="(v:boolean)=>splitterVisible=v" @confirm="onSplitConfirm" />
    <ImageCollageModal :show="collageVisible" :images="collageImages" :initial-state="collageInitialState" @update:show="(v:boolean)=>collageVisible=v" @confirm="onCollageConfirm" />
    <ImageWatermarkModal :show="watermarkModalVisible" :src="watermarkModalSrc" :node-id="watermarkModalNodeId" @update:show="(v:boolean)=>watermarkModalVisible=v" @confirm="onWatermarkConfirm" />

    <CanvasEmptyGuide
      :visible="nodes.length === 0"
      @add-text="addTextNodeCenter"
      @add-image="addImageNodeCenter"
      @add-video="addVideoNodeCenter"
    />

    <LayerPanel
      :show="layerPanelVisible"
      :nodes="nodes"
      @update:show="(v: boolean) => layerPanelVisible = v"
      @select="onLayerSelectNode"
      @reorder="onLayerReorder"
      @toggle-visibility="onLayerToggleVisibility"
      @hover="onLayerHover"
    />

    <CommentsPanel :show="commentsVisible" :canvasId="String(currentCanvasId||'')" :existingNodeIds="commentNodeIds" @update:show="(v:boolean)=>commentsVisible=v" @locate="onLocateThread" @locateNode="onLocateNode" />

    <CanvasContextMenus
      :platform-tools="platformTools"
      :menu-visible="menuVisible"
      :menu-pos="menuPos"
      :node-menu-visible="nodeMenuVisible"
      :node-menu-pos="nodeMenuPos"
      :node-menu-node-type="nodeMenuNodeType"
      :connect-menu-visible="connectMenuVisible"
      :connect-menu-pos="connectMenuPos"
      :connect-menu-options="connectMenuOptions"
      :connect-existing-targets="connectExistingTargets"
      :connecting-from="connectingFrom"
      :connect-from-snapshot="connectFromSnapshot"
      :can-save-to-assets="assetSavableSelectedCount > 0"
      :can-undo="canUndoCanvas"
      :can-redo="canRedoCanvas"
      @close-menu="closeMenu"
      @close-node-menu="nodeMenuVisible = false"
      @close-connect-menu="connectMenuVisible = false"
      @add-text="addTextNode"
      @add-image="addImageNode"
      @add-video="addVideoNode"
      @add-audio="addAudioNode"
      @add-note="addNoteNode"
      @add-comment="addCommentNode"
      @open-asset-manager="() => openAssetManager(null, null)"
      @open-upload-assets="openUploadAssetManager"
      @save-to-my-assets="saveSelectedNodesToAssetsFromMenu"
      @undo="undoCanvasFromMenu"
      @redo="redoCanvasFromMenu"
      @paste-canvas="pasteCanvasFromMenu"
      @copy-node="copyNode(nodeMenuNodeId as string)"
      @paste-node="pasteNode(nodeMenuNodeId as string)"
      @duplicate-node="duplicateNode(nodeMenuNodeId as string)"
      @select-from-asset="openAssetManagerFromNodeMenu"
      @open-image-angle="openImageAngleFromNodeMenu"
      @set-as-cover="setImageAsCoverFromNodeMenu"
      @delete-node="deleteNode(nodeMenuNodeId as string)"
      @connect-existing="connectToExisting"
      @create-from-connect-menu="createNodeFromConnectMenu"
    />

    <CanvasNoteColorMenu
      :visible="noteColorMenuVisible"
      :pos="noteColorMenuPos"
      :palettes="noteColorPalettes"
      :current-color="currentNoteColor"
      :animating="noteColorMenuAnim"
      @close="noteColorMenuVisible = false"
      @pick="chooseNoteColor"
    />

    <CanvasEdgeDeletePopover
      :visible="!!edgeDelete"
      :pos="edgeDelete"
      @delete="deleteEdgeViaPopover"
    />

    <CanvasEmptyViewportTip
      :visible="showEmptyViewportTip"
      @fit-view="fitViewToContent()"
    />

    <CanvasShortcutToast />

    <CanvasBottomPanel
      :activeId="bottomPanelActiveId"
      :activeType="bottomPanelActiveType"
      @close="resetPanelState"
    >
      <LLMPanel
        v-if="llmActiveNodeId"
        embedded
        :activeId="llmActiveNodeId"
        :pos="null"
        :prompt="llmPrompt"
        :model="llmModel"
        :canvasId="String(currentCanvasId || '')"
        :refresh-balance="scheduleBalanceRefresh"
        :textRefs="llmTextRefs"
        :mediaRefs="(llmActiveNodeId ? getConnectedImageRefs(llmActiveNodeId) : [])"
        :isLoading="isNodeLoading(llmActiveNodeId)"
        @update:prompt="(v:string)=>llmPrompt=v"
        @prompt-blur="onLLMPromptBlur"
        @update:model="(v:string)=>llmModel=v"
        @send="sendLLM"
        @stop="stopLLM"
        @preview-media="(url:string)=>openImagePreview(url)"
        @text-drag-start="(i:number)=>onTextRefDragStart(i)"
        @text-drop="(i:number)=>onTextRefDrop(String(llmActiveNodeId||''), i)"
      />
      <ImagePanel
        ref="imagePanelRef"
        v-if="imgActiveNodeId && !hideImagePanel"
        embedded
        :activeId="imgActiveNodeId"
        :readonly="editingDisabled || isShareView"
        :uploading-slot="uploadingSlots[imgActiveNodeId]"
        @upload-images="uploadPanelReferences('image', $event)"
        :pos="null"
        :prompt="imgPrompt"
        :mode="imgMode"
        :canvasId="String(currentCanvasId || '')"
        :refresh-balance="scheduleBalanceRefresh"
        :scale="imgScale"
        :size="imgSize"
        :background="imgBackground"
        :quantity="imgQuantity"
        v-model:km-options="imgKmOptions"
        :seedreamOptions="imgSeedreamOptions"
        :gptImage26Options="imgGptImage26Options"
        :textRefs="imgTextRefs"
        :refImages="imgRefImages"
        :styleRefImages="imgStyleRefImages"
        :charRefImages="imgCharRefImages"
        :omniRefImages="imgOmniRefImages"
        :refWeightIw="imgRefWeightIw"
        :styleWeightSw="imgStyleWeightSw"
        :charWeightCw="imgCharWeightCw"
        :omniWeightOw="imgOmniWeightOw"
        :isLoading="imagePlanning?.id === imgActiveNodeId || isNodeLoading(imgActiveNodeId)"
        :mediaMentionOptions="imgMediaMentionOptions"
        :referencedImageIndices="imgReferenceTokens.imageIndices"
        @drag-start="(payload)=>onImgDragStart(payload.group,payload.index,payload.url)"
        @drop="handleImageRefDrop"
        @reorder-ref="handleImageRefReorder"
        @remove-ref="(payload)=>removeImageReference(payload.group,payload.url)"
        @preview="(url:string)=>openImagePreview(url)"
        @update:prompt="(v:string)=>imgPrompt=v"
        @prompt-blur="onImagePromptBlur"
        @update:mode="(v:string)=>imgMode=v as any"
        @update:scale="(v:string)=>imgScale=v as any"
        @update:background="(v:string)=>{ imgBackground = v; onImagePromptBlur() }"
        @update:size="(v:string)=>imgSize=v"
        @update:quantity="(v:number)=>imgQuantity=v"
        @update:seedreamOptions="(v)=>imgSeedreamOptions=v"
        @update:gptImage26Options="(v)=>imgGptImage26Options=v"
        @update:refWeightIw="(v:number)=>imgRefWeightIw=v"
        @update:styleWeightSw="(v:number)=>imgStyleWeightSw=v"
        @update:charWeightCw="(v:number)=>imgCharWeightCw=v"
        @update:omniWeightOw="(v:number)=>imgOmniWeightOw=v"
        @send="sendImageGen"
        @stop="stopImageGen"
        @text-drag-start="(i:number)=>onTextRefDragStart(i)"
        @text-drop="(i:number)=>onTextRefDrop(String(imgActiveNodeId||''), i)"
        :focusRefs="imgFocusRefs"
        @update:focusRefs="(val:FocusChip[])=>{ if(imgActiveNodeId) { updateNodeData(imgActiveNodeId, { focusRefs: val }); safeSendCanvasCollabEvent('node_update', { id: imgActiveNodeId, patch: { data: { focusRefs: val } } }) } }"
        @media-mention="(option:MediaMentionOption)=>recordReferenceMention('image', option)"
        @enter-focus-pick="onEnterFocusPick"
        @enter-inpaint-pick="onEnterInpaintPick"
      />
      <VideoPanel
        v-if="videoActiveNodeId"
        ref="videoPanelRef"
        embedded
        :activeId="videoActiveNodeId"
        :readonly="editingDisabled || isShareView"
        :uploading-slot="uploadingSlots[videoActiveNodeId]"
        @upload-images="uploadPanelReferences('video', $event)"
        @upload-media="uploadPanelReferences('video', $event)"
        @preview-video="openVideoPreview"
        :pos="null"
        :headImage="videoHeadImage"
        :tailImage="videoTailImage"
        :refImages="videoRefImages"
        :refVideos="videoRefVideos"
        :referenceAudioMetas="videoReferenceAudioMetas"
        :textRefs="videoTextRefs"
        :prompt="videoPrompt"
        :mode="videoMode"
        :canvasId="String(currentCanvasId || '')"
        :refresh-balance="scheduleBalanceRefresh"
        :aspect="videoAspect"
        :seconds="videoSeconds"
        :wanShotType="videoWanShotType"
        :wanPromptExtend="videoWanPromptExtend"
        :wanAudioUrl="videoWanAudioUrl"
        :seedanceOptions="videoSeedanceOptions"
        @update:seedanceOptions="updateSeedanceOptions"
        :seedanceAdvancedEnabled="videoSeedanceAdvancedEnabled"
        :resolution="videoResolution"
        :soraVersion="videoSoraVersion"
        :soraHd="videoSoraHd"
        :subjectOptions="[]"
        :isLoading="isNodeLoading(videoActiveNodeId)"
        :mediaMentionOptions="videoMediaMentionOptions"
        :referencedImageIndices="videoReferenceTokens.imageIndices"
        :referencedVideoIndices="videoReferenceTokens.videoIndices"
        @drop-head="onVideoDropToHead"
        @drop-tail="onVideoDropToTail"
        @drop-refs="handleVideoRefDrop"
        @reorder-refs="handleVideoRefsReorder"
        @drag-start="(type:'head'|'tail'|'refs',i:number|null,url:string)=>onVideoThumbDragStart(type,i,url)"
        @remove-ref="removeVideoReference"
        @refs-reordered="(mediaType:'image'|'video'|'audio')=>{ try { ms.success(mediaType === 'audio' ? '参考音频顺序已更新' : mediaType === 'video' ? '参考视频顺序已更新' : '参考图顺序已更新') } catch {} }"
        @update:prompt="(v:string)=>videoPrompt=v"
        @prompt-blur="onVideoPromptBlur"
        @update:mode="(v:string)=>{ videoMode=v as any; applyVideoModelDefaults(v) }"
        @update:aspect="(v:string)=>videoAspect=v as any"
        @update:seconds="(v:number)=>videoSeconds=v"
        @update:resolution="(v:string)=>videoResolution=v as any"
        @update:wanShotType="(v:'single'|'multi')=>videoWanShotType=v"
        @update:wanPromptExtend="(v:boolean)=>videoWanPromptExtend=v"
        @update:wanAudioUrl="(v:string)=>videoWanAudioUrl=v"
        @update:referenceAudioMetas="handleVideoReferenceAudiosUpdate"
        @update:refVideos="handleVideoRefVideosUpdate"
        @update:soraVersion="(v:'sora-2'|'sora-2-pro')=>videoSoraVersion=v"
        @update:soraHd="(v:boolean)=>videoSoraHd=v"
        :seedanceGenerateAudio="videoSeedanceGenerateAudio"
        @update:seedanceGenerateAudio="(v:boolean) => { videoSeedanceGenerateAudio = v; if(videoActiveNodeId) { const prev: any = (findNode(videoActiveNodeId)?.data as any)?.videoGenInfo || {}; updateNodeData(videoActiveNodeId, { videoGenInfo: { ...prev, seedanceGenerateAudio: v, time: Date.now() } } as any); try { safeSendCanvasCollabEvent('node_update', { id: videoActiveNodeId, patch: { data: { videoGenInfo: { ...prev, seedanceGenerateAudio: v, time: Date.now() } } } }) } catch {} } }"
        @update:seedanceAdvancedEnabled="setSeedanceAdvancedEnabled"
        @send="sendVideoGen"
        @stop="stopVideoGen"
        @preview="(url:string)=>openImagePreview(url)"
        @text-drag-start="(i:number)=>onTextRefDragStart(i)"
        @text-drop="(i:number)=>onTextRefDrop(String(videoActiveNodeId||''), i)"
        :focusRefs="videoFocusRefs"
        :videoInputType="videoInputType"
        @update:videoInputType="onVideoInputTypeChange"
        @update:focusRefs="(val:FocusChip[])=>{ if(videoActiveNodeId) { updateNodeData(videoActiveNodeId, { focusRefs: val }); safeSendCanvasCollabEvent('node_update', { id: videoActiveNodeId, patch: { data: { focusRefs: val } } }) } }"
        @media-mention="(option:MediaMentionOption)=>recordReferenceMention('video', option)"
        @enter-focus-pick="onEnterFocusPick('video')"
      />
      <VoicePanel
        v-if="musicActiveNodeId && activeMusicData?.voiceInfo"
        :key="'voice-' + musicActiveNodeId"
        :draft="activeMusicData.voiceInfo"
        :connected-text="voiceText"
        :busy="voiceTasks.pending.has(musicActiveNodeId)"
        :generated="!!activeMusicData.musicGenInfo?.musicUrl"
        @change="editVoice"
        @generate="generateVoice"
      />
      <MusicPanel
        v-else-if="musicActiveNodeId"
        :key="'music-'+String(musicActiveNodeId)"
        embedded
        :activeId="musicActiveNodeId"
        :pos="null"
        :title="musicTitle"
        :prompt="musicPrompt"
        :category="musicCategory"
        :version="musicVersion"
        :mv="musicMv"
        :instrumental="musicInstrumental"
        :songMood="musicSongMood"
        :isLoading="isNodeLoading(musicActiveNodeId)"
        @update:title="(v:string)=>musicTitle=v"
        @update:prompt="(v:string)=>musicPrompt=v"
        @update:category="(v:any)=>musicCategory=v"
        @update:version="(v:any)=>musicVersion=v"
        @update:mv="(v:string)=>musicMv=v"
        @update:instrumental="(v:boolean)=>musicInstrumental=v"
        @update:songMood="(v:string)=>musicSongMood=v"
        @send="sendMusicGen"
      />
    </CanvasBottomPanel>


  </div>
</template>

<style scoped lang="less">
.vue-flow { height: 100%; }
.node-title { font-weight: 600; color: #333; }
.text-editor { width: 100%; height: 100%; display: flex; padding: 0; }
:deep(.text-editor.n-input) { height: 100%; border: none; background: transparent;  padding: 0; }
:deep(.text-edit .n-input .n-input-wrapper) { padding-left: 0 !important; padding-right: 0 !important; }
.text-display { padding: 0; line-height: 1.6; max-height: 600px; overflow: auto; }
:deep(.text-editor .n-input__textarea-el) { height: 100% !important; min-height: 100% !important; box-sizing: border-box; padding: 0 !important; line-height: 1.6 !important; user-select: text; }
:deep(.text-edit .n-input .n-input-wrapper) { max-height: 600px; padding-left: 0 !important; padding-right: 0 !important; }
:deep(.text-editor .n-input__textarea-el) { max-height: 600px; overflow: auto; user-select: text; }

.drag-mode { cursor: grab; }
.drag-mode:active { cursor: grabbing; }

/* ── 焦点编辑：拾取模式 ── */
/* 使用系统十字准星光标 */
.focus-picking {
  cursor: crosshair !important;
}
.focus-picking :deep(.vue-flow__node) {
  cursor: crosshair !important;
}

/* 点击位置圆框标记 */
.focus-pick-marker {
  position: absolute;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 2px solid rgba(239, 68, 68, 0.85);
  transform: translate(-50%, -50%);
  pointer-events: none;
  z-index: 9998;
  box-shadow: 0 0 0 1px rgba(239, 68, 68, 0.25), inset 0 0 0 1px rgba(255,255,255,0.15);
  animation: marker-appear 0.25s cubic-bezier(0.16, 1, 0.3, 1) both;
}
@keyframes marker-appear {
  from { transform: translate(-50%, -50%) scale(1.6); opacity: 0; }
  to { transform: translate(-50%, -50%) scale(1); opacity: 1; }
}

.focus-picking-tip {
  position: absolute;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9999;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  background: rgba(15, 23, 42, 0.7);
  backdrop-filter: blur(16px) saturate(1.5);
  border: 1px solid rgba(237,207,131, 0.3);
  padding: 10px 18px;
  border-radius: 12px;
  box-shadow: 0 0 0 1px rgba(237,207,131,0.1), 0 8px 24px -4px rgba(0,0,0,0.5);
  color: white;
  pointer-events: auto;
  text-align: center;
}
.focus-picking-tip .tip-title {
  color: #edcf83;
  font-weight: 600;
  font-size: 14px;
  text-shadow: 0 0 8px rgba(237,207,131,0.4);
}
.focus-picking-tip .tip-subtitle {
  font-size: 12px;
  color: #e2e8f0;
  opacity: 0.9;
}

/* ── 局部重绘：拾取模式 ── */
.inpaint-picking {
  cursor: crosshair !important;
}
.inpaint-picking :deep(.vue-flow__node) {
  cursor: crosshair !important;
}

.inpaint-picking-tip {
  position: absolute;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9999;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  background: rgba(15, 23, 42, 0.7);
  backdrop-filter: blur(16px) saturate(1.5);
  border: 1px solid rgba(237,207,131, 0.3);
  padding: 10px 18px;
  border-radius: 12px;
  box-shadow: 0 0 0 1px rgba(237,207,131, 0.1), 0 8px 24px -4px rgba(0, 0, 0, 0.5);
  color: white;
  pointer-events: auto;
  text-align: center;
}
.inpaint-picking-tip .tip-title {
  color: #edcf83;
  font-weight: 600;
  font-size: 14px;
  text-shadow: 0 0 8px rgba(237,207,131, 0.4);
}
.inpaint-picking-tip .tip-subtitle {
  font-size: 12px;
  color: #e2e8f0;
  opacity: 0.9;
}

.focus-tip-enter-active,
.focus-tip-leave-active {
  transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}
.focus-tip-enter-from,
.focus-tip-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-12px);
}



@keyframes gradientShift {
  0% { background-position: 0% 0%; }
  100% { background-position: 100% 0%; }
}
:deep(.glass-gradient) {
  position: absolute;
  left: 0; top: 0; right: 0; bottom: 0;
  border-radius: 8px;
  overflow: hidden;
  z-index: 20;
  pointer-events: none;
  backdrop-filter: blur(8px) saturate(110%);
  -webkit-backdrop-filter: blur(8px) saturate(110%);
  background: linear-gradient(135deg, rgba(59,130,246,0.10), rgba(168,85,247,0.08), rgba(14,165,233,0.10));
}
:deep(.gradient-loading) { position: absolute; left: 0; top: 0; right: 0; bottom: 0; border-radius: 5px; opacity: 0.3; background: linear-gradient(90deg, rgba(114,103,255,0.25), rgba(168,107,247,0.25), rgba(201,135,255,0.25), rgba(135,206,235,0.25)); background-size: 200% 100%; }
:deep(.loading-text) { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); font-size: 12px; color: #374151; letter-spacing: 0.5px; }
:deep(.dark .loading-text) { color: #e5e7eb; }

/* remove content blur */

/* beam animation */
@keyframes beamShift {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
}
:deep(.beam-loading) {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 38%;
  pointer-events: none;
  background: linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.85), rgba(255,255,255,0)),
              linear-gradient(90deg, rgba(59,130,246,0), rgba(59,130,246,0.18), rgba(59,130,246,0));
  filter: blur(2px);
  animation: beamShift 1.8s ease-in-out infinite;
}
:deep(.dark .beam-loading) {
  background: linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.55), rgba(255,255,255,0)),
              linear-gradient(90deg, rgba(59,130,246,0), rgba(59,130,246,0.14), rgba(59,130,246,0));
}

/* remove blur breathing */




@keyframes edgeDash {
  to { stroke-dashoffset: -24; }
}
:deep(.edge-running .vue-flow__edge-path) {
  stroke: #edcf83;
  stroke-width: 2;
  stroke-dasharray: 6 6;
  animation: edgeDash 0.8s linear infinite;
}

:deep(.edge-selected .vue-flow__edge-path) {
  stroke: #666666 !important;
}
:deep(.edge-selected .vue-flow__edge-arrowhead) {
  fill: #666666 !important;
}

:deep(.vue-flow__edge-path) {
  stroke-width: 2.5;
  stroke: #222;
}

:deep(.vue-flow__resize-control.handle) {
  border-color: #666666;
  background-color: #666666;
}
:deep(.vue-flow__resize-control.line) {
  border-color: #222;
}

:deep(.dark) .vue-flow__edge-path {
  stroke: #222;
}

:deep(.vue-flow__handle) {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background-color: #000000;
  border: 1px solid #555555;
  transform-origin: center;
  transition: all 0.2s ease;
  will-change: transform;
  z-index: 10002;
  opacity: 0;
  /* Always allow pointer events to enable gap bridging via ::before */
  pointer-events: auto;

  /* Use gradient for plus icon to free up ::before */
  background-image: linear-gradient(rgb(66, 66, 66), rgb(93, 93, 93)), linear-gradient(rgb(90, 90, 90), rgb(90, 90, 90));
  background-position: center;
  background-size: 55% 1px, 1px 55%;
  background-repeat: no-repeat;
}

.scale-fade-enter-active,
.scale-fade-leave-active {
  transition: all 0.2s ease;
}
.scale-fade-enter-from,
.scale-fade-leave-to {
  opacity: 0;
  transform: scale(0.95);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.toast-slide-enter-active,
.toast-slide-leave-active {
  transition: opacity 0.3s ease, transform 0.3s ease;
}
.toast-slide-enter-from,
.toast-slide-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

/* Disable node hover scale-up (from Tailwind hover:scale-[1.01]) */
:deep(.vue-flow__node .node-card),
:deep(.vue-flow__node .note-card) {
  transform: none !important;
}

/* 方案 A: 苹果生态风格 (简约、高斯模糊、微光晕) */
/* Unified Node Hover (canvas direct hover + layer panel hover) */
:deep(.vue-flow__node) {
  transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

:deep(.vue-flow__node:hover),
:deep(.vue-flow__node.layer-hover) {
  outline: 1.5px solid rgba(255, 255, 255, 0.28);
  outline-offset: 2px;
  border-radius: 8px;
  box-shadow:
    0 8px 28px -6px rgba(0, 0, 0, 0.22),
    0 4px 10px -4px rgba(0, 0, 0, 0.14);
  transform: translateY(-1px);
}
.dark :deep(.vue-flow__node:hover),
.dark :deep(.vue-flow__node.layer-hover) {
  outline: 1.5px solid rgba(255, 255, 255, 0.22);
  box-shadow:
    0 8px 32px -6px rgba(0, 0, 0, 0.45),
    0 4px 12px -4px rgba(0, 0, 0, 0.32);
}

/* Selected nodes override hover style */
:deep(.vue-flow__node.selected:hover),
:deep(.vue-flow__node.selected.layer-hover) {
  transform: translateY(-1px) scale(1.005);
}

/* Enhanced Node Selection Highlight */
:deep(.vue-flow__node.selected) {
  outline: none;
  border-radius: 8px;
  /* 科技蓝高斯模糊阴影 + 1px 细光晕 */
  box-shadow:
    0 0 0 2px rgba(10, 132, 255, 0.8),    /* 清脆科技蓝边框 */
    0 4px 24px rgba(10, 132, 255, 0.25),  /* 柔和科技蓝外层发光 */
    0 2px 8px rgba(10, 132, 255, 0.15);   /* 紧凑发光层 */
  transform: scale(1.005);
}
.dark :deep(.vue-flow__node.selected) {
  box-shadow:
    0 0 0 2px rgba(94, 92, 230, 0.9),     /* 柔和蓝紫边框 */
    0 4px 32px rgba(94, 92, 230, 0.35),   /* 柔和蓝紫发光 */
    0 2px 12px rgba(94, 92, 230, 0.25);
}
:deep(.vue-flow__node.selected[data-type="group"]),
:deep(.vue-flow__node-group.selected) {
  outline: none;
  border-radius: 16px;
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.18),
    0 10px 28px rgba(15, 23, 42, 0.16);
}
.dark :deep(.vue-flow__node.selected[data-type="group"]),
.dark :deep(.vue-flow__node-group.selected) {
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.16),
    0 16px 36px rgba(0, 0, 0, 0.34);
}
:deep(.vue-flow__node.selected[data-type="group"])::before,
:deep(.vue-flow__node.selected[data-type="group"])::after,
:deep(.vue-flow__node-group.selected)::before,
:deep(.vue-flow__node-group.selected)::after {
  content: '';
  position: absolute;
  inset: -7px;
  pointer-events: none;
  border-radius: 18px;
}
:deep(.vue-flow__node.selected[data-type="group"])::before,
:deep(.vue-flow__node-group.selected)::before {
  border: 1px solid rgba(255, 255, 255, 0.34);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.08),
    0 0 0 1px rgba(0, 0, 0, 0.10);
}
:deep(.vue-flow__node.selected[data-type="group"])::after,
:deep(.vue-flow__node-group.selected)::after {
  inset: -11px;
  border: 1px solid rgba(255, 255, 255, 0.10);
  opacity: 0.9;
}
.dark :deep(.vue-flow__node.selected[data-type="group"])::before,
.dark :deep(.vue-flow__node-group.selected)::before {
  border-color: rgba(255, 255, 255, 0.28);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.06),
    0 0 18px rgba(255, 255, 255, 0.10);
}
.dark :deep(.vue-flow__node.selected[data-type="group"])::after,
.dark :deep(.vue-flow__node-group.selected)::after {
  border-color: rgba(255, 255, 255, 0.08);
}

/* Invisible Hit Area Expansion (Bridge the gap) */
:deep(.vue-flow__handle)::before {
  content: '';
  position: absolute;
  top: -10px;
  left: -10px;
  right: -10px;
  bottom: -10px;
  border-radius: 50%;
  background: transparent;
  z-index: -1;
}

/* Node Hover: Show Handle & Animate Outward */
:deep(.vue-flow__node:hover .vue-flow__handle) {
  opacity: 1;
}

/* Left Handle Animation */
:deep(.vue-flow__handle-left) { transform: translate(-50%, -50%) scale(0.8); }
:deep(.vue-flow__node:hover .vue-flow__handle-left) { transform: translate(calc(-50% - 12px), -50%) scale(1); }
:deep(.vue-flow__handle-left:hover) { transform: translate(calc(-50% - 12px), -50%) scale(1.6) !important; }

/* Right Handle Animation */
:deep(.vue-flow__handle-right) { transform: translate(50%, -50%) scale(0.8); }
:deep(.vue-flow__node:hover .vue-flow__handle-right) { transform: translate(calc(50% + 12px), -50%) scale(1); }
:deep(.vue-flow__handle-right:hover) { transform: translate(calc(50% + 12px), -50%) scale(1.6) !important; }

/* Top Handle Animation */
:deep(.vue-flow__handle-top) { transform: translate(-50%, -50%) scale(0.8); }
:deep(.vue-flow__node:hover .vue-flow__handle-top) { transform: translate(-50%, calc(-50% - 12px)) scale(1); }
:deep(.vue-flow__handle-top:hover) { transform: translate(-50%, calc(-50% - 12px)) scale(1.6) !important; }

/* Bottom Handle Animation */
:deep(.vue-flow__handle-bottom) { transform: translate(-50%, 50%) scale(0.8); }
:deep(.vue-flow__node:hover .vue-flow__handle-bottom) { transform: translate(-50%, calc(50% + 12px)) scale(1); }
:deep(.vue-flow__handle-bottom:hover) { transform: translate(-50%, calc(50% + 12px)) scale(1.6) !important; }

/* Handle Hover: Styling (Transform handled above) */
:deep(.vue-flow__handle:hover) {
  background-color: #edcf83;
  border-color: #ffffff;
  box-shadow: 0 0 0 4px rgba(237,207,131, 0.2);
  /* Dark Icon for Contrast */
  background-image: linear-gradient(#000, #000), linear-gradient(#000, #000);
}

:deep(.connect-hover-target) {
  outline: 2px solid #acacac;
  outline-offset: 2px;
  border-radius: 5px;
  box-shadow: 0 0 0 6px rgba(237,207,131, 0.12);
}

:deep(.vue-flow__node) { z-index: 2; }
:deep(.vue-flow__node[data-type="note"]) { z-index: 1; }
:deep(.vue-flow__node[data-type="group"]) { z-index: -5; }

.is-node-dragging :deep(.vue-flow__node) { transition: none !important; }
.is-node-dragging :deep(.vue-flow__edge) { transition: none !important; }
.is-node-dragging :deep(.node-card) {
  transition: none !important;
}
.is-node-dragging :deep(.node-card:hover) {
  transform: none !important;
  box-shadow: var(--tw-shadow, 0 1px 2px 0 rgb(0 0 0 / 0.05)) !important;
}


</style>
