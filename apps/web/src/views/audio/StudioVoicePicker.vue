<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { useMessage, type UploadCustomRequestOptions } from 'naive-ui'
import { deleteAudioVoice, fetchAudioVoice, fetchAudioVoices, saveAudioRecording, saveReferenceVoice, type AudioGeneration, type AudioModelConfig, type AudioVoice } from '@/api/audio'
import { useAuthStore } from '@/store'
import { audioDataUrl, MAX_SPEECH_BYTES, recordingFile, resolveReferenceAudio } from '../creativeChat/agent/assetReferences'
import type { AgentAsset } from '../creativeChat/agent/types'
import { referenceWave, VOICE_SAMPLE_SECONDS } from './transcriptionWave'
import { useVoiceRecorder } from './useVoiceRecorder'
import { stringOptions } from './audioForm'

const CreationPicker = defineAsyncComponent(() => import('../creativeChat/agent/CreationPicker.vue'))
export interface StudioSample { name: string; src: string; id?: number; recorded?: boolean }
const props = defineProps<{
  system?: Pick<AudioModelConfig, 'model' | 'displayName' | 'capabilities'>
  personal?: Pick<AudioModelConfig, 'model' | 'displayName' | 'capabilities'>
  collapsed?: boolean
  disabled: boolean
  previewing: boolean
  previewUrl?: string
}>()
const emit = defineEmits<{ preview: []; original: [audio: AudioGeneration] }>()
const voice = defineModel<string>('voice', { required: true })
const reference = defineModel<boolean>('reference', { required: true })
const sample = defineModel<StudioSample>('sample')
const busy = defineModel<boolean>('busy', { required: true })
const auth = useAuthStore()
const message = useMessage()
const picker = ref(false)
const { state: micState, elapsed, start, stop, cancel } = useVoiceRecorder()
const recording = computed(() => micState.value !== 'idle')
watch(() => props.collapsed, hidden => { if (hidden) stop() })
watch(reference, active => { if (!active) cancel() })
const name = ref('')
const pendingOriginal = ref<{ file: Blob; name: string; source: 'upload' | 'microphone' }>()
const originalSaved = ref(false)
const category = ref('全部')
const confirmPreview = ref(false)
const previewPlayer = ref<HTMLAudioElement>()
// A cached sample can appear on load or selection. Play only after the user's preview request.
watch(() => props.previewing, (pending, wasPending) => {
  if (wasPending && !pending && props.previewUrl) {
    void previewPlayer.value?.play().catch(() => { /* Browsers can require a second gesture. Keep native controls visible. */ })
  }
}, { flush: 'post' })
const saved = ref<AudioVoice[]>([])
const loadError = ref(false)
const processing = ref('')
const locked = computed(() => props.disabled || busy.value)
const controller = new AbortController()
const { signal } = controller
const caps = computed(() => props.system?.capabilities || {})
const groups = computed(() => ['全部', ...new Set<string>(Object.values(caps.value.voiceCategories || {}))])
const options = computed(() => stringOptions(caps.value.voices)
  .filter(id => category.value === '全部' || caps.value.voiceCategories?.[id] === category.value)
  .map(value => ({ value, label: caps.value.voiceLabels?.[value] || value })))

function filter(group: string) {
  category.value = group
  if (!options.value.some(item => item.value === voice.value)) voice.value = options.value[0]?.value || ''
}
watch([reference, voice], () => { confirmPreview.value = false })

let listRequest = 0
async function load() {
  const request = ++listRequest
  loadError.value = false
  try {
    const { data } = await fetchAudioVoices()
    if (!signal.aborted && listRequest === request) saved.value = data.filter(v => v.localPreset && v.targetModel === props.personal?.model && v.sampleUrl)
  } catch { if (listRequest === request) loadError.value = true }
}
watch(reference, active => { if (active) void load() }, { immediate: true })
onBeforeUnmount(() => controller.abort())

