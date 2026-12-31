<script setup lang="ts">
import { computed, ref } from 'vue'
import MarkdownIt from 'markdown-it'
import { modelDisplayName } from '@/utils/modelDisplayName'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { useAudioPreview } from './useAudioPreview'
import type { AgentAsset } from './types'
const props = defineProps<{ asset: AgentAsset; modelName?: string }>()
defineEmits<{ (event: 'reference', asset: AgentAsset): void }>()
const copied = ref(false),
  copyError = ref('')
const md = new MarkdownIt({ html: false, linkify: false, breaks: true })
// Only actual tool artifacts can render media; generated Markdown cannot insert tracking images.
md.renderer.rules.image = (tokens, index) => md.utils.escapeHtml(tokens[index].content || '图片')
const content = computed(() => md.render(props.asset.text || ''))
const panel = ref<HTMLElement>()
const { src, playing, failed, onError, retry } = useAudioPreview(() => props.asset, panel)
const mediaUrl = computed(() => previewMediaUrl(props.asset.kind === 'audio' ? src.value : props.asset.url))
const coverUrl = computed(() => previewMediaUrl(props.asset.cover))
async function copyText() {
  try {
    await navigator.clipboard.writeText(props.asset.text || props.asset.url || '')
    copied.value = true
    setTimeout(() => (copied.value = false), 1800)
  } catch {
    copyError.value = '复制失败，请手动选择文本'
  }
}
</script>
<template>
  <article class="ca-artifact" :class="`ca-artifact-${asset.kind}`">
    <div v-if="asset.kind === 'text'" class="ca-markdown" v-html="content" />
    <a v-else-if="asset.kind === 'image'" :href="mediaUrl" target="_blank" rel="noopener noreferrer"
      ><img :src="mediaUrl" :alt="asset.name" loading="lazy"
    /></a>
    <video
      v-else-if="asset.kind === 'video'"
      :src="mediaUrl"
      :poster="coverUrl"
      controls
      playsinline
      preload="metadata"
    />
    <div v-else-if="asset.kind === 'audio'" ref="panel" class="ca-audio">
      <img v-if="coverUrl" :src="coverUrl" alt="" loading="lazy" />
      <div>
        <span v-if="failed" role="alert">音频暂时无法播放。<button type="button" @click="retry">重新加载</button></span>
        <span v-else>{{ mediaUrl ? '音频作品' : '正在加载音频…' }}</span>
        <audio v-show="mediaUrl && !failed" :src="mediaUrl" controls preload="metadata"
          @play="playing = true" @pause="playing = false" @ended="playing = false" @error="onError" />
      </div>
    </div>
    <div v-else class="ca-model3d">
      <img v-if="coverUrl" :src="coverUrl" :alt="asset.name" loading="lazy" /><span v-else class="ca-cube"
        >◇</span
      >
      <p>3D 模型已生成</p>
    </div>
    <footer>
      <div>
        <strong>{{ asset.name }}</strong
        ><small>{{ modelDisplayName(asset.model, modelName) }}</small>
      </div>
      <div class="ca-artifact-actions">
        <button type="button" @click="$emit('reference', asset)">继续创作</button
        ><button v-if="asset.kind === 'text'" type="button" @click="copyText">{{ copied ? '已复制' : '复制' }}</button
        ><a v-else-if="mediaUrl && !failed" :href="mediaUrl" target="_blank" rel="noopener noreferrer">{{
          asset.kind === 'model3d' ? '下载模型' : '打开原文件'
        }}</a>
      </div>
    </footer>
    <small v-if="copyError" role="status">{{ copyError }}</small>
  </article>
</template>
