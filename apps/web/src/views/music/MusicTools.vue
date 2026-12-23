<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useMessage } from 'naive-ui'
import type { AudioGeneration } from '@/api/audio'
import { fetchMusicToolHistory, fetchMusicToolCatalog, fetchMusicToolTask, submitMusicTool, type MusicTool } from '@/api/musicTools'
import { musicFeatures } from '@/constants/musicFeatures'
import { copyText } from '@/utils/format'
import { downloadFileSimple } from '@/utils/wishCommon'

const message = useMessage()
const emit = defineEmits<{ (event: 'openCreation'): void }>()
const tools = ref<MusicTool[]>([])
const operation = ref('lyrics')
const prompt = ref('')
const clipId = ref('')
const stemType = ref<'vocals' | 'instrumental'>('vocals')
const submitting = ref(false)
const results = ref<AudioGeneration[]>([])
let disposed = false
let timer: ReturnType<typeof setTimeout> | undefined
const selectedTool = computed(() => tools.value.find(item => item.operation === operation.value))
const isAvailable = (item?: MusicTool) => !!item && (item.enabled ?? item.available ?? false)
const canSubmit = computed(() => isAvailable(selectedTool.value) && ['lyrics', 'stem'].includes(operation.value))
function schedule() {
  if (timer) clearTimeout(timer)
  if (!disposed && results.value.some(item => item.status === 1)) timer = setTimeout(poll, 4000)
}
async function poll() {
  await Promise.all(results.value.filter(item => item.status === 1).map(async item => {
    try { const response = await fetchMusicToolTask(item.id); const index = results.value.findIndex(record => record.id === item.id); if (!disposed && index >= 0 && response.data) results.value[index] = response.data } catch { /* Keep pending records for recovery after temporary errors. */ }
  }))
  schedule()
}
async function submit() {
  if (!canSubmit.value) return message.warning(selectedTool.value?.disabledReason || '当前工具尚未开放')
  if (operation.value === 'lyrics' && !prompt.value.trim()) return message.warning('请输入歌曲主题或歌词要求')
  if (operation.value === 'stem' && !clipId.value.trim()) return message.warning('请输入已有歌曲的 Clip ID')
  submitting.value = true
  try {
    const response = await submitMusicTool(operation.value === 'lyrics' ? { operation: 'lyrics', prompt: prompt.value.trim() } : { operation: 'stem', clipId: clipId.value.trim(), stemType: stemType.value })
    if (response.data) results.value = [response.data, ...results.value.filter(item => item.id !== response.data.id)]
    schedule()
    if (response.data?.status === 3) message.error(response.data.errorMessage || '音乐工具处理失败')
    else message.success(response.data?.status === 1 ? '任务已提交，完成后自动更新' : '音乐工具处理完成')
  } finally { submitting.value = false }
}
function isLyricsResult(item: AudioGeneration) { return item.resultMetadata?.operation === 'lyrics' || item.model === 'suno_lyrics' }
function copyLyrics(value: string) { copyText({ text: value }); message.success('歌词已复制') }
onMounted(async () => {
  const [catalog, history] = await Promise.allSettled([fetchMusicToolCatalog(), fetchMusicToolHistory()])
  if (disposed) return
  if (catalog.status === 'fulfilled' && Array.isArray(catalog.value.data)) {
    tools.value = catalog.value.data.map(item => item.operation === 'music' && !musicFeatures.sunoV6
      ? { ...item, enabled: false, disabledReason: 'Suno v6 暂未开放' }
      : item)
  }
  if (history.status === 'fulfilled') results.value = (history.value.data?.rows || []).filter(item => item.mode === 'music')
  operation.value = tools.value.find(item => isAvailable(item) && ['lyrics', 'stem'].includes(item.operation))?.operation || tools.value[0]?.operation || 'lyrics'
  schedule()
})
onUnmounted(() => { disposed = true; if (timer) clearTimeout(timer) })
</script>

