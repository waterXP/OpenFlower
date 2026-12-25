<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { canvasFeatures } from '@/constants/canvasFeatures'
import { ref, watch, computed, nextTick } from 'vue'
import { NModal, NTabs, NTabPane, NInput, NSpin, NIcon, NSwitch, NButton, NTag, NEmpty, NUpload } from 'naive-ui'
import { useAssetStore } from '@/store'
import type { AssetItem, AssetType, AssetCategory } from '@/store/modules/assets/helper'
import { uploadFileDirect as uploadFile } from '@/api/directUpload'
import { t } from '@/locales'

const props = defineProps<{ show: boolean; typeFilter?: AssetType | null; teamId?: number | null; isOwner?: boolean; initialTab?: 'recent'|'team'|'mine'|'public'; initialCreate?: boolean; initialCategory?: AssetCategory | null }>()
const emit = defineEmits<{ (e: 'update:show', v: boolean): void; (e: 'select', item: AssetItem): void }>()

const activeTab = ref<'recent'|'team'|'mine'|'public'>('recent')
const keyword = ref('')
const category = ref<AssetCategory | null>(null)
const selectedTag = ref<string | null>(null)
const assetStore = useAssetStore()

const loading = computed(() => assetStore.loading)
const currentList = computed(() => {
  let list: AssetItem[] = []
  if (activeTab.value === 'recent') list = assetStore.recentAssets
  else if (activeTab.value === 'team') list = assetStore.teamAssets
  else if (activeTab.value === 'mine') list = assetStore.myAssets
  else if (activeTab.value === 'public') list = assetStore.publicAssets
  return filterBy(list)
})

const availableTags = computed(() => {
  const base = activeTab.value==='team' ? assetStore.teamAssets : activeTab.value==='mine' ? assetStore.myAssets : []
  const list = filterByBase(base)
  const all = list.flatMap(it => (it.tags || []))
  return Array.from(new Set(all)).filter(Boolean)
})

const categoryOptions = computed<Array<{ label: string; value: AssetCategory }>>(() => [
  { label: t('canvas.nodes.assetCategory.role'), value: 'role' },
  { label: t('canvas.nodes.assetCategory.scene'), value: 'scene' },
  { label: t('canvas.nodes.assetCategory.prop'), value: 'prop' },
  { label: t('canvas.nodes.assetCategory.prompt'), value: 'prompt' },
  { label: t('canvas.nodes.image'), value: 'image' },
  { label: t('canvas.nodes.audio'), value: 'audio' },
  { label: t('canvas.nodes.video'), value: 'video' },
])

const nodeTypeOptions = computed<Array<{ label: string; value: 'text' | 'image' | 'video' | 'music' }>>(() => [
  { label: t('canvas.nodes.text'), value: 'text' },
  { label: t('canvas.nodes.image'), value: 'image' },
  { label: t('canvas.nodes.video'), value: 'video' },
  { label: t('canvas.nodes.music'), value: 'music' },
])

function mapCategoryToType(c: AssetCategory | null): AssetType {
  return c === 'prompt' ? 'text' : c === 'audio' ? 'audio' : c === 'video' ? 'video' : 'image'
}

function mapTypeToNodeType(t: AssetType | null | undefined): 'text' | 'image' | 'video' | 'music' {
  if (t === 'audio') return 'music'
  if (t === 'video') return 'video'
  if (t === 'image') return 'image'
  return 'text'
}

function normalizeNodeType(raw: any): 'text' | 'image' | 'video' | 'music' {
  const v = String(raw || '').toLowerCase()
  if (v === 'image' || v === 'img') return 'image'
  if (v === 'video') return 'video'
  if (v === 'music' || v === 'audio') return 'music'
  return 'text'
}

