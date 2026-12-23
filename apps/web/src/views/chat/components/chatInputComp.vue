<script setup lang="ts">
import { isModelsellSupplierSwitching } from '@/composables/useModelsellSuppliers'
import { ref, computed, watch, onMounted, onUnmounted, h } from "vue"
import { useBasicLayout } from "@/hooks/useBasicLayout"
import { useUsingContext } from "../hooks/useUsingContext"
import { useUsingNetwork } from "../hooks/useUsingNetwork"
import { NSelect, NTooltip, useMessage } from "naive-ui"
import WishUpload from "@/components/common/WishUpload.vue"
import { SvgIcon } from '@/components/common'
import { resolveLobeIconUrl } from '@/utils/lobeIcon'
import ModelsellSupplierSelect from '@/components/creation/ModelsellSupplierSelect.vue'
const message = useMessage()
const { isMobile } = useBasicLayout()
const props = defineProps<{
  appDetail: Tp.oneQueryModelInfo | undefined
  modeMapsOpt: Tp.ModelLabelInfo[]
  modelName: string | undefined
  modelKey?: string | undefined
  isMultimodal: boolean
  isColumn: boolean
  buttonDisabled: boolean
  isGenerating?: boolean
  activeAppId: string | number | null
  activeModelInfo: Tp.ModelActiveInfoType | undefined
  thinkingEnabled: boolean
  reasoningEffort: string
  thinkingBudget: number
  extraMentionList?: any[]
  referenceWordCount?: number
  activeReferences?: { label: string; content: string; count: number; type?: string; id?: string | number }[]
  referenceData?: {
    chapters: any[];
    episodes: any[];
    outlines: any[];
    inspirations: any[];
  }
}>()
const $emits = defineEmits([
  "upModeCall",
  "update:uploadUrls",
  "update:isColumn",
  "update:prompt",
  "handleEnter",
  "handleSubmit",
  "changeAppId",
  "handleMentionSelect",
  "handleReferenceConfirm",
  "removeReference",
  "update:thinking-enabled",
  "update:reasoning-effort",
  "update:thinking-budget"
])
const astrictTypes = computed(() => {
  const modelInfo = props.activeModelInfo
  if (!modelInfo) return []
  const { isMultimodal, isArbitraryMultimodal } = modelInfo
  if (isMultimodal) {
    // 多模态模型：默认开放常见多媒体/文档类型
    return [
      "image/*",
      "audio/*",
      "video/*",
      "application/pdf"
    ]
  }
  if (isArbitraryMultimodal) {
    // 任意类型
    return [
      "image/*",
      "audio/*",
      "video/*",
      "application/pdf"
    ]
  }
  return []
})
const useBase64Img = computed(() => {
  if (!props.activeModelInfo) return false
  return (
    props.activeModelInfo.isMultimodal &&
    !props.activeModelInfo.isArbitraryMultimodal &&
    astrictTypes.value.length === 1 &&
    astrictTypes.value[0] === "image/*"
  )
})
const useBase64File = computed(() => {
  const modelKey = props.modelKey || props.modelName || ""
  return /gemini/i.test(modelKey)
})
const uploadStatusLabel = computed(() => {
  if (!uploadUrls.value || uploadUrls.value.length === 0) return ""
  const url = uploadUrls.value[uploadUrls.value.length - 1] || ""
  if (url.startsWith("data:image/")) return "图片已上传"
  if (url.startsWith("data:audio/")) return "音频已上传"
  if (url.startsWith("data:video/")) return "视频已上传"
  if (url.startsWith("data:application/pdf")) return "PDF已上传"
  const clean = url.split("?")[0].split("#")[0]
  const ext = clean.split(".").pop()?.toLowerCase() || ""
  if (["jpg","jpeg","png","gif","webp","bmp","tiff","svg"].includes(ext)) return "图片已上传"
  if (ext === "pdf") return "PDF已上传"
  if (["mp3","wav","m4a","aac","flac","ogg","opus"].includes(ext)) return "音频已上传"
  if (["mp4","webm","mov","avi","mkv"].includes(ext)) return "视频已上传"
  return "文件已上传"
})
const { setUsingContext } = useUsingContext()
const { setUsingNetwork } = useUsingNetwork()
const selectedModelKey = ref(props.modelKey || '')
watch(() => props.modelKey, val => {
  selectedModelKey.value = val || ''
})

