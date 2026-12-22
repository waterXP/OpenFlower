<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { ref, watch, computed } from 'vue'
import { useMessage, NModal, NSpin } from 'naive-ui'
import { SvgIcon } from '@/components/common'
import { fetchCanvasTagsHot } from '@/api/canvasProject'
import { uploadFileDirect as uploadFile } from '@/api/directUpload'
import { t } from '@/locales'

export interface PublishFormData {
  title: string
  description: string
  isPublic: boolean
  coverUrl: string
  workUrl: string
  category: string
  tags: string[]
}

const props = defineProps<{
  show: boolean
  initialData: PublishFormData
  previewLink: string
  loading?: boolean
}>()

const emit = defineEmits<{
  (e: 'update:show', v: boolean): void
  (e: 'submit', data: PublishFormData): void
  (e: 'publicToggle', v: boolean): void
  (e: 'copyLink'): void
}>()

const ms = useMessage()

// 分类选项
const categories = computed<Array<{ key: string; label: string }>>(() => [
  { key: 'video', label: t('canvas.categories.video') },
  { key: 'image', label: t('canvas.categories.image') },
  { key: 'text', label: t('canvas.categories.text') },
  { key: 'music', label: t('canvas.categories.music') },
  { key: 'workflow', label: t('canvas.categories.workflow') },
])

// 表单数据
const form = ref<PublishFormData>({
  title: '',
  description: '',
  isPublic: true,
  coverUrl: '',
  workUrl: '',
  category: '',
  tags: []
})

// 热门标签
const hotTags = ref<{ id: number; name: string }[]>([])
const tagInput = ref('')

// 上传状态
const coverUploading = ref(false)
const workUploading = ref(false)
const coverInputRef = ref<HTMLInputElement | null>(null)
const workInputRef = ref<HTMLInputElement | null>(null)

// 监听 show 变化，初始化表单
watch(() => props.show, async (v) => {
  if (v) {
    form.value = { ...props.initialData }
    tagInput.value = ''
    // 加载热门标签
    try {
      const rsp: any = await fetchCanvasTagsHot<any>(10)
      hotTags.value = rsp?.rows || []
    } catch {
      hotTags.value = []
    }
  }
}, { immediate: true })

// 封面上传
function triggerCoverUpload() {
  coverInputRef.value?.click()
}

async function handleCoverUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return

  coverUploading.value = true
  try {
    const rsp: any = await uploadFile(file)
    if (rsp.code === 200 || rsp.status === 'success') {
      form.value.coverUrl = rsp.data || rsp.url
      ms.success(t('canvas.toolbar.coverUploadSuccess'))
    } else {
      ms.error(t('canvas.toolbar.uploadFailed') + ': ' + (rsp.message || '未知错误'))
    }
  } catch {
    ms.error(t('canvas.toolbar.uploadError'))
  } finally {
    coverUploading.value = false
    if (coverInputRef.value) coverInputRef.value.value = ''
  }
}

// 视频上传
function triggerWorkUpload() {
  workInputRef.value?.click()
}

async function handleWorkUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return

  workUploading.value = true
  try {
    const rsp: any = await uploadFile(file)
    if (rsp.code === 200 || rsp.status === 'success') {
      form.value.workUrl = rsp.data || rsp.url
      ms.success(t('canvas.toolbar.videoUploadSuccess'))
    } else {
      ms.error(t('canvas.toolbar.uploadFailed') + ': ' + (rsp.message || '未知错误'))
    }
  } catch {
    ms.error(t('canvas.toolbar.uploadError'))
  } finally {
    workUploading.value = false
    if (workInputRef.value) workInputRef.value.value = ''
  }
}

// 添加标签
function addTag(tagName: string) {
  if (tagName.trim() && !form.value.tags.includes(tagName.trim())) {
    form.value.tags.push(tagName.trim())
  }
}

function removeTag(tagName: string) {
  form.value.tags = form.value.tags.filter(t => t !== tagName)
}

function onTagInputEnter() {
  if (tagInput.value.trim()) {
    addTag(tagInput.value)
    tagInput.value = ''
  }
}

