<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { ref, onMounted, computed, watch, nextTick } from 'vue'
import { useMessage, NSpin, NModal, NButton, NSkeleton } from 'naive-ui'
import { useInfiniteScroll } from '@vueuse/core'
import Preview from '@/views/canvas/preview.vue'
import CanvasCover from './components/CanvasCover.vue'
import { fetchCanvasExploreCategories, fetchCanvasExploreList, fetchCanvasShowcaseList } from '@/api/canvasProject'
import { t } from '@/locales'

const message = useMessage()

// Refs
const heroScrollContainer = ref<HTMLElement | null>(null)

// State
const loading = ref(false)
const list = ref<any[]>([])
const page = ref(1)
const size = ref(20) // Renamed from pageSize to match usage
const total = ref(0)
const activeCategory = ref('')
const activeTag = ref('')
const categories = ref<{label: string, value: string, key: string}[]>([])
const hotTags = ref<{id: number, name: string, group?: string}[]>([])
const q = ref('')
const order = ref<'desc' | 'asc'>('desc')

// Detail Modal (涓棿寮圭獥)
const detailVisible = ref(false)
const detailItem = ref<any>(null)
const isVerticalMedia = ref(false) // 鏄惁涓虹珫鐗堣棰?鍥剧墖

// 妫€娴嬪獟浣撳楂樻瘮
function detectMediaOrientation(item: any): Promise<boolean> {
  return new Promise((resolve) => {
    // 优先使用 API 返回的宽高数据
    if (item?.width && item?.height) {
      resolve(item.height > item.width)
      return
    }

    // 通过加载图片检测
    const imgUrl = previewMediaUrl(item?.snapshotUrl || item?.coverUrl)
    if (imgUrl) {
      const img = new Image()
      img.onload = () => {
        resolve(img.height > img.width)
      }
      img.onerror = () => {
        resolve(false) // 默认横版
      }
      img.src = imgUrl
    } else {
      resolve(false) // 默认横版
    }
  })
}

// Scroll Hero Logic
const scrollHero = (direction: 'left' | 'right') => {
  if (!heroScrollContainer.value) return
  const scrollAmount = 400 // Approximate card width
  const currentScroll = heroScrollContainer.value.scrollLeft
  const targetScroll = direction === 'left'
    ? currentScroll - scrollAmount
    : currentScroll + scrollAmount

  heroScrollContainer.value.scrollTo({
    left: targetScroll,
    behavior: 'smooth'
  })
}

const previewVisible = ref(false)
const previewCanvasId = ref('')
const previewShare = ref('')
const initialLoading = ref(false)
const previewTitle = ref('')
const previewRef = ref<any>(null)

async function loadCategories() {
  try {
    const rsp: any = await fetchCanvasExploreCategories<any>()
    // 浣跨敤鏂扮殑 categories 瀛楁锛屽悜鍚庡吋瀹?rows
    const cats: any[] = rsp?.categories || rsp?.rows || rsp?.data?.rows || rsp?.data || []
    categories.value = cats.map((c: any) => ({
      label: c?.name || '鍒嗙被',
      value: String(c?.key || c?.id || ''),
      key: String(c?.key || c?.id || '')
    }))
    // 鍔犺浇鐑棬鏍囩
    hotTags.value = rsp?.hotTags || []
  } catch {
    categories.value = [{ label: '鍏ㄩ儴', value: 'all', key: 'all' }]
  }
}

async function load() {
  loading.value = true
  try {
    const rsp: any = await fetchCanvasExploreList<any>({
      page: page.value,
      size: size.value,
      category: (activeCategory.value && activeCategory.value !== 'all') ? activeCategory.value : undefined,
      tag: activeTag.value || undefined,
      q: q.value || undefined,
      order: order.value
    })
    const rows: any[] = rsp?.rows || rsp?.data?.rows || rsp?.data?.list || rsp?.list || []
    const count = rsp?.count || rsp?.data?.count || 0
    if (page.value <= 1) list.value = rows
    else list.value = list.value.concat(rows)
    total.value = Number(count || (list.value?.length || 0))
  } finally {
    loading.value = false
  }
}