<template>
  <section class="music-tools">
    <div class="tools-heading"><h2>音乐工具</h2><button type="button" @click="emit('openCreation')">返回歌曲创作 <SvgIcon icon="tabler:arrow-right" /></button></div>
    <div class="tool-catalog">
      <button
        v-for="item in tools" :key="item.operation" type="button"
        :class="{ active: operation === item.operation, unavailable: !isAvailable(item) }"
        :disabled="submitting || (item.operation === 'music' && !isAvailable(item))"
        @click="operation = item.operation"
      >
        <span>{{ item.label }}</span><small>{{ isAvailable(item) ? '可使用' : '暂未开放' }}</small>
      </button>
    </div>
    <p v-if="selectedTool && !isAvailable(selectedTool)" class="tool-help unavailable">{{ selectedTool.disabledReason || '当前上游未开放此操作' }}</p>
    <div v-if="operation === 'music' && isAvailable(selectedTool)" class="tool-form"><p class="tool-help">在音乐工作室中创建歌曲、纯音乐或继续已有作品。</p><button type="button" class="tool-submit" @click="emit('openCreation')">进入音乐创作</button></div>
    <div v-else-if="canSubmit" class="tool-form">
      <template v-if="operation === 'lyrics'"><label>歌词主题与要求</label><n-input v-model:value="prompt" type="textarea" :autosize="{ minRows: 4, maxRows: 10 }" placeholder="例如：写一首关于深夜城市和重逢的中文歌词，包含主歌与副歌。" /></template>
      <template v-else><label>已有歌曲 Clip ID</label><n-input v-model:value="clipId" placeholder="填写已有 Suno 歌曲的 Clip ID" /><p class="tool-help">使用歌曲结果中的 Clip ID，分离完成后可试听和下载每条音轨。</p><label>分离音轨</label><n-select v-model:value="stemType" :options="[{ label: '人声', value: 'vocals' }, { label: '伴奏', value: 'instrumental' }]" /></template>
      <button type="button" class="tool-submit" :disabled="submitting" @click="submit"><SvgIcon :icon="submitting ? 'svg-spinners:ring-resize' : 'tabler:sparkles'" />{{ submitting ? '提交中...' : operation === 'lyrics' ? '生成歌词' : '分离音轨' }}</button>
    </div>
    <div class="tool-results"><article v-for="item in results" :key="item.id" class="tool-result"><div class="result-heading"><h3>{{ isLyricsResult(item) ? '歌词生成' : '音轨分离' }}</h3><button v-if="isLyricsResult(item) && item.status === 2 && item.text" type="button" @click="copyLyrics(item.text)">复制歌词</button></div><p v-if="item.status !== 2" class="tool-help" :class="{ unavailable: item.status === 3 }">{{ item.status === 3 ? item.errorMessage || '处理失败' : '处理中，完成后自动更新' }}</p><p v-if="isLyricsResult(item) && item.status === 2 && item.text" class="lyrics-text">{{ item.text }}</p><div v-for="(output, index) in item.resultMetadata?.outputs || []" :key="index" class="music-output"><div><b>{{ output.title || (output.stemType === 'vocals' ? '人声音轨' : output.stemType === 'instrumental' ? '伴奏音轨' : `结果 ${Number(index) + 1}`) }}</b><button v-if="output.audioUrl" type="button" @click="downloadFileSimple(output.audioUrl)">下载音轨</button><button v-else-if="isLyricsResult(item) && output.text && output.text !== item.text" type="button" @click="copyLyrics(output.text)">复制歌词</button></div><audio v-if="output.audioUrl" controls preload="metadata" :src="output.audioUrl" /><p v-if="isLyricsResult(item) && output.text && output.text !== item.text" class="lyrics-text">{{ output.text }}</p><small v-if="output.clipId">Clip ID: {{ output.clipId }}</small></div></article></div>
  </section>
</template>

<style scoped>
.tool-catalog button.unavailable:disabled { border-color: rgba(255,255,255,.1); cursor: not-allowed; }
.music-tools{max-width:1000px;margin:0 auto;padding:24px;color:#ddd}.tools-heading,.result-heading{display:flex;align-items:center;justify-content:space-between;gap:16px}.tools-heading h2{margin:0;font-size:17px}.tools-heading button,.result-heading button,.music-output button{display:flex;align-items:center;gap:6px;border:0;color:#edcf83;background:none;font-size:11px;cursor:pointer}.tool-catalog{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:18px 0}.tool-catalog button{display:flex;min-height:64px;flex-direction:column;align-items:flex-start;justify-content:center;gap:8px;padding:12px;border:1px solid rgba(255,255,255,.1);border-radius:8px;color:#bbb;background:#191919;cursor:pointer}.tool-catalog button.active{border-color:rgba(237,207,131,.6);color:#edcf83}.tool-catalog button.unavailable{color:#777}.tool-catalog small{font-size:10px;opacity:.65}.tool-form{display:flex;max-width:650px;flex-direction:column;gap:12px;margin:18px 0;padding:18px;border:1px solid rgba(255,255,255,.08);border-radius:10px;background:#191919}.tool-form label{font-size:12px}.tool-help{margin:0;color:#888;font-size:11px;line-height:1.6}.tool-help.unavailable{color:#e8a87d}.tool-submit{display:flex;min-height:40px;align-items:center;justify-content:center;gap:8px;border:0;border-radius:6px;color:#161616;background:#edcf83;font-size:12px;font-weight:650;cursor:pointer}.tool-submit:disabled{opacity:.6;cursor:wait}.tool-results{display:grid;gap:14px;margin-top:22px}.tool-result{padding:18px;border:1px solid rgba(255,255,255,.08);border-radius:10px;background:#191919}.result-heading{margin-bottom:12px}.result-heading h3{margin:0;font-size:13px}.lyrics-text{max-height:460px;margin:0;overflow:auto;color:#ccc;font-size:12px;line-height:1.7;white-space:pre-wrap}.music-output{display:flex;flex-direction:column;gap:10px;margin-top:14px;padding-top:14px;border-top:1px solid rgba(255,255,255,.07)}.music-output>div{display:flex;justify-content:space-between;gap:12px;font-size:11px}.music-output audio{width:100%;height:36px}.music-output small{color:#777;font-size:10px;overflow-wrap:anywhere}@media(max-width:700px){.music-tools{padding:16px}.tool-catalog{grid-template-columns:repeat(2,minmax(0,1fr))}.tools-heading{align-items:flex-start;flex-direction:column;gap:10px}}
</style>
