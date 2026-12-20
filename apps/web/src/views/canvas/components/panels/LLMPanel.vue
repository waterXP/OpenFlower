<script setup lang="ts">
import ModelsellSupplierSelect from '@/components/creation/ModelsellSupplierSelect.vue'
import { computed, ref, onMounted } from 'vue'
import { NInput, NButton, NPopover } from 'naive-ui'
import PromptPresetSelect from '@/components/prompt/PromptPresetSelect.vue'
import { fetchQueryModelsListAPI } from '@/api/models'
import { useAuthStore } from '@/store'
import { t } from '@/locales'
import { pastePlainText } from '../../utils/pastePlainText'
type ModelOption = { label: string; value: string; icon?: string; desc?: string; deduct?: number; eta?: string; order?: number }
const props = defineProps<{ activeId: string | null; pos: { x: number; y: number } | null; prompt: string; model: string; options?: any[]; isLoading: boolean; renderLabel?: (option: any) => any; readonly?: boolean; mediaRefs?: string[]; textRefs?: Array<{ id: string; label: string; content: string }>; embedded?: boolean; canvasId?: string; refreshBalance?: () => void | Promise<void> }>()
const emit = defineEmits<{ (e: 'update:prompt', v: string): void; (e: 'update:model', v: string): void; (e: 'send'): void; (e: 'stop'): void; (e: 'prompt-blur'): void; (e: 'preview-media', url: string): void; (e: 'drag-start', i: number): void; (e: 'drop', i: number): void; (e: 'text-drag-start', i: number): void; (e: 'text-drop', i: number): void }>()
const authStore = useAuthStore()
const groups = ref<any[]>([])
const flatOptions = computed<ModelOption[]>(() => {
  const src = (props.options && props.options.length) ? props.options : groups.value
  if (!Array.isArray(src)) return []
  const out: ModelOption[] = []
  for (const g of src as any[]) {
    const children = (g?.children || g?.options || []) as any[]
    for (const c of children) {
      out.push({ label: c?.label, value: c?.value, icon: c?.icon, desc: c?.desc, deduct: c?.deduct, eta: c?.eta, order: Number((c as any)?.order || 0) })
    }
  }
  const km = authStore.userInfo.km
  const allowed = km && new Set(km.models.filter(m => m.type === 'chat').map(m => m.id))
  return out.filter(x => x.value && x.label && (!allowed || allowed.has(x.value)))
})
const selectedModel = computed<ModelOption | null>(() => flatOptions.value.find((o) => o.value === props.model) || null)
const kmMissing = computed(() => !!authStore.userInfo.km && !selectedModel.value)
const kmHint = computed(() => authStore.userInfo.km?.unavailable ? '模型目录暂不可查' : flatOptions.value.length ? '请选择可用模型' : '暂无可用模型')
const sortedOptions = computed<ModelOption[]>(() => [...flatOptions.value].sort((a, b) => Number(b.order||0) - Number(a.order||0)))
const showModelList = ref(false)
const isPromptExpanded = ref(false)
function selectModel(value: string) { if (props.readonly) { showModelList.value = false; return } ; if (value === props.model) { showModelList.value = false; return } ; emit('update:model', value); showModelList.value = false }
function applyPromptSelect(v: string, mode?: 'append' | 'replace') {
  if (mode === 'replace') {
    emit('update:prompt', v)
    return
  }
  emit('update:prompt', `${String(props.prompt || '').trim() ? `${String(props.prompt || '').trim()} ` : ''}${v}`)
}

