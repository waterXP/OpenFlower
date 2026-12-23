<script setup lang="ts">
import ModelsellSupplierSelect from '@/components/creation/ModelsellSupplierSelect.vue'
import { musicFeatures } from '@/constants/musicFeatures'
import { ref, computed } from 'vue'
import { NInput, NSelect, NPopover, NSwitch } from 'naive-ui'
import { useAuthStore } from '@/store'
import { styleMode, songMoodList } from '@/utils/all'
import { SvgIcon } from '@/components/common'
import { t } from '@/locales'

const props = defineProps<{
  activeId: string | null;
  pos: { x: number; y: number } | null;
  title: string;
  prompt: string;
  category: any;
  version: any;
  mv: string;
  instrumental?: boolean;
  songMood?: string;
  isLoading: boolean;
  embedded?: boolean
}>()

const emit = defineEmits<{
  (e: 'update:title', v: string): void;
  (e: 'update:prompt', v: string): void;
  (e: 'update:category', v: any): void;
  (e: 'update:version', v: any): void;
  (e: 'update:mv', v: string): void;
  (e: 'update:instrumental', v: boolean): void;
  (e: 'update:songMood', v: string): void;
  (e: 'send'): void;
  (e: 'stop'): void
}>()

const authStore = useAuthStore()

