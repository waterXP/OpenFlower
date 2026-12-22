<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { NModal, NInput, NTabs, NTabPane, NSpin, NButton, NPopconfirm } from 'naive-ui'
import { fetchMidjourneyDrawList } from '@/api'
import AiLumaVideoApi from '@/api/aiVideo'
import ImgActionsApi from '@/api/imgActions'
import { getReplicateApi } from '@/api/replicate'
import { cancelTask } from '@/api/task'
import aiMusicApi from '@/api/aiMusic'
import { t } from '@/locales'
import { historyKey, historyTaskTarget, isRunning, type HistoryTask, type HistoryType } from '../../utils/historyTask'

type HistoryItem = HistoryTask & { url: string; title?: string; createdAt?: string; coverUrl?: string }
type HistoryItemWithError = HistoryItem & { error?: string }
interface PreviewMeta { createdAt: string; prompt: string; size: string }

const props = defineProps<{ show: boolean; typeFilter?: HistoryType | null }>()
const emit = defineEmits<{ (e: 'update:show', v: boolean): void; (e: 'create', item: HistoryItem): void }>()

const keyword = ref('')
const loading = ref(false)
const videos = ref<HistoryItemWithError[]>([])
const musics = ref<HistoryItemWithError[]>([])
const activeTab = ref<'images'|'videos'|'musics'>('images')
const imgPage = ref(1)
const vidPage = ref(1)
const musPage = ref(1)
const imgTotal = ref(0)
const vidTotal = ref(0)
const musTotal = ref(0)
const imgLoadingMore = ref(false)
const vidLoadingMore = ref(false)
const musLoadingMore = ref(false)
const imageInnerTab = ref<'image_gen'|'image_proc'>('image_gen')
const imageGen = ref<HistoryItemWithError[]>([])
const imageProc = ref<HistoryItemWithError[]>([])
const imageProcPage = ref(1)
const imageProcLoadingMore = ref(false)
const scroller = ref<HTMLDivElement | null>(null)
const previewItem = ref<HistoryItemWithError | null>(null)
const previewSize = ref('')

const previewMeta = computed<PreviewMeta>(() => ({
  createdAt: previewItem.value?.createdAt ? new Date(previewItem.value.createdAt).toLocaleString() : '-',
  prompt: String(previewItem.value?.title || '').trim() || t('canvas.historyManager.noPrompt'),
  size: previewSize.value || t('canvas.historyManager.detectSizeAfterLoad'),
}))

