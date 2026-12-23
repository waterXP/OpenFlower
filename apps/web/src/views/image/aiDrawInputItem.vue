<script setup lang="ts">
import { isModelsellSupplierSwitching } from '@/composables/useModelsellSuppliers'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useMessage } from 'naive-ui'

import WishUploadImgs from '@/components/common/WishUpload.vue'
import CreationModelSelect from '@/components/creation/CreationModelSelect.vue'
import KmImageOptionsPanel from './KmImageOptions.vue'
import { kmImageOptions, type KmImageOptions } from './kmImageOptions'
import SeedreamAdvancedOptions from './SeedreamAdvancedOptions.vue'
import GptImage26OptionsPanel from './GptImage26Options.vue'
import { createGptImage26Options, buildGptImage26Payload, isGptImage26Model, validateGptImage26Options, type GptImage26Options } from './gptImage26Options'
import { fetchDrawTaskAPI } from '@/api/mjDraw'
import { fetchModelDisplayConfig, type ModelDisplayConfig } from '@/api/modelDisplayConfig'
import { t } from '@/locales'
import {
  createImageGenerationForm,
  createSeedreamImageOptions,
  getSeedream55Background,
  isDolaSeedreamModel,
  isLatestImageModel,
  isSeedream55,
  resolveImageModelOptions,
  validateLatestImageReferences,
  type ImageGenerationForm,
  type SeedreamImageOptions,
} from './imageModelCatalog'

const props = withDefaults(defineProps<{
  viewType?: boolean
  puvaluet?: string
}>(), {
  viewType: true,
  puvaluet: '',
})

const emit = defineEmits<{
  (event: 'drawCreate'): void
  (event: 'drawSent', value: string): void
  (event: 'close'): void
  (event: 'data-from-child', value: string): void
  (event: 'getKeyWrods', value: string): void
}>()

const message = useMessage()
const currentAiMode = defineModel<string>({ default: '' })
const form = reactive<ImageGenerationForm>(createImageGenerationForm(''))
const kmOptions = ref<KmImageOptions>({})
const seedreamOptions = reactive(createSeedreamImageOptions(''))
const gptImage26Options = ref(createGptImage26Options())
const isGptImage26 = computed(() => isGptImage26Model(form.modelId))
const mjDefaults = {
  version: '7',
  aspectRatio: '1:1',
  seed: undefined as number | undefined,
  stylize: 100,
  chaos: 0,
  negativePrompt: '',
}
const mj = reactive({ ...mjDefaults })
const remoteModelConfigs = ref<ModelDisplayConfig[]>([])
const modelOptions = computed(() => resolveImageModelOptions(remoteModelConfigs.value))
const selectedConfig = computed(() => remoteModelConfigs.value.find(config => config.model === form.modelId))
const capabilities = computed(() => selectedConfig.value?.capabilities || {})
const usesKmOptions = computed(() => capabilities.value.channel === 'km' && !isGptImage26.value)
const isMidjourney = computed(() => form.modelId === 'midjourney' || form.modelId === 'niji')
const isDolaSeedream = computed(() => isDolaSeedreamModel(form.modelId))
const effectiveCapabilities = computed(() => isMidjourney.value ? { ...capabilities.value, maxRefImages: 7 } : capabilities.value)
const versions = computed(() => form.modelId === 'niji' ? ['7', '6', '5'] : ['7', '6.1', '6', '5.2'])
const ratioOptions = computed(() => Array.isArray(capabilities.value.ratios) ? capabilities.value.ratios : [])
const resolutionOptions = computed(() => {
  const sizes = Array.isArray(capabilities.value.sizes) ? capabilities.value.sizes : []
  return isDolaSeedream.value && seedreamOptions.layerDecomposition ? ['auto', ...sizes] : sizes
})
const maxReferenceImages = computed(() => Math.max(0, Number(effectiveCapabilities.value.maxRefImages || 0)))
const showAspectRatio = computed(() => !capabilities.value.hideRatio && ratioOptions.value.length > 0 && !(isDolaSeedream.value && seedreamOptions.layerDecomposition))
const showResolution = computed(() => !capabilities.value.hideSize && resolutionOptions.value.length > 0)
const isSeedream55Model = computed(() => isSeedream55(form.modelId))
const outputFormats = computed(() => {
  if (isSeedream55Model.value && form.background === 'transparent') return ['png']
  return isLatestImageModel(form.modelId) ? ['png', 'jpeg'] : ['png', 'jpeg', 'webp']
})
const backgroundOptions = computed(() => ['auto', 'transparent', 'opaque'].map(value => ({
  label: t(`creation.form.background_${value}`), value,
})))

watch(() => form.background, value => {
  if (isSeedream55Model.value && value === 'transparent') form.outputFormat = 'png'
})

