<script setup lang="ts">
import { ref, shallowRef, markRaw, onMounted, onBeforeUnmount, nextTick, computed } from 'vue'
import { VueFlow } from '@vue-flow/core'
import { Background, BackgroundVariant } from '@vue-flow/additional-components'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import '@vue-flow/node-resizer/dist/style.css'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/store'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { useMessage, NButton, NTooltip, NIcon } from 'naive-ui'
import { RemoveOutline, AddOutline } from '@vicons/ionicons5'
import lightDarkLogo from '@/components/lightDarkLogo.vue'
import { fetchCanvasPublicDetail, fetchCanvasClone } from '@/api/canvasProject'
import { fetchCanvasTemplateDetail, useCanvasTemplate } from '@/api/canvasTemplate'
import TextNode from './components/nodes/TextNode.vue'
import { DEFAULT_CANVAS_IMAGE_MODEL, getDefaultSizeForMode } from './composables/useCanvasImageRefs'
import ImageNode from './components/nodes/ImageNode.vue'
import VideoNode from './components/nodes/VideoNode.vue'
import GroupNode from './components/nodes/GroupNode.vue'
import NoteNode from './components/nodes/NoteNode.vue'
import MusicNode from './components/nodes/MusicNode.vue'
import CommentNode from './components/nodes/CommentNode.vue'
import LLMPanel from './components/panels/LLMPanel.vue'
import ImagePanel from './components/panels/ImagePanel.vue'
import VideoPanel from './components/panels/VideoPanel.vue'
import CanvasBottomPanel from './components/panels/CanvasBottomPanel.vue'
import { useNodePropagation } from './composables/useNodePropagation'
import { useVueFlow } from '@vue-flow/core'
import { SvgIcon } from '@/components/common'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const ms = useMessage()

const nodes = shallowRef<any[]>([])
const edges = shallowRef<any[]>([])
function sanitizeNodes(arr: any[]) {
  const ids = new Set<string>()
  const list = Array.isArray(arr) ? arr : []
  for (const n of list) {
    if (!n || typeof n !== 'object' || String((n as any).type || '') === 'agent') continue
    const id = String((n as any).id || '').trim()
    if (id) ids.add(id)
  }
  const seen = new Set<string>()
  const out: any[] = []
  for (const n of list) {
    if (!n || typeof n !== 'object' || String((n as any).type || '') === 'agent') continue
    const id = String((n as any).id || '').trim()
    if (!id) continue
    const node: any = { ...(n as any), id }
    const parentId = String((node as any).parentNode || '').trim()
    if (parentId && (!ids.has(parentId) || parentId === id)) {
      delete (node as any).parentNode
      delete (node as any).extent
      delete (node as any).expandParent
    }
    const pos = (node as any).position || {}
    const px = Number((pos as any).x || 0)
    const py = Number((pos as any).y || 0)
    node.position = { x: px, y: py }
    if (!seen.has(id)) { seen.add(id); out.push(node) }
  }
  return out
}
function sanitizeEdges(arr: any[], nodeIds: Set<string>) {
  const seen = new Set<string>()
  const out: any[] = []
  const list = Array.isArray(arr) ? arr : []
  for (const e of list) {
    if (!e || typeof e !== 'object') continue
    const id = String((e as any).id || '').trim()
    const s = String((e as any).source || '').trim()
    const t = String((e as any).target || '').trim()
    if (!id || !s || !t) continue
    if (!nodeIds.has(s) || !nodeIds.has(t)) continue
    const edge: any = { ...(e as any), id, source: s, target: t }
    if (!seen.has(id)) { seen.add(id); out.push(edge) }
  }
  return out
}
const initialLoading = ref(true)
const loadError = ref('')
const canvasTitle = ref('画布预览')
const snapshotUrl = ref('')
const creating = ref(false)

const llmActiveNodeId = ref<string | null>(null)
const llmPanelPos = ref<{ x: number; y: number } | null>(null)
const llmPrompt = ref('')
const llmModel = ref('')