function cleanUrl(u: any) { return String(u || '').replace(/`/g, '').trim() }
function isVideoUrl(u: string) { return /\.(mp4|webm|mov|m4v|mkv|avi|flv|m3u8)(\?.*)?$/i.test(u) }
function safeParse<T=any>(s: any): T | null { try { return s ? JSON.parse(String(s)) as T : null } catch { return null } }

const filteredVideos = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return videos.value.filter(x => (!q || String(x.title||'').toLowerCase().includes(q)))
})

const filteredImageGen = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return imageGen.value.filter(x => (!q || String(x.title||'').toLowerCase().includes(q)))
})

const filteredImageProc = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return imageProc.value.filter(x => (!q || String(x.title||'').toLowerCase().includes(q)))
})

const filteredMusics = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return musics.value.filter(x => (!q || String(x.title||'').toLowerCase().includes(q)))
})

// 图片处理（Replicate）结果将合并到图片列表，不提供单独分页

function pickErrorFrom(obj: any): string {
  try {
    if (!obj) return ''
    const tryKeys = ['failed_reason','errMsg','errorMessage','error','reason','message']
    for (const k of tryKeys) { const v = obj?.[k]; if (typeof v === 'string' && v.trim()) return v.trim() }
    return ''
  } catch { return '' }
}

function extractImageError(it: any): string {
  const fromTop = pickErrorFrom(it)
  if (fromTop) return fromTop
  const extendObj = safeParse<any>(it?.extend)
  const fromExtend = pickErrorFrom(extendObj)
  if (fromExtend) return fromExtend
  const msgInfo = safeParse<any>(it?.messageInfo)
  const fromMsgInfo = pickErrorFrom(msgInfo)
  if (fromMsgInfo) return fromMsgInfo
  return '生成失败（原因未知）'
}

function extractVideoError(it: any): string {
  const fromTop = pickErrorFrom(it)
  if (fromTop) return fromTop
  const vi = it?.video_info || it?.videoInfo || {}
  const fromVi = pickErrorFrom(vi)
  if (fromVi) return fromVi
  const state = String(it?.status || it?.state || '').toLowerCase()
  const progressRaw = (vi as any)?.progress
  const p = typeof progressRaw === 'string' ? parseInt(progressRaw) : Number(progressRaw)
  if (state.includes('fail') || state === 'failed' || state === 'failure' || (p === 100)) return t('canvas.historyManager.noLinkError')
  return t('canvas.historyManager.unknownError')
}

async function loadImageGen(reset = false) {
  if (reset) { imageGen.value = []; imgPage.value = 1; imgTotal.value = 0 }
  imgLoadingMore.value = true
  try {
    const res: any = await fetchMidjourneyDrawList<{ data: { rows: any[]; count?: number } }>({ page: imgPage.value, size: 20 })
    const list = (res?.data?.rows || res?.rows || []) as any[]
    imgTotal.value = Number(res?.data?.count || imgTotal.value || 0)
    const append = list.map((it: any): HistoryItemWithError => {
      const fileInfo = it?.fileInfo || null
      const extendObj = safeParse<any>(it?.extend)
      const fromFileImages = Array.isArray(fileInfo?.images) && fileInfo.images.length ? cleanUrl(fileInfo.images[0]?.cosUrl || fileInfo.images[0]?.url) : ''
      const fromImageUrls = Array.isArray(it?.imageUrls) && it.imageUrls.length ? cleanUrl(it.imageUrls[0]?.url) : ''
      const fromExtend = extendObj && extendObj.imageUrl ? cleanUrl(extendObj.imageUrl) : ''
      const url = cleanUrl(it?.imgUrl || fromFileImages || fromImageUrls || fromExtend)
      const title = String(it?.title || it?.prompt || '').trim()
      const error = url ? '' : extractImageError(it)
      return { dbId: it?.id, id: it?.id || it?.taskId || url || (title || 'image'), type: 'image', url, title, error, createdAt: it?.createdAt, status: it?.status }
    })
    const idset = new Set(imageGen.value.map(i => String(i.id)))
    for (const it of append) { const k = String(it.id); if (!idset.has(k)) imageGen.value.push(it) }
    imgPage.value += 1
  } finally { imgLoadingMore.value = false }
}

async function loadImageProc(reset = false) {
  if (reset) { imageProc.value = []; imageProcPage.value = 1 }
  imageProcLoadingMore.value = true
  try {
    const page = imageProcPage.value
    const size = 20
    const [picRes, repRes]: any = await Promise.all([
      ImgActionsApi.list({ page, size }),
      getReplicateApi<{ data: { rows: any[]; count?: number } }>({ page, pageSize: size })
    ])
    const mattingLists = (picRes?.data?.rows || picRes?.rows || []) as WishRsp.Matting[]
    const replicateList = (repRes?.data?.rows || repRes?.rows || []) as any[]
    const appendA = mattingLists.map((it): HistoryItemWithError => {
      const url = cleanUrl((it as any)?.modifyImageUrl || '')
      const actionTitle: Record<string,string> = {
        segmentation: t('canvas.historyManager.segmentation'),
        scale: t('canvas.historyManager.scale'),
        enhance: t('canvas.historyManager.enhance'),
        imgStyle: t('canvas.historyManager.imgStyle'),
        colorize: t('canvas.historyManager.colorize'),
        poster: t('canvas.historyManager.poster')
      }
      const title = actionTitle[String((it as any)?.type)] || t('canvas.historyManager.imageProc')
      const error = url ? '' : t('canvas.historyManager.unknownError')
      return { dbId: it?.id, id: it.id || url || (title || 'image'), type: 'image', processor: 'pic', url, title, error, createdAt: (it as any)?.createdAt, status: (it as any)?.status }
    })
    const appendB = replicateList.map((it: any): HistoryItemWithError => {
      const url = cleanUrl(it?.image_url || '')
      const title = String(it?.type || t('canvas.historyManager.process')).trim()
      const error = url ? '' : (it?.failed_reason || pickErrorFrom(it))
      return { dbId: it?.id, id: it?.id || url || (title || 'image'), type: 'image', processor: 'process', url, title, error, createdAt: it?.createdAt, status: it?.status }
    })
    const append = [...appendA, ...appendB]
    const idset = new Set(imageProc.value.map(historyKey))
    for (const it of append) {
      const key = historyKey(it)
      if (idset.has(key)) continue
      idset.add(key)
      imageProc.value.push(it)
    }
    imageProcPage.value += 1
  } finally { imageProcLoadingMore.value = false }
}

async function loadVideos(reset = false) {
  if (reset) { videos.value = []; vidPage.value = 1; vidTotal.value = 0 }
  vidLoadingMore.value = true
  try {
    const res: any = await AiLumaVideoApi.list({ page: vidPage.value, pageSize: 30 })
    const list = (res?.data?.rows || res?.rows || res?.data?.list || []) as any[]
    vidTotal.value = Number(res?.data?.count || vidTotal.value || 0)
    const append = list
      .map((it: any): HistoryItemWithError => {
        const url = cleanUrl(it?.video_url || it?.videoUrl || (it?.video_info?.video?.url) || '')
        const rawCoverUrl = cleanUrl(
          it?.cover_url ||
          it?.coverUrl ||
          it?.cover ||
          it?.video_info?.cover_url ||
          it?.video_info?.coverUrl ||
          it?.video_info?.cover ||
          it?.video_info?.video?.cover_url ||
          it?.video_info?.video?.coverUrl ||
          it?.video_info?.video?.cover ||
          ''
        )
        const coverUrl = rawCoverUrl && !isVideoUrl(rawCoverUrl) && rawCoverUrl !== url ? rawCoverUrl : ''
        const title = String(it?.user_prompt || it?.cnPrompt || it?.enPrompt || '').trim()
        const error = url ? '' : (it?.failed_reason ? it.failed_reason : extractVideoError(it))
        return { dbId: it?.id, id: it?.id || it?.luma_video_id || url || (title || 'video'), type: 'video', url, title, error, createdAt: it?.createdAt, status: it?.status, coverUrl }
      })
    const idset = new Set(videos.value.map(i => String(i.id)))
    for (const it of append) { const k = String(it.id); if (!idset.has(k)) videos.value.push(it) }
    vidPage.value += 1
  } finally { vidLoadingMore.value = false }
}

async function loadMusics(reset = false) {
  if (reset) { musics.value = []; musPage.value = 1; musTotal.value = 0 }
  musLoadingMore.value = true
  try {
    const res: any = await aiMusicApi.getMusicList({ page: musPage.value, size: 20 })
    const list = (res?.data?.rows || res?.rows || []) as any[]
    musTotal.value = Number(res?.data?.count || musTotal.value || 0)
    const append = list.map((it: any): HistoryItemWithError => {
      const url = cleanUrl(it?.audio_url || it?.audioUrl || '')
      const title = String(it?.title || it?.prompt || '').trim()
      const error = url ? '' : pickErrorFrom(it)
      return { dbId: it?.id, id: it?.id || url || (title || 'music'), type: 'music', url, title, error, createdAt: it?.createdAt, status: it?.status }
    })
    const idset = new Set(musics.value.map(i => String(i.id)))
    for (const it of append) { const k = String(it.id); if (!idset.has(k)) musics.value.push(it) }
    musPage.value += 1
  } finally { musLoadingMore.value = false }
}

watch(() => props.show, (v) => { if (v) { imgPage.value = 1; vidPage.value = 1; musPage.value = 1; imageProcPage.value = 1; imageInnerTab.value = 'image_gen'; loadImageGen(true); loadImageProc(true); loadVideos(true); loadMusics(true) } })

function onScroll(e: Event) {
  const el = scroller.value
  if (!el) return
  const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 24
  if (!nearBottom) return
  if (activeTab.value === 'images') {
    if (imageInnerTab.value === 'image_gen') {
      const hasMore = imgTotal.value ? imageGen.value.length < imgTotal.value : true
      if (!imgLoadingMore.value && hasMore) { loadImageGen(false) }
    } else {
      if (!imageProcLoadingMore.value) { loadImageProc(false) }
    }
  } else if (activeTab.value === 'videos') {
    const hasMore = vidTotal.value ? videos.value.length < vidTotal.value : true
    if (!vidLoadingMore.value && hasMore) loadVideos(false)
  } else if (activeTab.value === 'musics') {
    const hasMore = musTotal.value ? musics.value.length < musTotal.value : true
    if (!musLoadingMore.value && hasMore) loadMusics(false)
  }
}

function select(it: HistoryItemWithError) {
  if (!it.url) return
  emit('create', it)
  emit('update:show', false)
}

function openPreview(it: HistoryItemWithError) {
  if (!it.url)
    return
  previewItem.value = it
  previewSize.value = ''
}

function closePreview() {
  previewItem.value = null
  previewSize.value = ''
}

function onPreviewImageLoad(event: Event) {
  const img = event.target as HTMLImageElement
  if (img?.naturalWidth && img?.naturalHeight)
    previewSize.value = `${img.naturalWidth} x ${img.naturalHeight}`
}

function addPreviewToCanvas() {
  if (!previewItem.value)
    return
  select(previewItem.value)
  closePreview()
}

function getMediaExtFromUrl(url: string, fallbackExt: string) {
  try {
    const pathname = new URL(url).pathname
    const lastPart = pathname.split('/').filter(Boolean).pop() || ''
    const dotIdx = lastPart.lastIndexOf('.')
    if (dotIdx >= 0)
      return lastPart.slice(dotIdx)
  }
  catch {}
  return `.${fallbackExt}`
}

function buildDownloadName(base: string, url: string, type: HistoryType) {
  const sanitized = String(base || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  const fallbackExt = type === 'video' ? 'mp4' : type === 'music' ? 'mp3' : 'png'
  const name = sanitized || `history-${type}-${Date.now()}`
  return /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name}${getMediaExtFromUrl(url, fallbackExt)}`
}

function fallbackOpenDownload(url: string, name: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.target = '_blank'
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

async function downloadPreviewImage() {
  const url = previewItem.value?.url || ''
  if (!url)
    return
  const type = previewItem.value?.type || 'image'
  const name = buildDownloadName(previewItem.value?.title || `history-${type}-${previewItem.value?.id || Date.now()}`, url, type)
  try {
    const response = await fetch(url)
    if (!response.ok) {
      fallbackOpenDownload(url, name)
      return
    }
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    fallbackOpenDownload(objectUrl, name)
    setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl)
      }
      catch {}
    }, 1000)
  }
  catch {
    fallbackOpenDownload(url, name)
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && previewItem.value)
    closePreview()
}

