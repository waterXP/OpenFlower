<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { ref, watch, computed } from 'vue'
import { useMessage, NModal, NSpin } from 'naive-ui'
import { SvgIcon } from '@/components/common'
import { fetchCanvasTagsHot } from '@/api/canvasProject'
import { uploadFileDirect as uploadFile } from '@/api/directUpload'
import { submitCanvasTemplate } from '@/api/canvasTemplate'
import { t } from '@/locales'

const props = defineProps<{
  show: boolean
  canvasId: string
  initialTitle?: string
  initialDescription?: string
  initialCoverUrl?: string
}>()

const emit = defineEmits<{
  (e: 'update:show', v: boolean): void
  (e: 'submitted'): void
}>()

const ms = useMessage()

const categories = computed<Array<{ key: string; label: string }>>(() => [
  { key: 'video', label: t('canvas.categories.video') },
  { key: 'image', label: t('canvas.categories.image') },
  { key: 'text', label: t('canvas.categories.text') },
  { key: 'music', label: t('canvas.categories.music') },
  { key: 'workflow', label: t('canvas.categories.workflow') },
])

const form = ref({
  title: '',
  description: '',
  coverUrl: '',
  category: '',
  tags: [] as string[],
})

const hotTags = ref<{ id: number; name: string }[]>([])
const tagInput = ref('')
const coverUploading = ref(false)
const coverInputRef = ref<HTMLInputElement | null>(null)
const submitting = ref(false)

watch(() => props.show, async (v) => {
  if (v) {
    form.value = {
      title: props.initialTitle || '',
      description: props.initialDescription || '',
      coverUrl: props.initialCoverUrl || '',
      category: '',
      tags: [],
    }
    tagInput.value = ''
    try {
      const rsp: any = await fetchCanvasTagsHot<any>(10)
      hotTags.value = rsp?.rows || []
    } catch {
      hotTags.value = []
    }
  }
}, { immediate: true })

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
      ms.error(t('canvas.toolbar.uploadFailed') + ': ' + (rsp.message || ''))
    }
  } catch {
    ms.error(t('canvas.toolbar.uploadError'))
  } finally {
    coverUploading.value = false
    if (coverInputRef.value) coverInputRef.value.value = ''
  }
}

function addTag(name: string) {
  const tag = name.trim()
  if (tag && !form.value.tags.includes(tag)) form.value.tags.push(tag)
}
function removeTag(name: string) {
  form.value.tags = form.value.tags.filter((t) => t !== name)
}
function onTagInputEnter() {
  if (tagInput.value.trim()) {
    addTag(tagInput.value)
    tagInput.value = ''
  }
}

function onClose() {
  emit('update:show', false)
}

async function onSubmit() {
  if (!form.value.title.trim()) {
    ms.warning(t('canvas.toolbar.enterWorkName'))
    return
  }
  if (!form.value.category) {
    ms.warning(t('canvas.templates.pickCategory'))
    return
  }
  if (!form.value.coverUrl) {
    ms.warning(t('canvas.templates.uploadCover'))
    return
  }
  if (!props.canvasId) {
    ms.error('当前画布 ID 缺失,无法发布')
    return
  }
  submitting.value = true
  try {
    await submitCanvasTemplate({
      sourceCanvasId: props.canvasId,
      title: form.value.title.trim(),
      description: form.value.description.trim(),
      coverUrl: form.value.coverUrl,
      category: form.value.category,
      tags: form.value.tags,
    })
    ms.success(t('canvas.templates.submitSuccess'))
    emit('submitted')
    emit('update:show', false)
  } catch (e: any) {
    ms.error(e?.message || t('canvas.templates.submitError'))
  } finally {
    submitting.value = false
  }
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
          <h2 class="text-lg font-bold text-white">{{ t('canvas.templates.publishTitle') }}</h2>
        </div>
        <button class="close-btn" @click="onClose">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M18 6L6 18M6 6l12 12"></path>
          </svg>
        </button>
      </div>

      <!-- Body -->
      <div class="p-6 grid grid-cols-10 gap-12">
        <!-- 左:封面 + 分类 -->
        <div class="col-span-5 flex flex-col h-full gap-3">
          <div class="space-y-4">
            <div class="space-y-1.5">
              <label class="text-xs font-medium text-gray-400">{{ t('canvas.toolbar.coverUpload') }} <span class="text-red-500">*</span></label>
              <div
                class="relative w-full h-44 bg-[#1A1A1D] border-2 border-dashed border-gray-700 rounded-xl overflow-hidden group hover:border-gray-500 transition cursor-pointer"
                @click="triggerCoverUpload"
              >
                <img v-if="form.coverUrl" :src="previewMediaUrl(form.coverUrl)" class="w-full h-full object-cover opacity-80 group-hover:opacity-60 transition" />
                <div v-else class="w-full h-full flex items-center justify-center text-gray-600 text-xs">{{ t('canvas.toolbar.noCover') }}</div>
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
          </div>

          <div class="flex-1 min-h-[6px]"></div>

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

        <!-- 右:名称 / 描述 / 标签 -->
        <div class="col-span-5 flex flex-col h-full gap-3">
          <div class="space-y-4 max-w-[360px] w-full mx-auto">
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

            <div class="space-y-1.5">
              <label class="text-xs font-medium text-gray-400">{{ t('canvas.toolbar.workDescription') }}</label>
              <div class="relative">
                <textarea
                  v-model="form.description"
                  rows="5"
                  maxlength="500"
                  class="w-full bg-[#1A1A1D] border border-gray-700 text-white text-sm rounded-lg px-3 py-2 outline-none focus:border-[#edcf83] transition placeholder-gray-600 resize-none leading-relaxed"
                  :placeholder="t('canvas.toolbar.workDescriptionPlaceholder')"
                ></textarea>
                <span class="absolute right-3 bottom-2 text-[10px] text-gray-600">{{ form.description.length }} / 500</span>
              </div>
            </div>

            <div class="bg-[#1A1A1D] border border-gray-800 rounded-xl p-3 text-[11px] text-gray-500 leading-relaxed">
              <SvgIcon icon="mingcute:information-line" class="inline-block text-[#edcf83] mr-1" />
              {{ t('canvas.templates.publishHint') }}
            </div>
          </div>

          <div class="flex-1 min-h-[6px]"></div>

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

            <div v-if="hotTags.length > 0" class="flex flex-wrap gap-1.5">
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
          class="min-w-[120px] h-9 px-6 rounded-lg bg-[#edcf83] text-black text-xs font-bold hover:bg-[#f6dda0] transition shadow-[0_0_15px_rgba(237,207,131,0.3)] disabled:opacity-50 flex items-center justify-center gap-1.5"
          :disabled="submitting"
          @click="onSubmit"
        >
          <svg v-if="submitting" class="animate-spin h-3.5 w-3.5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          {{ submitting ? t('canvas.templates.submitting') : t('canvas.templates.confirmPublish') }}
        </button>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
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
textarea::-webkit-scrollbar { width: 4px; }
textarea::-webkit-scrollbar-track { background: #1A1A1D; }
textarea::-webkit-scrollbar-thumb { background: #333; border-radius: 2px; }
</style>