const imgActiveNodeId = ref<string | null>(null)
const hideImagePanel = computed(() => {
  const id = imgActiveNodeId.value
  if (!id) return false
  const node = findNode(String(id)) as any
  const data: any = node?.data || {}
  return !!(data.cropInfo || data.expandInfo)
})
const imgPanelPos = ref<{ x: number; y: number } | null>(null)
const imgPrompt = ref('')
const imgMode = ref<string>(DEFAULT_CANVAS_IMAGE_MODEL)
const imgScale = ref('1:1')
const imgSize = ref(getDefaultSizeForMode(DEFAULT_CANVAS_IMAGE_MODEL))
const imgBackground = ref('auto')
const imgRefImages = ref<string[]>([])
const imgStyleRefImages = ref<string[]>([])
const imgCharRefImages = ref<string[]>([])
const imgOmniRefImages = ref<string[]>([])
const imgRefWeightIw = ref<number>(1)
const imgStyleWeightSw = ref<number>(0)
const imgCharWeightCw = ref<number>(0)
const imgOmniWeightOw = ref<number>(0)

const videoActiveNodeId = ref<string | null>(null)
const videoPanelPos = ref<{ x: number; y: number } | null>(null)
const videoPrompt = ref('')
const videoMode = ref('luma')
const videoAspect = ref('3:4')
const videoSeconds = ref(10)
const videoResolution = ref('720p')
const videoInputType = ref<'reference' | 'head-tail'>('reference')
const videoHeadImage = ref<string | null>(null)
const videoTailImage = ref<string | null>(null)
const videoRefImages = ref<string[]>([])
const videoElMap = ref<Record<string, HTMLVideoElement | null>>({})

const imagePreviewVisible = ref(false)
const imagePreviewUrls = ref<string[]>([])
const videoPreviewVisible = ref(false)
const videoPreviewUrl = ref('')
const videoPreviewControls = ref(false)

let resizeRaf: number | null = null

const props = defineProps<{ canvasId?: string; share?: string; templateId?: string | number; hideTopbar?: boolean; fitContainer?: boolean }>()

const templateIdRef = computed(() => {
  const v = props.templateId ?? route.query?.templateId
  return v !== undefined && v !== null && String(v).trim() !== '' ? String(v).trim() : ''
})
const isTemplateMode = computed(() => !!templateIdRef.value)