watch(() => props.show, (v) => {
  if (!v)
    closePreview()
})

if (typeof window !== 'undefined')
  window.addEventListener('keydown', onKeydown)
onBeforeUnmount(() => {
  if (typeof window !== 'undefined')
    window.removeEventListener('keydown', onKeydown)
})

async function onCancel(it: HistoryItemWithError) {
  try {
    const target = historyTaskTarget(it)
    if (!target || !isRunning(it)) return
    await cancelTask(target)
    const cat = target.category
    it.status = cat === 'video' || cat === 'process' ? 'failed' : cat === 'pic' ? 3 : 4
    it.error = t('canvas.historyManager.userCancelled')
  } catch {}
}

async function onDelete(it: HistoryItemWithError) {
  try {
    const target = historyTaskTarget(it)
    if (!target || isRunning(it)) return
    const { deleteTask } = await import('@/api/task')
    await deleteTask(target)
    // 从对应列表移除
    const arr = it.processor ? imageProc.value : it.type === 'image' ? imageGen.value : it.type === 'video' ? videos.value : musics.value
    const idx = arr.findIndex(x => historyKey(x) === historyKey(it))
    if (idx>=0) arr.splice(idx,1)
  } catch {}
}
</script>

<template>
  <NModal :show="show" preset="card" :mask-closable="true" :style="{ width: 'min(1024px, 96vw)', height: 'min(82vh, 720px)' }" @update:show="(v:boolean)=>emit('update:show', v)">
    <template #header>
      <div class="flex items-center justify-between gap-3">
        <div class="flex-none w-[280px]">
          <NTabs type="segment" size="small" v-model:value="activeTab" class="w-full">
            <NTabPane name="images" :tab="t('canvas.historyManager.imageRecords')" ><template #tab>{{ t('canvas.historyManager.imageRecords') }}</template></NTabPane>
            <NTabPane name="musics" :tab="t('canvas.historyManager.audioRecords')" ><template #tab>{{ t('canvas.historyManager.audioRecords') }}</template></NTabPane>
            <NTabPane name="videos" :tab="t('canvas.historyManager.videoRecords')" ><template #tab>{{ t('canvas.historyManager.videoRecords') }}</template></NTabPane>
          </NTabs>
        </div>
        <div class="flex-none w-[220px] sm:w-[260px] md:w-[300px]">
          <NInput v-model:value="keyword" :placeholder="t('canvas.historyManager.searchPlaceholder')" />
        </div>
      </div>
    </template>
    <div class="flex flex-col gap-3">
      <div ref="scroller" class="flex-1 max-h-[70vh] overflow-auto pr-1" @scroll="onScroll">
        <NSpin :show="loading || imgLoadingMore || vidLoadingMore">
          <template v-if="activeTab==='images'">
            <div class="mb-2">
              <NTabs type="line" size="small" v-model:value="imageInnerTab">
                <NTabPane name="image_gen" :tab="t('canvas.historyManager.imageGenList')" ><template #tab>{{ t('canvas.historyManager.imageGenList') }}</template></NTabPane>
                <NTabPane name="image_proc" :tab="t('canvas.historyManager.imageProcList')" ><template #tab>{{ t('canvas.historyManager.imageProcList') }}</template></NTabPane>
              </NTabs>
            </div>
            <div v-if="imageInnerTab==='image_gen'" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              <div v-for="it in filteredImageGen" :key="it.id" class="group rounded-xl overflow-hidden relative bg-white/60 dark:bg-[#181818] border border-transparent hover:border-[#edcf83] transition-colors hover:shadow-sm">
                <div class="aspect-square relative overflow-hidden">
                  <template v-if="it.url">
                    <img :src="previewMediaUrl(it.url)" class="absolute inset-0 w-full h-full object-cover cursor-zoom-in" @click.stop="openPreview(it)">
                    <div class="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
                      <button class="w-[96px] px-3 py-1.5 rounded bg-[#edcf83] text-gray-950 text-xs hover:bg-[#f6dda0] transition-colors" @click.stop="openPreview(it)">
                        {{ t('canvas.historyManager.preview') }}
                      </button>
                      <button class="w-[96px] px-3 py-1.5 rounded bg-white/90 text-gray-900 text-xs hover:bg-white transition-colors" @click.stop="select(it)">
                        {{ t('canvas.historyManager.addToCanvas') }}
                      </button>
                    </div>
                  </template>
                  <template v-else>
                    <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                      <SvgIcon icon="mdi:alert-circle-outline" class="text-[28px] text-red-500 mb-1" />
                      <div class="text-xs" :class="isRunning(it) ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'">{{ isRunning(it) ? t('canvas.historyManager.inProgress') : t('canvas.historyManager.generationFailed') }}</div>
                      <div v-if="!isRunning(it)" class="mt-1 text-[10px] text-gray-500 dark:text-gray-400 line-clamp-2">{{ it.error }}</div>
                      <div class="mt-2 flex items-center gap-2">
                        <NButton v-if="isRunning(it) && historyTaskTarget(it)" size="tiny" tertiary @click.stop="onCancel(it)">{{ t('canvas.historyManager.cancelTask') }}</NButton>
                      </div>
                    </div>
                  </template>

                  <!-- 删除按钮（右下角，悬停显示） -->
                  <div v-if="!isRunning(it) && historyTaskTarget(it)" class="absolute top-2 right-2 hidden group-hover:flex items-center justify-center">
                    <NPopconfirm :positive-text="t('canvas.historyManager.delete')" :negative-text="t('canvas.historyManager.cancel')" @positive-click="onDelete(it)">
                      <template #trigger>
                        <button class="bg-white/95 dark:bg-[#181818]/95 rounded-full w-7 h-7 shadow-sm flex items-center justify-center hover:text-[#edcf83]" @click.stop>
                          <SvgIcon icon="mdi:trash-can-outline" class="text-[16px]" />
                        </button>
                      </template>
                      {{ t('canvas.historyManager.confirmDelete') }}
                    </NPopconfirm>
                  </div>
                </div>
                <div class="p-2 text-xs text-gray-600 dark:text-gray-300 truncate">{{ it.title || it.url || t('canvas.historyManager.failedRecord') }}</div>
              </div>
            </div>
            <div v-else class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              <div v-for="it in filteredImageProc" :key="historyKey(it)" class="group rounded-xl overflow-hidden relative bg-white/60 dark:bg-[#181818] border border-transparent hover:border-[#edcf83] transition-colors hover:shadow-sm">
                <div class="aspect-square relative overflow-hidden">
                  <template v-if="it.url">
                    <img :src="previewMediaUrl(it.url)" class="absolute inset-0 w-full h-full object-cover cursor-zoom-in" @click.stop="openPreview(it)">
                    <div class="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
                      <button class="w-[96px] px-3 py-1.5 rounded bg-[#edcf83] text-gray-950 text-xs hover:bg-[#f6dda0] transition-colors" @click.stop="openPreview(it)">
                        {{ t('canvas.historyManager.preview') }}
                      </button>
                      <button class="w-[96px] px-3 py-1.5 rounded bg-white/90 text-gray-900 text-xs hover:bg-white transition-colors" @click.stop="select(it)">
                        {{ t('canvas.historyManager.addToCanvas') }}
                      </button>
                    </div>
                  </template>
                  <template v-else>
                    <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                      <SvgIcon icon="mdi:alert-circle-outline" class="text-[28px] text-red-500 mb-1" />
                      <div class="text-xs" :class="isRunning(it) ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'">{{ isRunning(it) ? t('canvas.historyManager.inProgress') : t('canvas.historyManager.generationFailed') }}</div>
                      <div v-if="!isRunning(it)" class="mt-1 text-[10px] text-gray-500 dark:text-gray-400 line-clamp-2">{{ it.error }}</div>
                      <div class="mt-2 flex items-center gap-2">
                        <NButton v-if="isRunning(it) && historyTaskTarget(it)" size="tiny" tertiary @click.stop="onCancel(it)">{{ t('canvas.historyManager.cancelTask') }}</NButton>
                      </div>
                    </div>
                  </template>
                  <div v-if="!isRunning(it) && historyTaskTarget(it)" class="absolute top-2 right-2 hidden group-hover:flex items-center justify-center">
                    <NPopconfirm :positive-text="t('canvas.historyManager.delete')" :negative-text="t('canvas.historyManager.cancel')" @positive-click="onDelete(it)">
                      <template #trigger>
                        <button class="bg-white/95 dark:bg-[#181818]/95 rounded-full w-7 h-7 shadow-sm flex items-center justify-center hover:text-[#edcf83]" @click.stop>
                          <SvgIcon icon="mdi:trash-can-outline" class="text-[16px]" />
                        </button>
                      </template>
                      {{ t('canvas.historyManager.confirmDelete') }}
                    </NPopconfirm>
                  </div>
                </div>
                <div class="p-2 text-xs text-gray-600 dark:text-gray-300 truncate">{{ it.title || it.url || t('canvas.historyManager.failedRecord') }}</div>
              </div>
            </div>
          </template>
          <template v-else>
            <div v-if="activeTab==='videos'" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              <div v-for="it in filteredVideos" :key="it.id" class="group rounded-xl overflow-hidden relative bg-white/60 dark:bg-[#181818] border border-transparent hover:border-[#edcf83] transition-colors hover:shadow-sm">
                <div class="aspect-square relative overflow-hidden">
                  <template v-if="it.url">
                    <img v-if="it.coverUrl" :src="previewMediaUrl(it.coverUrl)" class="absolute inset-0 w-full h-full object-cover cursor-zoom-in" @click.stop="openPreview(it)">
                    <video v-else :src="previewMediaUrl(it.url)" class="absolute inset-0 w-full h-full object-cover cursor-zoom-in" muted @click.stop="openPreview(it)" />
                    <div class="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
                      <button class="w-[96px] px-3 py-1.5 rounded bg-[#edcf83] text-gray-950 text-xs hover:bg-[#f6dda0] transition-colors" @click.stop="openPreview(it)">
                        {{ t('canvas.historyManager.preview') }}
                      </button>
                      <button class="w-[96px] px-3 py-1.5 rounded bg-white/90 text-gray-900 text-xs hover:bg-white transition-colors" @click.stop="select(it)">
                        {{ t('canvas.historyManager.addToCanvas') }}
                      </button>
                    </div>
                  </template>
                  <template v-else>
                    <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                      <SvgIcon icon="mdi:alert-circle-outline" class="text-[28px] text-red-500 mb-1" />
                      <div class="text-xs" :class="isRunning(it) ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'">{{ isRunning(it) ? t('canvas.historyManager.inProgress') : t('canvas.historyManager.generationFailed') }}</div>
                      <div v-if="!isRunning(it)" class="mt-1 text-[10px] text-gray-500 dark:text-gray-400 line-clamp-2">{{ it.error }}</div>
                      <div class="mt-2 flex items-center gap-2">
                        <NButton v-if="isRunning(it) && historyTaskTarget(it)" size="tiny" tertiary @click.stop="onCancel(it)">{{ t('canvas.historyManager.cancelTask') }}</NButton>
                      </div>
                  </div>
                  </template>
                  <div v-if="!isRunning(it) && historyTaskTarget(it)" class="absolute top-2 right-2 hidden group-hover:flex items-center justify-center">
                    <NPopconfirm :positive-text="t('canvas.historyManager.delete')" :negative-text="t('canvas.historyManager.cancel')" @positive-click="onDelete(it)">
                      <template #trigger>
                        <button class="bg-white/95 dark:bg-[#181818]/95 rounded-full w-7 h-7 shadow-sm flex items-center justify-center hover:text-[#edcf83]" @click.stop>
                          <SvgIcon icon="mdi:trash-can-outline" class="text-[16px]" />
                        </button>
                      </template>
                      {{ t('canvas.historyManager.confirmDelete') }}
                    </NPopconfirm>
                  </div>
                </div>
                <div class="p-2 text-xs text-gray-600 dark:text-gray-300 truncate">{{ it.title || it.url || t('canvas.historyManager.failedRecord') }}</div>
              </div>
            </div>
            <div v-else-if="activeTab==='musics'" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              <div v-for="it in filteredMusics" :key="it.id" class="group rounded-xl overflow-hidden relative bg-white/60 dark:bg-[#181818] border border-transparent hover:border-[#edcf83] transition-colors hover:shadow-sm">
                <div class="aspect-square relative overflow-hidden">
                  <template v-if="it.url">
                    <div class="absolute inset-0 bg-gradient-to-br from-[#1f2937] via-[#312e81] to-[#111827] flex flex-col items-center justify-center text-white cursor-zoom-in" @click.stop="openPreview(it)">
                      <SvgIcon icon="mdi:music-note-outline" class="text-[48px] text-[#edcf83]" />
                      <div class="mt-2 px-4 text-xs text-white/80 text-center line-clamp-2">{{ it.title || it.url }}</div>
                    </div>
                    <div class="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
                      <button class="w-[96px] px-3 py-1.5 rounded bg-[#edcf83] text-gray-950 text-xs hover:bg-[#f6dda0] transition-colors" @click.stop="openPreview(it)">
                        {{ t('canvas.historyManager.preview') }}
                      </button>
                      <button class="w-[96px] px-3 py-1.5 rounded bg-white/90 text-gray-900 text-xs hover:bg-white transition-colors" @click.stop="select(it)">
                        {{ t('canvas.historyManager.addToCanvas') }}
                      </button>
                    </div>
                  </template>
                  <template v-else>
                    <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                      <SvgIcon icon="mdi:clock-outline" class="text-[28px] text-amber-500 mb-1" />
                      <div class="text-xs" :class="isRunning(it) ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'">{{ isRunning(it) ? t('canvas.historyManager.inProgress') : t('canvas.historyManager.generationFailed') }}</div>
                      <div v-if="!isRunning(it)" class="mt-1 text-[10px] text-gray-500 dark:text-gray-400 line-clamp-2">{{ it.error }}</div>
                      <div class="mt-2 flex items-center gap-2">
                        <NButton v-if="isRunning(it) && historyTaskTarget(it)" size="tiny" tertiary @click.stop="onCancel(it)">{{ t('canvas.historyManager.cancelTask') }}</NButton>
                      </div>
                    </div>
                  </template>
                  <div v-if="!isRunning(it) && historyTaskTarget(it)" class="absolute top-2 right-2 hidden group-hover:flex items-center justify-center">
                    <NPopconfirm :positive-text="t('canvas.historyManager.delete')" :negative-text="t('canvas.historyManager.cancel')" @positive-click="onDelete(it)">
                      <template #trigger>
                        <button class="bg-white/95 dark:bg-[#181818]/95 rounded-full w-7 h-7 shadow-sm flex items-center justify-center hover:text-[#edcf83]" @click.stop>
                          <SvgIcon icon="mdi:trash-can-outline" class="text-[16px]" />
                        </button>
                      </template>
                      {{ t('canvas.historyManager.confirmDelete') }}
                    </NPopconfirm>
                  </div>
                </div>
                <div class="p-2 text-xs text-gray-600 dark:text-gray-300 truncate">{{ it.title || it.url || t('canvas.historyManager.failedRecord') }}</div>
              </div>
            </div>

          </template>
        </NSpin>
      </div>
    </div>
  </NModal>

  <Teleport to="body">
    <div
      v-if="previewItem"
      class="fixed inset-0 z-[12000] bg-black/70 flex items-center justify-center px-4 py-6"
      @click.self="closePreview"
    >
      <div class="relative w-full max-w-5xl max-h-[90vh] bg-white dark:bg-[#181818] rounded-lg overflow-hidden shadow-2xl flex flex-col md:flex-row">
        <button
          type="button"
          class="absolute right-3 top-3 z-10 w-8 h-8 rounded-full bg-black/45 text-white hover:bg-black/65 transition-colors"
          aria-label="Close"
          @click="closePreview"
        >
          ×
        </button>
        <div class="bg-black flex-1 min-h-[320px] max-h-[90vh] flex items-center justify-center">
          <img
            v-if="previewItem.type === 'image'"
            :src="previewMediaUrl(previewItem.url)"
            class="max-w-full max-h-[90vh] object-contain"
            @load="onPreviewImageLoad"
          >
          <video
            v-else-if="previewItem.type === 'video'"
            :src="previewMediaUrl(previewItem.url)"
            class="max-w-full max-h-[90vh] object-contain"
            controls
            autoplay
          />
          <div v-else class="w-full max-w-xl px-6 py-10 flex flex-col items-center justify-center">
            <div class="w-24 h-24 rounded-full bg-white/10 flex items-center justify-center mb-6">
              <SvgIcon icon="mdi:music-note-outline" class="text-[54px] text-[#edcf83]" />
            </div>
            <audio :src="previewMediaUrl(previewItem.url)" controls autoplay class="w-full" />
          </div>
        </div>
        <aside class="w-full md:w-[320px] p-4 overflow-auto border-t md:border-t-0 md:border-l border-[#e5e7eb] dark:border-[#333]">
          <div class="text-sm font-medium text-gray-900 dark:text-gray-100 mb-4">
            {{ t('canvas.historyManager.preview') }}
          </div>
          <div class="space-y-4 text-xs">
            <div>
              <div class="text-gray-500 mb-1">
                {{ t('canvas.historyManager.generationTime') }}
              </div>
              <div class="text-gray-900 dark:text-gray-100">
                {{ previewMeta.createdAt }}
              </div>
            </div>
            <div>
              <div class="text-gray-500 mb-1">
                {{ t('canvas.historyManager.prompt') }}
              </div>
              <div class="max-h-40 overflow-auto whitespace-pre-wrap break-words text-gray-900 dark:text-gray-100 leading-relaxed">
                {{ previewMeta.prompt }}
              </div>
            </div>
            <div v-if="previewItem.type === 'image'">
              <div class="text-gray-500 mb-1">
                {{ t('canvas.historyManager.imageSize') }}
              </div>
              <div class="text-gray-900 dark:text-gray-100">
                {{ previewMeta.size || t('canvas.historyManager.unknownSize') }}
              </div>
            </div>
          </div>
          <div class="mt-5 grid grid-cols-2 gap-2">
            <button
              type="button"
              class="px-3 py-2 rounded bg-[#edcf83] text-gray-950 text-sm hover:bg-[#f6dda0] transition-colors"
              @click="addPreviewToCanvas"
            >
              {{ t('canvas.historyManager.addToCanvas') }}
            </button>
            <button
              type="button"
              class="px-3 py-2 rounded border border-[#d1d5db] dark:border-[#444] text-gray-700 dark:text-gray-200 text-sm hover:bg-gray-50 dark:hover:bg-white/10 transition-colors"
              @click="downloadPreviewImage"
            >
              {{ t('common.download') }}
            </button>
            <button
              type="button"
              class="col-span-2 px-3 py-2 rounded border border-[#d1d5db] dark:border-[#444] text-gray-700 dark:text-gray-200 text-sm hover:bg-gray-50 dark:hover:bg-white/10 transition-colors"
              @click="closePreview"
            >
              {{ t('canvas.historyManager.closePreview') }}
            </button>
          </div>
        </aside>
      </div>
    </div>
  </Teleport>
</template>