function filterBy(list: AssetItem[]) {
  const q = keyword.value.trim().toLowerCase()
  const c = category.value
  return (list||[]).filter((x) => {
    const matchesCategory = (!c || (x.category||null)===c)
    const matchesKeyword = (!q || (String(x.title||'').toLowerCase().includes(q) || (x.tags||[]).some(s=>String(s||'').toLowerCase().includes(q))))
    const matchesTag = (!selectedTag.value || (x.tags||[]).includes(selectedTag.value))
    const matchesType = (() => {
      if (!props.typeFilter) return true
      if (x.type === props.typeFilter) return true
      if (String(x.category || '') === 'prompt') {
        const raw = (x as any)?.nodeType || (x as any)?.source?.nodeType
        return (!!raw && mapTypeToNodeType(props.typeFilter) === normalizeNodeType(raw))
      }
      return false
    })()
    return matchesCategory && matchesKeyword && matchesTag && matchesType
  })
}

function filterByBase(list: AssetItem[]) {
  const q = keyword.value.trim().toLowerCase()
  const c = category.value
  return (list||[]).filter(x => (!c || (x.category||null)===c) && (!q || (String(x.title||'').toLowerCase().includes(q) || (x.tags||[]).some(s=>String(s||'').toLowerCase().includes(q)))) )
}

// Infinite Scroll
const displayCount = ref(20)
const displayList = computed(() => currentList.value.slice(0, displayCount.value))

function onScroll(e: Event) {
  const el = e.target as HTMLElement
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 100) {
    if (displayCount.value < currentList.value.length) {
      displayCount.value += 20
    }
  }
}

function openInit() {
  displayCount.value = 20
  const fetchType = category.value === 'prompt' ? 'text' as AssetType : (props.typeFilter || undefined)
  const fetchCategory = category.value || undefined
  const q = keyword.value || undefined
  if (activeTab.value==='recent') assetStore.fetchRecent()
  else if (activeTab.value==='team' && props.teamId) assetStore.fetchTeam({ teamId: Number(props.teamId), type: fetchType, category: fetchCategory, q })
  else if (activeTab.value==='mine') assetStore.fetchMy({ type: fetchType, category: fetchCategory, q })
  else assetStore.fetchPublic({ type: fetchType, category: fetchCategory, q })
}

function resolveTab(name?: string) {
  if (name === 'team' && canvasFeatures.teamAssetEntry) return 'team'
  return name === 'mine' || name === 'public' ? name : 'recent'
}

watch(() => props.show, (v) => {
  if (v) {
    activeTab.value = resolveTab(props.initialTab)
    category.value = props.typeFilter === 'text' ? 'prompt' : null
    openInit()
    if (props.initialCreate) {
      nextTick(() => openCreate(props.initialCategory || 'image'))
    }
  }
})

function onTabChange(name: string) {
  activeTab.value = resolveTab(name)
  selectedTag.value = null
  openInit()
}

function select(item: AssetItem) {
  emit('select', item)
  emit('update:show', false)
}

// Modal State for Create/Edit
const modalVisible = ref(false)
const modalMode = ref<'create'|'edit'>('create')
const modalLoading = ref(false)
const modalForm = ref({
    id: '',
    title: '',
    category: 'prompt' as AssetCategory,
    text: '',
    url: '',
    tags: [] as string[],
    isPublic: false,
    isTeam: false,
    nodeType: mapTypeToNodeType(props.typeFilter || null),
    subjectId: '',
    subjectDesc: '',
    subjectVoiceId: '',
    subjectImages: [] as string[]
  })
const tagInput = ref('')
const uploadLoading = ref(false)

const modalDerivedType = computed(() => mapCategoryToType(modalForm.value.category))

function openCreate(initialCategory?: AssetCategory | null) {
  modalMode.value = 'create'
  modalForm.value = {
    id: '',
    title: '',
    category: initialCategory || 'prompt',
    text: '',
    url: '',
    tags: [],
    isPublic: false,
    isTeam: activeTab.value === 'team',
    nodeType: mapTypeToNodeType(props.typeFilter || null),
    subjectId: '',
    subjectDesc: '',
    subjectVoiceId: '',
    subjectImages: []
  }
  modalVisible.value = true
}