function onSearch() { page.value = 1; list.value = []; load() }
function onCatChange() { activeTag.value = ''; page.value = 1; list.value = []; load() }
function onTagChange(tag: string) { activeTag.value = (activeTag.value === tag) ? '' : tag; page.value = 1; list.value = []; load() }
function onFilterChange() { page.value = 1; list.value = []; load() }

const hasMore = computed(() => list.value.length < Number(total.value || 0))

// Featured items for Hero section
const featuredList = ref<any[]>([])

async function fetchFeatured() {
  try {
    const rsp: any = await fetchCanvasShowcaseList<any>({ type: 'hero', size: 10 })
    const rows: any[] = rsp?.rows || rsp?.data?.rows || rsp?.data || []
    if (rows.length > 0) {
      featuredList.value = rows
    } else if (list.value.length > 0) {
      featuredList.value = list.value.slice(0, 5)
    }
  } catch {
    if (list.value.length > 0) featuredList.value = list.value.slice(0, 5)
  }
}

onMounted(async () => {
  initialLoading.value = true
  await loadCategories()
  await load()
  await fetchFeatured() // Load featured items
  initialLoading.value = false
  useInfiniteScroll(window as any, async () => { if (loading.value || !hasMore.value) return; page.value += 1; await load() }, { distance: 300 })
})

// 鐐瑰嚮鍗＄墖 -> 鎵撳紑涓棿璇︽儏寮圭獥
async function openDetail(item: any) {
  detailItem.value = item
  isVerticalMedia.value = await detectMediaOrientation(item)
  detailVisible.value = true
}

// 鐐瑰嚮"棰勮鐢诲竷"鎸夐挳 -> 鎵撳紑鐢诲竷棰勮
async function openPreview() {
  const item = detailItem.value
  const cid = String(item?.canvasId || item?.id || '')
  const share = String(item?.shareId || item?.share || '')
  if (!cid || !share) return
  previewCanvasId.value = cid
  previewShare.value = share
  previewTitle.value = item?.title || '鐢诲竷棰勮'
  detailVisible.value = false
  const url = `${window.location.origin}/canvas/preview?canvasId=${encodeURIComponent(cid)}&share=${encodeURIComponent(share)}`
  window.open(url, '_blank')
}

// 澶嶅埗棰勮閾炬帴
function copyPreviewLink() {
  const item = detailItem.value
  const cid = String(item?.canvasId || item?.id || '')
  const share = String(item?.shareId || item?.share || '')
  if (!cid || !share) {
    message.warning(t('canvas.explore.cannotGetLink'))
    return
  }
  const url = `${window.location.origin}/canvas/preview?canvasId=${encodeURIComponent(cid)}&share=${encodeURIComponent(share)}`
  navigator.clipboard.writeText(url).then(() => {
    message.success(t('canvas.explore.linkCopied'))
  }).catch(() => {
    message.error(t('canvas.explore.copyFailed'))
  })
}

watch(previewVisible, async (v) => {
  if (v) { try { await nextTick(); setTimeout(() => { try { previewRef.value?.fit?.() } catch {} }, 30) } catch {} }
})
</script>