watch(() => form.modelId, (modelId, previousModelId) => {
  if (modelId === previousModelId) return
  kmOptions.value = {}
  Object.assign(seedreamOptions, createSeedreamImageOptions(modelId, !usesKmOptions.value && isDolaSeedreamModel(previousModelId) ? seedreamOptions : undefined))
  Object.assign(form, createImageGenerationForm(modelId, effectiveCapabilities.value, form))
  if (isLatestImageModel(modelId) && !outputFormats.value.includes(form.outputFormat)) form.outputFormat = 'png'
  if (isDolaSeedreamModel(modelId)) {
    if (seedreamOptions.layerDecomposition) form.resolution = 'auto'
  }
  gptImage26Options.value = createGptImage26Options(isGptImage26Model(previousModelId) ? gptImage26Options.value : undefined)
  currentAiMode.value = modelId
  if (modelId === 'niji' && !['7', '6', '5'].includes(mj.version)) mj.version = '7'
})

watch(currentAiMode, value => {
  if (value && modelOptions.value.some(option => option.value === value) && value !== form.modelId)
    form.modelId = value
}, { immediate: true })

watch(modelOptions, options => {
  if (options.length && !options.some(option => option.value === form.modelId))
    form.modelId = options[0].value
})

onMounted(() => {
  fetchModelDisplayConfig('image')
    .then((res: any) => {
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : [])
      remoteModelConfigs.value = list
      if (list.length && !list.some((config: ModelDisplayConfig) => config.model === form.modelId))
        form.modelId = list[0].model
    })
    .catch(() => message.error(t('creation.form.loadFailed')))
})

function clearForm() {
  kmOptions.value = {}
  Object.assign(form, createImageGenerationForm(form.modelId, effectiveCapabilities.value))
  Object.assign(seedreamOptions, createSeedreamImageOptions(form.modelId))
  gptImage26Options.value = createGptImage26Options()
  Object.assign(mj, mjDefaults)
}

type DrawPayload = Parameters<typeof fetchDrawTaskAPI>[0]

async function submitDraw(payload: DrawPayload) {
  // 任务入队期间，用户可能已经开始编辑下一张图。
  let edited = false
  const stop = watch([form, kmOptions, seedreamOptions, gptImage26Options, mj], () => {
    edited = true
  }, { deep: true, flush: 'sync', once: true })
  try {
    await fetchDrawTaskAPI(payload)
  } finally {
    stop()
  }
  if (!edited) clearForm()
  emit('drawCreate')
  message.success(t('creation.form.taskAdded'))
}

function updateSeedreamOptions(options: SeedreamImageOptions) {
  if (options.layerDecomposition !== seedreamOptions.layerDecomposition) form.resolution = options.layerDecomposition ? 'auto' : (capabilities.value.sizes?.[0] || '2K')
  if (options.background === 'transparent') form.outputFormat = 'png'
  Object.assign(seedreamOptions, options)
}

function buildMidjourneyPrompt() {
  const prompt = (form.prompt || props.puvaluet).trim()
  const command = form.modelId === 'niji' ? `--niji ${mj.version}` : `--v ${mj.version}`
  return [
    form.referenceImages.join(' '),
    prompt,
    command,
    `--ar ${mj.aspectRatio}`,
    mj.seed !== undefined ? `--seed ${mj.seed}` : '',
    mj.stylize ? `--s ${mj.stylize}` : '',
    mj.chaos ? `--c ${mj.chaos}` : '',
    mj.negativePrompt.trim() ? `--no ${mj.negativePrompt.trim()}` : '',
  ].filter(Boolean).join(' ')
}

async function createImg(type: 'fast' | 'relax', text?: string) {
  if (isModelsellSupplierSwitching()) return message.warning('请等待供应商切换完成')

  if (text) form.prompt = text
  const prompt = (form.prompt || props.puvaluet).trim()
  if (!prompt) return message.error(t('creation.form.promptRequired'))
  if (!form.modelId) return message.error(t('creation.form.noModels'))
  if (isMidjourney.value) {
    return submitDraw({
      catalogModel: form.modelId,
      prompt: buildMidjourneyPrompt(),
      chinese_prompt: prompt,
      type,
      mode: form.modelId === 'niji' ? 'niji' : 'v',
      model: form.modelId === 'niji' ? 'NIJI' : 'MJ',
    })
  }

  const kmFields = usesKmOptions.value ? kmImageOptions(capabilities.value, kmOptions.value) : undefined
  const referenceError = validateLatestImageReferences(form.modelId, form.referenceImages, kmFields ?? seedreamOptions)
  if (referenceError) return message.error(referenceError)

  if (isGptImage26.value) {
    const error = validateGptImage26Options(gptImage26Options.value, form.referenceImages, prompt)
    if (error) return message.error(error)
  }

  const payload: DrawPayload = {
    catalogModel: form.modelId,
    mode: form.modelId,
    version: form.modelId,
    model: form.modelId,
    prompt,
    chinese_prompt: prompt,
    image: [...form.referenceImages],
    type,
    ...(kmFields ?? { outputFormat: form.outputFormat, ...(isDolaSeedream.value ? seedreamOptions : {}) }),
    ...(isSeedream55Model.value ? { background: getSeedream55Background(form.background) } : {}),
  }
  if (payload.background === 'transparent') payload.outputFormat = 'png'
  if (isGptImage26.value) Object.assign(payload, buildGptImage26Payload(gptImage26Options.value))
  if (!isGptImage26.value && showAspectRatio.value && form.aspectRatio) payload.aspectRatio = form.aspectRatio
  if (!isGptImage26.value && showResolution.value && form.resolution) payload.resolution = form.resolution

  return submitDraw(payload)
}