function openEdit(it: AssetItem) {
  modalMode.value = 'edit'
  const cat = (it.category || (it.type==='image'?'image':it.type==='video'?'video':it.type==='audio'?'audio':'prompt')) as AssetCategory
  const nodeType = ((it as any)?.nodeType || (it as any)?.source?.nodeType || mapTypeToNodeType(it.type as AssetType)) as any
  const source = (it as any)?.source || {}
  const subjectImagesRaw = Array.isArray(source?.images) && source.images.length ? source.images : (it.url ? [it.url] : [])
  modalForm.value = {
    id: String(it.id),
    title: it.title || '',
    category: cat,
    text: it.type==='text' ? it.url : '',
    url: it.type!=='text' ? it.url : '',
    tags: [...(it.tags || [])],
    isPublic: Number(it.isPublic || 0) === 1,
    isTeam: Number(it.teamId || 0) > 0,
    nodeType,
    subjectId: String(source?.subjectId || ''),
    subjectDesc: String(source?.subjectDesc || ''),
    subjectVoiceId: String(source?.voiceId || source?.voice_id || ''),
    subjectImages: subjectImagesRaw.filter((u: any) => !!u).slice(0, 3)
  }
  modalVisible.value = true
}

async function handleSubjectUpload(options: any) {
  const rawFile = options?.file?.file || options?.file
  if (!rawFile) {
    options?.onError && options.onError()
    return
  }
  if (modalForm.value.subjectImages.length >= 3) {
    try { (window as any).$message?.warning(t('canvas.assetManager.uploadLimit') || '最多上传3张') } catch {}
    options?.onError && options.onError()
    return
  }
  uploadLoading.value = true
  try {
    const res: any = await uploadFile(rawFile)
    const ok = !!(res && (res.success || res.code === 200 || res.status === 'success'))
    const url = res?.data || res?.url
    if (ok && url) {
      modalForm.value.subjectImages = [...modalForm.value.subjectImages, url].slice(0, 3)
      options?.onFinish && options.onFinish()
      ;(window as any).$message?.success(t('canvas.assetManager.uploadSuccess'))
    } else {
      options?.onError && options.onError()
      ;(window as any).$message?.error(t('canvas.assetManager.uploadFailed') + ': ' + (res?.message || t('canvas.assetManager.unknownError')))
    }
  } catch (err) {
    options?.onError && options.onError()
    ;(window as any).$message?.error(t('canvas.assetManager.uploadError'))
  } finally {
    uploadLoading.value = false
  }
}

function removeSubjectImage(idx: number) {
  modalForm.value.subjectImages = modalForm.value.subjectImages.filter((_, i) => i !== idx)
}

async function handleUpload(options: any) {
  const rawFile = options?.file?.file || options?.file
  if (!rawFile) {
    options?.onError && options.onError()
    return
  }
  const mime = String(rawFile?.type || '').toLowerCase()
  if (mime.startsWith('audio/')) modalForm.value.category = 'audio'
  else if (mime.startsWith('video/')) modalForm.value.category = 'video'
  else if (mime.startsWith('image/')) modalForm.value.category = 'image'
  uploadLoading.value = true
  try {
    const res: any = await uploadFile(rawFile)
    const ok = !!(res && (res.success || res.code === 200 || res.status === 'success'))
    const url = res?.data || res?.url
    if (ok && url) {
      modalForm.value.url = url
      options?.onFinish && options.onFinish()
      ;(window as any).$message?.success(t('canvas.assetManager.uploadSuccess'))
    } else {
      options?.onError && options.onError()
      ;(window as any).$message?.error(t('canvas.assetManager.uploadFailed') + ': ' + (res?.message || t('canvas.assetManager.unknownError')))
    }
  } catch (err) {
    options?.onError && options.onError()
    ;(window as any).$message?.error(t('canvas.assetManager.uploadError'))
  } finally {
    uploadLoading.value = false
  }
}

