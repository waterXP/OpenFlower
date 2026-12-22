<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { vue3dLoader } from 'vue-3d-loader'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { downloadFileSimple } from '@/utils/wishCommon'

const props = defineProps<{
  item: Modeling.ModelingInfo
  pending: boolean
  statusLabel: string
  hasPrevious: boolean
  hasNext: boolean
}>()
defineEmits(['previous', 'next', 'delete'])

const viewport = ref<HTMLElement | null>(null)
const { width, height } = useElementSize(viewport)
const loadFailed = ref(false)
const fileUrl = computed(() => previewMediaUrl(props.item.filePath))
const references = computed(() => {
  if (!props.item.orginFiles) return []
  try {
    const files = JSON.parse(props.item.orginFiles)
    return Array.isArray(files) ? files.filter(url => typeof url === 'string').map(url => previewMediaUrl(url)) : []
  } catch {
    return []
  }
})

const details = computed(() => {
  const item = props.item
  return ([
    ['模型版本', item.model_version],
    ['描述', item.prompt],
    ['反向描述', item.negative_prompt],
    ['文字种子', item.text_seed],
    ['模型种子', item.model_seed],
    ['视图方向', item.mode === 'LEFT' ? '左' : item.mode === 'RIGHT' ? '右' : null],
    ['纹理', item.texture == null ? null : item.texture ? '开启' : '关闭'],
    ['纹理种子', item.texture_seed],
    ['PBR', item.pbr == null ? null : item.pbr ? '开启' : '关闭'],
    ['最大面数', item.face_limit],
  ] as const).filter(([, value]) => value != null && value !== '')
})
</script>

<template>
  <section class="model-preview">
    <div ref="viewport" class="model-viewport">
      <div v-if="pending" class="model-status" role="status">
        <SvgIcon icon="svg-spinners:blocks-shuffle-2" />
        <strong>{{ statusLabel }}</strong>
        <progress v-if="item.status === 'running'" :value="item.progress ?? 0" max="100" />
      </div>
      <div v-else-if="!fileUrl || loadFailed" class="model-status" role="alert">
        <SvgIcon icon="tabler:alert-circle" />
        <strong>{{ loadFailed ? '模型预览加载失败' : statusLabel }}</strong>
        <span v-if="item.failed_reason">{{ item.failed_reason }}</span>
        <n-button v-if="loadFailed" @click="loadFailed = false">重新加载</n-button>
      </div>
      <template v-else-if="width && height">
        <vue3dLoader
          :file-path="fileUrl" file-type="glb" :background-color="0x191919"
          :camera-position="{ x: 2, y: 0, z: 0 }" :width="width" :height="height"
          @error="loadFailed = true"
        />
        <span class="model-hint">拖动旋转 · 滚轮或双指缩放</span>
      </template>
    </div>
    <aside class="model-details">
      <div class="model-actions">
        <n-button :disabled="!hasPrevious" @click="$emit('previous')">上一个</n-button>
        <n-button :disabled="!hasNext" @click="$emit('next')">下一个</n-button>
      </div>
      <dl>
        <template v-for="[label, value] in details" :key="label">
          <dt>{{ label }}</dt>
          <dd>{{ value }}</dd>
        </template>
        <template v-if="references.length">
          <dt>参考图片</dt>
          <dd class="model-references">
            <img v-for="(src, index) in references" :key="index" :src="src" alt="建模参考图">
          </dd>
        </template>
      </dl>
      <div class="model-actions">
        <n-button v-if="fileUrl" type="primary" @click="downloadFileSimple(fileUrl)">下载</n-button>
        <n-popconfirm @positive-click="$emit('delete')">
          <template #trigger><n-button>删除</n-button></template>
          确认删除这个模型吗？
        </n-popconfirm>
      </div>
    </aside>
  </section>
</template>

<style scoped>
.model-preview { display: grid; grid-template-columns: minmax(0, 1fr) 240px; grid-template-rows: minmax(0, 1fr); gap: 16px; min-height: 0; flex: 1; padding: 20px; }
.model-viewport { position: relative; overflow: hidden; min-height: 0; border-radius: 12px; background: #191919; }
.model-viewport :deep(canvas) { display: block; cursor: grab; }
.model-viewport :deep(canvas:active) { cursor: grabbing; }
.model-hint { pointer-events: none; position: absolute; inset: auto 0 16px; text-align: center; font-size: 12px; color: #aaa; }
.model-status { display: flex; height: 100%; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 16px; overflow-wrap: anywhere; text-align: center; color: #ccc; }
.model-status svg { font-size: 40px; color: var(--studio-accent); }
.model-status progress { accent-color: var(--studio-accent); }
.model-details { overflow: auto; border-radius: 12px; background: #1e1e1e; padding: 16px; font-size: 13px; }
.model-details dl { overflow-wrap: anywhere; margin: 20px 0; }
.model-details dt { color: #999; font-size: 12px; margin: 14px 0 4px; }
.model-actions, .model-references { display: flex; gap: 8px; }
.model-actions > :deep(button) { flex: 1; }
.model-references img { width: 30%; aspect-ratio: 1; object-fit: cover; border-radius: 6px; }
@media (max-width: 740px) {
  .model-preview { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 3fr) minmax(0, 2fr); gap: 10px; padding: 12px; }
}
</style>