async function perform(label: string, work: () => Promise<void>) {
  if (processing.value || locked.value) return false
  busy.value = true
  processing.value = label
  try {
    await work()
    return true
  } catch (error: any) {
    if (!signal.aborted) message.error(error?.message || '音色处理失败，请重试')
    return false
  } finally {
    processing.value = ''
    if (!signal.aborted) busy.value = false
  }
}
async function record() {
  await perform('正在处理录音…', async () => {
    const file = await start()
    if (file) await prepare(file, 'microphone')
  })
}
async function storeOriginal() {
  const pending = pendingOriginal.value
  if (!pending) return
  try {
    const { data } = await saveAudioRecording(pending.file, pending.name, pending.source)
    if (signal.aborted) return
    pendingOriginal.value = undefined
    originalSaved.value = true
    emit('original', data)
  } catch {
    // Keep the original file available for a retry, including audio past the preview.
    if (!signal.aborted) originalSaved.value = false
  }
}
async function prepare(file: File, source: 'microphone' | 'upload' | 'creation') {
  if (!file.size || file.size > MAX_SPEECH_BYTES) throw new Error('请选择不超过 42 MB 的非空录音')
  const wav = await referenceWave(await file.arrayBuffer(), signal)
  const src = await audioDataUrl(wav, 'reference.wav')
  signal.throwIfAborted()
  name.value = file.name.replace(/\.(mp3|wav)$/i, '').trim().slice(0, 40)
  const recorded = source === 'microphone'
  sample.value = { name: file.name, src, recorded }
  originalSaved.value = false
  pendingOriginal.value = undefined
  if (source !== 'creation') {
    // MediaRecorder can produce WebM or MP4. Only microphone takes use the converted WAV.
    pendingOriginal.value = { file: recorded ? wav : file, name: file.name, source }
    processing.value = '正在保存原声到我的音频…'
    await storeOriginal()
  }
}
async function upload({ file, onFinish, onError }: UploadCustomRequestOptions) {
  const raw = file.file
  if (raw && await perform('正在处理录音…', () => prepare(raw, 'upload'))) onFinish()
  else onError()
}
async function choose([asset]: AgentAsset[]) {
  picker.value = false
  if (asset?.kind !== 'audio') return
  await perform('正在读取作品…', async () => {
    if (!auth.token) throw new Error('请先登录后选择录音')
    const resolved = await resolveReferenceAudio(asset, signal, auth.token, MAX_SPEECH_BYTES)
    await prepare(recordingFile(resolved), 'creation')
  })
}
async function save() {
  const current = sample.value
  if (!current || current.id || !name.value.trim()) return
  await perform('正在保存…', async () => {
    const { data } = await saveReferenceVoice({ name: name.value.trim(), referenceAudioData: current.src })
    signal.throwIfAborted()
    listRequest++
    saved.value = [data, ...saved.value.filter(v => v.id !== data.id)]
    sample.value = { id: data.id, name: data.name, src: current.src }
    message.success('已保存到我的音色')
  })
}
async function select(item: AudioVoice) {
  await perform('正在读取音色…', async () => {
    let src = item.sampleUrl
    const expires = src && new URL(src, location.href).searchParams.get('exp')
    if (expires && Number(expires) * 1000 < Date.now() + 5000) src = (await fetchAudioVoice(item.id)).data?.sampleUrl
    signal.throwIfAborted()
    if (!src) throw new Error('样本不可用，请重新选择')
    clearSample()
    sample.value = { id: item.id, name: item.name, src }
  })
}
function clearSample() {
  pendingOriginal.value = undefined
  originalSaved.value = false
  sample.value = undefined
}
function remove(id: number) {
  return perform('正在删除…', async () => {
    await deleteAudioVoice(id)
    signal.throwIfAborted()
    listRequest++
    saved.value = saved.value.filter(item => item.id !== id)
    if (sample.value?.id === id) clearSample()
  })
}
</script>