async function handleModalSave() {
  modalLoading.value = true
  try {
    const type = modalDerivedType.value
    const isSubject = modalForm.value.category === 'role'
    const subjectImages = isSubject ? modalForm.value.subjectImages.filter(Boolean).slice(0, 3) : []
    if (isSubject && !subjectImages.length) {
      try { (window as any).$message?.warning(t('canvas.assetManager.subjectImageRequired') || '请至少上传1张主体图片') } catch {}
      return
    }
    const url = type === 'text' ? modalForm.value.text : (isSubject ? (subjectImages[0] || '') : modalForm.value.url)
    const commonData: any = {
      title: modalForm.value.title,
      category: modalForm.value.category,
      type,
      url,
      coverUrl: isSubject ? (subjectImages[0] || '') : undefined,
      tags: modalForm.value.tags,
      nodeType: modalForm.value.nodeType || mapTypeToNodeType(type),
      isPublic: modalForm.value.isPublic ? 1 : 0,
      teamId: modalForm.value.isTeam ? Number(props.teamId || 0) : 0,
      source: { nodeType: modalForm.value.nodeType || mapTypeToNodeType(type) }
    }
    if (isSubject) {
      commonData.source = {
        ...(commonData.source || {}),
        subjectId: modalForm.value.subjectId || undefined,
        subjectName: modalForm.value.title || undefined,
        subjectDesc: modalForm.value.subjectDesc || undefined,
        voiceId: modalForm.value.subjectVoiceId || undefined,
        images: subjectImages
      }
    }

    if (modalMode.value === 'create') {
      await assetStore.addAsset({ ...commonData })
    } else {
      await assetStore.update(modalForm.value.id, commonData)
    }
    modalVisible.value = false
    openInit()
  } finally {
    modalLoading.value = false
  }
}

function onTagInputEnter() {
  const v = String(tagInput.value || '').trim()
  if (!v) return
  if (!modalForm.value.tags.includes(v)) modalForm.value.tags.push(v)
  tagInput.value = ''
}

function removeTag(tg: string) {
  modalForm.value.tags = modalForm.value.tags.filter(x => x !== tg)
}

async function handleDelete(id: string) {
  try { await assetStore.remove(String(id)) } catch {}
  openInit()
}

async function handleRemoveFromTeam(id: string) {
  await assetStore.update(String(id), { teamId: 0 })
  try { (window as any).$message?.success(t('canvas.assetManager.removeFromTeam')) } catch {}
  openInit()
}

</script>

