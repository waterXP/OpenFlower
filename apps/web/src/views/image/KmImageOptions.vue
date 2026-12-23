<script setup lang="ts">
import { computed } from 'vue'
import { NInput, NSelect, NSwitch } from 'naive-ui'
import { kmImageOptions, type KmImageOptions } from './kmImageOptions'

const props = defineProps<{ capabilities: Record<string, any>, disabled?: boolean }>()
const saved = defineModel<KmImageOptions>({ default: () => ({}) })
const options = computed(() => kmImageOptions(props.capabilities, saved.value))
const labels: Record<string, string> = { low: '低', medium: '中', high: '高', auto: '自动' }
function update(value: KmImageOptions) {
  saved.value = kmImageOptions(props.capabilities, { ...options.value, ...value })
}
</script>

<template>
  <div v-if="Object.keys(options).length" class="km-image-options">
    <label v-if="options.quality"><span>图片质量</span>
      <NSelect size="small" :value="options.quality" :disabled="disabled"
        :options="capabilities.qualities.map((value: string) => ({ value, label: labels[value] || value }))"
        @update:value="quality => update({ quality })" />
    </label>
    <label v-if="options.outputFormat"><span>输出格式</span>
      <NSelect size="small" :value="options.outputFormat" :disabled="disabled || options.background === 'transparent'"
        :options="capabilities.outputFormats.map((value: string) => ({ value, label: value.toUpperCase() }))"
        @update:value="outputFormat => update({ outputFormat })" />
    </label>
    <label v-if="capabilities.supportsNegativePrompt" class="wide"><span>反向提示词</span>
      <NInput :value="options.negativePrompt" :maxlength="500" :disabled="disabled" placeholder="描述不希望出现的内容"
        @update:value="negativePrompt => update({ negativePrompt })" />
    </label>
    <label v-if="capabilities.supportsPromptExpansion" class="toggle">提示词改写
      <NSwitch size="small" :value="options.promptExpansion" :disabled="disabled" @update:value="promptExpansion => update({ promptExpansion })" />
    </label>
    <label v-if="capabilities.supportsTransparentBackground && capabilities.outputFormats?.includes('png')" class="toggle">透明背景
      <NSwitch size="small" :value="options.background === 'transparent'" :disabled="disabled"
        @update:value="v => update({ background: v ? 'transparent' : 'opaque' })" />
    </label>
    <label v-if="capabilities.supportsWatermark" class="toggle">AI 生成水印
      <NSwitch size="small" :value="options.watermark" :disabled="disabled" @update:value="watermark => update({ watermark })" />
    </label>
  </div>
</template>

<style scoped>
.km-image-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; grid-column: 1 / -1; padding: 4px 0; font-size: 12px; }
label { display: grid; gap: 6px; min-width: 0; }
.wide { grid-column: 1 / -1; }
.toggle { display: flex; align-items: center; justify-content: space-between; }
</style>
