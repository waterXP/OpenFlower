<script setup lang="ts">
import { NodeResizer } from '@vue-flow/node-resizer'
import CanvasNodeToolbar from '../toolbar/CanvasNodeToolbar.vue'
import { Handle, Position } from '@vue-flow/core'
import { computed, ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { NPopover, NTooltip } from 'naive-ui'
import { canvasFeatures } from '@/constants/canvasFeatures'
import { t } from '@/locales'
import { uploadFileDirect } from '@/api/directUpload'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { normalizeVideoLastFrameUrl } from '@/views/video/videoLastFrame'
import { getCanvasSeedanceDraftEligibility, getCanvasSeedanceFinalEligibility } from '../../composables/utils/seedanceDraftCanvas'
const props = defineProps<{ id: string; data: any; platformTools?: boolean; toolPending?: boolean; selected: boolean; editable: boolean; hidden?: boolean; currentUserId?: string; registerNodeEl?: (id: string, el: Element | null) => void; setVideoEl?: (el: HTMLVideoElement | null) => void }>()
const showVideoEnhance = computed(() => canvasFeatures.videoEnhance && props.platformTools && !localUploading.value && !props.toolPending && !props.data?.isLoading &&
  !props.data?.uploading && !!String(props.data?.content || '').trim())
const emit = defineEmits<{ (e: 'start-edit-title'): void; (e: 'commit-edit-title', ev: FocusEvent): void; (e: 'upload-video', ev: Event): void; (e: 'loadedmetadata', ev?: Event): void; (e: 'mouseenter'): void; (e: 'mouseleave'): void; (e: 'click', ev: MouseEvent): void; (e: 'preview-video', payload: string | { id: string; url: string }): void; (e: 'connect-start'): void; (e: 'connect-start-left'): void; (e: 'add-to-assets'): void; (e: 'video-hd', resolution: '720P'|'1080P'): void; (e: 'seedance-final'): void; (e: 'seedance-final-retry'): void; (e: 'node-patch', patch: any): void; (e: 'delete-node'): void }>()
const rootEl = ref<HTMLElement | null>(null)
const inView = ref(false)
let io: IntersectionObserver | null = null
const localUploading = ref(false)
const localProgress = ref(0)
const progressPercent = computed(() => {
  const p = (props.data||{}).progress
  if (typeof p === 'number') {
    if (!isFinite(p) || p <= 0) return null
    return Math.max(0, Math.min(100, Math.floor(p)))
  }
  const s = String(p||'').replace('%','')
  const n = parseInt(s)
  if (isNaN(n) || n <= 0) return null
  return Math.max(0, Math.min(100, n))
})
const progressLabel = computed(() => {
  if ((props.data||{}).uploading) return t('canvas.nodes.uploading')
  return typeof progressPercent.value === 'number' ? t('canvas.nodes.generatingPercent', { n: progressPercent.value }) : t('canvas.nodes.generating')
})
const lastFrameUrl = computed(() => previewMediaUrl(normalizeVideoLastFrameUrl(props.data?.lastFrameUrl)))
const coverUrl = computed(() => String((props.data || {}).coverUrl || (props.data || {}).cover_url || '').trim())
const videoThumb = computed(() => previewMediaUrl(coverUrl.value))
const useThumb = computed(() => !!coverUrl.value)
const thumbFailed = ref(false)
const hoverPlay = ref(false)
const videoLoaded = ref(false)
const shouldPreload = ref(false)
const mountedOnce = ref(false)
const prevContent = ref('')
const draftEligibility = computed(() => getCanvasSeedanceDraftEligibility(props.id, props.data, Date.now(), props.currentUserId))
const isDraftResult = computed(() => props.data?.seedanceDraftTask?.draft === true)
const isFinalResult = computed(() => props.data?.seedanceFinalSource?.nodeId === props.id)
const finalEligibility = computed(() => getCanvasSeedanceFinalEligibility(props.id, props.data, Date.now(), props.currentUserId))

const showCover = computed(() => useThumb.value && !thumbFailed.value && !videoLoaded.value)
const shouldLoadVideo = computed(() => hoverPlay.value || shouldPreload.value || videoLoaded.value || !useThumb.value || thumbFailed.value)
const showVideo = computed(() => !showCover.value && shouldLoadVideo.value)
const videoSrc = computed(() => {
  const src = String((props.data || {}).content || '').trim()
  if (!src) return ''
  return shouldLoadVideo.value ? previewMediaUrl(src) : ''
})

watch(hoverPlay, (v) => {
  if (v) {
    nextTick(() => { emit('mouseenter') })
  } else {
    emit('mouseleave')
  }
})
watch([() => (props.data || {}).content, coverUrl], () => {
  videoLoaded.value = false
  thumbFailed.value = false
})
watch(() => (props.data || {}).content, (next) => {
  const nextStr = String(next || '').trim()
  const prevStr = prevContent.value
  if (!mountedOnce.value) { prevContent.value = nextStr; return }
  if (!prevStr && nextStr) {
    shouldPreload.value = true
  } else if (!nextStr) {
    shouldPreload.value = false
    videoLoaded.value = false
  }
  prevContent.value = nextStr
})
watch([videoLoaded, hoverPlay], () => {
  if (videoLoaded.value && hoverPlay.value) {
    nextTick(() => { emit('mouseenter') })
  }
})
function buildVideoPatch(url: string, name?: string) {
  const payload: any = { content: url, isObjectUrl: false, seedanceDraftTask: null, seedanceFinalSource: null }
  if (name) payload.title = name
  return payload
}
async function directUploadToConfiguredStorage(file: File) {
  localUploading.value = true
  localProgress.value = 0
  try {
    const canvasIdRaw = (props.data || {}).canvasId ?? (props.data || {}).canvas_id ?? (props.data || {}).groupId ?? props.id
    const canvasId = String(canvasIdRaw || 'unknown').replace(/[^a-zA-Z0-9-_]/g, '_')
    const response = await uploadFileDirect(file, {
      dir: `canvas/${canvasId}`,
      onProgress: percent => { localProgress.value = percent },
    })
    emit('node-patch', buildVideoPatch(response.data, file.name))
  } catch (err: any) {
    window.$message && window.$message.error(String(err?.message || '上传失败'))
  } finally {
    localUploading.value = false
  }
}
function triggerVideoUpload() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'video/*'
  input.onchange = async (e: any) => {
    try {
      const file = e?.target?.files?.[0]
      if (!file) return
      await directUploadToConfiguredStorage(file)
    } finally {
      try { e.target.value = '' } catch {}
    }
  }
  input.click()
}
function downloadVideo() {
  const src = (props.data || {}).content
  if (!src) return
  const isObj = !!(props.data || {}).isObjectUrl

  // 优先使用生成时的 prompt 作为文件名
  const promptText = String(((props.data || {}).videoGenInfo || {}).prompt || '').trim()
  let name = ''
  if (promptText) {
    let sanitized = promptText.replace(/[\r\n]+/g, ' ').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim()
    if (sanitized.length > 50) sanitized = sanitized.slice(0, 50).trimEnd()
    if (sanitized) {
      let ext = '.mp4'
      if (!isObj) { try { const p = new URL(src).pathname; const lp = p.split('/').filter(Boolean).pop() || ''; const di = lp.lastIndexOf('.'); if (di >= 0) ext = lp.slice(di) } catch {} }
      name = `${sanitized}${ext}`
    }
  }

  // 回退逻辑
  if (!name) {
    if (isObj) {
      const title = String(((props.data || {}).title || '')).trim()
      name = title || `video-${Date.now()}`
    } else {
      try {
        const u = new URL(src)
        const raw = u.pathname.split('/').filter(Boolean).pop() || ''
        const decoded = decodeURIComponent(raw || '') || ''
        const lower = decoded.toLowerCase()
        const mp4Idx = lower.indexOf('.mp4')
        name = mp4Idx >= 0 ? decoded.slice(0, mp4Idx + 4) : decoded
      } catch { name = '' }
    }
    if (!name) name = `video-${Date.now()}`
  }

  const a = document.createElement('a')
  a.download = name
  if (isObj) { a.href = src; a.click(); return }
  try {
    fetch(src).then(async (r) => {
      if (!r.ok) { a.href = src; a.target = '_blank'; document.body.appendChild(a); a.click(); document.body.removeChild(a); return }
      const b = await r.blob()
      const url = URL.createObjectURL(b)
      a.href = url
      a.click()
      setTimeout(() => { try { URL.revokeObjectURL(url) } catch {} }, 1000)
    }).catch(() => { a.href = src; a.target = '_blank'; document.body.appendChild(a); a.click(); document.body.removeChild(a) })
  } catch { a.href = src; a.target = '_blank'; document.body.appendChild(a); a.click(); document.body.removeChild(a) }
}
function ensureObserver() {
  if (io || inView.value) return
  try {
    io = new IntersectionObserver((entries) => {
      const e = entries[0]
      if (e && e.isIntersecting) { inView.value = true; io && io.disconnect(); io = null }
    }, { root: null, rootMargin: '200px', threshold: 0.01 })
    try {
      const el = document.querySelector(`.vue-flow__node[data-id="${props.id}"]`)
      if (el) { rootEl.value = el as any; io.observe(el as Element) }
      if (props.registerNodeEl) props.registerNodeEl(props.id, el as Element)
    } catch {}
  } catch { inView.value = true }
}