async function load() {
  initialLoading.value = true
  loadError.value = ''
  try {
    if (isTemplateMode.value) {
      const rsp: any = await fetchCanvasTemplateDetail({ templateId: Number(templateIdRef.value) })
      const tpl = rsp?.data || rsp || {}
      const title = tpl?.title || ''
      const content = tpl?.content || ''
      snapshotUrl.value = tpl?.snapshotUrl || ''
      if (title) canvasTitle.value = title
      if (typeof content === 'string' && content) {
        try {
          const obj = JSON.parse(content)
          const rawNodes = Array.isArray(obj?.nodes) ? obj.nodes : []
          const cleanedNodes = sanitizeNodes(rawNodes)
          const nodeIds = new Set<string>(cleanedNodes.map((n: any) => String((n as any).id || '')))
          const rawEdges = Array.isArray(obj?.edges) ? obj.edges : []
          const cleanedEdges = sanitizeEdges(rawEdges, nodeIds)
          nodes.value = markRaw(cleanedNodes)
          edges.value = markRaw(cleanedEdges)
        } catch {
          nodes.value = []
          edges.value = []
        }
      } else {
        nodes.value = []
        edges.value = []
      }
      return
    }
    const canvasId = String(props.canvasId || route.query?.canvasId || '').trim()
    const share = String(props.share || route.query?.share || '').trim()
    if (!canvasId || !share) { loadError.value = '链接不完整或已失效'; return }
    const rsp: any = await fetchCanvasPublicDetail({ canvasId, share })
    const title = rsp?.title || rsp?.data?.title || ''
    const content = rsp?.content || rsp?.data?.content || ''
    snapshotUrl.value = rsp?.snapshotUrl || rsp?.data?.snapshotUrl || ''
    if (title) canvasTitle.value = title
    if (typeof content === 'string' && content) {
      try {
        const obj = JSON.parse(content)
        const rawNodes = Array.isArray(obj?.nodes) ? obj.nodes : []
        const cleanedNodes = sanitizeNodes(rawNodes)
        const nodeIds = new Set<string>(cleanedNodes.map((n: any) => String((n as any).id || '')))
        const rawEdges = Array.isArray(obj?.edges) ? obj.edges : []
        const cleanedEdges = sanitizeEdges(rawEdges, nodeIds)
        nodes.value = markRaw(cleanedNodes)
        edges.value = markRaw(cleanedEdges)
      } catch {
        nodes.value = []
        edges.value = []
      }
    } else {
      nodes.value = []
      edges.value = []
    }
  } catch (e: any) {
    loadError.value = 'Failed to load canvas'
  } finally {
    initialLoading.value = false
    try { await nextTick(); setTimeout(() => { try { fitView() } catch {} }, 0) } catch {}
  }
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
function onResize() {
  try { if (resizeRaf) { cancelAnimationFrame(resizeRaf as any); resizeRaf = null } } catch {}
  try {
    resizeRaf = requestAnimationFrame(() => {
      try {
        if (llmActiveNodeId.value) updateLLMPanelPosition()
        else if (imgActiveNodeId.value) updateImagePanelPosition()
        else if (videoActiveNodeId.value) updateVideoPanelPosition()
      } catch {}
    })
  } catch {}
}

const { onNodeClick, onPaneClick, findNode, zoomIn, zoomOut, fitView, viewport, zoomTo, updateNodeData } = useVueFlow()

function isNodeLoading(id: string | null) { if (!id) return false; const node = findNode(id); return !!((node as any)?.data as any)?.isLoading }
function safeSendCanvasCollabEvent(_type: string, _payload: any) {}
function getConnectedImageRefs(nodeId: string) { try { const api = useNodePropagation({ findNode, updateNodeData, safeSendCanvasCollabEvent }); return api.getConnectedImageRefs(edges.value as any[], nodeId) } catch { return [] } }

onMounted(() => {
  load()
  onNodeClick(({ node }) => {
    if ((node as any).type === 'text') {
      llmActiveNodeId.value = node.id
      updateLLMPanelPosition()
      try {
        const info: any = (findNode(node.id)?.data as any)?.llmInfo
        llmPrompt.value = info?.prompt || ''
        llmModel.value = info?.model || ''
      } catch { llmPrompt.value = '' }
      imgActiveNodeId.value = null; imgPanelPos.value = null
      videoActiveNodeId.value = null; videoPanelPos.value = null
    } else if ((node as any).type === 'image') {
      imgActiveNodeId.value = node.id
      updateImagePanelPosition()
      imgPrompt.value = ''
      imgMode.value = DEFAULT_CANVAS_IMAGE_MODEL
      imgScale.value = '1:1'
      imgSize.value = getDefaultSizeForMode(DEFAULT_CANVAS_IMAGE_MODEL)
      try {
        const info: any = (findNode(node.id)?.data as any)?.imgGenInfo
        if (info) {
          imgPrompt.value = info?.prompt || ''
          imgMode.value = info.mode || DEFAULT_CANVAS_IMAGE_MODEL
          imgBackground.value = info.background || 'auto'
          imgSize.value = info.size || getDefaultSizeForMode(imgMode.value)
          imgScale.value = info.scale || '1:1'
          const refs: string[] = Array.isArray(info?.referenceImages) ? info.referenceImages.filter((u: any) => !!u) : (Array.isArray(info?.refImages) ? info.refImages.filter((u: any) => !!u) : [])
          imgRefImages.value = refs
          imgStyleRefImages.value = Array.isArray(info?.styleReferenceImages) ? info.styleReferenceImages.filter((u: any) => !!u).slice(0, 5) : []
          imgCharRefImages.value = Array.isArray(info?.characterReferenceImages) ? info.characterReferenceImages.filter((u: any) => !!u).slice(0, 5) : []
          imgOmniRefImages.value = Array.isArray(info?.omniReferenceImages) ? info.omniReferenceImages.filter((u: any) => !!u).slice(0, 1) : []
          imgRefWeightIw.value = typeof info?.refWeightIw === 'number' ? info.refWeightIw : 1
          imgStyleWeightSw.value = typeof info?.styleWeightSw === 'number' ? info.styleWeightSw : 0
          imgCharWeightCw.value = typeof info?.characterWeightCw === 'number' ? info.characterWeightCw : 0
          imgOmniWeightOw.value = typeof info?.omniWeightOw === 'number' ? info.omniWeightOw : 0
        }
      } catch {}
      llmActiveNodeId.value = null; llmPanelPos.value = null
      videoActiveNodeId.value = null; videoPanelPos.value = null
    } else if ((node as any).type === 'video') {
      videoActiveNodeId.value = node.id
      updateVideoPanelPosition()
      try {
        const info: any = (findNode(node.id)?.data as any)?.videoGenInfo
        videoPrompt.value = info?.prompt || ''
        videoInputType.value = info?.videoInputType === 'head-tail' ? 'head-tail' : 'reference'
        videoHeadImage.value = info?.headImage || null
        videoTailImage.value = info?.tailImage || null
        videoMode.value = info?.mode || 'luma'
        videoAspect.value = info?.aspect || '3:4'
        videoSeconds.value = typeof info?.seconds === 'number' ? info.seconds : 10
        videoResolution.value = info?.resolution || '720p'
        const refs: string[] = Array.isArray(info?.referenceImages) ? info.referenceImages.filter((u: any) => !!u) : (Array.isArray(info?.refImages) ? info.refImages.filter((u: any) => !!u) : [])
        videoRefImages.value = refs
      } catch { videoPrompt.value = '' }
      llmActiveNodeId.value = null; llmPanelPos.value = null
      imgActiveNodeId.value = null; imgPanelPos.value = null
    }
  })
  onPaneClick(() => {
    llmActiveNodeId.value = null; llmPanelPos.value = null
    imgActiveNodeId.value = null; imgPanelPos.value = null
    videoActiveNodeId.value = null; videoPanelPos.value = null
  })
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  try { if (resizeRaf) { cancelAnimationFrame(resizeRaf as any); resizeRaf = null } } catch {}
  try {
    const map = { ...videoElMap.value }
    for (const k in map) { try { map[k]?.pause?.() } catch {} }
  } catch {}
})

function openImagePreview(urls: string | string[]) {
  const arr = Array.isArray(urls) ? urls : [urls]
  imagePreviewUrls.value = arr.filter((u) => !!u)
  imagePreviewVisible.value = imagePreviewUrls.value.length > 0
}
function openVideoPreview(payload: string | { id: string; url: string }) {
  const url = typeof payload === 'string' ? payload : payload.url
  videoPreviewUrl.value = String(url || '')
  if (videoPreviewUrl.value) videoPreviewVisible.value = true
}
function setVideoEl(id: string, el: HTMLVideoElement | null) {
  try { if (videoElMap.value[id] === el) return } catch {}
  try {
    Promise.resolve().then(() => {
      try {
        if (videoElMap.value[id] === el) return
        const m = { ...videoElMap.value }
        m[id] = el
        videoElMap.value = m
      } catch {}
    })
  } catch {}
}
function onVideoMouseEnter(id: string) {
  try { videoElMap.value[id]?.play?.() } catch {}
}
function onVideoMouseLeave(id: string) {
  try { videoElMap.value[id]?.pause?.() } catch {}
}

async function createCopy() {
  if (!authStore.isLogin) { authStore.setLoginDialog(true); return }
  try {
    creating.value = true
    if (isTemplateMode.value) {
      const teamIdStr = String(localStorage.getItem('lastActiveTeamId') || '').trim()
      const teamId = teamIdStr ? Number(teamIdStr) : undefined
      const rsp: any = await useCanvasTemplate({ templateId: Number(templateIdRef.value), teamId })
      const newId = rsp?.canvasId || rsp?.data?.canvasId
      if (!newId) { ms.error('应用模板失败'); return }
      router.push({ path: '/canvas', query: { canvasId: String(newId), new: '1' } })
      return
    }
    const title = `${canvasTitle.value || '未命名画布'} 副本`
    const rsp: any = await fetchCanvasClone({
      sourceCanvasId: String(props.canvasId || route.query.canvasId || ''),
      share: String(props.share || route.query.share || ''),
      title,
    })
    const newId = rsp?.canvasId || rsp?.data?.canvasId
    if (!newId) { ms.error('创建副本失败'); return }
    router.push({ path: '/canvas', query: { canvasId: String(newId) } })
  } catch {
    ms.error(isTemplateMode.value ? '应用模板失败,请稍后重试' : '创建副本失败，请稍后重试')
  } finally {
    creating.value = false
  }
}

function fit() { try { fitView() } catch {} }
defineExpose({ createCopy, fit })
</script>

<template>
  <div class="w-full relative" :class="props.fitContainer ? 'h-full' : 'h-[calc(100vh-var(--app-header-height,0px))]'">
    <div v-if="initialLoading" class="fixed inset-0 z-[2000] flex flex-col gap-5 items-center justify-center bg-white/80 dark:bg-black/50" role="status" aria-live="polite" aria-busy="true">
      <img class="openflower-logo-spinner" src="/logo-dark.svg" width="64" height="64" alt="">
      <span>正在加载画布...</span>
    </div>
    <div v-else-if="loadError" class="fixed inset-0 z-[2000] flex items-center justify-center">
      <div class="px-6 py-4 rounded-lg bg-white dark:bg-[#181818] border border-gray-200 dark:border-[#333] text-gray-700 dark:text-gray-200 shadow-lg">
        <div class="text-sm">{{ loadError }}</div>
      </div>
    </div>
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      :elements-selectable="false"
      :nodes-draggable="false"
      :nodes-connectable="false"
      :select-nodes-on-drag="false"
      :zoom-on-scroll="true"
      :pan-on-scroll="true"
      :pan-on-drag="true"
      :min-zoom="0.1"
    >
      <Background :variant="BackgroundVariant.Dots" />

      <template #node-text="{ id, data }">
        <TextNode :id="id" :data="data" :selected="false" :editable="false" :isLocked="true" :rows="6" />
      </template>
      <template #node-image="{ id, data }">
        <ImageNode :id="id" :data="data" :selected="false" :editable="false" @preview-image="(urls:any)=>openImagePreview(urls)" />
      </template>
      <template #node-video="{ id, data }">
        <VideoNode :id="id" :data="data" :selected="false" :editable="false" :setVideoEl="(el:any)=>setVideoEl(id, el)" @mouseenter="()=>onVideoMouseEnter(id)" @mouseleave="()=>onVideoMouseLeave(id)" @preview-video="(payload:any)=>openVideoPreview(payload)" />
      </template>
      <template #node-group="{ id, data }">
        <GroupNode :id="id" :data="data" :selected="false" />
      </template>
      <template #node-note="{ id, data }">
        <NoteNode :id="id" :data="data" :selected="false" :isLocked="true" />
      </template>
      <template #node-music="{ id, data }">
        <MusicNode :id="id" :data="data" :selected="false" :editable="false" />
      </template>
      <template #node-comment="{ id, data }">
        <CommentNode :id="id" :data="data" :share="String(props.share || route.query.share || '')" :selected="false" />
      </template>
    </VueFlow>

    <CanvasBottomPanel :activeId="llmActiveNodeId || imgActiveNodeId || videoActiveNodeId" :activeType="(llmActiveNodeId?'text':(imgActiveNodeId?'image':(videoActiveNodeId?'video':null))) as any">
      <LLMPanel
        v-if="llmActiveNodeId"
        embedded
        :activeId="llmActiveNodeId"
        :pos="null"
        :prompt="llmPrompt"
        :model="llmModel"
        :mediaRefs="(llmActiveNodeId ? getConnectedImageRefs(llmActiveNodeId) : [])"
        :isLoading="isNodeLoading(llmActiveNodeId)"
        :readonly="true"
        @preview-media="(url:string)=>openImagePreview(url)"
      />
      <ImagePanel
        v-if="imgActiveNodeId && !hideImagePanel"
        embedded
        :activeId="imgActiveNodeId"
        :pos="null"
        :prompt="imgPrompt"
        :mode="imgMode"
        :scale="imgScale"
        :size="imgSize"
        :background="imgBackground"
        :refImages="imgRefImages"
        :styleRefImages="imgStyleRefImages"
        :charRefImages="imgCharRefImages"
        :omniRefImages="imgOmniRefImages"
        :refWeightIw="imgRefWeightIw"
        :styleWeightSw="imgStyleWeightSw"
        :charWeightCw="imgCharWeightCw"
        :omniWeightOw="imgOmniWeightOw"
        :isLoading="isNodeLoading(imgActiveNodeId)"
        :readonly="true"
        @preview="(url:string)=>openImagePreview(url)"
      />
      <VideoPanel
        v-if="videoActiveNodeId"
        embedded
        :activeId="videoActiveNodeId"
        :pos="null"
        :video-input-type="videoInputType"
        :headImage="videoHeadImage"
        :tailImage="videoTailImage"
        :refImages="videoRefImages"
        :prompt="videoPrompt"
        :mode="videoMode"
        :aspect="videoAspect"
        :seconds="videoSeconds"
        :resolution="videoResolution"
        :isLoading="isNodeLoading(videoActiveNodeId)"
        :readonly="true"
        @preview="(url:string)=>openImagePreview(url)"
      />
    </CanvasBottomPanel>

    <div class="canvas-toolbar-bottom-left absolute bottom-3 left-3 z-[10000] flex items-center gap-1 pointer-events-auto bg-white/70 dark:bg-[#181818]/70 backdrop-blur-md border border-[#e5e7eb]/60 dark:border-[#333]/60 rounded-full shadow-lg px-2 py-1">
      <n-tooltip placement="top">
        <template #trigger>
          <n-button quaternary circle size="small" @click="zoomOut()"><n-icon size="16"><RemoveOutline /></n-icon></n-button>
        </template>
         缩小
      </n-tooltip>
      <n-popover trigger="click" placement="top" :show-arrow="false" style="padding: 4px; border-radius: 12px;">
        <template #trigger>
           <div class="w-[48px] text-center text-xs font-medium cursor-pointer select-none text-gray-700 dark:text-gray-200 hover:text-[#edcf83] transition-colors" style="font-feature-settings: 'tnum';">
             {{ Math.round((viewport?.zoom || 1) * 100) }}%
           </div>
        </template>
        <div class="flex flex-col gap-1 min-w-[140px] p-1 bg-white dark:bg-[#181818] rounded-lg border border-[#e5e7eb] dark:border-[#333]">
          <div class="px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded cursor-pointer text-xs flex items-center justify-between transition-colors text-gray-700 dark:text-gray-200" @click="zoomIn()">
            <span>放大画布</span>
          </div>
          <div class="px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded cursor-pointer text-xs flex items-center justify-between transition-colors text-gray-700 dark:text-gray-200" @click="zoomOut()">
            <span>缩小画布</span>
          </div>
          <div class="px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded cursor-pointer text-xs flex items-center justify-between transition-colors text-gray-700 dark:text-gray-200" @click="fitView()">
            <span>适应内容</span>
          </div>
          <div class="h-px bg-gray-100 dark:bg-gray-700 my-1"></div>
          <div class="px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded cursor-pointer text-xs transition-colors text-gray-700 dark:text-gray-200" @click="zoomTo(0.5)">缩放至 50%</div>
          <div class="px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded cursor-pointer text-xs flex items-center justify-between transition-colors text-gray-700 dark:text-gray-200" @click="zoomTo(1.0)">
              <span>缩放至 100%</span>
          </div>
          <div class="px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded cursor-pointer text-xs transition-colors text-gray-700 dark:text-gray-200" @click="zoomTo(2.0)">缩放至 200%</div>
        </div>
      </n-popover>
      <n-tooltip placement="top">
        <template #trigger>
          <n-button quaternary circle size="small" @click="zoomIn()"><n-icon size="16"><AddOutline /></n-icon></n-button>
        </template>
        放大
      </n-tooltip>
    </div>

    <div v-if="!hideTopbar" class="preview-topbar absolute top-0 left-0 right-0 z-[10001] pointer-events-auto">
      <div class="mx-auto px-3 pt-3 pb-6 flex items-center justify-between">
        <div class="flex items-center gap-3">
          <lightDarkLogo :h="28" class="cursor-pointer" @click="router.push('/projects')" />
          <span class="font-semibold text-sm text-white">{{ canvasTitle }}</span>
        </div>
        <div class="flex items-center gap-3">
           <span class="text-xs sm:text-sm text-white/90">{{ isTemplateMode ? '您正在预览模板,点击右侧按钮即可基于此模板创建画布' : '您正在以只读模式查看该工作流，预览中的参考图片内容仅供参考' }}</span>
          <NButton type="primary" size="small" :loading="creating" @click="createCopy">{{ isTemplateMode ? '使用此模板' : '创建副本' }}</NButton>
        </div>
      </div>
    </div>
    <div v-if="imagePreviewVisible" class="fixed inset-0 z-[10003] bg-black/70 backdrop-blur-sm flex items-center justify-center" @click.self="imagePreviewVisible=false">
      <div class="relative inline-block">
        <img :src="previewMediaUrl(imagePreviewUrls[0])" class="object-contain rounded-xl" :style="{ maxWidth: 'calc(100vw - 80px)', maxHeight: 'calc(100vh - 160px)' }" />
        <button class="absolute -top-8 -right-8 w-9 h-9 flex items-center justify-center rounded-full bg-white/95 dark:bg-[#181818]/95 border border-gray-200 dark:border-[#333] text-gray-700 dark:text-gray-200 shadow" @click="imagePreviewVisible=false">
          <SvgIcon icon="mingcute:close-line" class="w-5 h-5" />
        </button>
      </div>
    </div>

    <div v-if="videoPreviewVisible" class="fixed inset-0 z-[10003] bg-black/70 backdrop-blur-sm flex items-center justify-center" @click.self="videoPreviewVisible=false">
      <div class="relative inline-block">
        <video :src="previewMediaUrl(videoPreviewUrl)" :controls="videoPreviewControls" autoplay playsinline class="object-contain rounded-xl" :style="{ maxWidth: 'calc(100vw - 80px)', maxHeight: 'calc(100vh - 160px)' }" @mouseenter="videoPreviewControls = true" @mouseleave="videoPreviewControls = false" />
        <button class="absolute -top-8 -right-8 w-9 h-9 flex items-center justify-center rounded-full bg-white/95 dark:bg-[#181818]/95 border border-gray-200 dark:border-[#333] text-gray-700 dark:text-gray-200 shadow" @click="videoPreviewVisible=false">
          <SvgIcon icon="mingcute:close-line" class="w-5 h-5" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.vue-flow { height: 100%; }
.node-title { font-weight: 600; color: #333; }
:deep(.node-card) { background-color: #181818 !important; border: 1px solid #333 !important; }
:deep(.node-card:hover) { border-color: #edcf83 !important; }
:deep(.vue-flow__edge-path) { stroke-width: 2.5; stroke: #222; }
:deep(.dark) .vue-flow__edge-path { stroke: #222; }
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
  pointer-events: auto;
  background-image: linear-gradient(rgb(66, 66, 66), rgb(93, 93, 93)), linear-gradient(rgb(90, 90, 90), rgb(90, 90, 90));
  background-position: center;
  background-size: 55% 1px, 1px 55%;
  background-repeat: no-repeat;
}
:deep(.vue-flow__handle)::before {
  content: '';
  position: absolute;
  top: -20px;
  left: -20px;
  right: -20px;
  bottom: -20px;
  border-radius: 50%;
  background: transparent;
  z-index: -1;
}
:deep(.vue-flow__node:hover .vue-flow__handle) { opacity: 1; }
:deep(.vue-flow__handle-left) { transform: translate(-50%, -50%) scale(0.8); }
:deep(.vue-flow__node:hover .vue-flow__handle-left) { transform: translate(calc(-50% - 12px), -50%) scale(1); }
:deep(.vue-flow__handle-left:hover) { transform: translate(calc(-50% - 12px), -50%) scale(1.6) !important; }

:deep(.vue-flow__handle-right) { transform: translate(50%, -50%) scale(0.8); }
:deep(.vue-flow__node:hover .vue-flow__handle-right) { transform: translate(calc(50% + 12px), -50%) scale(1); }
:deep(.vue-flow__handle-right:hover) { transform: translate(calc(50% + 12px), -50%) scale(1.6) !important; }

:deep(.vue-flow__handle-top) { transform: translate(-50%, -50%) scale(0.8); }
:deep(.vue-flow__node:hover .vue-flow__handle-top) { transform: translate(-50%, calc(-50% - 12px)) scale(1); }
:deep(.vue-flow__handle-top:hover) { transform: translate(-50%, calc(-50% - 12px)) scale(1.6) !important; }

:deep(.vue-flow__handle-bottom) { transform: translate(-50%, 50%) scale(0.8); }
:deep(.vue-flow__node:hover .vue-flow__handle-bottom) { transform: translate(-50%, calc(50% + 12px)) scale(1); }
:deep(.vue-flow__handle-bottom:hover) { transform: translate(-50%, calc(50% + 12px)) scale(1.6) !important; }

:deep(.vue-flow__handle:hover) {
  background-color: #edcf83;
  border-color: #ffffff;
  box-shadow: 0 0 0 4px rgba(237,207,131, 0.2);
  background-image: linear-gradient(#000, #000), linear-gradient(#000, #000);
}
.preview-topbar { background: linear-gradient(to bottom, rgba(0,0,0,0.75), rgba(0,0,0,0)); }
</style>
