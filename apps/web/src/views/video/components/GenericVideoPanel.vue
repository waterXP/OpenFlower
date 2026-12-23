<script setup lang="ts">
import WishUpload from '@/components/common/WishUpload.vue'
import { videoTaskTypeLabels, type GenericVideoCapabilities, type GenericVideoForm } from '../genericVideoPanel'

const props = defineProps<{ capabilities: GenericVideoCapabilities; hideMedia?: boolean; hideBasicSettings?: boolean; readonly?: boolean }>()
const form = defineModel<GenericVideoForm>({ required: true })

const ratioOptions = computed(() => props.capabilities.ratios.map(value => ({ label: value === 'adaptive' ? '自适应' : value, value })))
const durationOptions = computed(() => props.capabilities.durations.map(value => ({ label: value === -1 ? '自动时长' : `${value} 秒`, value })))
const imageUploadTypes = computed(() => props.capabilities.taskTypes.length ? ['image/jpeg', 'image/png', 'image/webp', 'image/bmp', 'image/tiff', 'image/gif', 'image/heic', 'image/heif'] : ['image/png', 'image/jpg', 'image/jpeg', 'image/bmp'])
const resolutionOptions = computed(() => props.capabilities.resolutions.map(value => ({ label: value, value, disabled: props.capabilities.supportsDraft && form.value.draft && value !== '480p' })))
const presetOptions = computed(() => props.capabilities.presets.map(value => ({ label: value, value })))
const taskOptions = computed(() => (form.value.inputType === 'head-tail' ? [] : props.capabilities.taskTypes).map(value => ({ label: videoTaskTypeLabels[value] || value, value })))
const outputOptions = computed(() => props.capabilities.outputFormats.map(value => ({ label: value.toUpperCase(), value })))
const sourceVideoTask = computed(() => ['edit', 'extend'].includes(form.value.taskType))
const requiresAdaptive = computed(() => Boolean(props.capabilities.adaptiveFrameRatio) && (sourceVideoTask.value || (form.value.inputType === 'head-tail' && Boolean(form.value.headImage || form.value.tailImage))))
watch(requiresAdaptive, value => { if (value) form.value.ratio = 'adaptive' })
watch(() => form.value.inputType, value => { if (value === 'head-tail') form.value.taskType = 'auto' })
watch(() => form.value.taskType, value => {
  if (['edit', 'extend'].includes(value)) { form.value.inputType = 'reference'; form.value.ratio = 'adaptive' }
  if (value === 'edit') form.value.duration = -1
})
watch(() => form.value.draft, value => {
  if (props.capabilities.supportsDraft && value) form.value.resolution = '480p'
}, { immediate: true })
</script>