watch(() => props.hidden, (v) => {
  if (!v) {
    inView.value = true
    try { io && io.disconnect() } catch {}
    io = null
  } else {
    ensureObserver()
  }
}, { immediate: true })

watch(() => (props.data || {}).content, () => {
  if (!props.hidden) inView.value = true
}, { immediate: true })

onMounted(() => {
  if (!props.hidden) inView.value = true
  ensureObserver()
  mountedOnce.value = true
  prevContent.value = String((props.data || {}).content || '').trim()
})
onBeforeUnmount(() => { try { io && io.disconnect() } catch {} ; io = null })
</script>

<template>
  <div class="group node-card relative w-full min-h-[40px] h-full box-border bg-white dark:bg-[#181818] border rounded-lg shadow-md hover:shadow-lg p-0 flex flex-col gap-0 transition-shadow duration-200"
    :class="[selected ? 'border-[#666666] shadow-[0_0_10px_rgba(102,102,102,0.3)]' : 'border-[#e5e7eb] dark:border-[#333]']"
    :ref="el => registerNodeEl && registerNodeEl(id, el as any)">
    <CanvasNodeToolbar v-if="selected">
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors cursor-pointer flex items-center gap-1" @click.stop="emit('preview-video', (data || {}).content)">
              <SvgIcon icon="tabler:arrows-maximize" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.fullscreenPreview') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer" @click.stop="triggerVideoUpload">
              <SvgIcon icon="solar:upload-linear" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.upload') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer" @click.stop="downloadVideo">
              <SvgIcon icon="solar:download-linear" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.download') }}
        </NTooltip>
        <a v-if="lastFrameUrl" :href="lastFrameUrl" target="_blank" rel="noopener noreferrer" title="查看尾帧（上游链接有效期 24 小时，请及时保存）" class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer text-xs" @click.stop>查看尾帧</a>
        <button v-if="isDraftResult && editable" data-seedance-final :disabled="!draftEligibility.allowed" :title="draftEligibility.reason || '从草稿生成独立的 1080p 正式视频，草稿保留。草稿与正式视频分别计费。'" class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-40 text-xs" @click.stop="emit('seedance-final')">生成正式视频 · 1080p</button>
        <button v-if="isFinalResult && editable" data-seedance-final-retry :disabled="!finalEligibility.allowed" :title="finalEligibility.reason || '使用原草稿重新生成 1080p 正式视频，每次提交单独计费'" class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-40 text-xs" @click.stop="emit('seedance-final-retry')">重新生成正式视频 · 1080p</button>
        <div v-if="showVideoEnhance" class="w-[1px] h-4 bg-gray-200 dark:bg-gray-700 mx-0.5"></div>
        <NPopover v-if="showVideoEnhance" trigger="hover" placement="bottom" :show-arrow="false" style="padding: 0; background: transparent; border: none; box-shadow: none;">
          <template #trigger>
            <NTooltip trigger="hover" placement="bottom">
              <template #trigger>
                <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1">
                  <SvgIcon icon="mdi:hd" class="w-4 h-4" />
                  <span class="text-xs">{{ t('canvas.nodes.videoEnhance') }}</span>
                </button>
              </template>
              {{ t('canvas.nodes.videoEnhanceHint') }}
            </NTooltip>
          </template>
          <div class="flex flex-col p-1 bg-white dark:bg-[#1f2430] border border-[#e5e7eb] dark:border-[#353944] rounded-lg shadow-xl">
            <button class="px-3 py-1.5 text-xs text-gray-700 dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="emit('video-hd', '720P')">720P</button>
            <button class="px-3 py-1.5 text-xs text-gray-700 dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 rounded text-left transition-colors whitespace-nowrap" @click.stop="emit('video-hd', '1080P')">1080P</button>
          </div>
        </NPopover>
        <div class="w-[1px] h-4 bg-gray-200 dark:bg-gray-700 mx-0.5"></div>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-1" @click.stop="emit('add-to-assets')">
              <SvgIcon icon="mdi:plus" class="w-4 h-4" />
              <span class="text-xs">{{ t('canvas.nodes.asset') }}</span>
            </button>
          </template>
          {{ t('canvas.nodes.asset') }}
        </NTooltip>
        <div class="w-[1px] h-4 bg-gray-200 dark:bg-gray-700 mx-0.5"></div>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="p-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 text-red-500 transition-colors cursor-pointer" @click.stop="emit('delete-node')">
              <SvgIcon icon="solar:trash-bin-trash-linear" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.delete') }}
        </NTooltip>
    </CanvasNodeToolbar>
    <NodeResizer v-if="selected" class="node-resizer" :min-width="160" :min-height="40" />
    <Handle type="target" :position="Position.Left" @mousedown="emit('connect-start-left')" />
    <div
      class="node-title-gray absolute -top-5 left-[5px] text-gray-400 dark:text-gray-300 text-[12px] outline-none cursor-text"
      :contenteditable="editable"
      @mousedown.stop
      @click="emit('start-edit-title')"
      @blur="(e)=>emit('commit-edit-title', e)"
    >{{ (data || {}).title || '' }}</div>
    <div class="node-content video relative w-full h-full flex items-center justify-center overflow-hidden node-media-fade" :class="props.hidden ? 'node-media-hidden' : 'node-media-visible'" @dblclick="!((data||{}).content) && triggerVideoUpload()" @mouseenter="hoverPlay = true" @mouseleave="hoverPlay = false">
      <template v-if="inView && (data || {}).content">
        <img
          v-show="showCover"
          :src="videoThumb"
          class="w-full h-full object-contain block rounded-lg"
          @load="(e:any)=>emit('loadedmetadata', e)"
          @error="() => { thumbFailed = true }"
          @click.stop="(e)=>emit('click', e)"
          @dblclick="emit('preview-video', { id: props.id, url: (data || {}).content })"
        />
        <video
          v-show="showVideo"
          :src="videoSrc"
          playsinline
          preload="metadata"
          class="w-full h-full object-contain block rounded-lg"
          :ref="el => setVideoEl && setVideoEl(el as HTMLVideoElement)"
          @loadedmetadata="(e:any)=>{ videoLoaded = true; emit('loadedmetadata', e) }"
          @click.stop="(e)=>emit('click', e)"
          @dblclick="emit('preview-video', { id: props.id, url: (data || {}).content })"
        />
        <div v-if="!hoverPlay" class="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div class="w-10 h-10 rounded-full bg-black/40 flex items-center justify-center">
            <SvgIcon icon="tabler:player-play-filled" class="w-5 h-5 text-white" />
          </div>
        </div>
      </template>
      <div v-else class="flex items-center justify-center w-full h-[160px]">
        <SvgIcon icon="tabler:video" class="w-20 h-20 opacity-20 text-gray-400 dark:text-gray-300" />
      </div>

      <div v-if="(data || {}).isLoading || toolPending" class="glass-gradient">
        <div class="absolute inset-0 flex items-center justify-center">
          <div class="text-white text-[18px] font-semibold">{{ toolPending ? t('canvas.nodes.generating') : progressLabel }}</div>
        </div>
        <div class="beam-loading"></div>
      </div>
      <div v-else-if="(data || {}).error && !(data || {}).isLoading && !(data || {}).content" class="glass-gradient">
        <div class="absolute inset-0 flex items-center justify-center p-4">
          <div class="text-white text-[12px] font-medium text-center break-all whitespace-pre-wrap leading-tight max-h-full overflow-hidden">{{ (data || {}).error.message || '生成失败，请重试' }}</div>
        </div>
      </div>
      <div v-if="localUploading" class="glass-gradient">
        <div class="absolute inset-0 flex items-center justify-center">
          <div class="text-white text-[18px] font-semibold">{{ t('canvas.nodes.uploading') }} {{ localProgress }}%</div>
        </div>
        <div class="beam-loading"></div>
      </div>
    </div>
    <Handle type="source" :position="Position.Right" @mousedown="emit('connect-start')" />
  </div>
</template>

<style scoped>
.node-media-fade {
  transition: opacity 0.2s ease;
  will-change: opacity;
}
.node-media-hidden {
  opacity: 0;
}
.node-media-visible {
  opacity: 1;
}
</style>
