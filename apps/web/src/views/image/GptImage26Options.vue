<script setup lang="ts">
import { computed, watch } from 'vue'
import { NInput, NInputNumber, NSelect, NSwitch } from 'naive-ui'
import { createGptImage26Options, normalizeGptImage26Options, GPT_IMAGE_26_QUALITIES, GPT_IMAGE_26_EFFORTS, GPT_IMAGE_26_SVG_AUTHOR_MODELS, type GptImage26Options, type GptImage26Reference } from './gptImage26Options'

const props = defineProps<{ capabilities?: Record<string, any>; options?: Partial<GptImage26Options>; referenceCount: number; disabled?: boolean }>()
const emit = defineEmits<{ (event: 'update:options', options: GptImage26Options): void }>()
const options = computed(() => createGptImage26Options(props.options))
const km = computed(() => props.capabilities?.channel === 'km' ? props.capabilities : undefined)
const formats = computed(() => (km.value?.outputFormats ?? (props.referenceCount ? ['png', 'jpeg', 'webp', 'gif'] : ['png', 'jpeg', 'webp', 'gif', 'svg'])).map((value: string) => ({ label: value.toUpperCase(), value })))
const choices = (values: readonly string[]) => values.map(value => ({ label: value, value }))
const overlayKind = computed(() => options.value.mask ? 'mask' : options.value.markup ? 'markup' : 'none')
const overlayValue = computed(() => { const ref = options.value.mask || options.value.markup; return ref?.image_url || ref?.file_id || '' })
function update(patch: Partial<GptImage26Options>) { emit('update:options', normalizeGptImage26Options({ ...options.value, ...patch }, props.referenceCount)) }
function changeOverlay(kind: string) {
  const patch = { mask: undefined, markup: undefined }
  if (kind === 'mask' || kind === 'markup') update({ ...patch, [kind]: { image_url: overlayValue.value } })
  else update(patch)
}
function updateOverlay(value: string) {
  const reference: GptImage26Reference = value.trim().startsWith('file-') ? { file_id: value.trim() } : { image_url: value.trim() }
  update({ [overlayKind.value === 'mask' ? 'mask' : 'markup']: reference })
}
function updateSvgModel(model: string) { update({ svg: { ...options.value.svg, model } }) }
watch([km, options], ([caps, current]) => {
  if (!caps || props.disabled) return
  const next = normalizeGptImage26Options({
    size: current.size, n: 1, background: current.background,
    outputCompression: current.outputCompression,
    outputFormat: caps.outputFormats.includes(current.outputFormat) ? current.outputFormat : caps.outputFormats[0],
    quality: caps.qualities.includes(current.quality) ? current.quality : caps.qualities[0],
  }, props.referenceCount)
  if (JSON.stringify(current) !== JSON.stringify(next)) emit('update:options', next)
}, { immediate: true })
watch(() => props.referenceCount, () => {
  const next = normalizeGptImage26Options(options.value, props.referenceCount)
  if (JSON.stringify(next) !== JSON.stringify(options.value)) emit('update:options', next)
})
</script>