const upModeCall = (val: string) => {
  selectedModelKey.value = val
  $emits("upModeCall", val)
}

const selectedModel = computed(() => props.modeMapsOpt.find(item => String(item.value) === String(selectedModelKey.value)))
const supplierModel = computed(() => selectedModel.value?.childInfo?.model || props.activeModelInfo?.model || '')
const selectedModelIcon = computed(() => resolveLobeIconUrl(selectedModel.value?.childInfo?.icon || selectedModel.value?.cateInfo?.icon))
const selectedModelName = computed(() => selectedModel.value?.childInfo?.modelName || selectedModel.value?.label || props.modelName || '选择模型')
const pricingUrl = (model: unknown) => `https://www.modelsell.com/pricing/${encodeURIComponent(String(model || '').trim())}`

function formatTokenLimit(value?: number) {
  const amount = Number(value || 0)
  if (!amount) return ''
  if (amount >= 1000) return `${Number((amount / 1000).toFixed(amount % 1000 ? 1 : 0))}K`
  return String(amount)
}

function getModelCapabilityLabels(model: any) {
  return [
    formatTokenLimit(model.maxModelTokens) ? `${formatTokenLimit(model.maxModelTokens)} 上下文` : '',
    model.isArbitraryMultimodal ? '全模态' : model.isMultimodal ? '多模态' : '',
    model.supportsTools ? '工具调用' : '',
    model.supportsReasoning ? (model.reasoningLabel || '支持思考') : '',
  ].filter(Boolean)
}

function renderChatModelLabel(option: any) {
  if (!option?.label) {
    return h('div', { class: 'chat-model-category' }, option?.name || '其他模型')
  }

  const model = option.childInfo || {}
  const icon = resolveLobeIconUrl(model.icon || option.cateInfo?.icon)
  const capabilityLabels = getModelCapabilityLabels(model)
  const meta = [
    formatTokenLimit(model.maxModelTokens) ? `${formatTokenLimit(model.maxModelTokens)} 上下文` : '',
    model.isArbitraryMultimodal ? '任意多模态' : model.isMultimodal ? '多模态' : '文本',
    model.supportsTools ? '支持工具调用' : '',
    model.supportsReasoning ? (model.reasoningLabel || '支持思考') : '',
  ].filter(Boolean)

  const optionNode = h('div', { class: 'chat-model-option' }, [
    h('div', { class: 'chat-model-option__icon-wrap' }, [
      icon
        ? h('img', { src: icon, class: 'chat-model-option__icon' })
        : h(SvgIcon, { icon: 'mingcute:box-3-line', class: 'chat-model-option__fallback' }),
    ]),
    h('div', { class: 'chat-model-option__body' }, [
      h('span', { class: 'chat-model-option__name' }, model.modelName || option.label),
    ]),
    h('div', { class: 'chat-model-option__aside' }, [
      ...capabilityLabels.map(label => h('span', { class: 'chat-model-option__capability' }, label)),
    ]),
  ])

  return h(NTooltip, { placement: 'right', trigger: 'hover', showArrow: false }, {
    trigger: () => optionNode,
    default: () => h('div', { class: 'chat-model-tooltip' }, [
      h('div', { class: 'chat-model-tooltip__heading' }, [
        icon ? h('img', { src: icon, alt: '' }) : null,
        h('strong', model.modelName || option.label),
      ]),
      h('p', model.desc || '暂无模型说明'),
      h('div', { class: 'chat-model-tooltip__meta' }, [
        h('span', option.cateInfo?.name || '对话模型'),
        meta.length ? h('span', meta.join(' · ')) : null,
      ]),
      h('div', { class: 'chat-model-tooltip__pricing' }, [
        h('a', {
          href: pricingUrl(model.model || option.value),
          target: '_blank',
          rel: 'noopener noreferrer',
          onClick: (event: MouseEvent) => event.stopPropagation(),
        }, '查看价格'),
      ]),
    ]),
  })
}