const promptExtraEl = ref<HTMLElement | null>(null)
const promptExtraElOld = ref<HTMLElement | null>(null)
const isEditingExtra = ref(false)
const baseMerged = computed(() => (props.textRefs || []).map((t) => String(t.content || '').trim()).filter(Boolean).join(' '))
function getExtraFromPrompt(prompt: string) {
  const base = String(baseMerged.value || '')
  if (!base) return String(prompt || '')
  if (String(prompt || '').startsWith(base)) return String(prompt || '').slice(base.length).trimStart()
  return String(prompt || '')
}
function syncExtraText() {
  if (isEditingExtra.value) return
  const extra = getExtraFromPrompt(String(props.prompt || ''))
  if (promptExtraEl.value) promptExtraEl.value.textContent = extra
  if (promptExtraElOld.value) promptExtraElOld.value.textContent = extra
}
function onExtraInput() {
  const extra = String(promptExtraEl.value?.textContent || '').trim()
  const merged = [String(baseMerged.value || '').trim(), extra].filter((v) => v).join(' ')
  emit('update:prompt', merged)
}
function onExtraInputOld() {
  const extra = String(promptExtraElOld.value?.textContent || '').trim()
  const merged = [String(baseMerged.value || '').trim(), extra].filter((v) => v).join(' ')
  emit('update:prompt', merged)
}

watch([() => props.prompt, () => props.textRefs], () => { syncExtraText() }, { deep: true, flush: 'post', immediate: true })

onMounted(async () => {
  syncExtraText()
  if (props.options && props.options.length) return
  try {
    const rsp = await fetchQueryModelsListAPI()
    const maps = rsp?.data?.modelMaps
    const categories = rsp?.data?.modelCategory || []
    type ListedModel = Partial<Tp.ModelActiveInfoType> & {
      isShow?: string | number | boolean
      name?: string
      key?: string
      desc?: string
      order?: string | number
    }
    const all: ListedModel[] = maps && typeof maps === 'object' ? Object.values(maps).flat() : []
    const grouped: Record<string, any[]> = {}
    for (const m of all || []) {
      if (!(m && (m.isShow === '1' || m.isShow === 1 || m.isShow === true))) continue
      const cid = String(m?.category_id || '')
      if (!grouped[cid]) grouped[cid] = []
      grouped[cid].push({ label: m?.modelName || m?.name || m?.model || '', value: m?.model || m?.key || m?.name || '', icon: m?.icon, deduct: m?.deduct, desc: m?.desc, order: Number(m?.order || 0) })
    }
    const arr: any[] = []
    for (const cid of Object.keys(grouped)) {
      const cat = categories.find((c: any) => String(c?.id) === cid)
      const label = cat?.name || '模型'
      const children = grouped[cid].filter((x: any) => x.value && x.label).sort((a: any, b: any) => Number(b.order||0) - Number(a.order||0))
      arr.push({ type: 'group', label, key: cid, children })
    }
    if (!arr.length) {
      const flatChildren = (all || [])
        .filter((m: any) => m && (m.isShow === '1' || m.isShow === 1 || m.isShow === true))
        .map((m: any) => ({ label: m?.modelName || m?.name || m?.model || '', value: m?.model || m?.key || m?.name || '', icon: m?.icon, deduct: m?.deduct, desc: m?.desc, order: Number(m?.order || 0) }))
        .filter((x: any) => x.value && x.label)
      const children = flatChildren.sort((a: any, b: any) => Number(b.order||0) - Number(a.order||0))
      if (children.length) arr.push({ type: 'group', label: t('canvas.nodes.model'), key: 'models', children })
    }
    groups.value = arr
  } catch {}
})
</script>