<template>
  <div class="generic-video-panel">
    <section v-if="!hideMedia && (capabilities.supportsHeadImage || capabilities.supportsRefImages || capabilities.supportsRefVideo || capabilities.supportsAudio)" class="generic-video-section">
      <header><span>REFERENCE</span><small>可选素材</small></header>
      <n-radio-group v-if="capabilities.supportsHeadImage && (capabilities.supportsRefImages || capabilities.supportsRefVideo || capabilities.supportsAudio)" v-model:value="form.inputType" :disabled="readonly || sourceVideoTask">
        <n-radio-button value="reference">参考素材</n-radio-button><n-radio-button value="head-tail">首尾帧</n-radio-button>
      </n-radio-group>
      <template v-if="form.inputType === 'head-tail'">
        <div v-if="capabilities.supportsHeadImage" class="generic-video-field"><strong>首帧图片</strong><WishUpload v-model:url="form.headImage" :file-size="30" :max="1" :astrict-types="imageUploadTypes" /></div>
        <div v-if="capabilities.supportsTailImage" class="generic-video-field"><strong>尾帧图片（可选）</strong><WishUpload v-model:url="form.tailImage" :file-size="30" :max="1" :astrict-types="imageUploadTypes" /></div>
        <p v-if="capabilities.adaptiveFrameRatio">画面比例会跟随首帧自动调整。</p>
      </template>
      <template v-else>
      <div v-if="capabilities.supportsRefImages" class="generic-video-field">
        <strong>参考图片</strong>
        <WishUpload v-model:url-list="form.referenceImages" :max="capabilities.maxRefImages || 1" :file-size="30" :astrict-types="imageUploadTypes" />
        <p>最多 {{ capabilities.maxRefImages || 1 }} 张，支持公网 URL 或上传图片。</p>
      </div>
      <div v-if="capabilities.supportsRefVideo" class="generic-video-field">
        <strong>{{ sourceVideoTask ? '原视频及参考视频' : '参考视频' }}</strong>
        <n-dynamic-input v-model:value="form.referenceVideoUrls" :min="0" :max="capabilities.maxRefVideos || 1" placeholder="粘贴视频链接" />
        <WishUpload v-model:url-list="form.referenceVideoUrls" :max="capabilities.maxRefVideos || 1" list-type="text" :accept="capabilities.taskTypes.length ? 'video/mp4,video/quicktime' : 'video/*'" :astrict-types="capabilities.taskTypes.length ? ['video/mp4', 'video/quicktime'] : ['video/*']" :file-size="capabilities.taskTypes.length ? 200 : 500">
          <n-button secondary block>上传视频</n-button>
        </WishUpload>
        <p>最多 {{ capabilities.maxRefVideos || 1 }} 段；{{ sourceVideoTask ? '第一段为需要编辑或延长的原视频。' : '按顺序添加素材。' }}{{ capabilities.taskTypes.length ? ' 总时长最多 30 秒，单段最多 200 MB。' : '' }}</p>
      </div>
      <div v-if="capabilities.supportsAudio" class="generic-video-field">
        <strong>参考音频</strong>
        <n-dynamic-input v-model:value="form.referenceAudioUrls" :min="0" :max="capabilities.maxRefAudios || 1" placeholder="粘贴音频链接" />
        <WishUpload v-model:url-list="form.referenceAudioUrls" :max="capabilities.maxRefAudios || 1" list-type="text" :accept="capabilities.taskTypes.length ? 'audio/mpeg,audio/wav,audio/x-wav' : 'audio/*'" :astrict-types="capabilities.taskTypes.length ? ['audio/mpeg', 'audio/wav', 'audio/x-wav'] : ['audio/*']" :file-size="capabilities.taskTypes.length ? 15 : 100">
          <n-button secondary block>上传音频</n-button>
        </WishUpload>
        <p>最多 {{ capabilities.maxRefAudios || 1 }} 段{{ capabilities.supportsAudioOnly ? '，支持仅添加音频生成视频。' : '。' }}{{ capabilities.taskTypes.length ? ' MP3/WAV，单段 2–30 秒、最多 15 MB，总时长最多 30 秒。' : '' }}</p>
      </div>
      </template>
    </section>

    <section class="generic-video-section">
      <header><span>SETTINGS</span><small>生成参数</small></header>
      <div v-if="capabilities.supportsDraft" class="generic-video-switch">
        <div><strong>草稿预览</strong><p>先生成 480p 草稿；满意后可在创建后的 7 天内生成 1080p 正式视频。草稿与正式视频分别计费。</p></div>
        <n-switch v-model:value="form.draft" :disabled="readonly" />
      </div>
      <div class="generic-video-grid">
        <label v-if="taskOptions.length"><strong>创作任务</strong><n-select v-model:value="form.taskType" :options="taskOptions" :disabled="readonly" /></label>
        <label v-if="outputOptions.length"><strong>视频格式</strong><n-select v-model:value="form.outputFormat" :options="outputOptions" :disabled="readonly" /></label>
        <label v-if="!hideBasicSettings && ratioOptions.length"><strong>画面比例</strong><n-select v-model:value="form.ratio" :options="ratioOptions" :disabled="readonly || requiresAdaptive" /></label>
        <label v-if="!hideBasicSettings && durationOptions.length"><strong>视频时长</strong><n-select v-model:value="form.duration" :options="durationOptions" :disabled="readonly || form.taskType === 'edit'" /></label>
        <label v-if="!hideBasicSettings && resolutionOptions.length"><strong>清晰度{{ capabilities.supportsDraft && form.draft ? '（草稿固定 480p）' : '' }}</strong><n-select v-model:value="form.resolution" :options="resolutionOptions" :disabled="readonly || (capabilities.supportsDraft && form.draft)" /></label>
        <label v-if="!hideBasicSettings && presetOptions.length"><strong>风格预设</strong><n-select v-model:value="form.preset" :options="presetOptions" /></label>
      </div>
      <p v-if="form.outputFormat === 'mov'" class="generic-video-hint">MOV 适合调色与后期制作；如浏览器无法预览，可下载到视频编辑软件中打开。</p>
      <p v-if="sourceVideoTask" class="generic-video-hint">{{ form.taskType === 'edit' ? '编辑会保留原视频的画幅和时长。' : '延长会保持原视频画幅，生成时长表示新增片段长度。' }}</p>
      <div v-if="capabilities.supportsReturnLastFrame" class="generic-video-switch"><div><strong>保存尾帧</strong><p>同时返回最后一帧，方便后续接续创作。</p></div><n-switch v-model:value="form.returnLastFrame" :disabled="readonly" /></div>
      <div v-if="capabilities.supportsWebSearch" class="generic-video-switch"><div><strong>联网搜索</strong><p>结合搜索结果辅助视频创作。</p></div><n-switch v-model:value="form.webSearch" :disabled="readonly" /></div>
      <div v-if="capabilities.supportsGenerateAudio" class="generic-video-switch">
        <div><strong>生成音频</strong><p>让模型同步生成与画面匹配的声音。</p></div>
        <n-switch v-model:value="form.generateAudio" :disabled="readonly" />
      </div>
      <div v-if="capabilities.supportsWatermark" class="generic-video-switch">
        <div><strong>添加水印</strong><p>在生成结果中保留模型水印。</p></div>
        <n-switch v-model:value="form.watermark" :disabled="readonly" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.generic-video-panel { display: flex; flex-direction: column; gap: 14px; }
.generic-video-section { display: flex; flex-direction: column; gap: 12px; padding: 14px; border: 1px solid rgba(255,255,255,.09); border-radius: 12px; background: rgba(255,255,255,.025); }
.generic-video-section header { display: flex; align-items: center; justify-content: space-between; }
.generic-video-section header span { font-size: 11px; font-weight: 800; letter-spacing: .14em; }
.generic-video-section header small, .generic-video-field p, .generic-video-switch p { color: rgba(255,255,255,.5); font-size: 11px; margin: 0; }
.generic-video-field, .generic-video-grid label { display: flex; flex-direction: column; gap: 7px; }
.generic-video-field strong, .generic-video-grid strong, .generic-video-switch strong { font-size: 13px; }
.generic-video-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.generic-video-hint { color: rgba(255,255,255,.6); font-size: 12px; margin: 0; }
.generic-video-switch { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
@media (max-width: 640px) { .generic-video-grid { grid-template-columns: 1fr; } }
</style>