<template>
  <div class="studio-voice">
    <div class="heading">
      <b>音色来源</b>
      <span>{{ reference ? personal?.displayName : system?.displayName }}</span>
    </div>
    <div class="choices">
      <button v-if="system" type="button" data-source="system" :disabled="locked" :aria-pressed="!reference" @click="reference = false">
        <SvgIcon icon="tabler:wave-sine" />系统音色
      </button>
      <button v-if="personal" type="button" data-source="reference" :disabled="locked" :aria-pressed="reference" @click="reference = true">
        <SvgIcon icon="tabler:microphone" />我的音色
      </button>
    </div>
    <div v-if="!reference" class="system-voice">
      <div v-if="groups.length > 1" class="categories">
        <button v-for="group in groups" :key="group" type="button" :data-category="group" :aria-pressed="category === group"
          :disabled="locked" @click="filter(group)">{{ group }}</button>
      </div>
      <div class="row">
        <n-select v-model:value="voice" :options="options" filterable placeholder="搜索音色" :disabled="locked" />
        <button v-if="!previewUrl" type="button" class="preview-voice" :disabled="locked || !voice" :aria-expanded="confirmPreview" @click="confirmPreview = !confirmPreview">
          <SvgIcon :icon="previewing ? 'svg-spinners:ring-resize' : 'tabler:player-play'" />{{ previewing ? '合成中' : '试听' }}
        </button>
      </div>
      <div v-if="confirmPreview && !previewUrl" class="row preview-confirm">
        <small>合成一条短示例，按 KM 用量计费。</small>
        <button type="button" class="confirm-preview" :disabled="locked" @click="confirmPreview = false; emit('preview')">确认试听</button>
      </div>
      <audio v-if="previewUrl" ref="previewPlayer" :key="previewUrl" controls :src="previewUrl" preload="metadata" aria-label="系统音色试听" />
    </div>
    <div v-else class="reference-voice">
      <div v-if="recording" class="recording-panel">
        <div class="row">
          <span class="mic-status" role="status">
            <i v-if="micState === 'recording'" />
            {{ micState === 'requesting' ? '等待麦克风授权…' : micState === 'recording' ? '正在录音' : '正在结束录音…' }}
          </span>
          <span v-if="micState === 'recording'" class="mic-time" role="timer">00:{{ String(elapsed).padStart(2, '0') }} / 00:{{ VOICE_SAMPLE_SECONDS }}</span>
        </div>
        <template v-if="micState === 'recording'">
          <progress :value="elapsed" :max="VOICE_SAMPLE_SECONDS" aria-label="录音进度" />
          <small>可以自然朗读下面这段话，或说一段自己的话。</small>
          <p>早上好，欢迎收听今天的节目。窗外的阳光刚刚洒进来，街角的面包店已经开门了。今天，你有什么新的计划吗？</p>
        </template>
        <div class="row">
          <button type="button" class="record-cancel" @click="cancel">取消录音</button>
          <button v-if="micState === 'recording'" type="button" class="record-stop" @click="stop"><SvgIcon icon="tabler:player-stop-filled" />停止录音</button>
        </div>
      </div>
      <div v-else class="choices imports">
        <button type="button" class="record-start" :disabled="locked" @click="record">
          <SvgIcon icon="tabler:microphone" />{{ sample?.recorded ? '重录' : '现场录音' }}
        </button>
        <n-upload :custom-request="upload" accept=".mp3,.wav" :show-file-list="false" :disabled="locked">
          <button type="button" :disabled="locked"><SvgIcon icon="tabler:upload" />上传录音</button>
        </n-upload>
        <button type="button" :disabled="locked" @click="picker = true"><SvgIcon icon="tabler:folder" />我的创作</button>
      </div>
      <small v-if="!recording">录音和上传的原声会自动存入「我的音频」。现场录音最长 {{ VOICE_SAMPLE_SECONDS }} 秒，支持上传 MP3、WAV（最大 42 MB）。请使用本人或已获授权的人声。</small>
      <p v-if="processing && !recording" role="status">{{ processing }}</p>
      <div v-if="pendingOriginal && !processing" role="alert" class="row original-error">
        原声尚未保存，请在离开前重试。
        <button type="button" class="retry-original" :disabled="locked" @click="perform('正在保存原声…', storeOriginal)">重试保存</button>
      </div>
      <div v-if="sample && !recording" class="voice-sample">
        <div class="row"><strong :title="sample.name">{{ sample.name }}</strong>
          <button type="button" :disabled="locked" @click="clearSample">清除</button>
        </div>
        <small v-if="originalSaved">原声已存入「我的音频」，可在对话创作中从「我的创作」选择。</small>
        <small v-if="!sample.recorded && !sample.id">下方试听为音色样本，最多取前 {{ VOICE_SAMPLE_SECONDS }} 秒。</small>
        <audio :src="sample.src" controls preload="metadata" aria-label="试听音色样本" />
        <div v-if="!sample.id" class="row">
          <input v-model="name" class="sample-name" type="text" aria-label="音色名称" placeholder="音色名称" maxlength="40" :disabled="locked" />
          <button type="button" class="save-sample" :disabled="locked || !name.trim()" @click="save">保存音色</button>
        </div>
      </div>
      <div v-if="loadError" role="alert" class="row">音色列表加载失败<button type="button" @click="load">重试</button></div>
      <div v-if="saved.length && !recording" class="saved">
        <div v-for="item in saved" :key="item.id" class="row">
          <button type="button" :disabled="locked" :data-preset="item.id" :aria-pressed="sample?.id === item.id" @click="select(item)">
            <SvgIcon :icon="sample?.id === item.id ? 'tabler:circle-check' : 'tabler:wave-sine'" /><strong>{{ item.name }}</strong>
          </button>
          <n-popconfirm positive-text="删除" negative-text="取消" @positive-click="remove(item.id)">
            <template #trigger>
              <button type="button" class="delete" :disabled="locked" :aria-label="'删除音色 ' + item.name"><SvgIcon icon="tabler:trash" /></button>
            </template>
            删除「{{ item.name }}」及保存的样本？已生成的配音会保留。
          </n-popconfirm>
        </div>
      </div>
      <CreationPicker v-if="picker" :references="[]" :sessions="[]" replace-audio confirm-label="使用此录音" @close="picker = false" @confirm="choose" />
    </div>
  </div>