function createFluxImg(type: 'fast' | 'relax' = 'fast') {
  return createImg(type)
}

function dospQuery(prompt?: string) {
  if (!prompt) return
  form.prompt = prompt.split(/\s--(?:v|niji|ar|seed|s|c|no)\b/)[0].trim()
  const ratio = prompt.match(/--ar\s+(\S+)/)?.[1]
  const seed = prompt.match(/--seed\s+(\d+)/)?.[1]
  if (ratio) mj.aspectRatio = ratio
  if (seed) mj.seed = Number(seed)
  if (/--niji\b/.test(prompt)) form.modelId = 'niji'
  else if (/--v\b/.test(prompt)) form.modelId = 'midjourney'
  message.success(t('creation.form.historyRestored'))
}

function imgUrlQuery(input?: [string, string] | string) {
  const url = Array.isArray(input) ? input[1] : input
  if (!url) return false
  if (maxReferenceImages.value <= 0) {
    message.warning(t('creation.form.unsupportedReferences'))
    return false
  }
  if (form.referenceImages.includes(url)) {
    message.info(t('creation.form.referenceExists'))
    return false
  }
  if (form.referenceImages.length >= maxReferenceImages.value) {
    message.warning(t('creation.form.referenceLimit', { count: maxReferenceImages.value }))
    return false
  }
  form.referenceImages.push(url)
  message.success(t('creation.form.referenceAdded'))
  return true
}

defineExpose({
  createImg,
  createFluxImg,
  dospQuery,
  imgUrlQuery,
})
</script>