const showReferencePanel = ref(false)
const panelStep = ref('main') // 'main', 'novel_original', 'novel_breakdown', 'episode_content', 'inspiration_cards'

// Selection States
const selectedStartChapter = ref(null)
const selectedEndChapter = ref(null)
const selectedPlotId = ref<number | null>(null)
const includeChapterText = ref(false)
const selectedEpisodeIds = ref<number[]>([])
const selectedInspirationIds = ref<number[]>([])
const refContentModalShow = ref(false)
const currentRefLabel = ref('引用内容')
const currentRefContent = ref('')

function handleRefClick(reference: { label?: string; content?: string }) {
  currentRefLabel.value = reference?.label || '引用内容'
  currentRefContent.value = reference?.content || ''
  refContentModalShow.value = true
}

const toggleReferencePanel = () => {
    showReferencePanel.value = !showReferencePanel.value
    if (!showReferencePanel.value) {
        panelStep.value = 'main'
    }
}

const handlePanelBack = () => {
    panelStep.value = 'main'
}

const handlePanelConfirm = () => {
    let data: any = null
    const type = panelStep.value

    if (type === 'novel_original') {
        if (!selectedStartChapter.value || !selectedEndChapter.value) {
            message.warning('请选择起始和结束章节')
            return
        }
        data = { start: selectedStartChapter.value, end: selectedEndChapter.value }
    } else if (type === 'novel_breakdown') {
        if (!selectedPlotId.value) {
            message.warning('请选择剧情')
            return
        }
        data = {
            plotId: selectedPlotId.value,
            includeOriginal: includeChapterText.value
        }
    } else if (type === 'episode_content') {
        if (selectedEpisodeIds.value.length === 0) {
            message.warning('请至少选择一集')
            return
        }
        data = selectedEpisodeIds.value
    } else if (type === 'inspiration_cards') {
         data = selectedInspirationIds.value
    }

    $emits('handleReferenceConfirm', { type, data })
    showReferencePanel.value = false
    panelStep.value = 'main'
}

const handleExtraMentionClickFromButton = (val: string) => {
    const item = props.extraMentionList?.find(i => i.value === val)
    if (item) {
        if (['novel_original', 'novel_breakdown', 'episode_content', 'inspiration_cards'].includes(val)) {
             panelStep.value = val
             showReferencePanel.value = true
             // Reset selections based on type
             if (val === 'novel_original') {
                 selectedStartChapter.value = null
                 selectedEndChapter.value = null
             } else if (val === 'novel_breakdown') {
                 selectedPlotId.value = null
                 includeChapterText.value = false
             } else if (val === 'episode_content') {
                 selectedEpisodeIds.value = []
             } else if (val === 'inspiration_cards') {
                 selectedInspirationIds.value = []
             }
        } else {
             $emits('handleMentionSelect', item)
             showReferencePanel.value = false
        }
    }
}
const inputVal = defineModel("prompt", {
  type: String,
  required: true,
})
const uploadUrls = defineModel<string[]>("uploadUrls", {
  default: () => [],
})
const handleEnter = (event: KeyboardEvent) => {
  if (isModelsellSupplierSwitching()) return message.warning('请等待供应商切换完成')

  $emits("handleEnter", event)
}
const handleSubmit = () => {
  if (isModelsellSupplierSwitching()) return message.warning('请等待供应商切换完成')

  $emits("handleSubmit")
}



const handlePanelItemClick = (item: any) => {
    handleExtraMentionClickFromButton(item.value)
    // showReferencePanel.value = false // Removed because we want to keep it open for secondary selection
}

const onKeydownEventFn = (e: KeyboardEvent) => {
  if (isMobile.value) return
  if (e.key === "Enter") {
    if (e.ctrlKey) {
      // Ctrl + Enter 换行
      inputVal.value += "\n"
      e.preventDefault()
    } else {
      // Enter 发送
      handleEnter(e)
      e.preventDefault()
    }
  }
}