<template>
  <div
    v-if="embedded && activeId"
    class="prompt-panel-root relative w-[600px] flex flex-col gap-3 p-1"
    :class="{ 'prompt-panel-root--expanded': isPromptExpanded }"
    :data-prompt-expanded="isPromptExpanded ? 'true' : 'false'"
  >
    <button
      class="prompt-expand-toggle"
      :class="{ active: isPromptExpanded }"
      :title="isPromptExpanded ? '收起提示词编辑区' : '展开提示词编辑区'"
      @click.stop="isPromptExpanded = !isPromptExpanded"
    >
      <SvgIcon :icon="isPromptExpanded ? 'tabler:arrows-diagonal-minimize-2' : 'tabler:arrows-diagonal'" class="w-4 h-4" />
    </button>

    <div v-if="mediaRefs && mediaRefs.length" class="flex flex-col items-start gap-1">
        <span class="text-[10px] text-gray-400">{{ t('canvas.nodes.referenceImage') }}</span>
        <div class="flex items-center gap-1">
          <div
              v-if="!mediaRefs?.length"
              class="w-10 h-10 rounded-lg border border-white/20 bg-white/5 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-white/10 transition-colors"
              @dragover.prevent @drop="emit('drop', (mediaRefs?.length || 0))"
          >
              <SvgIcon icon="solar:gallery-linear" class="w-5 h-5 text-gray-500" />
          </div>
          <img v-for="(u,i) in (mediaRefs || [])" :key="u+i" :src="u" class="w-10 h-10 object-cover rounded-lg border border-white/20 cursor-move" draggable="true" @dragstart="emit('drag-start', i)" @dragover.prevent @drop="emit('drop', i)" @dblclick="emit('preview-media', u)" />
        </div>
    </div>

    <div v-if="textRefs && textRefs.length > 1" class="w-full min-h-[72px] text-base text-white/90 bg-transparent" @click="promptExtraEl?.focus?.()">
      <div class="flex flex-wrap items-center gap-1 leading-[1.6]">
        <NPopover v-for="(it,i) in textRefs" :key="it.id" trigger="hover" placement="top">
          <template #trigger>
            <span
              class="text-[12px] px-2 py-1 rounded-full bg-white/10 text-white/90 cursor-move select-none"
              contenteditable="false"
              draggable="true"
              @dragstart="emit('text-drag-start', i)"
              @dragover.prevent
              @drop="emit('text-drop', i)"
            >{{ it.label }}</span>
          </template>
          <div class="max-w-[360px] whitespace-pre-wrap text-xs">{{ it.content }}</div>
        </NPopover>
        <span
          ref="promptExtraEl"
          class="min-w-[80px] text-base text-white/90 outline-none"
          contenteditable="true"
          @focus="isEditingExtra = true"
          @blur="isEditingExtra = false"
          @input="onExtraInput"
          @paste="pastePlainText"
        ></span>
      </div>
    </div>

    <div v-if="!(textRefs && textRefs.length > 1)" class="relative w-full preset-input">
      <NInput
        type="textarea"
        :value="prompt"
        @update:value="(v:string)=>emit('update:prompt', v)"
        @blur="()=>emit('prompt-blur')"
        :placeholder="t('canvas.nodes.enterPrompt')"
        :autosize="{ minRows: 2, maxRows: 4 }"
        class="prompt-textarea-control !bg-transparent !text-white text-lg placeholder:text-gray-500 border-none focus:!border-none no-ring"
        :class="{ 'prompt-textarea-control--expanded': isPromptExpanded }"
        :bordered="false"
      />
    </div>
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-1.5">
      <NPopover trigger="click" placement="top-start" :show="showModelList && !readonly" @update:show="(v:boolean)=>showModelList=(v && !readonly)" style="padding:0; background: transparent;">
        <template #trigger>
          <div class="flex h-[28px] min-w-[150px] max-w-[220px] items-center justify-between gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-sm text-white/90 transition-colors hover:bg-white/20 cursor-pointer box-border">
             <div class="flex min-w-0 items-center gap-1.5">
               <img v-if="selectedModel?.icon" :src="String(selectedModel?.icon || '').replace(/`/g, '')" class="w-4 h-4 rounded" />
               <span class="truncate">{{ kmMissing ? kmHint : selectedModel?.label || model || t('canvas.nodes.selectModel') }}</span>
             </div>
             <SvgIcon icon="lets-icons:chevron-up" class="w-4 h-4 shrink-0 opacity-50" />
          </div>
        </template>
        <div class="flex flex-col gap-2 max-h-[300px] overflow-y-auto pr-1 w-[450px] min-w-[450px] bg-[#050505] border border-white/10 rounded-xl p-2 shadow-2xl">
           <div v-for="option in sortedOptions" :key="option.value" class="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/5 px-3 py-3 cursor-pointer hover:bg-white/10 transition-colors" :class="option.value === model ? 'border-[#edcf83]/50 bg-[#edcf83]/10' : ''" @click="selectModel(option.value)">
               <div class="flex items-center gap-3">
                  <div class="w-5 h-5 flex items-center justify-center text-[10px] font-semibold text-gray-400 overflow-hidden">
                    <img v-if="option.icon" :src="String(option.icon || '').replace(/`/g, '')" class="w-full h-full object-cover" alt="" />
                    <span v-else>{{ option.label?.charAt(0)?.toUpperCase() }}</span>
                  </div>
                  <div class="flex flex-col">
                    <span class="text-sm font-semibold text-gray-200">{{ option.label }}</span>
                    <span v-if="option.desc" class="text-xs text-gray-500">{{ option.desc }}</span>
                  </div>
                </div>
                <div class="flex flex-col items-end gap-1 text-xs text-gray-500">
                  <div v-if="typeof option.deduct === 'number'" class="flex items-center gap-1">
                    <span>{{ option.deduct === 0 ? '免费' : `x${option.deduct}` }}</span>
                  </div>
                </div>
           </div>
        </div>
      </NPopover>

      <PromptPresetSelect :prompt="prompt" node-type="text" :canvas-id="canvasId" :readonly="readonly" :refresh-balance="refreshBalance" @select="applyPromptSelect" />
      </div>

      <div class="flex shrink-0 items-center">
      <template v-if="!isLoading">
        <button :disabled="readonly || kmMissing" @click="emit('send')" class="flex items-center justify-center w-8 h-8 rounded-full bg-white text-black hover:bg-gray-200 transition-colors">
             <SvgIcon icon="line-md:arrow-small-up" class="text-xl" />
        </button>
      </template>
      <template v-else>
        <button @click="emit('stop')" class="flex items-center justify-center w-8 h-8 rounded-full bg-red-500/20 text-red-500 border border-red-500/50 hover:bg-red-500/30 transition-colors">
             <SvgIcon icon="mingcute:stop-line" />
        </button>
      </template>
      </div>
    </div>
    <ModelsellSupplierSelect v-if="!authStore.userInfo.km" :model="model" :disabled="readonly || isLoading" dark />
  </div>

  <div v-if="activeId && pos && !embedded" class="llm-panel fixed z-[60] bg-white dark:bg-[#181818] border border-[#e5e7eb] dark:border-[#333] text-gray-700 dark:text-gray-200 rounded-xl shadow-xl p-3 w-[420px]" :style="{ left: pos.x + 'px', top: pos.y + 'px' }">
    <div v-if="Array.isArray(mediaRefs) && mediaRefs.length" class="flex items-center gap-2 overflow-x-auto pb-1">
      <img v-for="(u,i) in mediaRefs" :key="u+i" :src="u" class="w-10 h-10 object-cover rounded cursor-pointer" @dblclick="emit('preview-media', u)" />
    </div>
    <div v-if="textRefs && textRefs.length > 1" class="w-full min-h-[52px] text-sm text-gray-900 dark:text-gray-200 bg-white dark:bg-[#181818] border border-[#e5e7eb] dark:border-[#333] rounded-md px-2 py-1" @click="promptExtraElOld?.focus?.()">
      <div class="flex flex-wrap items-center gap-1 leading-[1.6]">
        <NPopover v-for="(it,i) in textRefs" :key="it.id" trigger="hover" placement="top">
          <template #trigger>
            <span
              class="text-[12px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-200 cursor-move select-none"
              contenteditable="false"
              draggable="true"
              @dragstart="emit('text-drag-start', i)"
              @dragover.prevent
              @drop="emit('text-drop', i)"
            >{{ it.label }}</span>
          </template>
          <div class="max-w-[360px] whitespace-pre-wrap text-xs">{{ it.content }}</div>
        </NPopover>
        <span
          ref="promptExtraElOld"
          class="min-w-[80px] text-inherit outline-none"
          contenteditable="true"
          @focus="isEditingExtra = true"
          @blur="isEditingExtra = false"
          @input="onExtraInputOld"
          @paste="pastePlainText"
        ></span>
      </div>
    </div>
    <div v-if="!(textRefs && textRefs.length > 1)" class="flex items-center gap-2 mt-1.5">
      <NInput type="textarea" :value="prompt" @update:value="(v:string)=>emit('update:prompt', v)" @blur="()=>emit('prompt-blur')" placeholder="请输入生成提示词" size="small" :autosize="{ minRows: 1, maxRows: 3 }" />
      <div class="ml-auto">
        <PromptPresetSelect :prompt="prompt" node-type="text" :canvas-id="canvasId" :readonly="readonly" :refresh-balance="refreshBalance" @select="applyPromptSelect" />
      </div>
    </div>
    <div class="flex items-center gap-2 mt-1.5">
      <NPopover trigger="click" placement="bottom-start" :show="showModelList && !readonly" @update:show="(v:boolean)=>showModelList=(v && !readonly)">
        <template #trigger>
          <button :disabled="readonly" class="flex items-center gap-2 rounded-xl border border-[#e5e7eb] dark:border-[#333] bg-white dark:bg-[#181818] text-gray-900 dark:text-[#f8fafc] px-3 py-1 cursor-pointer whitespace-nowrap w-[180px] justify-between" :class="readonly ? 'opacity-60 cursor-not-allowed' : ''">
            <div class="flex items-center gap-2">
              <img v-if="selectedModel?.icon" :src="String(selectedModel?.icon || '').replace(/`/g, '')" class="w-4 h-4 rounded" />
              <span class="text-sm">{{ kmMissing ? kmHint : selectedModel?.label || model || '选择模型' }}</span>
            </div>
            <SvgIcon :icon="(showModelList ? 'lets-icons:chevron-up' : 'lets-icons:chevron-down')" class="w-4 h-4" />
          </button>
        </template>
        <div class="flex flex-col gap-2 max-h-[240px] overflow-y-auto pr-1 w-[360px] min-w-[360px]">
          <div v-for="option in sortedOptions" :key="option.value" class="flex items-center justify-between gap-3 rounded-xl border border-[#e5e7eb] dark:border-[#333] bg-white dark:bg-[#181818] px-3 py-3 cursor-pointer transition-all duration-150" :class="option.value === model ? 'border-[#edcf83] bg-[#edcf83]/10 dark:bg-[#edcf83]/10 shadow-[0_4px_20px_rgba(237,207,131,0.12)]' : 'hover:border-gray-300 dark:hover:border-[#4c5162]'" @click="selectModel(option.value)">
            <div class="flex items-center gap-3">
              <div class="w-5 h-5 flex items-center justify-center text-[10px] font-semibold text-gray-600 overflow-hidden">
                <img v-if="option.icon" :src="String(option.icon || '').replace(/`/g, '')" class="w-full h-full object-cover" alt="" />
                <span v-else>{{ option.label?.charAt(0)?.toUpperCase() }}</span>
              </div>
              <div class="flex flex-col">
                <span class="text-sm font-semibold text-gray-900 dark:text-[#f8fafc]">{{ option.label }}</span>
                <span v-if="option.desc" class="text-xs text-gray-400 dark:text-gray-400">{{ option.desc }}</span>
              </div>
            </div>
            <div class="flex flex-col items-end gap-1 text-xs text-gray-400 dark:text-gray-400">
              <div v-if="typeof option.deduct === 'number'" class="flex items-center gap-1 text-gray-400">
                <svg v-if="option.deduct > 0" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" role="img" class="text-[12px] iconify iconify--lets-icons inline align-middle" width="1em" height="1em" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2S2 6.477 2 12s4.477 10 10 10m-1.87-8.2h1.37c.236 0 .354 0 .427.073s.073.191.073.427v4.43c0 .89 0 1.336.196 1.38c.197.042.383-.362.758-1.17l2.731-5.9c.592-1.278.888-1.917.593-2.378s-1-.462-2.408-.462H12.5c-.236 0 -.354 0 -.427-.073S12 9.936 12 9.7V5.27c0-.89 0-1.336-.196-1.38c-.197-.042-.383.362-.758 1.17l-2.731 5.9c-.592 1.278-.888 1.917-.593 2.378s1 .462 2.408.462" clip-rule="evenodd"></path></svg>
                <span class="align-middle">{{ option.deduct === 0 ? '免费' : `x${option.deduct}` }}</span>
              </div>
              <div v-if="option.eta">{{ option.eta }}</div>
            </div>
          </div>
        </div>
      </NPopover>
      <div class="flex-1"></div>
      <template v-if="!isLoading">
        <NButton type="primary" size="small" text-color="#000" class="ml-auto" :disabled="readonly || kmMissing" @click="emit('send')">
          <SvgIcon icon="line-md:arrow-small-up" class="text-[22px]" />
        </NButton>
      </template>
      <template v-else>
        <NButton type="error" size="small" class="ml-auto" @click="emit('stop')">
          <SvgIcon icon="mingcute:stop-line" />
        </NButton>
      </template>
    </div>
    <ModelsellSupplierSelect v-if="!authStore.userInfo.km" :model="model" :disabled="readonly || isLoading" />
  </div>