<template>
  <div class="min-h-screen bg-[#0a0a0a] text-white relative">
    <!-- Hero Section (Horizontal Scrolling Video Cards) -->
    <div class="relative w-full max-w-[1800px] mx-auto pt-4 pb-4 group">
       <!-- Scroll Buttons -->
       <button
         class="absolute left-4 top-[45%] -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/50 backdrop-blur-md border border-white/10 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/80 disabled:opacity-0"
         @click="scrollHero('left')"
       >
          <SvgIcon icon="mingcute:left-line" class="text-xl" />
       </button>
       <button
         class="absolute right-4 top-[45%] -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/50 backdrop-blur-md border border-white/10 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/80 disabled:opacity-0"
         @click="scrollHero('right')"
       >
          <SvgIcon icon="mingcute:right-line" class="text-xl" />
       </button>

       <!-- Cards Container -->
       <div
         ref="heroScrollContainer"
         class="flex gap-6 overflow-x-auto no-scrollbar scroll-smooth px-4 md:px-10 pb-8"
       >
          <!-- Skeleton Loading -->
          <template v-if="initialLoading">
             <div v-for="i in 4" :key="i" class="shrink-0 w-[300px] md:w-[420px]">
                <n-skeleton height="236px" width="100%" class="!rounded-xl mb-3 !bg-white/5" />
                <n-skeleton text style="width: 60%" class="mb-2 !bg-white/5" />
                <n-skeleton text style="width: 90%" :repeat="2" class="!bg-white/5" />
             </div>
          </template>

          <!-- Real Content -->
          <template v-else>
            <div
              v-for="(item, index) in featuredList"
              :key="index"
              class="shrink-0 w-[300px] md:w-[420px] group/card cursor-pointer"
              @click="openDetail(item)"
            >
                <!-- Image/Video Area -->
                <div class="relative aspect-video rounded-xl overflow-hidden border border-white/5 bg-gray-900 mb-3 group/media">
                  <!-- Video on Hover -->
                  <video
                    v-if="item.workUrl"
                    :src="previewMediaUrl(item.workUrl)"
                    class="absolute inset-0 w-full h-full object-cover opacity-0 group-hover/card:opacity-100 transition-opacity duration-500 z-10"
                    muted
                    loop
                    playsinline
                    onmouseover="this.play()"
                    onmouseout="this.pause(); this.currentTime = 0;"
                  ></video>

                  <!-- Cover Image -->
                  <img
                    v-if="item.snapshotUrl"
                    :src="previewMediaUrl(item.snapshotUrl)"
                    class="w-full h-full object-cover transition-transform duration-500 group-hover/card:scale-105 z-0"
                  />
                  <div v-else class="w-full h-full bg-gray-800 flex items-center justify-center text-gray-700 z-0">
                      <span class="text-4xl opacity-20 font-black">VIDEO</span>
                  </div>
                </div>

                <!-- Text Area -->
                <div class="px-1">
                  <h3 class="text-lg font-bold text-white leading-tight mb-1 truncate group-hover/card:text-[#edcf83] transition-colors">
                      {{ item.title || 'Generate Video, Voice in One Go' }}
                  </h3>
                  <p class="text-sm text-gray-400 line-clamp-2">
                      {{ item.description || t('canvas.explore.noDescription') }}
                  </p>
                </div>
            </div>
          </template>
       </div>
    </div>

    <!-- Filter Bar (Non-sticky) -->
    <div class="relative z-30 bg-[#0a0a0a] border-y border-white/5 py-3 px-4 md:px-10">
      <div class="max-w-[1800px] mx-auto flex flex-col md:flex-row items-center justify-between gap-4">

        <!-- Left: Categories -->
        <div class="flex items-center gap-3 w-full md:w-auto overflow-x-auto no-scrollbar">
           <button
            v-for="c in categories"
            :key="c.value"
            class="h-10 px-5 rounded-full text-sm font-medium transition-all whitespace-nowrap border shrink-0"
            :class="activeCategory === c.value ? 'bg-white text-black border-white' : 'bg-white/5 text-gray-400 border-transparent hover:bg-white/10 hover:text-white'"
            @click="() => { activeCategory = c.value; onCatChange() }"
          >
            {{ t(`canvas.categories.${c.key}`) || c.label }}
          </button>
        </div>

        <!-- Right: Search (filters simplified for minimal UI) -->
        <div class="flex items-center gap-3 shrink-0 w-full md:w-auto justify-end">
           <div class="relative group w-full md:w-64 shrink-0">
             <input
               v-model="q"
               @keydown.enter="onSearch"
               :placeholder="t('canvas.explore.search')"
               class="w-full h-10 bg-white/5 border border-white/10 rounded-full px-4 pl-10 text-sm text-white focus:outline-none focus:border-[#edcf83]/50 focus:bg-white/10 transition-all"
             />
             <SvgIcon icon="mingcute:search-line" class="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 group-focus-within:text-[#edcf83] transition-colors" />
           </div>
        </div>
      </div>

      <!-- 鐑棬鏍囩鍖哄煙 -->
      <div v-if="hotTags.length > 0" class="max-w-[1800px] mx-auto mt-3 flex items-center gap-2 flex-wrap">
        <span class="text-xs text-gray-500 mr-1">{{ t('canvas.explore.hotTags') }}:</span>
        <button
          v-for="tag in hotTags"
          :key="tag.id"
          class="px-3 py-1 text-xs rounded-full border transition-all"
          :class="activeTag === tag.name
            ? 'bg-[#edcf83]/20 text-[#edcf83] border-[#edcf83]/50'
            : 'bg-transparent text-gray-500 border-gray-700 hover:border-gray-500 hover:text-gray-300'"
          @click="onTagChange(tag.name)"
        >
          {{ tag.name }}
        </button>
        <button
          v-if="activeTag"
          class="px-2 py-1 text-xs text-gray-500 hover:text-white transition-colors"
          @click="activeTag = ''; onFilterChange()"
        >
          {{ t('canvas.explore.clearFilter') }}
        </button>
      </div>
    </div>

    <!-- Masonry Grid -->
    <div class="max-w-[1800px] mx-auto px-4 md:px-10 py-8 min-h-screen">
      <div v-if="initialLoading" class="grid grid-cols-2 md:grid-cols-4 gap-6">
         <div v-for="i in 8" :key="i" class="aspect-[3/4] rounded-2xl bg-white/5 animate-pulse"></div>
      </div>

      <div v-else class="masonry-grid">
        <div
          v-for="it in list"
          :key="it.canvasId || it.id"
          class="masonry-item mb-6 break-inside-avoid group relative rounded-2xl overflow-hidden bg-gray-900 cursor-pointer"
          @click="openDetail(it)"
        >
          <CanvasCover
            :src="it.snapshotUrl || it.coverUrl"
            class="w-full h-auto object-cover transition-transform duration-500 group-hover:scale-105"
            loading="lazy"
          />

          <!-- Hover Overlay -->
          <div class="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex flex-col justify-end p-5">
             <h3 class="text-white font-bold text-lg line-clamp-1 transform translate-y-4 group-hover:translate-y-0 transition-transform duration-300">{{ it.title || t('canvas.explore.untitled') }}</h3>
             <div class="flex items-center mt-2 transform translate-y-4 group-hover:translate-y-0 transition-transform duration-300 delay-75">
                <div class="flex items-center gap-2">
                   <img
                     v-if="it.ownerAvatar"
                     :src="it.ownerAvatar"
                     class="w-6 h-6 rounded-full object-cover border border-white/20"
                   />
                   <div v-else class="w-6 h-6 rounded-full bg-gradient-to-tr from-[#edcf83] to-[#b59753]"></div>
                   <span class="text-xs text-gray-300">{{ it.ownerUsername || t('canvas.explore.creator') }}</span>
                </div>
             </div>
          </div>
        </div>
      </div>

      <div v-if="loading && !initialLoading" class="flex justify-center py-10">
         <NSpin size="large" />
      </div>
      <div v-if="!hasMore && !initialLoading" class="text-center py-10 text-gray-600 text-sm">
         - {{ t('canvas.explore.noMore') }} -
      </div>
    </div>

    <!-- Detail Modal (涓棿寮圭獥) - 妯増甯冨眬 -->
    <NModal v-if="!isVerticalMedia" v-model:show="detailVisible" :mask-closable="true" :style="{ maxWidth: '64rem', width: '96vw' }" :header-style="{ display: 'none' }" :content-style="{ padding: '0', background: 'transparent' }" :segmented="false" class="detail-modal">
      <div class="relative w-full h-[85vh] bg-[#141416] rounded-2xl shadow-2xl border border-gray-800 flex flex-col overflow-hidden">

        <!-- 鍏抽棴鎸夐挳 -->
        <button
          class="absolute top-4 right-4 z-20 w-8 h-8 bg-black/40 hover:bg-black/70 rounded-full text-white flex items-center justify-center backdrop-blur-md transition border border-white/10 cursor-pointer"
          @click="detailVisible = false"
        >
          <SvgIcon icon="mingcute:close-line" />
        </button>

        <!-- 涓婂崐閮ㄥ垎锛氳棰?鍥剧墖鍖哄煙 (鍥哄畾楂樺害鍗犳瘮 55%) -->
        <div class="h-[55%] w-full bg-black relative shrink-0 group border-b border-gray-800">
          <!-- Video -->
          <video
            v-if="detailItem?.workUrl"
            :src="previewMediaUrl(detailItem.workUrl)"
            class="w-full h-full object-cover"
            muted
            loop
            playsinline
            autoplay
          ></video>
          <!-- Cover Image -->
          <img
            v-else-if="detailItem?.snapshotUrl"
            :src="previewMediaUrl(detailItem.snapshotUrl)"
            class="w-full h-full object-cover"
          />
          <div v-else class="w-full h-full bg-gray-900 flex items-center justify-center text-gray-700">
            <span class="text-4xl opacity-20 font-black">CANVAS</span>
          </div>
        </div>

        <!-- 涓嬪崐閮ㄥ垎锛氬唴瀹瑰尯 (鑷姩濉弧鍓╀綑绌洪棿锛岀害 45%) -->
        <div class="flex-1 w-full bg-[#141416] flex overflow-hidden">

          <!-- 宸︿晶锛氫俊鎭祦 -->
          <div class="flex-1 p-8 flex flex-col h-full overflow-hidden">

            <!-- 鏍囬涓庢棩鏈?(鍥哄畾涓嶅姩) -->
            <div class="shrink-0 mb-4">
              <h1 class="text-2xl lg:text-3xl font-bold text-white mb-2 leading-tight">{{ detailItem?.title || t('canvas.explore.untitled') }}</h1>
              <div class="flex items-center text-gray-500 text-xs">
                <span class="w-2 h-2 rounded-full bg-[#edcf83] mr-2"></span>
                <span>{{ detailItem?.updatedAt ? new Date(detailItem.updatedAt).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '.') : (detailItem?.createdAt ? new Date(detailItem.createdAt).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '.') : '—') }} {{ t('canvas.explore.updated') }}</span>
              </div>
            </div>

            <!-- 鎻忚堪鏂囨湰 (鍞竴鍙互婊氬姩鐨勫湴鏂? -->
            <div class="flex-1 overflow-y-auto no-scrollbar pr-2">
              <div class="prose prose-invert max-w-none text-gray-400 text-sm leading-7 space-y-4">
                <p>{{ detailItem?.description || t('canvas.explore.noDescription') }}</p>
              </div>
              <!-- 搴曢儴鐣欑櫧 -->
              <div class="h-4 w-full"></div>
            </div>
          </div>

          <!-- 鍙充晶锛氬姛鑳藉尯 (鍥哄畾瀹藉害) -->
          <div class="w-80 bg-[#18181B] border-l border-gray-800 p-6 flex flex-col shrink-0">

            <!-- 涓婏細浣滆€呬俊鎭?-->
            <div class="flex items-center gap-3 shrink-0">
              <img
                v-if="detailItem?.ownerAvatar"
                :src="detailItem.ownerAvatar"
                class="w-10 h-10 rounded-full border border-gray-600 object-cover"
              />
              <div v-else class="w-10 h-10 rounded-full border border-gray-600 bg-gradient-to-tr from-[#edcf83] to-[#b59753]"></div>
              <div class="overflow-hidden">
                <p class="text-gray-500 text-[10px] uppercase">{{ t('canvas.explore.creator') }}</p>
                <h3 class="text-white font-bold text-sm truncate">{{ detailItem?.ownerUsername || t('canvas.explore.creator') }}</h3>
              </div>
            </div>

            <!-- 涓細鏍囩灞曠ず -->
            <div v-if="detailItem?.tags?.length > 0 || detailItem?.category" class="flex-1 py-4 overflow-hidden">
              <div class="flex flex-wrap gap-2 max-h-full overflow-hidden content-start">
                <span
                  v-if="detailItem?.category"
                  class="tag-category px-3 py-1.5 text-[11px] font-semibold tracking-wide uppercase rounded-md bg-gradient-to-r from-[#edcf83]/20 to-[#edcf83]/20 text-[#edcf83] border border-[#edcf83]/30 shadow-[0_0_12px_rgba(237,207,131,0.15)]"
                >
                  {{ t(`canvas.categories.${detailItem.category}`) || detailItem.category }}
                </span>
                <span
                  v-for="tag in (detailItem?.tags || []).slice(0, 4)"
                  :key="tag"
                  class="tag-item px-3 py-1.5 text-[11px] text-gray-300 bg-gradient-to-br from-[#2a2a2d] to-[#1f1f22] border border-gray-700/50 rounded-md shadow-sm hover:border-gray-600 hover:text-white transition-all duration-200"
                >
                  {{ tag }}
                </span>
                <span
                  v-if="(detailItem?.tags || []).length > 4"
                  class="tag-more w-8 h-8 text-[11px] text-gray-400 bg-gradient-to-br from-[#2a2a2d] to-[#1f1f22] border border-gray-700/50 rounded-md flex items-center justify-center hover:border-gray-600 hover:text-white transition-all duration-200"
                >
                  <SvgIcon icon="mingcute:add-line" class="text-sm" />
                </span>
              </div>
            </div>
            <div v-else class="flex-1"></div>

            <!-- 涓嬶細鎸夐挳缁?-->
            <div class="space-y-3 shrink-0">
              <button
                class="w-full py-3.5 bg-[#edcf83] text-black font-bold text-sm rounded-lg neon-btn flex items-center justify-center gap-2"
                @click="openPreview"
              >
                <SvgIcon icon="mingcute:eye-line" />
                {{ t('canvas.explore.preview') }}
              </button>

              <button
                class="w-full py-3 bg-[#27272A] hover:bg-[#3f3f46] text-gray-300 font-medium text-sm rounded-lg transition flex items-center justify-center gap-2"
                @click="copyPreviewLink"
              >
                <SvgIcon icon="mingcute:copy-2-line" />
                {{ t('canvas.explore.copyLink') }}
              </button>
            </div>
          </div>

        </div>

      </div>
    </NModal>

    <!-- Detail Modal (涓棿寮圭獥) - 绔栫増甯冨眬锛氬乏瑙嗛鍙宠鎯?-->
    <NModal v-else v-model:show="detailVisible" :mask-closable="true" :style="{ maxWidth: '56rem', width: '96vw' }" :header-style="{ display: 'none' }" :content-style="{ padding: '0', background: 'transparent' }" :segmented="false" class="detail-modal">
      <div class="relative w-full h-[85vh] bg-[#141416] rounded-2xl shadow-2xl border border-gray-800 flex flex-row overflow-hidden">

        <!-- 鍏抽棴鎸夐挳 (鍙充晶鍖哄煙鍙充笂瑙? -->
        <button
          class="absolute top-4 right-4 z-50 w-8 h-8 text-gray-400 hover:text-white hover:bg-white/10 rounded-full flex items-center justify-center transition cursor-pointer"
          @click="detailVisible = false"
        >
          <SvgIcon icon="mingcute:close-line" class="text-lg" />
        </button>

        <!-- 宸︿晶锛氳棰?鍥剧墖鍖哄煙 -->
        <div class="flex-1 h-full bg-black relative border-r border-gray-800">
          <!-- Video -->
          <video
            v-if="detailItem?.workUrl"
            :src="previewMediaUrl(detailItem.workUrl)"
            class="w-full h-full object-cover opacity-90"
            muted
            loop
            playsinline
            autoplay
          ></video>
          <!-- Cover Image -->
          <img
            v-else-if="detailItem?.snapshotUrl"
            :src="previewMediaUrl(detailItem.snapshotUrl)"
            class="w-full h-full object-cover opacity-90"
          />
          <div v-else class="w-full h-full bg-gray-800 flex items-center justify-center text-gray-700">
            <span class="text-4xl opacity-20 font-black">CANVAS</span>
          </div>

          <!-- 搴曢儴娓愬彉 -->
          <div class="absolute bottom-0 left-0 right-0 h-24 bg-gradient-to-t from-black/80 to-transparent pointer-events-none"></div>
        </div>

        <!-- 鍙充晶锛氫俊鎭爮 (鍥哄畾瀹藉害 w-80 = 320px) -->
        <div class="w-80 h-full flex flex-col bg-[#141416] shrink-0">

          <!-- 1. 椤堕儴锛氭爣棰?+ 鏃ユ湡 -->
          <div class="p-6 pb-2 shrink-0 pr-10">
            <h1 class="text-xl font-bold text-white mb-2 leading-snug">{{ detailItem?.title || t('canvas.explore.untitled') }}</h1>
            <div class="flex items-center text-gray-500 text-xs">
              <span class="w-1.5 h-1.5 rounded-full bg-[#edcf83] mr-2"></span>
              <span>{{ detailItem?.updatedAt ? new Date(detailItem.updatedAt).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '.') : (detailItem?.createdAt ? new Date(detailItem.createdAt).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '.') : '—') }} {{ t('canvas.explore.updated') }}</span>
            </div>
          </div>

          <!-- 鍒嗗壊绾?-->
          <div class="px-6 py-2">
            <div class="h-px w-full bg-gray-800"></div>
          </div>

          <!-- 2. 涓棿锛氭弿杩?(婊氬姩鍖? -->
          <div class="flex-1 overflow-y-auto no-scrollbar px-6 py-2">
            <div class="prose prose-invert max-w-none text-gray-300 text-sm leading-6 space-y-3">
              <p>{{ detailItem?.description || t('canvas.explore.noDescription') }}</p>
            </div>
            <!-- 搴曢儴鐣欑櫧 -->
            <div class="h-2"></div>
          </div>

          <!-- 3. 搴曢儴锛氫綔鑰?+ 鏍囩 + 鎸夐挳 (鍥哄畾鍖? -->
          <div class="shrink-0 p-6 pt-4 bg-[#18181B] border-t border-gray-800 flex flex-col gap-4">

            <!-- 浣滆€呬俊鎭?-->
            <div class="flex items-center gap-3">
              <img
                v-if="detailItem?.ownerAvatar"
                :src="detailItem.ownerAvatar"
                class="w-9 h-9 rounded-full border border-gray-600 object-cover"
              />
              <div v-else class="w-9 h-9 rounded-full border border-gray-600 bg-gradient-to-tr from-[#edcf83] to-[#b59753]"></div>
              <div class="overflow-hidden">
                <p class="text-gray-500 text-[10px] uppercase tracking-wider">{{ t('canvas.explore.creator') }}</p>
                <h3 class="text-white font-bold text-sm truncate">{{ detailItem?.ownerUsername || t('canvas.explore.creator') }}</h3>
              </div>
            </div>

            <!-- 鏍囩灞曠ず -->
            <div v-if="detailItem?.tags?.length > 0 || detailItem?.category" class="flex flex-wrap gap-1.5">
              <span
                v-if="detailItem?.category"
                class="px-2.5 py-1 text-[10px] font-semibold tracking-wide uppercase rounded-md bg-gradient-to-r from-[#edcf83]/20 to-[#edcf83]/20 text-[#edcf83] border border-[#edcf83]/30 shadow-[0_0_8px_rgba(237,207,131,0.1)]"
              >
                {{ t(`canvas.categories.${detailItem.category}`) || detailItem.category }}
              </span>
              <span
                v-for="tag in (detailItem?.tags || []).slice(0, 3)"
                :key="tag"
                class="px-2.5 py-1 text-[10px] text-gray-300 bg-gradient-to-br from-[#2a2a2d] to-[#1f1f22] border border-gray-700/50 rounded-md hover:border-gray-600 hover:text-white transition-all duration-200"
              >
                {{ tag }}
              </span>
              <span
                v-if="(detailItem?.tags || []).length > 3"
                class="w-6 h-6 text-[10px] text-gray-400 bg-gradient-to-br from-[#2a2a2d] to-[#1f1f22] border border-gray-700/50 rounded-md flex items-center justify-center hover:border-gray-600 hover:text-white transition-all duration-200"
              >
                <SvgIcon icon="mingcute:add-line" class="text-xs" />
              </span>
            </div>

            <!-- 鎸夐挳缁?-->
            <div class="space-y-2">
              <button
                class="w-full py-3 bg-[#edcf83] text-black font-bold text-sm rounded-lg neon-btn flex items-center justify-center gap-2 hover:bg-[#f6dda0] transition"
                @click="openPreview"
              >
                <SvgIcon icon="mingcute:eye-line" />
                {{ t('canvas.explore.preview') }}
              </button>

              <button
                class="w-full py-2.5 bg-transparent hover:bg-white/5 text-gray-400 hover:text-white border border-gray-700 font-medium text-xs rounded-lg transition flex items-center justify-center gap-2"
                @click="copyPreviewLink"
              >
                <SvgIcon icon="mingcute:copy-2-line" />
                {{ t('canvas.explore.copyLink') }}
              </button>
            </div>
          </div>

        </div>

      </div>
    </NModal>

    <!-- Preview Modal -->
    <NModal v-model:show="previewVisible" preset="card" :mask-closable="true" :style="{ width: 'min(1200px, 96vw)', height: 'min(86vh, 800px)' }" :header-style="{ display: 'none' }" :content-style="{ padding: '0', position: 'relative' }" class="dark-modal">
      <div class="absolute top-0 left-0 right-0 z-[10002] px-4 py-3 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent">
        <div class="text-white text-sm font-semibold">{{ previewTitle }}</div>
        <div class="flex items-center gap-3">
          <NButton size="small" type="primary" @click="previewRef?.createCopy?.()">克隆画布</NButton>
          <button class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors" @click="previewVisible=false">
             <SvgIcon icon="mingcute:close-line" />
          </button>
        </div>
      </div>
      <div class="w-full h-full bg-[#0a0a0a]">
        <Preview ref="previewRef" :canvasId="previewCanvasId" :share="previewShare" :hideTopbar="true" :fitContainer="true" />
      </div>
    </NModal>
  </div>
</template>

<style scoped>
/* Masonry Layout using CSS Columns */
.masonry-grid {
  column-count: 2;
  column-gap: 24px;
}
@media (min-width: 768px) {
  .masonry-grid {
    column-count: 3;
  }
}
@media (min-width: 1024px) {
  .masonry-grid {
    column-count: 4;
  }
}
@media (min-width: 1536px) {
  .masonry-grid {
    column-count: 5;
  }
}

/* Hide Scrollbar */
.no-scrollbar::-webkit-scrollbar {
  display: none;
}
.no-scrollbar {
  -ms-overflow-style: none;
  scrollbar-width: none;
}

/* Custom Select Override */
:deep(.n-base-selection) {
  --n-border: 1px solid rgba(255,255,255,0.1) !important;
  --n-border-hover: 1px solid rgba(255,255,255,0.2) !important;
  --n-border-active: 1px solid rgba(237,207,131, 0.5) !important;
  background-color: transparent !important;
}
:deep(.n-base-selection-label) {
  background-color: transparent !important;
}
:deep(.n-base-selection-input__content) {
  color: #fff !important;
}

/* Detail Modal 鑷畾涔夋粴鍔ㄦ潯 */
.custom-scroll::-webkit-scrollbar {
  width: 6px;
}
.custom-scroll::-webkit-scrollbar-track {
  background: #141416;
}
.custom-scroll::-webkit-scrollbar-thumb {
  background: #333;
  border-radius: 3px;
}

/* 闇撹櫣鎸夐挳鏁堟灉 */
.neon-btn {
  box-shadow: 0 0 10px rgba(237,207,131, 0.2);
  transition: all 0.2s ease-in-out;
}
.neon-btn:hover {
  box-shadow: 0 0 25px rgba(237,207,131, 0.5);
  transform: scale(1.02);
}
.neon-btn:active {
  transform: scale(0.98);
}

/* Detail Modal 鑳屾櫙閫忔槑 */
:deep(.detail-modal .n-card) {
  background: transparent !important;
  --n-color: transparent !important;
}
:deep(.detail-modal .n-card__content) {
  background: transparent !important;
}
</style>