// Model Selection Logic
const modelOptions = [
  { label: 'Suno v6', icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/suno.png', value: 6, desc: '音质达专业水准，更懂灵感' },
]

const kmMissing = computed(() => !!authStore.userInfo.km && !authStore.userInfo.km.models.some(m => m.type === 'audio' && m.id === 'suno_music'))
const modelDisabled = computed(() => !musicFeatures.sunoV6 || kmMissing.value)
const selectedModel = computed(() => modelOptions.find(o => o.value === props.version) || modelOptions[0])
const showModelList = ref(false)

function selectModel(val: number) {
  emit('update:version', val)
  showModelList.value = false
}

// Parameter Options
const styleOptions = computed(() => styleMode.map(s => ({ label: s.title, value: s.title })))
const moodOptions = computed(() => songMoodList.map(m => ({ label: m.title, value: m.engTitle })))

function sendIfValid() {
  if (modelDisabled.value) return
  const title = String(props.title || '').trim()
  const prompt = String(props.prompt || '').trim()
  if (!title || !prompt) { try { (window as any).$message.warning(t('canvas.nodes.enterSongNameAndLyrics')) } catch {} ; return }
  emit('send')
}

const sendDisabled = computed(() => props.isLoading || modelDisabled.value || !String(props.title || '').trim())
</script>

<template>
  <div v-if="embedded && activeId" class="w-[600px] flex flex-col gap-3 p-1">


    <!-- Inputs -->
    <div class="relative w-full">
      <div class="absolute right-0 top-0 flex items-center gap-2 h-[28px] z-20 pointer-events-auto">
        <span class="text-xs text-gray-300">{{ t('canvas.nodes.instrumental') }}</span>
        <NSwitch :value="!!instrumental" size="small" @update:value="(v:boolean)=>emit('update:instrumental', v)" />
      </div>
      <NInput
        type="text"
        :value="title"
        @update:value="(v:string)=>emit('update:title', v)"
        :placeholder="t('canvas.nodes.enterSongName')"
        class="!bg-transparent !text-white text-base placeholder:text-gray-500 border-none focus:!border-none no-ring pr-24"
        :bordered="false"
      />
    </div>
    <div class="relative w-full">
      <NInput
        v-if="!instrumental"
        type="textarea"
        :value="prompt"
        @update:value="(v:string)=>emit('update:prompt', v)"
        :placeholder="t('canvas.nodes.enterLyrics')"
        :autosize="{ minRows: 3, maxRows: 6 }"
        class="!bg-transparent !text-white text-lg placeholder:text-gray-500 border-none focus:!border-none no-ring pr-20"
        :bordered="false"
      />
      <NInput
        v-else
        type="text"
        :value="prompt"
        @update:value="(v:string)=>emit('update:prompt', v)"
        placeholder="请输入音乐描述（纯音乐无需歌词）"
        class="!bg-transparent !text-white text-base placeholder:text-gray-500 border-none focus:!border-none no-ring pr-20"
        :bordered="false"
      />
    </div>

    <div class="flex items-center justify-between">
      <div class="flex items-center gap-2">
        <NPopover
          trigger="click"
          placement="top-start"
          :disabled="modelDisabled"
          :show="showModelList"
          @update:show="(v:boolean)=>showModelList=v"
          style="padding: 0; background: transparent;"
        >
          <template #trigger>
            <button :disabled="modelDisabled" class="flex items-center justify-between gap-2 px-3 py-1 rounded-lg bg-white/10 enabled:hover:bg-white/20 enabled:cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition-colors text-sm font-medium h-[28px] box-border min-w-[180px]">
              <div class="flex items-center gap-2">
                <img :src="selectedModel.icon" alt="model" class="w-5 h-5 rounded object-cover" />
                <span v-if="!musicFeatures.sunoV6">{{ selectedModel.label }} · 暂未开放</span>
                <span v-else>{{ kmMissing ? '暂无可用音乐模型' : selectedModel.label }}</span>
              </div>
              <SvgIcon v-if="!modelDisabled" icon="lets-icons:chevron-down" class="w-3 h-3 text-white/50" />
            </button>
          </template>
          <div class="flex flex-col gap-2 bg-[#181818] border border-gray-700 rounded-xl p-2 w-[450px] max-h-[300px] overflow-y-auto shadow-2xl">
            <div
              v-for="option in (kmMissing ? [] : modelOptions)"
              :key="option.value"
              class="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/5 px-3 py-3 cursor-pointer hover:bg-white/10 transition-colors"
              :class="option.value === version ? 'border-[#edcf83]/50 bg-[#edcf83]/10' : ''"
              @click="selectModel(option.value)"
            >
              <div class="flex items-center gap-3">
                <img :src="option.icon" alt="model" class="w-5 h-5 rounded object-cover" />
                <div class="flex flex-col">
                  <span class="text-sm font-semibold text-gray-200">{{ option.label }}</span>
                  <span v-if="option.desc" class="text-xs text-gray-500">{{ option.desc }}</span>
                </div>
              </div>
            </div>
          </div>
        </NPopover>
        <div class="w-px h-3 bg-white/20"></div>
        <NSelect
          :value="category"
          @update:value="(v:any)=>emit('update:category', v)"
          :options="styleOptions"
          placeholder="音乐风格"
          size="small"
          class="w-[110px] transparent-select"
          :consistent-menu-width="false"
        />
        <div class="w-px h-3 bg-white/20"></div>
        <NSelect
          :value="songMood"
          @update:value="(v:string)=>emit('update:songMood', v)"
          :options="moodOptions"
          placeholder="歌曲心情"
          size="small"
          class="w-[110px] transparent-select"
          :consistent-menu-width="false"
        />
        <div class="w-px h-3 bg-white/20"></div>
      </div>
      <div class="flex shrink-0 items-center">
        <button
          class="w-8 h-8 rounded-full flex items-center justify-center transition-colors shadow-lg"
          :class="sendDisabled ? 'bg-gray-300 opacity-60 cursor-not-allowed' : 'bg-[#edcf83] hover:bg-[#edcf83]/80'"
          :disabled="sendDisabled"
          @click="isLoading ? emit('stop') : sendIfValid()"
        >
          <SvgIcon v-if="!isLoading" icon="line-md:arrow-small-up" class="text-black text-xl" />
          <SvgIcon v-else icon="mingcute:stop-line" class="text-red-500" />
        </button>
      </div>
    </div>

    <ModelsellSupplierSelect v-if="!authStore.userInfo.km" model="suno_music" :disabled="isLoading || modelDisabled" dark />
  </div>
</template>

<style scoped>
.no-ring :deep(.n-input__border),
.no-ring :deep(.n-input__state-border) { display: none !important; border: none !important; box-shadow: none !important; }
.no-ring :deep(.n-input-wrapper) { padding: 0 !important; }

.transparent-select :deep(.n-base-selection) {
  background-color: transparent !important;
  border: none !important;
  height: 28px !important;
}
.transparent-select :deep(.n-base-selection-label) {
  background-color: transparent !important;
}
.transparent-select :deep(.n-base-selection__border),
.transparent-select :deep(.n-base-selection__state-border) {
  display: none !important;
  box-shadow: none !important;
}
.transparent-select :deep(.n-base-selection-label__render-label) {
  color: rgba(255, 255, 255, 0.9) !important;
}
</style>