// 提交
function onSubmit() {
  if (!form.value.title.trim()) {
    ms.warning(t('canvas.toolbar.enterWorkName'))
    return
  }
  emit('submit', { ...form.value })
}

function onClose() {
  emit('update:show', false)
}

function onPublicToggle(v: boolean) {
  form.value.isPublic = v
  emit('publicToggle', v)
}
</script>

<template>
  <NModal :show="show" @update:show="onClose" transform-origin="center" :mask-closable="true">
    <div class="w-full max-w-3xl bg-[#141416] rounded-2xl shadow-2xl border border-gray-800 flex flex-col overflow-hidden">

      <!-- Header -->
      <div class="px-6 py-4 border-b border-gray-800 flex justify-between items-center shrink-0">
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 rounded-full bg-[#edcf83]/10 flex items-center justify-center text-[#edcf83]">
            <SvgIcon icon="mingcute:rocket-line" class="text-sm" />
          </div>
          <h2 class="text-lg font-bold text-white">{{ t('canvas.toolbar.publishWork') }}</h2>
        </div>
        <button class="close-btn" @click="onClose">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M18 6L6 18M6 6l12 12"></path>
          </svg>
        </button>
      </div>

      <!-- Body -->
      <div class="p-6 grid grid-cols-10 gap-12">

        <!-- 左侧列 (5/12) -->
        <div class="col-span-5 flex flex-col h-full gap-3">

          <!-- 上半部分：视觉素材 -->
          <div class="space-y-4">
            <!-- 封面 -->
            <div class="space-y-1.5">
              <label class="text-xs font-medium text-gray-400">{{ t('canvas.toolbar.coverUpload') }}</label>
              <div
                class="relative w-full h-36 bg-[#1A1A1D] border-2 border-dashed border-gray-700 rounded-xl overflow-hidden group hover:border-gray-500 transition cursor-pointer"
                @click="triggerCoverUpload"
              >
                <img v-if="form.coverUrl" :src="previewMediaUrl(form.coverUrl)" class="w-full h-full object-cover opacity-80 group-hover:opacity-60 transition" />
                <div v-else class="w-full h-full flex items-center justify-center text-gray-600 text-xs">{{ t('canvas.toolbar.noCover') }}</div>

                <!-- Hover Overlay -->
                <div class="absolute inset-0 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition duration-300 bg-black/40">
                  <NSpin v-if="coverUploading" size="small" />
                  <template v-else>
                    <SvgIcon icon="mingcute:image-line" class="text-white text-xl mb-1" />
                    <span class="text-[10px] text-white font-medium">{{ form.coverUrl ? t('canvas.toolbar.changeCover') : t('canvas.toolbar.clickToUpload') }}</span>
                  </template>
                </div>
              </div>
              <input type="file" ref="coverInputRef" @change="handleCoverUpload" accept="image/*" class="hidden" />
            </div>

            <!-- 视频 -->
            <div class="space-y-1.5">
              <label class="text-xs font-medium text-gray-400">{{ t('canvas.toolbar.videoUpload') }}</label>
              <div
                class="relative w-full h-36 bg-[#1A1A1D] border-2 border-dashed border-gray-700 rounded-xl overflow-hidden group hover:border-gray-500 transition cursor-pointer"
                @click="triggerWorkUpload"
              >
                <video v-if="form.workUrl" :src="previewMediaUrl(form.workUrl)" class="w-full h-full object-cover opacity-80 group-hover:opacity-60 transition" muted loop playsinline />
                <div v-else class="w-full h-full flex items-center justify-center text-gray-600 text-xs">{{ t('canvas.toolbar.noVideo') }}</div>

                <!-- Hover Overlay -->
                <div class="absolute inset-0 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition duration-300 bg-black/40">
                  <NSpin v-if="workUploading" size="small" />
                  <template v-else>
                    <SvgIcon icon="mingcute:video-line" class="text-white text-xl mb-1" />
                    <span class="text-[10px] text-white font-medium">{{ form.workUrl ? t('canvas.toolbar.changeVideo') : t('canvas.toolbar.clickToUpload') }}</span>
                  </template>
                </div>
              </div>
              <input type="file" ref="workInputRef" @change="handleWorkUpload" accept="video/*" class="hidden" />
            </div>
          </div>

          <!-- Spacer -->
          <div class="flex-1 min-h-[6px]"></div>

          <!-- 底部：分类选择 -->
          <div class="space-y-2">
            <label class="text-xs font-medium text-gray-400 block">{{ t('canvas.toolbar.workCategory') }} <span class="text-[#edcf83]">*</span></label>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="cat in categories"
                :key="cat.key"
                type="button"
                class="px-3 py-1.5 rounded-lg border text-xs font-medium transition"
                :class="form.category === cat.key
                  ? 'bg-[#edcf83] text-black border-transparent font-bold'
                  : 'bg-[#1A1A1D] text-gray-400 border-gray-700 hover:text-white hover:border-gray-500'"
                @click="form.category = cat.key"
              >
                {{ cat.label }}
              </button>
            </div>
          </div>
        </div>

        <!-- 右侧列 (7/12) -->
        <div class="col-span-5 flex flex-col h-full gap-3">

          <!-- 上半部分：元数据 -->
          <div class="space-y-4 max-w-[360px] w-full mx-auto">
            <!-- 名称 -->
            <div class="space-y-1.5">
              <label class="text-xs font-medium text-gray-400">{{ t('canvas.toolbar.workName') }} <span class="text-red-500">*</span></label>
              <div class="relative">
                <input
                  v-model="form.title"
                  type="text"
                  maxlength="80"
                  class="w-full bg-[#1A1A1D] border border-gray-700 text-white text-sm rounded-lg px-3 py-2 outline-none focus:border-[#edcf83] transition placeholder-gray-600"
                  :placeholder="t('canvas.toolbar.workNamePlaceholder')"
                />
                <span class="absolute right-3 top-3 text-[10px] text-gray-600">{{ form.title.length }} / 80</span>
              </div>
            </div>

            <!-- 描述 -->
            <div class="space-y-1.5">
              <label class="text-xs font-medium text-gray-400">{{ t('canvas.toolbar.workDescription') }}</label>
              <div class="relative">
                <textarea
                  v-model="form.description"
                  rows="4"
                  maxlength="500"
                  class="w-full bg-[#1A1A1D] border border-gray-700 text-white text-sm rounded-lg px-3 py-2 outline-none focus:border-[#edcf83] transition placeholder-gray-600 resize-none leading-relaxed"
                  :placeholder="t('canvas.toolbar.workDescriptionPlaceholder')"
                ></textarea>
                <span class="absolute right-3 bottom-2 text-[10px] text-gray-600">{{ form.description.length }} / 500</span>
              </div>
            </div>

            <!-- 公开设置 -->
            <div class="bg-[#1A1A1D] border border-gray-800 rounded-xl p-3 flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <h3 class="text-white text-xs font-medium">{{ t('canvas.toolbar.publicWork') }}</h3>
                  <span class="text-gray-600 text-[10px] border-l border-gray-700 pl-2">{{ t('canvas.toolbar.allowViewAndRemix') }}</span>
                </div>
                <!-- Toggle -->
                <label class="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" :checked="form.isPublic" @change="onPublicToggle(($event.target as HTMLInputElement).checked)" class="sr-only peer" />
                  <div class="w-8 h-4 bg-gray-700 rounded-full peer peer-checked:bg-[#edcf83] transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-4"></div>
                </label>
              </div>

              <!-- 链接 -->
              <div v-if="form.isPublic && previewLink" class="flex items-center gap-2">
                <div class="flex-1 bg-[#141416] border border-gray-700 rounded px-2 py-1.5 flex items-center">
                  <SvgIcon icon="mingcute:link-line" class="text-gray-600 text-[10px] mr-2" />
                  <input type="text" readonly :value="previewLink" class="bg-transparent border-none text-gray-400 text-xs w-full outline-none font-mono truncate" />
                </div>
                <button
                  class="shrink-0 px-2 py-1.5 bg-[#27272A] hover:bg-[#333] border border-gray-700 text-white text-[10px] rounded transition"
                  @click="emit('copyLink')"
                >
                  {{ t('canvas.toolbar.copy') }}
                </button>
              </div>
            </div>
          </div>

          <!-- Spacer -->
          <div class="flex-1 min-h-[6px]"></div>

          <!-- 底部：标签设置 -->
          <div class="space-y-2 max-w-[360px] w-full mx-auto">
            <label class="text-xs font-medium text-gray-400 flex justify-between">
              <span>{{ t('canvas.toolbar.workTags') }}</span>
              <span class="text-[10px] text-gray-600 font-normal">{{ t('canvas.toolbar.pressEnterToAdd') }}</span>
            </label>

            <div class="bg-[#1A1A1D] border border-gray-700 rounded-lg p-2 flex flex-wrap gap-2 items-center min-h-[42px] focus-within:border-[#edcf83] transition w-full">
              <span
                v-for="tag in form.tags"
                :key="tag"
                class="inline-flex items-center px-1.5 py-0.5 rounded bg-[#27272A] border border-gray-600 text-[10px] text-gray-300"
              >
                {{ tag }}
                <SvgIcon icon="mingcute:close-line" class="ml-1 cursor-pointer hover:text-white" @click="removeTag(tag)" />
              </span>
              <input
                v-model="tagInput"
                type="text"
                class="bg-transparent outline-none text-white text-xs flex-1 min-w-[60px] placeholder-gray-600 ml-1"
                :placeholder="t('canvas.toolbar.enterTag')"
                @keydown.enter.prevent="onTagInputEnter"
              />
            </div>

            <!-- 热门标签 -->
            <div v-if="hotTags.length > 0" class="flex flex-wrap gap-1.5 max-w-[360px] mx-auto">
              <button
                v-for="tag in hotTags"
                :key="tag.id"
                type="button"
                class="px-2 py-0.5 rounded text-[10px] border transition"
                :class="form.tags.includes(tag.name)
                  ? 'bg-[#edcf83]/20 text-[#edcf83] border-[#edcf83]/50 cursor-not-allowed'
                  : 'bg-transparent text-gray-500 border-gray-700 hover:text-[#edcf83] hover:border-[#edcf83]/50'"
                :disabled="form.tags.includes(tag.name)"
                @click="addTag(tag.name)"
              >
                {{ tag.name }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div class="px-6 py-4 border-t border-gray-800 flex justify-end gap-3 shrink-0">
        <button
          class="px-5 py-2 rounded-lg border border-gray-700 text-gray-300 text-xs hover:bg-gray-800 hover:text-white transition"
          @click="onClose"
        >
          {{ t('canvas.toolbar.cancel') }}
        </button>
        <button
          class="min-w-[100px] h-9 px-6 rounded-lg bg-[#edcf83] text-black text-xs font-bold hover:bg-[#f6dda0] transition shadow-[0_0_15px_rgba(237,207,131,0.3)] disabled:opacity-50 flex items-center justify-center gap-1.5"
          :disabled="loading"
          @click="onSubmit"
        >
          <svg v-if="loading" class="animate-spin h-3.5 w-3.5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          {{ loading ? t('canvas.toolbar.publishing') : t('canvas.toolbar.confirmPublish') }}
        </button>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
/* Close Button style from ActivityDialog */
.close-btn {
  position: absolute;
  top: 14px;
  right: 20px;
  width: 32px;
  height: 32px;
  background: rgba(255, 255, 255, 0.05);
  border: none;
  border-radius: 50%;
  color: #666;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
  z-index: 50;
}

.close-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  transform: rotate(90deg);
}

/* 自定义滚动条 */
textarea::-webkit-scrollbar {
  width: 4px;
}
textarea::-webkit-scrollbar-track {
  background: #1A1A1D;
}
textarea::-webkit-scrollbar-thumb {
  background: #333;
  border-radius: 2px;
}
</style>