onMounted(() => {
  // 监听组合按键
  window.addEventListener("keydown", onKeydownEventFn)

  // Enforce defaults: Context ON, Network OFF
  setUsingContext(true)
  setUsingNetwork(false)
})
onUnmounted(() => {
  window.removeEventListener("keydown", onKeydownEventFn)
})


</script>
<template>
  <footer class="chat-composer">
    <!-- <div class="m-auto max-w-screen-4xl w-full">
				<div class="flex items-stretch space-x-2 w-full"></div>
			</div> -->

    <div class="chat-composer__inner w-full px-4 pb-4">
        <!-- Reference Content Panel -->
        <div
            v-if="showReferencePanel && extraMentionList && extraMentionList.length > 0"
            class="mb-2 bg-white dark:bg-[#353944] rounded-xl border border-gray-200 dark:border-gray-700 shadow-lg p-3"
        >
            <!-- Main List -->
            <div v-if="panelStep === 'main'">
                <div class="text-xs font-bold text-gray-500 mb-2 px-1">选择引用内容</div>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div
                        v-for="(item, index) in extraMentionList"
                        :key="index"
                        class="cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg p-3 flex flex-col items-center justify-center gap-2 transition-all duration-200"
                        @click="handlePanelItemClick(item)"
                    >
                        <div class="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                            <SvgIcon v-if="item.icon" :icon="item.icon" class="text-xl" />
                            <span v-else class="font-bold text-lg">@</span>
                        </div>
                        <span class="text-xs font-medium text-gray-700 dark:text-gray-300">{{ item.label }}</span>
                    </div>
                </div>
            </div>

            <!-- Secondary Interface -->
            <div v-else class="flex flex-col gap-3">
                 <div class="flex items-center justify-between border-b border-gray-100 dark:border-gray-600 pb-2">
                     <div class="flex items-center gap-2 cursor-pointer text-gray-500 hover:text-primary" @click="handlePanelBack">
                         <SvgIcon icon="ion:arrow-back" class="text-lg" />
                         <span class="text-xs font-bold">返回</span>
                     </div>
                     <span class="text-xs font-bold text-gray-700 dark:text-gray-300">
                         {{ extraMentionList.find(i => i.value === panelStep)?.label }}
                     </span>
                     <n-button size="tiny" type="primary" @click="handlePanelConfirm">确认引用</n-button>
                 </div>

                 <!-- Novel Original: Select Chapters -->
                 <div v-if="panelStep === 'novel_original'" class="flex flex-col gap-2">
                      <div class="flex items-center gap-2">
                          <span class="text-xs w-16">起始章节:</span>
                          <n-select
                              v-model:value="selectedStartChapter"
                              :options="referenceData?.chapters || []"
                              size="small"
                              placeholder="选择起始章节"
                              filterable
                              label-field="label"
                              value-field="value"
                          />
                      </div>
                      <div class="flex items-center gap-2">
                          <span class="text-xs w-16">结束章节:</span>
                          <n-select
                              v-model:value="selectedEndChapter"
                              :options="referenceData?.chapters || []"
                              size="small"
                              placeholder="选择结束章节"
                              filterable
                              label-field="label"
                              value-field="value"
                          />
                      </div>
                 </div>

                 <!-- Novel Breakdown -->
                 <div v-if="panelStep === 'novel_breakdown'" class="flex flex-col gap-2">
                      <n-select
                          v-model:value="selectedPlotId"
                          :options="referenceData?.outlines || []"
                          size="small"
                          placeholder="选择剧情"
                          filterable
                          clearable
                          label-field="label"
                          value-field="value"
                      />
                      <n-checkbox v-model:checked="includeChapterText">包含章节原文</n-checkbox>
                 </div>

                 <!-- Episode Content -->
                 <div v-if="panelStep === 'episode_content'">
                      <n-select
                          v-model:value="selectedEpisodeIds"
                          multiple
                          :options="referenceData?.episodes || []"
                          size="small"
                          placeholder="选择剧集（可多选）"
                          filterable
                          label-field="label"
                          value-field="value"
                      />
                 </div>

                 <!-- Inspiration Cards -->
                 <div v-if="panelStep === 'inspiration_cards'">
                       <n-select
                          v-model:value="selectedInspirationIds"
                          multiple
                          :options="referenceData?.inspirations || []"
                          size="small"
                          placeholder="选择灵感卡片（可多选）"
                          filterable
                          label-field="label"
                          value-field="value"
                      />
                 </div>
            </div>
        </div>

      <div class="chat-composer__box relative flex flex-col">

        <!-- Active References List -->
        <div v-if="activeReferences && activeReferences.length > 0" class="flex flex-wrap gap-2 px-3 pt-3 pb-1">
            <div
                v-for="(ref, index) in activeReferences"
                :key="index"
                class="flex items-center gap-1 bg-green-50 dark:bg-green-900/20 px-2 py-0.5 rounded text-xs font-bold text-green-600 dark:text-green-400 border border-green-100 dark:border-green-800"
            >
                <span
                    class="truncate max-w-[100px] cursor-pointer hover:underline"
                    :title="ref.content"
                    @click="handleRefClick(ref)"
                >{{ ref.label }}</span>
                <span
                    class="cursor-pointer hover:text-red-500 ml-1 flex items-center justify-center w-4 h-4 rounded-full hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                    @click.stop="$emit('removeReference', index)"
                    title="移除引用"
                >
                    <SvgIcon icon="mdi:close" class="text-xs" />
                </span>
            </div>
        </div>

        <!-- Reference Content Modal -->
        <n-modal v-model:show="refContentModalShow" preset="card" :title="currentRefLabel" class="max-w-2xl" :bordered="false">
            <div class="max-h-[60vh] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed p-2">
                {{ currentRefContent }}
            </div>
        </n-modal>

        <!-- Input Area -->
        <n-input
            v-model:value="inputVal"
            :bordered="false"
            placeholder="请输入你的创作要求..."
            class="!bg-transparent pt-3 px-3 text-base"
            type="textarea"
            size="small"
            :autosize="{ minRows: 2, maxRows: 8 }"
            @keydown="onKeydownEventFn"
        />

        <!-- Bottom Toolbar -->
        <div class="chat-composer__toolbar flex justify-between items-center p-2 mt-1">

            <!-- Left Controls -->
            <div class="chat-composer__controls flex items-center gap-1">

                <!-- Model Selection -->
                <div class="chat-composer__model-controls">
                    <n-tooltip trigger="hover" v-if="!appDetail?.isGpts && modeMapsOpt && modeMapsOpt.length > 0">
                        <template #trigger>
                            <n-popselect
                                display-directive="show"
                                trigger="click"
                                scrollable
                                :value="selectedModelKey"
                                :options="modeMapsOpt as any"
                                placement="top-start"
                                :render-label="renderChatModelLabel"
                                :on-update:value="upModeCall"
                                :width="isMobile ? 340 : 440"
                                content-class="chat-model-popselect"
                                :show-checkmark="false"
                            >
                                <n-button
                                    quaternary
                                    size="small"
                                    class="chat-model-trigger"
                                >
                                    <div class="chat-model-trigger__content">
                                        <img v-if="selectedModelIcon" :src="selectedModelIcon" class="chat-model-trigger__icon" alt="" />
                                        <SvgIcon v-else icon="mingcute:box-3-line" class="chat-model-trigger__fallback" />
                                        <span class="chat-model-trigger__name">{{ selectedModelName }}</span>
                                        <SvgIcon icon="mingcute:down-line" class="chat-model-trigger__arrow" />
                                    </div>
                                </n-button>
                            </n-popselect>
                        </template>
                        切换模型
                    </n-tooltip>
                    <ModelsellSupplierSelect v-if="!appDetail?.isGpts" :model="supplierModel" inline :disabled="isGenerating" class="chat-composer__supplier" />
                </div>

                <!-- Upload -->
                <WishUpload
                    v-if="(activeModelInfo?.isMultimodal || activeModelInfo?.isArbitraryMultimodal) && !appDetail?.isGpts"
                    :isBase64Img="useBase64Img"
                    :isBase64File="useBase64File"
                    :max="activeModelInfo?.isArbitraryMultimodal ? 5 : 1"
                    list-type="text"
                    v-model:urlList="uploadUrls"
                    :astrictTypes="astrictTypes"
                  >
                    <n-tooltip trigger="hover">
                        <template #trigger>
                            <div>
                                <n-button quaternary circle size="small">
                                  <template #icon>
                                    <SvgIcon
                                      icon="mdi:file-outline"
                                      :class="uploadStatusLabel ? 'text-lg text-green-600 dark:text-green-400' : 'text-lg text-gray-500 dark:text-gray-400'"
                                    />
                                  </template>
                                </n-button>
                            </div>
                        </template>
                        {{ uploadStatusLabel || '上传文件' }}
                    </n-tooltip>
                  </WishUpload>

                <!-- Reference Button -->
                <n-tooltip v-if="activeModelInfo?.supportsReasoning" trigger="hover">
                  <template #trigger>
                    <n-button
                      quaternary
                      size="small"
                      class="!px-2 reasoning-toggle"
                      :type="thinkingEnabled ? 'primary' : 'default'"
                      @click="$emit('update:thinking-enabled', !thinkingEnabled)"
                    >
                      <SvgIcon icon="mingcute:thought-line" class="mr-1" />
                      <span class="text-xs">{{ thinkingEnabled ? '思考已开' : '思考' }}</span>
                    </n-button>
                  </template>
                  {{ activeModelInfo.reasoningLabel || (activeModelInfo.reasoningType === 'reasoning_effort' ? '开启 GPT 推理' : activeModelInfo.reasoningType === 'thinking' ? '开启 Claude 扩展思考' : '开启 Gemini 思考') }}
                </n-tooltip>

                <NSelect
                  v-if="thinkingEnabled && activeModelInfo?.reasoningType === 'reasoning_effort' && activeModelInfo.reasoningEfforts?.length"
                  size="small" style="width: 88px" aria-label="思考强度"
                  :value="reasoningEffort"
                  :options="activeModelInfo.reasoningEfforts.map((value: string) => ({ value, label: value }))"
                  @update:value="$emit('update:reasoning-effort', $event)"
                />
                <div class="inline-block" v-if="extraMentionList && extraMentionList.length > 0">
                        <n-button
                            quaternary
                            size="small"
                            class="!px-2 ml-1"
                            @click="toggleReferencePanel"
                        >
                          <div class="flex items-center gap-1">
                            <span class="text-lg font-bold text-gray-400">@</span>
                            <span v-if="activeReferences && activeReferences.length > 0" class="text-xs font-bold text-green-600 truncate max-w-[150px]">
                              已引用 {{ activeReferences.length }} 项
                              <span class="font-normal opacity-75">({{ referenceWordCount }}字)</span>
                            </span>
                            <span v-else class="text-xs text-gray-400">引用内容</span>
                          </div>
                        </n-button>
                </div>
            </div>

            <!-- Right Controls -->
            <div class="chat-composer__actions flex items-center gap-3">
                 <!-- Character Count/Hint -->
                 <span class="text-[10px] text-gray-400 select-none hidden sm:inline-block" v-if="!isMobile">
                    Enter 发送
                 </span>

                 <!-- Send Button -->
                <n-button
                    type="primary"
                    circle
                    :disabled="buttonDisabled || (!inputVal.trim() && !uploadUrls.length)"
                    @click="handleSubmit"
                    class="chat-composer__send"
                 >
                    <template #icon>
                        <SvgIcon icon="mingcute:send-plane-fill" class="text-xl" />
                    </template>
                 </n-button>
            </div>
        </div>
    </div>
    </div>
  </footer>