<template>
  <div class="gpt-image-options">
    <label><span>输出格式</span><NSelect :value="options.outputFormat" :options="formats" :disabled="disabled" @update:value="value => update({ outputFormat: value })" /></label>
    <label><span>尺寸</span><NSelect :value="options.size" :options="choices(['auto', '1024x1024', '1536x1024', '1024x1536'])" filterable tag :disabled="disabled" @update:value="value => update({ size: value })" /></label>
    <p>自定义宽高需为 16 的倍数。<span v-if="!km">GIF 尺寸按每帧计算。</span></p>
    <label><span>渲染质量</span><NSelect :value="options.quality" :options="choices(km?.qualities ?? GPT_IMAGE_26_QUALITIES)" :disabled="disabled" @update:value="value => update({ quality: value })" /></label>
    <label v-if="!km"><span>构图复杂度</span><NSelect :value="options.complexity" :options="choices(['low', 'medium', 'high'])" :disabled="disabled" @update:value="value => update({ complexity: value })" /></label>
    <label><span>背景</span><NSelect :value="options.background" :options="[{ label: '自动', value: 'auto' }, { label: '不透明', value: 'opaque' }, ...(['png', 'webp', 'svg'].includes(options.outputFormat) ? [{ label: '透明', value: 'transparent' }] : [])]" :disabled="disabled" @update:value="value => update({ background: value })" /></label>
    <label v-if="!km"><span>输出数量</span><NInputNumber :value="options.n" :min="1" :max="options.outputFormat === 'svg' ? 1 : 10" :precision="0" :disabled="disabled || options.outputFormat === 'svg'" @update:value="value => update({ n: value ?? 1 })" /></label>
    <label v-if="['jpeg', 'webp'].includes(options.outputFormat)"><span>压缩质量</span><NInputNumber :value="options.outputCompression ?? 100" :min="0" :max="100" :precision="0" :disabled="disabled" @update:value="value => update({ outputCompression: value ?? 100 })" /></label>
    <label v-if="!km"><span>内容审核</span><NSelect :value="options.moderation" :options="[{ label: '自动', value: 'auto' }, { label: '较宽松', value: 'low' }]" :disabled="disabled" @update:value="value => update({ moderation: value })" /></label>
    <template v-if="options.outputFormat === 'gif'">
      <label><span>动画帧数</span><NInputNumber :value="options.frameCount ?? 9" :min="2" :max="16" :precision="0" :disabled="disabled" @update:value="value => update({ frameCount: value ?? 9 })" /></label>
      <label><span>每帧毫秒</span><NInputNumber :value="options.frameDurationMs ?? 200" :min="20" :max="2000" :precision="0" :step="10" :disabled="disabled" @update:value="value => update({ frameDurationMs: value ?? 200 })" /></label>
      <p>动画帧数、尺寸和数量共同受模型像素预算限制；GIF 需要相应模型访问权限。</p>
    </template>
    <template v-if="options.outputFormat === 'svg'">
      <label><span>选择 SVG 作者模型</span><NSwitch :value="!!options.svg" :disabled="disabled" @update:value="value => update({ svg: value ? { model: GPT_IMAGE_26_SVG_AUTHOR_MODELS[0] } : undefined })" /></label>
      <template v-if="options.svg">
        <label class="wide"><span>作者模型 ID</span><NSelect :value="options.svg.model" :options="choices(GPT_IMAGE_26_SVG_AUTHOR_MODELS)" filterable tag placeholder="选择或输入作者模型 ID" :disabled="disabled" @update:value="updateSvgModel" /></label>
        <label><span>作者推理强度</span><NSelect :value="options.svg.reasoning?.effort ?? null" clearable placeholder="模型默认值" :options="choices(GPT_IMAGE_26_EFFORTS)" :disabled="disabled" @update:value="value => update({ svg: { model: options.svg!.model, reasoning: { effort: value } } })" /></label>
      </template>
      <p>SVG 仅支持文字生成且一次一张。作者模型需相应访问权限；可选择常用 GPT 模型，或输入通道支持的自定义模型 ID。</p>
    </template>
    <template v-if="!km && !['gif', 'svg'].includes(options.outputFormat)">
      <label><span>流式生成</span><NSwitch :value="options.stream" :disabled="disabled" @update:value="value => update({ stream: value })" /></label>
      <label v-if="options.stream"><span>请求预览数</span><NInputNumber :value="options.partialImages ?? 0" :min="0" :max="3" :precision="0" :disabled="disabled" @update:value="value => update({ partialImages: value ?? 0 })" /></label>
      <p v-if="options.stream">工作台在完成后显示最终图片。预览会产生额外用量，设为 0 只请求最终结果。</p>
    </template>
    <template v-if="!km && referenceCount">
      <label><span>编辑引导</span><NSelect :value="overlayKind" :options="[{ label: '无', value: 'none' }, { label: '涂鸦层', value: 'markup' }, ...(options.outputFormat !== 'gif' ? [{ label: '透明遮罩', value: 'mask' }] : [])]" :disabled="disabled" @update:value="changeOverlay" /></label>
      <label v-if="overlayKind !== 'none'" class="wide"><span>{{ overlayKind === 'mask' ? '遮罩' : '涂鸦层' }}图片引用</span><NInput :value="overlayValue" placeholder="PNG 图片 URL、data URI 或 file- 开头的文件 ID" :disabled="disabled" @update:value="updateOverlay" /></label>
      <p v-if="overlayKind !== 'none'">使用与第一张参考图同尺寸的透明 PNG；涂鸦层应保留透明像素，提示词中说明标记含义。</p>
    </template>
  </div>
</template>

<style scoped>
.gpt-image-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; color: #b5b5b5; font-size: 11px; }
.gpt-image-options label { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.gpt-image-options p, .gpt-image-options .wide { grid-column: 1 / -1; }
.gpt-image-options p { margin: 0; color: #888; font-size: 10px; line-height: 1.5; }
</style>