</template>

<style scoped>
.prompt-expand-toggle {
  position: absolute;
  top: 12px;
  right: 14px;
  z-index: 20;
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.48);
  cursor: pointer;
  transition: color 0.15s, transform 0.15s;
}
.prompt-expand-toggle:hover,
.prompt-expand-toggle.active {
  color: rgba(255, 255, 255, 0.86);
  transform: scale(1.06);
}
.prompt-panel-root--expanded {
  width: 100%;
  height: 100%;
  min-height: 0;
}
.prompt-panel-root--expanded > .preset-input {
  flex: 1;
  min-height: 0;
}
.prompt-textarea-control :deep(.n-input),
.prompt-textarea-control :deep(.n-input-wrapper),
.prompt-textarea-control :deep(.n-input__textarea) {
  transition: min-height 0.18s ease, max-height 0.18s ease;
}
.prompt-textarea-control :deep(.n-input__textarea-el) {
  transition: min-height 0.18s ease, max-height 0.18s ease;
}
.prompt-textarea-control--expanded :deep(.n-input),
.prompt-textarea-control--expanded :deep(.n-input-wrapper),
.prompt-textarea-control--expanded :deep(.n-input__textarea) {
  min-height: 180px !important;
  max-height: 320px !important;
}
.prompt-textarea-control--expanded :deep(.n-input__textarea-el) {
  min-height: 180px !important;
  max-height: 320px !important;
}
.prompt-panel-root--expanded .prompt-textarea-control,
.prompt-panel-root--expanded .prompt-textarea-control :deep(.n-input),
.prompt-panel-root--expanded .prompt-textarea-control :deep(.n-input-wrapper),
.prompt-panel-root--expanded .prompt-textarea-control :deep(.n-input__textarea),
.prompt-panel-root--expanded .prompt-textarea-control :deep(.n-input__textarea-el) {
  height: 100% !important;
  min-height: 100% !important;
  max-height: none !important;
}
</style>