</template>
<style scoped lang="less">
.chat-composer__toolbar { min-width: 0; flex-wrap: nowrap; gap: 12px; white-space: nowrap; }
.chat-composer__controls { min-width: 0; flex: 1; flex-wrap: nowrap; gap: 6px; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }
.chat-composer__controls > * { flex-shrink: 0; }
.chat-composer__model-controls { display: inline-flex; min-width: 0; flex-shrink: 0; align-items: center; gap: 6px; }
.chat-composer__actions { flex-shrink: 0; }
.chat-composer__supplier { width: clamp(100px, 18vw, 180px); flex-shrink: 0; }
.chat-composer__model-controls .chat-model-trigger { min-width: 0; max-width: 170px; }
@media (max-width: 600px) {
  .chat-composer__model-controls .chat-model-trigger { max-width: 140px; }
}
.chat-model-trigger {
  height: 32px;
  padding: 0 10px !important;
  border: 1px solid rgba(127, 127, 127, 0.16);
  border-radius: 10px;
  background: rgba(127, 127, 127, 0.06);
}

.chat-model-trigger:hover {
  border-color: color-mix(in srgb, var(--primaryColor) 50%, transparent);
  background: color-mix(in srgb, var(--primaryColor) 8%, transparent);
}

.chat-model-trigger__content { display: flex; align-items: center; gap: 7px; min-width: 0; }
.chat-model-trigger__icon { width: 18px; height: 18px; border-radius: 5px; object-fit: contain; }
.chat-model-trigger__fallback { font-size: 18px; color: #9ca3af; }
.chat-model-trigger__name { max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; }
.chat-model-trigger__arrow { font-size: 14px; color: #9ca3af; }
</style>

<style lang="less">
.chat-model-popselect.n-popselect-menu { min-height: 0 !important; padding: 8px; border-radius: 14px; }
.chat-model-popselect .n-scrollbar { min-height: 0 !important; max-height: 360px; }
.chat-model-popselect .n-base-select-option { min-height: 0; height: auto; padding: 0; margin: 3px 0; border-radius: 10px; }
.chat-model-popselect .n-base-select-option__content { width: 100%; }
.chat-model-popselect .n-base-select-option--selected { background: color-mix(in srgb, var(--primaryColor) 10%, transparent) !important; }

.chat-model-category { min-height: 24px; padding: 7px 10px 3px; color: rgba(156, 163, 175, .72); font-size: 10px; font-weight: 500; line-height: 14px; }

.chat-model-option { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 7px 10px; }
.chat-model-option__icon-wrap { display: flex; align-items: center; justify-content: center; flex: 0 0 32px; width: 32px; height: 32px; border-radius: 9px; background: rgba(127, 127, 127, .08); }
.chat-model-option__icon { width: 22px; height: 22px; border-radius: 6px; object-fit: contain; }
.chat-model-option__fallback { font-size: 20px; color: #9ca3af; }
.chat-model-option__body { display: flex; min-width: 0; flex: 1; }
.chat-model-option__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 650; color: var(--n-option-text-color); }
.chat-model-option__aside { display: flex; flex: 0 0 auto; align-items: center; justify-content: flex-end; gap: 4px; }
.chat-model-option__capability { flex: 0 0 auto; padding: 2px 5px; border: 1px solid rgba(156, 163, 175, .16); border-radius: 5px; color: rgba(156, 163, 175, .88); background: rgba(127, 127, 127, .05); font-size: 9px; font-weight: 500; line-height: 14px; }

.chat-model-tooltip { box-sizing: border-box; display: flex; width: 320px; min-height: 140px; flex-direction: column; gap: 10px; padding: 14px; }
.chat-model-tooltip__heading { display: flex; align-items: center; gap: 7px; }
.chat-model-tooltip__heading img { width: 24px; height: 24px; border-radius: 5px; object-fit: contain; }
.chat-model-tooltip strong { color: #fff; font-size: 13px; font-weight: 700; }
.chat-model-tooltip p { flex: 1; margin: 0; color: #c8c8c8; font-size: 12px; line-height: 1.65; }
.chat-model-tooltip__meta { display: flex; align-items: center; justify-content: space-between; gap: 12px; color: #858585; font-size: 10px; }
.chat-model-tooltip__pricing { display: flex; padding-top: 10px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
.chat-model-tooltip__pricing a { color: #edcf83; font-size: 12px; font-weight: 650; line-height: 18px; text-decoration: none; }
.chat-model-tooltip__pricing a:hover { text-decoration: underline; text-underline-offset: 3px; }

@media screen and (max-width: 768px) {
  .chat-model-popselect .n-scrollbar { max-height: 320px; }
  .chat-model-trigger__name { max-width: 90px; }
}
</style>