<template>
  <NModal :show="show" preset="card" :title="t('canvas.assetManager.title')" :mask-closable="true" :style="{ width: 'min(1024px, 96vw)', height: 'min(82vh, 720px)' }" @update:show="(v:boolean)=>emit('update:show', v)">
    <div class="flex gap-4 h-full" :style="{ height: 'calc(min(82vh, 720px) - 64px)' }">
      <!-- Left Sidebar -->
      <div class="w-32 shrink-0 border-r border-gray-200 dark:border-gray-800">
        <NTabs type="line" placement="left" :value="activeTab" @update:value="onTabChange" animated>
          <NTabPane name="recent" :tab="t('canvas.assetManager.recent')"><template #tab>{{ t('canvas.assetManager.recent') }}</template></NTabPane>
          <NTabPane name="mine" :tab="t('canvas.assetManager.mine')"><template #tab>{{ t('canvas.assetManager.mine') }}</template></NTabPane>
          <NTabPane v-if="canvasFeatures.teamAssetEntry" name="team" :tab="t('canvas.assetManager.team')"><template #tab>{{ t('canvas.assetManager.team') }}</template></NTabPane>
          <NTabPane name="public" :tab="t('canvas.assetManager.public')"><template #tab>{{ t('canvas.assetManager.public') }}</template></NTabPane>
        </NTabs>
      </div>

      <!-- Right Content -->
      <div class="flex-1 flex flex-col min-w-0 h-full">
        <!-- Header / Toolbar -->
        <div class="shrink-0 mb-4 flex flex-col gap-3 pr-2">
          <div class="flex items-start gap-3 justify-between">
            <div class="flex flex-col gap-2 flex-1 min-w-0">
              <!-- Category Filter -->
              <div class="flex flex-wrap gap-2 items-center">
                <NTag
                  checkable
                  :checked="category === null"
                  @update:checked="() => { category = null; openInit() }"
                  class="cursor-pointer"
                >
                  {{ t('canvas.assetManager.all') }}
                </NTag>
                <NTag
                  v-for="opt in categoryOptions"
                  :key="opt.value"
                  checkable
                  :checked="category === opt.value"
                  @update:checked="() => { category = opt.value; openInit() }"
                  class="cursor-pointer"
                >
                  {{ opt.label }}
                </NTag>
              </div>

              <!-- Tag Filter -->
              <div v-if="(activeTab==='team' || activeTab==='mine') && availableTags.length" class="flex items-center gap-2 flex-wrap text-sm text-gray-500">
                <span
                  class="cursor-pointer hover:text-[#edcf83] transition-colors"
                  :class="{'text-[#edcf83] font-medium': selectedTag === null}"
                  @click="selectedTag = null"
                >#{{ t('canvas.assetManager.all') }}</span>
                <span
                  v-for="tg in availableTags"
                  :key="tg"
                  class="cursor-pointer hover:text-[#edcf83] transition-colors"
                  :class="{'text-[#edcf83] font-medium': selectedTag === tg}"
                  @click="selectedTag = (selectedTag===tg ? null : tg)"
                >
                  #{{ tg }}
                </span>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <NInput class="w-64" v-model:value="keyword" :placeholder="t('canvas.assetManager.searchPlaceholder')" @update:value="openInit">
                <template #prefix>
                  <NIcon><svg viewBox="0 0 24 24" fill="none"><path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></NIcon>
                </template>
              </NInput>
              <NButton v-if="activeTab !== 'public' && activeTab !== 'recent'" type="primary" color="#edcf83" text-color="#000" @click="() => openCreate()">
                <template #icon>
                  <NIcon><svg viewBox="0 0 24 24" fill="none"><path d="M12 5v14m-7-7h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></NIcon>
                </template>

              </NButton>
            </div>
          </div>
        </div>

        <!-- Asset Grid -->
        <div class="flex-1 overflow-y-auto min-h-0 pr-2" @scroll="onScroll">
          <NSpin :show="loading">
            <div v-if="displayList.length === 0 && !loading" class="flex flex-col items-center justify-center h-40 text-gray-400">
              <NEmpty :description="t('canvas.assetManager.noAssets')" />
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 pb-4">
              <div v-for="it in displayList" :key="it.id" class="group relative rounded-xl bg-white dark:bg-[#181818] border border-gray-100 dark:border-[#333] hover:border-[#edcf83] dark:hover:border-[#edcf83] transition-all cursor-pointer overflow-hidden shadow-sm hover:shadow-md aspect-square" @click="select(it)">
                <!-- Thumbnail -->
                <div class="absolute inset-0 bg-gray-50 dark:bg-[#222]">
                  <template v-if="it.type==='image'">
                    <img :src="previewMediaUrl(it.url)" class="w-full h-full object-cover" loading="lazy" />
                  </template>
                  <template v-else-if="it.type==='video'">
                    <video :src="previewMediaUrl(it.url)" class="w-full h-full object-cover" muted />
                    <div class="absolute inset-0 flex items-center justify-center bg-black/20">
                      <NIcon size="32" class="text-white/80"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></NIcon>
                    </div>
                  </template>
                  <template v-else-if="it.type==='audio'">
                    <div class="w-full h-full flex flex-col items-center justify-center text-gray-400">
                      <NIcon size="48"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></NIcon>
                      <span class="text-xs mt-2">音频</span>
                    </div>
                  </template>
                  <template v-else>
                    <div class="p-3 text-xs text-gray-600 dark:text-gray-300 break-words line-clamp-6 leading-relaxed opacity-80 h-full overflow-hidden">
                      {{ it.url }}
                    </div>
                  </template>

                  <!-- Hover Info Overlay -->
                  <div class="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-3 text-white">
                    <div class="font-medium text-sm truncate mb-1">{{ it.title || t('canvas.assetManager.noTitle') }}</div>
                    <div class="text-xs text-white/70 truncate">{{ it.tags?.join(', ') || t('canvas.assetManager.noTags') }}</div>
                  </div>

                  <!-- Badge (Small Black Glass) -->
                  <div v-if="activeTab !== 'public'" class="absolute top-2 left-2 flex gap-1 pointer-events-none z-10">
                    <span v-if="Number(it.isPublic||0)===1" class="text-[10px] px-1.5 py-0.5 rounded bg-black/40 text-white/90 backdrop-blur-sm border border-white/10">公开</span>
                    <span v-if="Number(it.teamId||0)>0 && activeTab!=='team'" class="text-[10px] px-1.5 py-0.5 rounded bg-black/40 text-white/90 backdrop-blur-sm border border-white/10">团队</span>
                  </div>

                  <!-- Actions (Hover) -->
                  <div class="absolute top-2 right-2 flex flex-col gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-20">
                    <template v-if="activeTab === 'mine' || (activeTab === 'team' && props.isOwner)">
                       <button class="w-7 h-7 rounded-full bg-white/90 dark:bg-black/80 flex items-center justify-center hover:text-[#edcf83] shadow-sm backdrop-blur" @click.stop="openEdit(it)" :title="t('canvas.nodes.edit')">
                        <NIcon size="16"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></NIcon>
                      </button>
                      <button v-if="activeTab === 'mine'" class="w-7 h-7 rounded-full bg-white/90 dark:bg-black/80 flex items-center justify-center hover:text-red-500 shadow-sm backdrop-blur" @click.stop="handleDelete(String(it.id))" :title="t('canvas.nodes.delete')">
                        <NIcon size="16"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg></NIcon>
                      </button>
                      <button v-if="activeTab === 'team' && props.isOwner" class="w-7 h-7 rounded-full bg-white/90 dark:bg-black/80 flex items-center justify-center hover:text-orange-500 shadow-sm backdrop-blur" @click.stop="handleRemoveFromTeam(String(it.id))" title="移出团队">
                        <NIcon size="16"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg></NIcon>
                      </button>
                    </template>
                  </div>
                </div>
              </div>
            </div>
            <div v-if="displayCount < currentList.length" class="text-center py-4 text-gray-400 text-xs">加载更多...</div>
          </NSpin>
        </div>
      </div>
    </div>
  </NModal>

  <!-- Create/Edit Modal -->
  <NModal v-model:show="modalVisible" preset="card" :title="modalMode === 'create' ? t('canvas.assetManager.createAsset') : t('canvas.assetManager.editAsset')" :style="{ width: '600px' }">
    <div class="flex flex-col gap-4">
      <div class="grid grid-cols-[80px_1fr] gap-4 items-center">
        <label class="text-right text-gray-500">{{ t('canvas.assetManager.titleLabel') }}</label>
        <NInput v-model:value="modalForm.title" :placeholder="t('canvas.assetManager.titlePlaceholder')" />
      </div>

      <div class="grid grid-cols-[80px_1fr] gap-4 items-start">
        <label class="text-right text-gray-500 mt-1">{{ t('canvas.assetManager.category') }}</label>
        <div class="flex flex-wrap gap-2">
           <NTag
              v-for="opt in categoryOptions"
              :key="opt.value"
              checkable
              :checked="modalForm.category === opt.value"
              @update:checked="() => { modalForm.category = opt.value }"
              class="cursor-pointer select-none"
            >
              {{ opt.label }}
            </NTag>
        </div>
      </div>

      <div v-if="modalForm.category === 'prompt'" class="grid grid-cols-[80px_1fr] gap-4 items-center">
        <label class="text-right text-gray-500">{{ t('canvas.assetManager.nodeType') }}</label>
        <div class="flex flex-wrap gap-2">
           <NTag
              v-for="opt in nodeTypeOptions"
              :key="opt.value"
              checkable
              :checked="modalForm.nodeType === opt.value"
              @update:checked="() => { modalForm.nodeType = opt.value }"
              class="cursor-pointer select-none"
            >
              {{ opt.label }}
            </NTag>
        </div>
      </div>

      <div class="grid grid-cols-[80px_1fr] gap-4 items-start">
        <label class="text-right text-gray-500 mt-1">{{ t('canvas.assetManager.content') }}</label>
        <div class="w-full">
          <div v-if="modalForm.category === 'role'" class="flex flex-col gap-3">
            <NInput v-model:value="modalForm.subjectDesc" type="textarea" :rows="3" placeholder="主体描述（可选）" />
            <NInput v-model:value="modalForm.subjectVoiceId" placeholder="音色ID（可选）" />
            <div class="flex items-center gap-2">
              <NUpload
                :show-file-list="false"
                :custom-request="handleSubjectUpload"
                accept="image/*"
                multiple
              >
                <NButton :loading="uploadLoading" dashed>
                  <template #icon><NIcon><svg viewBox="0 0 24 24" fill="none"><path d="M12 4v16m-8-8h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></NIcon></template>
                  上传主体图（1~3）
                </NButton>
              </NUpload>
              <span class="text-xs text-gray-400">{{ modalForm.subjectImages.length }}/3</span>
            </div>
            <div v-if="modalForm.subjectImages.length" class="grid grid-cols-3 gap-2">
              <div v-for="(u, i) in modalForm.subjectImages" :key="u + i" class="relative rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-black/20 group">
                <img :src="previewMediaUrl(u)" class="h-20 w-full object-cover" />
                <button class="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white text-xs opacity-0 group-hover:opacity-100" @click.prevent="removeSubjectImage(i)">×</button>
              </div>
            </div>
            <div v-if="modalForm.subjectId" class="text-xs text-gray-500">主体ID：{{ modalForm.subjectId }}</div>
          </div>
          <div v-else>
            <div v-if="modalDerivedType === 'text'">
              <NInput v-model:value="modalForm.text" type="textarea" :rows="4" :placeholder="t('canvas.assetManager.textContentPlaceholder')" />
            </div>
            <div v-else>
              <div class="flex gap-2 mb-2">
                <NInput v-model:value="modalForm.url" :placeholder="t('canvas.assetManager.mediaUrlPlaceholder')" class="flex-1" />
                <NUpload
                    :show-file-list="false"
                    :custom-request="handleUpload"
                    accept="image/*,video/*,audio/*"
                >
                  <NButton :loading="uploadLoading" dashed>
                      <template #icon><NIcon><svg viewBox="0 0 24 24" fill="none"><path d="M12 4v16m-8-8h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></NIcon></template>
                      {{ t('canvas.assetManager.upload') }}
                  </NButton>
                </NUpload>
              </div>
              <div v-if="modalForm.url" class="rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-black/20 relative group/preview">
                <img v-if="modalDerivedType === 'image'" :src="previewMediaUrl(modalForm.url)" class="max-h-48 w-full object-contain" />
                <video v-else-if="modalDerivedType === 'video'" :src="previewMediaUrl(modalForm.url)" class="max-h-48 w-full" controls />
                <div v-else-if="modalDerivedType === 'audio'" class="p-4 flex items-center justify-center">
                  <audio :src="previewMediaUrl(modalForm.url)" controls class="w-full" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-[80px_1fr] gap-4 items-start">
        <label class="text-right text-gray-500 mt-1">{{ t('canvas.assetManager.tags') }}</label>
        <div class="flex flex-col gap-2 w-full">
          <div class="flex flex-wrap gap-2">
             <NTag
                v-for="tg in modalForm.tags"
                :key="tg"
                closable
                @close="removeTag(tg)"
                size="small"
              >
                {{ tg }}
              </NTag>
          </div>
          <NInput v-model:value="tagInput" :placeholder="t('canvas.assetManager.tagInputPlaceholder')" @keyup.enter="onTagInputEnter" size="small" />
        </div>
      </div>

      <div class="grid grid-cols-[80px_1fr] gap-4 items-center">
        <label class="text-right text-gray-500">{{ t('canvas.assetManager.settings') }}</label>
        <div class="flex items-center gap-6">
          <div class="flex items-center gap-2 cursor-pointer" @click="modalForm.isPublic = !modalForm.isPublic">
            <NSwitch v-model:value="modalForm.isPublic" size="small" />
            <span class="text-sm">{{ t('canvas.assetManager.setPublic') }}</span>
          </div>
          <div v-if="canvasFeatures.teamAssetEntry" class="flex items-center gap-2 cursor-pointer" @click="modalForm.isTeam = !modalForm.isTeam">
            <NSwitch v-model:value="modalForm.isTeam" size="small" :disabled="activeTab === 'team'" />
            <span class="text-sm">{{ t('canvas.assetManager.teamAsset') }}</span>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex justify-end gap-2">
        <NButton @click="modalVisible = false">{{ t('canvas.assetManager.cancel') }}</NButton>
        <NButton type="primary" :loading="modalLoading" @click="handleModalSave" color="#edcf83" text-color="#000">{{ t('canvas.assetManager.save') }}</NButton>
      </div>
    </template>
  </NModal>
</template>