<template>
  <div class="image-form">
    <section class="form-section form-section--model">
      <div class="section-heading">
        <label>{{ t('creation.form.model') }}</label>
        <span>{{ t('creation.form.modelCount', { count: modelOptions.length }) }}</span>
      </div>
      <CreationModelSelect
        :model-value="form.modelId"
        :options="modelOptions"
        @update:model-value="value => form.modelId = String(value)"
      />
    </section>

    <section class="form-section">
      <div class="section-heading">
        <label>{{ t('creation.form.prompt') }}</label>
        <button type="button" @click="form.prompt = ''">{{ t('creation.form.clear') }}</button>
      </div>
      <n-input
        v-model:value="form.prompt"
        type="textarea"
        :autosize="{ minRows: 5, maxRows: 10 }"
        :maxlength="isGptImage26 ? 32000 : 2000"
        show-count
        :placeholder="t('creation.form.promptPlaceholder')"
      />
    </section>

    <section v-if="maxReferenceImages > 0" class="form-section">
      <div class="section-heading">
        <label>{{ t('creation.form.referenceImages') }}</label>
        <span><b>{{ form.referenceImages.length }}</b>/{{ maxReferenceImages }}</span>
      </div>
      <p class="section-help">{{ t('creation.form.referenceHelp') }}</p>
      <WishUploadImgs
        v-model:url-list="form.referenceImages"
        :max="maxReferenceImages"
        :file-size="capabilities.maxRefImageMB ?? (isGptImage26 ? 50 : isSeedream55Model ? 30 : 10)"
        :astrict-types="isGptImage26 ? ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'] : capabilities.referenceImageTypes"
      />
    </section>

    <section v-if="isMidjourney" class="form-section settings-grid">
      <div class="section-heading settings-grid__heading"><label>{{ t('creation.form.mjSettings') }}</label></div>
      <label class="control"><span>{{ t('creation.form.version') }}</span><n-select v-model:value="mj.version" :options="versions.map(value => ({ label: `V${value}`, value }))" /></label>
      <label class="control"><span>{{ t('creation.form.aspectRatio') }}</span><n-select v-model:value="mj.aspectRatio" :options="['1:1','3:2','2:3','4:3','3:4','16:9','9:16'].map(value => ({ label: value, value }))" /></label>
      <label class="control"><span>{{ t('creation.form.seed') }}</span><n-input-number v-model:value="mj.seed" :min="0" :max="4294967295" clearable /></label>
      <label class="control"><span>{{ t('creation.form.stylize') }}</span><n-input-number v-model:value="mj.stylize" :min="0" :max="1000" /></label>
      <label class="control"><span>{{ t('creation.form.chaos') }}</span><n-input-number v-model:value="mj.chaos" :min="0" :max="100" /></label>
      <label class="control settings-grid__wide"><span>{{ t('creation.form.negativePrompt') }}</span><n-input v-model:value="mj.negativePrompt" :placeholder="t('creation.form.negativePlaceholder')" /></label>
    </section>

    <section v-else-if="isGptImage26" class="form-section">
      <div class="section-heading"><label>GPT Image 2.6 设置</label></div>
      <GptImage26OptionsPanel :capabilities="capabilities" :options="gptImage26Options" :reference-count="form.referenceImages.length" @update:options="(value: GptImage26Options) => gptImage26Options = value" />
    </section>

    <section v-else class="form-section settings-grid">
      <div class="section-heading settings-grid__heading"><label>{{ t('creation.form.settings') }}</label></div>
      <label v-if="showAspectRatio" class="control"><span>{{ t('creation.form.aspectRatio') }}</span><n-select v-model:value="form.aspectRatio" :options="ratioOptions.map(value => ({ label: value, value }))" /></label>
      <label v-if="showResolution" class="control"><span>{{ t('creation.form.resolution') }}</span><n-select v-model:value="form.resolution" :options="resolutionOptions.map(value => ({ label: value, value }))" /></label>
      <KmImageOptionsPanel v-if="usesKmOptions" v-model="kmOptions" :capabilities="capabilities" />
      <label v-else class="control"><span>{{ t('creation.form.outputFormat') }}</span><n-select v-model:value="form.outputFormat" :disabled="isDolaSeedream && seedreamOptions.background === 'transparent'" :options="outputFormats.map(value => ({ label: value.toUpperCase(), value }))" /></label>
      <label v-if="isSeedream55Model" class="control"><span>{{ t('creation.form.background') }}</span><n-select v-model:value="form.background" :options="backgroundOptions" /></label>
    </section>

    <section v-if="isDolaSeedream && !usesKmOptions" class="form-section">
      <div class="section-heading"><label>Seedream 高级设置</label></div>
      <SeedreamAdvancedOptions :model="form.modelId" :options="seedreamOptions" :reference-count="form.referenceImages.length" @update:options="updateSeedreamOptions" />
    </section>

    <button type="button" class="clear-button" @click="clearForm">
      <SvgIcon icon="tabler:refresh" />
      {{ t('creation.form.reset') }}
    </button>
  </div>
</template>

<style scoped>
.image-form { display: flex; flex-direction: column; padding: 0 4px 88px; color: #f5f5f5; }
.form-section { padding: 16px 0; border-bottom: 1px solid rgba(255,255,255,.08); }
.form-section--model { padding-top: 4px; }
.section-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.section-heading label { color: #f5f5f5; font-size: 12px; font-weight: 650; letter-spacing: .04em; }
.section-heading span, .section-heading button { color: #777; font-size: 11px; }
.section-heading button { padding: 4px 0; border: 0; background: none; cursor: pointer; }
.section-heading button:hover { color: #edcf83; }
.section-heading b { color: #edcf83; font-weight: 700; }
.section-help { margin: -4px 0 12px; color: #777; font-size: 11px; line-height: 1.55; }
.settings-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 8px; }
.settings-grid__heading, .settings-grid__wide, .switch-row { grid-column: 1 / -1; }
.settings-grid__heading { margin-bottom: -2px; }
.control { display: flex; min-width: 0; flex-direction: column; gap: 7px; }
.control > span { color: #a7a7a7; font-size: 10px; }
.switch-row { display: flex; min-height: 50px; align-items: center; justify-content: space-between; padding: 0 11px; border: 1px solid rgba(255,255,255,.08); border-radius: 6px; background: #181818; }
.switch-row span { display: flex; flex-direction: column; gap: 2px; }
.switch-row b { color: #ddd; font-size: 11px; font-weight: 600; }
.switch-row small { color: #686868; font-size: 9px; }
.clear-button { display: flex; min-height: 38px; align-items: center; justify-content: center; gap: 7px; margin-top: 16px; border: 1px solid rgba(255,255,255,.09); border-radius: 6px; color: #aaa; background: #181818; font-size: 11px; cursor: pointer; }
.clear-button:hover { color: #fff; border-color: rgba(237,207,131,.45); }
:deep(.n-input), :deep(.n-base-selection) { background: #141414 !important; }
:deep(.n-input), :deep(.n-base-selection-label) { border-radius: 6px !important; }
:deep(.n-upload-trigger + .n-upload-file-list) { margin-top: 8px; }
</style>