</template>

<style scoped>
.studio-voice, .system-voice, .reference-voice, .voice-sample { display: grid; grid-template-columns: minmax(0,1fr); gap: 10px; }
.studio-voice { color: #ecece6; font-size: 12px; }
.heading, .row, .choices, .categories { display: flex; align-items: center; gap: 7px; min-width: 0; }
.heading, .row { justify-content: space-between; }
.heading b { font-weight: 650; }
.heading span, small { color: #a4a69d; font-size: 11px; line-height: 1.65; }
button { border: 1px solid transparent; border-radius: 7px; display: flex; align-items: center; justify-content: center; gap: 5px;
  color: #babbb4; padding: 6px 9px; background: transparent; font: inherit; white-space: nowrap; cursor: pointer; }
.choices > *, .imports button { flex: 1; min-width: 0; }
.choices button { min-height: 36px; border-color: #ffffff1c; background: #141414; }
button:enabled:hover, .studio-voice button[aria-pressed="true"] { color: #edcf83; background: #edcf8314; border-color: #edcf8370; }
button:disabled { opacity: .55; cursor: not-allowed; }
.categories { justify-content: space-between; gap: 3px; flex-wrap: wrap; }
.categories button { padding: 4px 8px; font-size: 11px; }
.categories button[aria-pressed=true] { border-color: transparent; }
.row :deep(.n-select) { flex: 1; min-width: 0; }
.row .preview-voice, .row .save-sample, .row .confirm-preview { border-color: #edcf8345; color: #edcf83; min-height: 34px; }
.imports :deep(.n-upload-trigger), .imports button { width: 100%; }
.imports button { border-style: dashed; padding-inline: 4px; }
.imports .record-start { border-style: solid; border-color: #edcf8350; color: #edcf83; background: #edcf830c; }
.recording-panel { display: grid; gap: 10px; padding: 12px; border-radius: 9px; border: 1px solid #edcf8338; background: #edcf8308; }
.mic-status { display: flex; align-items: center; gap: 8px; font-weight: 600; }
.mic-status i { width: 8px; height: 8px; background: #f28377; border-radius: 50%; box-shadow: 0 0 0 4px #f283771a; }
.mic-time { font-variant-numeric: tabular-nums; color: #edcf83; }
.recording-panel progress { width: 100%; height: 4px; border: 0; accent-color: #edcf83; }
.recording-panel progress::-webkit-progress-bar { background: #ffffff1a; border-radius: 4px; }
.recording-panel progress::-webkit-progress-value { border-radius: 4px; background: #edcf83; }
.recording-panel p { margin: -5px 0 2px; line-height: 1.85; font-size: 14px; }
.recording-panel button { min-height: 34px; }
.recording-panel .record-stop { background: #edcf83; color: #231e15; font-weight: 600; padding-inline: 14px; }
.recording-panel .record-stop:enabled:hover { background: #f7dd9d; color: #231e15; }
.original-error { color: #f3af85; }
.original-error button { color: #edcf83; border-color: #edcf8345; }
.voice-sample { border: 1px solid #ffffff16; padding: 9px; border-radius: 9px; background: #ffffff06; gap: 6px; }
.voice-sample .row:first-child button { padding: 2px 4px; font-size: 11px; }
strong { font-weight: 500; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
audio { width: 100%; height: 34px; color-scheme: dark; }
.sample-name { flex: 1; min-width: 0; padding: 7px 9px; color: inherit; background: #141414; border: 1px solid #ffffff1f; border-radius: 6px; }
.sample-name:focus { outline: 1px solid #edcf8380; }
.saved { display: grid; gap: 4px; max-height: 126px; overflow-y: auto; }
.saved button:first-child { min-width: 0; flex: 1; justify-content: flex-start; }
.saved .delete { color: #999; }
.saved .delete:hover { color: #ff958e; }
</style>
