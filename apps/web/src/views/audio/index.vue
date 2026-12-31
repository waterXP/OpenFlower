<script setup lang="ts">
import { modelDisplayName } from '@/utils/modelDisplayName'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useAuthStore } from '@/store'
import { useRouter } from 'vue-router'
import { isModelsellSupplierSwitching } from '@/composables/useModelsellSuppliers'
import { useMessage, type UploadCustomRequestOptions } from 'naive-ui'

import { createAudioChat, createAudioGeneration, createAudioTranscription, createAudioVoice, deleteAudioGeneration, deleteAudioVoice, fetchAudioGeneration, fetchAudioGenerations, fetchAudioModels, fetchAudioVoice, fetchAudioVoices, syncAudioVoices, updateAudioVoice, type AudioGeneration, type AudioMode, type AudioModelConfig, type AudioVoice } from '@/api/audio'
import CreationModelSelect, { type CreationModelOption } from '@/components/creation/CreationModelSelect.vue'
import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'
import { copyText } from '@/utils/format'
import { useModelsellMode } from '@/composables/useModelsellMode'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import { accountFeatures } from '@/constants/accountFeatures'
import { allowedSampleRates, audioAccept, audioSpeedOption, buildAudioPayload, createAudioForm, createsReusableVoice, matchingVoices, normalizeAudioDataUrl, reconcileAudioSettings, stringOptions, supportsAudioBitRate, validateAudioFile, validateAudioForm } from './audioForm'
import StudioVoicePicker, { type StudioSample } from './StudioVoicePicker.vue'
import { transcriptionWave } from './transcriptionWave'

const auth = useAuthStore()
const km = computed(() => !!auth.userInfo?.km)
const message = useMessage()
const router = useRouter()
const { status: modelsellStatus } = useModelsellMode()
const { isSmallLg } = useBasicLayout()
const panelCollapsed = ref(false)
const activeWorkspace = ref<'generations' | 'examples'>('generations')
const resultView = ref<'audio' | 'voices'>('audio')
const mode = ref<AudioMode>('tts')
const allModels = ref<AudioModelConfig[]>([])
const model = ref('')
const voices = ref<AudioVoice[]>([])
const form = reactive(createAudioForm())
const generating = ref(false)
const readingAudio = ref(false)
const modelError = ref('')
const submissionError = ref('')
const loading = ref(false)
const downloading = reactive(new Set<number>())
const deletingId = ref<number | null>(null)
const deletingVoiceId = ref<number | null>(null)
const generations = ref<AudioGeneration[]>([])
const selectedVoice = ref<AudioVoice | null>(null)
const voiceDialog = ref(false)
const voiceSample = reactive({ audioData: '', audioUrl: '', name: '' })
const updatingVoice = ref(false)
const syncingVoices = ref(false)
const voiceSyncModel = ref('')
const voiceSyncPrefix = ref('')
const voiceSyncModels = computed(() => allModels.value.filter(item => Number(item.enabled) && ['voice_clone', 'voice_design'].includes(item.mode) && stringOptions(item.capabilities?.voiceManagement).includes('list')))
const voiceSyncOptions = computed(() => voiceSyncModels.value.map(item => ({ label: `${item.displayName} · ${item.mode === 'voice_clone' ? '克隆' : '设计'}`, value: `${item.mode}:${item.model}` })))
const selectedVoiceModel = computed(() => allModels.value.find(item => item.model === selectedVoice.value?.serviceModel && item.mode === selectedVoice.value?.mode))
let disposed = false
let modelsRequest = 0
let uploadRequest = 0
let pollTimer: ReturnType<typeof setTimeout> | undefined
let polling = false

const modes: Array<{ label: string; value: AudioMode; icon: string }> = [
  { label: '文字转语音', value: 'tts', icon: 'tabler:microphone-2' },
  { label: '语音转文字', value: 'asr', icon: 'tabler:message-language' },
  { label: '音色克隆', value: 'voice_clone', icon: 'tabler:wave-sine' },
  { label: '音色设计', value: 'voice_design', icon: 'tabler:adjustments-horizontal' },
  { label: '音频对话', value: 'audio_chat', icon: 'tabler:messages' },
]
const visibleModes = computed(() => km.value ? modes.filter(item => ['tts', 'asr'].includes(item.value)) : modes)
const models = computed(() => allModels.value.filter(item => item.mode === mode.value))
const currentModel = computed(() => models.value.find(item => item.model === model.value))
const systemSpeech = computed(() => km.value && mode.value === 'tts' && currentModel.value?.model === 'seed-tts-2.0'
  && Number(currentModel.value.enabled) ? currentModel.value : undefined)
const referenceSpeech = computed(() => km.value && mode.value === 'tts' ? allModels.value.find(item =>
  item.mode === 'voice_clone' && item.model === 'seed-audio-1.0' && item.billingSource === 'ai_paas'
  && Number(item.enabled) && item.capabilities?.supportsReferenceAudio) : undefined)
const studioSpeech = computed(() => !!systemSpeech.value || !!referenceSpeech.value)
const preferReference = ref(false)
const useReference = computed({
  get: () => !!referenceSpeech.value && (!systemSpeech.value || preferReference.value),
  set: (value: boolean) => { preferReference.value = value },
})
const sample = ref<StudioSample>()
const sampleBusy = ref(false)
const previewing = ref(false)
const previewText = '你好，欢迎收听。今天，让我们一起发现生活里的美好。'
const preview = computed(() => systemSpeech.value && generations.value.find(item =>
  item.model === systemSpeech.value?.model && item.voice === form.voice && item.text === previewText && item.status === 2 && item.audioUrl))
const activeModel = computed(() => useReference.value ? referenceSpeech.value : currentModel.value)
const capabilities = computed(() => currentModel.value?.capabilities || {})
const modelOptions = computed<CreationModelOption[]>(() => models.value.map(item => ({ label: item.displayName, value: item.model, description: [item.description, !Number(item.enabled) ? item.disabledReason : ''].filter(Boolean).join('\n'), icon: item.icon, provider: item.provider, disabled: !Number(item.enabled) })))
const customVoices = computed(() => currentModel.value?.billingSource === 'ai_paas' ? [] : matchingVoices(currentModel.value, voices.value))
const voiceOptions = computed(() => [
  ...(!capabilities.value.requireCustomVoice ? stringOptions(capabilities.value.voices).map(value => ({ label: capabilities.value.voiceLabels?.[value] || value, value })) : []),
  ...customVoices.value.map(item => ({ label: `${item.name} · 我的音色`, value: item.upstreamVoiceId! })),
])
const languageOptions = computed(() => {
  const labels: Record<string, string> = { auto: '自动', Auto: '自动', zh: '中文', Chinese: '中文', en: '英语', English: '英语', ja: '日语', Japanese: '日语', ko: '韩语', Korean: '韩语' }
  return stringOptions(capabilities.value.languages).map(value => ({ label: labels[value] || value, value }))
})
const formatOptions = computed(() => stringOptions(capabilities.value.outputFormats).map(value => ({ label: value.toUpperCase(), value })))
const targetModelOptions = computed(() => stringOptions(capabilities.value.targetModels).map(value => ({ label: allModels.value.find(item => item.mode === 'tts' && item.model === value)?.displayName || value, value })))
const reusableVoice = computed(() => createsReusableVoice(currentModel.value))
const isVoiceMode = computed(() => mode.value === 'voice_clone' || mode.value === 'voice_design')
const needsAudio = computed(() => !form.voicePresetId && (mode.value === 'asr' || mode.value === 'voice_clone' || mode.value === 'audio_chat' || capabilities.value.supportsReferenceAudio))
const showVoice = computed(() => !isVoiceMode.value && mode.value !== 'asr' && (voiceOptions.value.length > 0 || capabilities.value.requireCustomVoice || capabilities.value.voiceSource === 'custom'))
const inputFormatText = computed(() => stringOptions(capabilities.value.inputFormats).map(value => value.toUpperCase()).join('、') || '音频文件')
const textMaxLength = computed(() => activeModel.value?.capabilities?.textLimitUnit === 'tokens' ? undefined : Number(activeModel.value?.capabilities?.maxTextLength) || undefined)
const tooLong = computed(() => studioSpeech.value && textMaxLength.value && form.text.length > textMaxLength.value)
const controls = computed(() => new Set(stringOptions(capabilities.value.controls)))
const baseFields = new Set(['text', 'voice', 'format', 'language', 'instruction', 'audioData', 'audioUrl', 'referenceAudioData', 'referenceAudioUrl', 'referenceText', 'refText', 'name', 'prefix', 'targetModel', 'description', 'voicePrompt', 'previewText', 'task', 'responseFormat'])
const controlLabels: Record<string, string> = { sampleRate: '采样率', speed: '语速', volume: '音量', pitch: '音调', bitRate: '音频码率', emotion: '情绪', optimizeInstructions: '优化风格指令', optimizeTextPreview: '优化试听文本', ssml: '启用 SSML', timestamps: '时间戳粒度', wordTimestamps: '词级时间戳', diarization: '区分说话人', hotwords: '热词', vocabularyId: '词表 ID', subtitles: '生成字幕', seed: '随机种子', watermark: '音频水印', hotFix: '发音修正', stream: '流式合成', inputMode: '输入模式' }
const extraControls = computed(() => {
  const caps = capabilities.value
  const fields = new Set([...stringOptions(caps.controls), ...Object.keys(caps.options || {})])
  if (!audioSpeedOption(currentModel.value)) fields.delete('speed')
  if (!supportsAudioBitRate(currentModel.value, form)) fields.delete('bitRate')
  return [...fields].filter(key => !baseFields.has(key)).map(key => {
    const option = caps.options?.[key] || {}
    const sampleRates = key === 'sampleRate' ? allowedSampleRates(currentModel.value, form) : undefined
    const values = sampleRates || option.values
    return { key, ...option, label: option.label || controlLabels[key] || key, values, type: option.type || (['sampleRate', 'speed', 'volume', 'pitch', 'bitRate', 'seed'].includes(key) ? 'number' : ['optimizeInstructions', 'optimizeTextPreview', 'ssml', 'wordTimestamps', 'diarization', 'subtitles', 'watermark', 'stream'].includes(key) ? 'boolean' : 'string') }
  })
})
const taskOptions = computed(() => (capabilities.value.options?.task?.values || ['transcribe', 'translate']).map((value: string) => ({ label: value === 'translate' ? '翻译为英语' : '转写原文', value })))
const responseOptions = computed(() => stringOptions(capabilities.value.options?.responseFormat?.values).map(value => ({ label: value.toUpperCase(), value })))
const operationLabel = computed(() => mode.value === 'asr' ? '开始识别' : mode.value === 'audio_chat' ? '发送问题' : isVoiceMode.value ? (!reusableVoice.value ? '生成试听音频' : '创建音色') : '生成音频')

function resetForm() {
  preferReference.value = false
  sample.value = undefined
  sampleBusy.value = false
  clearAudio()
  submissionError.value = ''
  Object.assign(form, createAudioForm(currentModel.value, voices.value))
}
async function loadModels() {
  const requestId = ++modelsRequest
  loading.value = true
  modelError.value = ''
  try {
    const response = await fetchAudioModels()
    if (disposed || requestId !== modelsRequest) return
    allModels.value = Array.isArray(response.data) ? response.data : []
    if (!models.value.some(item => item.model === model.value)) model.value = models.value.find(item => Number(item.enabled))?.model || models.value[0]?.model || ''
  } catch (error: any) {
    if (!disposed && requestId === modelsRequest) modelError.value = error?.message || '暂时无法获取音频模型'
  } finally { if (requestId === modelsRequest) loading.value = false }
}
async function loadVoices() {
  if (km.value) return
  try { const response = await fetchAudioVoices(); if (!disposed) voices.value = Array.isArray(response.data) ? response.data : [] } catch { /* The model form remains usable when no personal voice inventory is available. */ }
}
function addOriginal(item: AudioGeneration) {
  generations.value = [item, ...generations.value.filter(existing => existing.id !== item.id)]
  activeWorkspace.value = 'generations'
  resultView.value = 'audio'
}
async function loadGenerations() {
  try {
    const response = await fetchAudioGenerations()
    if (!disposed) { generations.value = Array.isArray(response.data?.rows) ? response.data.rows.filter(item => item.mode !== 'music') : []; schedulePoll() }
  } catch { /* Authentication errors are handled by the shared request client. */ }
}
function schedulePoll() {
  if (pollTimer) clearTimeout(pollTimer)
  if (!disposed && generations.value.some(item => item.status === 1)) pollTimer = setTimeout(pollPending, 4000)
}
async function pollPending() {
  if (disposed || polling) return
  polling = true
  try {
    await Promise.all(generations.value.filter(item => item.status === 1).map(async item => {
      try {
        const response = await fetchAudioGeneration(item.id)
        const index = generations.value.findIndex(record => record.id === item.id)
        if (!disposed && index >= 0 && response.data) generations.value[index] = response.data
      } catch { /* A transient polling error should not discard the pending task. */ }
    }))
  } finally { polling = false; schedulePoll() }
}
async function handleAudioUpload({ file, onFinish, onError }: UploadCustomRequestOptions) {
  const rawFile = file.file
  const error = rawFile ? validateAudioFile(rawFile, currentModel.value) : '读取音频文件失败'
  if (error || !rawFile) { message.error(error); onError(); return }
  const requestId = ++uploadRequest
  const caps = capabilities.value
  readingAudio.value = true
  try {
    const source = caps.convertToMonoWav ? await transcriptionWave(rawFile, caps.maxDuration) : rawFile
    if (disposed || requestId !== uploadRequest) { onError(); return }
    const value = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(new Error('读取音频文件失败'))
      reader.readAsDataURL(source)
    })
    if (disposed || requestId !== uploadRequest) { onError(); return }
    if (!value.includes(';base64,')) throw new Error('读取音频文件失败')
    form.audioData = caps.convertToMonoWav ? value : normalizeAudioDataUrl(value, file.name)
    form.audioName = file.name
    form.audioUrl = ''
    submissionError.value = ''
    onFinish()
  } catch (error: any) {
    if (!disposed && requestId === uploadRequest) message.error(error?.message || '读取音频文件失败')
    onError()
  } finally {
    if (requestId === uploadRequest) readingAudio.value = false
  }
}
function clearAudio() { uploadRequest++; readingAudio.value = false; form.audioData = ''; form.audioName = ''; form.audioUrl = '' }
function copyTranscript(value: string) { copyText({ text: value }); message.success('文本已复制') }
function generationVoice(item: AudioGeneration, config?: AudioModelConfig): string {
  if (item.mode !== 'tts' && item.mode !== 'voice_clone' && item.mode !== 'voice_design') return ''
  const meta = item.requestMetadata
  const name = meta?.voiceLabel || item.resultMetadata?.voiceName
  if (typeof name === 'string' && name.trim()) return name.trim()
  if (item.model === 'seed-audio-1.0') return '参考录音（未记录名称）'
  if (item.mode !== 'tts') return ''
  const voice = item.voice || meta?.voice
  if (typeof voice !== 'string' || !voice || (!meta?.voice && voice === meta?.language)) return ''
  const label = config?.capabilities?.voiceLabels?.[voice]
  if (typeof label === 'string') return label
  return voices.value.find(v => v.targetModel === item.model && v.upstreamVoiceId === voice)?.name || voice
}
const generationCards = computed(() => generations.value.map(item => {
  const modeName = modes.find(value => value.value === item.mode)?.label || '音频'
  const config = allModels.value.find(value => value.mode === item.mode && value.model === item.model)
  const label = item.mode === 'recording'
    ? item.model === 'microphone' ? '原声 · 现场录音' : item.model === 'upload' ? '原声 · 上传录音' : '原声 · 已保存的录音'
    : `${modeName} · ${modelDisplayName(item.model, config?.displayName)}`
  return { item, label, voiceLabel: generationVoice(item, config) }
}))
async function downloadAudio(item: AudioGeneration) {
  if (!item.audioUrl || downloading.has(item.id)) return
  downloading.add(item.id)
  try {
    const url = new URL(item.audioUrl, window.location.href)
    const expiresAt = Number(url.searchParams.get('exp')) * 1000
    const expired = url.pathname.startsWith('/api/audio/media/') && expiresAt > 0 && expiresAt <= Date.now()
    const source = expired ? (await fetchAudioGeneration(item.id)).data?.audioUrl : item.audioUrl
    if (!source) throw new Error('缺少音频链接')

    const response = await fetch(source)
    if (!response.ok) throw new Error('无法获取音频')
    const audio = await response.blob()
    if (!audio.size || (audio.type && !/^(audio\/|application\/octet-stream\b)/i.test(audio.type))) throw new Error('无效的音频文件')
    const format = item.format?.toLowerCase() || url.pathname.split('.').pop()?.toLowerCase()
    if (!format || !/^(mp3|wav|flac|m4a|aac|ogg|opus|pcm|pcm16|webm|mp4)$/.test(format)) throw new Error('未知音频格式')

    const link = document.createElement('a')
    link.download = `audio-${item.id}.${format}`
    link.href = URL.createObjectURL(audio)
    try {
      document.body.appendChild(link)
      link.click()
    } finally {
      link.remove()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    }
  } catch {
    message.error('音频下载失败，请稍后重试')
  } finally {
    downloading.delete(item.id)
  }
}
function exportResult(item: AudioGeneration) {
  const value = { text: item.text, ...(item.resultMetadata || {}) }
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a'); link.href = url; link.download = `audio-${item.id}.json`; link.click(); URL.revokeObjectURL(url)
}
async function removeGeneration(id: number) {
  deletingId.value = id
  try { await deleteAudioGeneration(id); generations.value = generations.value.filter(item => item.id !== id); message.success('音频记录已删除') }
  finally { deletingId.value = null }
}
function supportsVoiceAction(item: AudioVoice, action: string) {
  return stringOptions(allModels.value.find(model => model.model === item.serviceModel && model.mode === item.mode)?.capabilities?.voiceManagement).includes(action)
}
async function inspectVoice(item: AudioVoice) {
  selectedVoice.value = item; voiceSample.audioData = ''; voiceSample.audioUrl = ''; voiceSample.name = ''; voiceDialog.value = true
  const response = await fetchAudioVoice(item.id)
  if (selectedVoice.value?.id === item.id && response.data) selectedVoice.value = response.data
}
function uploadVoiceSample({ file, onFinish, onError }: UploadCustomRequestOptions) {
  const rawFile = file.file
  const error = rawFile ? validateAudioFile(rawFile, selectedVoiceModel.value) : '读取声音样本失败'
  if (error) { message.error(error); onError(); return }
  const selectedId = selectedVoice.value?.id
  const reader = new FileReader()
  reader.onload = () => {
    if (!voiceDialog.value || selectedVoice.value?.id !== selectedId) { onError(); return }
    voiceSample.audioData = normalizeAudioDataUrl(String(reader.result || ''), file.name); voiceSample.name = file.name; voiceSample.audioUrl = ''; onFinish()
  }
  reader.onerror = () => { message.error('读取声音样本失败'); onError() }
  reader.readAsDataURL(rawFile!)
}
async function syncVoices() {
  const selected = voiceSyncModels.value.find(item => `${item.mode}:${item.model}` === voiceSyncModel.value)
  if (!selected) return message.warning('请选择可用的音色管理服务')
  syncingVoices.value = true
  try {
    const response = await syncAudioVoices({ model: selected.model, mode: selected.mode as 'voice_clone' | 'voice_design', ...(voiceSyncPrefix.value.trim() ? { prefix: voiceSyncPrefix.value.trim() } : {}) })
    await loadVoices(); message.success(`已同步 ${response.data?.voices?.length || 0} 个音色`)
  } finally { syncingVoices.value = false }
}
async function saveVoiceSample() {
  if (!selectedVoice.value || (!voiceSample.audioData && !voiceSample.audioUrl.trim())) return message.warning('请上传新的声音样本或填写音频链接')
  updatingVoice.value = true
  try {
    await updateAudioVoice(selectedVoice.value.id, voiceSample.audioUrl.trim() ? { referenceAudioUrl: voiceSample.audioUrl.trim() } : { referenceAudioData: voiceSample.audioData })
    message.success('音色样本已更新'); voiceDialog.value = false; await loadVoices()
  } finally { updatingVoice.value = false }
}
async function removeVoice(id: number) {
  deletingVoiceId.value = id
  try { const response = await deleteAudioVoice(id); voices.value = voices.value.filter(item => item.id !== id); if (!voiceOptions.value.some(item => item.value === form.voice)) form.voice = voiceOptions.value[0]?.value || ''; message.success(response.data || '音色记录已删除') }
  finally { deletingVoiceId.value = null }
}
async function reuseVoice(item: AudioVoice) {
  const target = allModels.value.find(value => value.mode === 'tts' && value.model === item.targetModel)
  if (item.localPreset) {
    const presetModel = allModels.value.find(value => value.mode === item.mode && value.model === item.targetModel && Number(value.enabled))
    if (!presetModel) return message.warning('此预设对应的模型尚未启用')
    mode.value = item.mode; await nextTick(); model.value = presetModel.model; await nextTick()
    form.voicePresetId = item.id; resultView.value = 'audio'; message.success(`已选择声音预设「${item.name}」`)
    return
  }
  if (!target || !Number(target.enabled)) return message.warning('此音色对应的合成模型尚未启用')
  mode.value = 'tts'; await nextTick(); model.value = target.model; await nextTick()
  form.voice = item.upstreamVoiceId || ''; resultView.value = 'audio'; message.success(`已选择音色「${item.name}」`)
}
async function generate(isPreview = false) {
  if (generating.value || readingAudio.value || sampleBusy.value) return
  if (isPreview && (useReference.value || !systemSpeech.value || preview.value)) return
  submissionError.value = ''
  if (isModelsellSupplierSwitching()) return message.warning('请等待供应商切换完成')
  const selected = activeModel.value
  const submittedMode = useReference.value ? 'voice_clone' : mode.value
  const submitted = isPreview ? { ...createAudioForm(selected), text: previewText, voice: form.voice } : useReference.value
    ? { ...createAudioForm(selected), text: form.text, voicePresetId: sample.value?.id ?? null, audioData: sample.value?.id ? '' : sample.value?.src || '' }
    : form
  const error = validateAudioForm(submittedMode, selected, submitted)
  if (error) return message.warning(error)
  generating.value = true
  previewing.value = isPreview
  try {
    const payload = buildAudioPayload(submittedMode, selected!, submitted)
    if (useReference.value && sample.value && !sample.value.id) payload.referenceAudioName = sample.value.name
    let generation: AudioGeneration | undefined
    if (mode.value === 'asr') generation = (await createAudioTranscription(payload)).data
    else if (mode.value === 'audio_chat') generation = (await createAudioChat(payload)).data
    else if (isVoiceMode.value) {
      const response = await createAudioVoice(payload)
      generation = response.data?.generation
      if (response.data?.voice) { await loadVoices(); message.success(response.data.voice.localPreset ? '声音预设已保存，可再次生成试听' : '音色已创建，可在目标模型中复用') }
    } else generation = (await createAudioGeneration(payload)).data
    if (generation) generations.value = [generation, ...generations.value.filter(item => item.id !== generation!.id)]
    if (!isPreview && generation?.status === 2 && isSmallLg.value) panelCollapsed.value = true
    activeWorkspace.value = 'generations'; resultView.value = 'audio'; schedulePoll()
    if (generation?.status === 1) message.success('任务已提交，完成后将自动更新')
    else if (generation?.status === 3) message.error(generation.errorMessage || '音频处理失败')
    else if (!isVoiceMode.value || !reusableVoice.value) message.success('音频处理完成')
  } catch (error: any) {
    submissionError.value = error?.message || '音频处理失败，请查看生成记录'
  } finally { generating.value = false; previewing.value = false }
}
watch([useReference, () => form.voice, sample], () => { submissionError.value = '' })
watch(isSmallLg, compact => { panelCollapsed.value = compact })
watch(mode, () => { if (!models.value.some(item => item.model === model.value)) model.value = models.value.find(item => Number(item.enabled))?.model || models.value[0]?.model || ''; resetForm() })
watch(currentModel, resetForm)
watch([currentModel, () => form.format, () => form.values.streamMode], () => reconcileAudioSettings(currentModel.value, form))
watch(voiceSyncOptions, () => { if (!voiceSyncOptions.value.some(item => item.value === voiceSyncModel.value)) voiceSyncModel.value = voiceSyncOptions.value[0]?.value || '' })
watch(voices, () => { if (capabilities.value.requireCustomVoice && !form.voice) form.voice = customVoices.value[0]?.upstreamVoiceId || '' })
onMounted(async () => { await Promise.allSettled([loadModels(), loadVoices(), loadGenerations()]) })
onUnmounted(() => { disposed = true; modelsRequest++; uploadRequest++; if (pollTimer) clearTimeout(pollTimer) })
</script>

<template>
  <CreationStudioShell v-model:active-workspace="activeWorkspace" v-model:collapsed="panelCollapsed" title="音频工作室" :panel-width="380" generation-label="我的音频" examples-label="功能导航">
    <template #slider>
      <section class="audio-section audio-modes">
        <div class="section-heading"><label>操作</label></div>
        <div class="mode-grid"><button v-for="item in visibleModes" :key="item.value" type="button" :class="{ 'is-active': mode === item.value }" :disabled="generating || sampleBusy" @click="mode = item.value"><SvgIcon :icon="item.icon" />{{ item.label }}</button></div>
      </section>
      <section class="audio-section">
        <StudioVoicePicker v-if="studioSpeech" :collapsed="panelCollapsed" v-model:voice="form.voice" v-model:reference="useReference"
          v-model:sample="sample" v-model:busy="sampleBusy" :system="systemSpeech" :personal="referenceSpeech"
          :disabled="generating" :previewing="previewing" :preview-url="preview?.audioUrl" @original="addOriginal" @preview="generate(true)" />
        <div v-if="!studioSpeech" class="section-heading"><label>模型</label><span>{{ loading ? '加载中' : `${models.length} 个模型` }}</span></div>
        <CreationModelSelect v-if="!studioSpeech" v-model="model" :options="modelOptions" :disabled="generating || !modelOptions.length" placeholder="当前操作暂无可用模型" />
        <p v-if="modelError" class="field-help unavailable-reason" role="alert">{{ modelError }} <button type="button" class="text-link" @click="loadModels">重新加载</button></p>
        <p v-if="submissionError" class="field-help unavailable-reason" role="alert">{{ submissionError }}</p>
        <p v-if="!studioSpeech && currentModel?.description" class="field-help">{{ currentModel.description }}</p>
        <p v-if="!studioSpeech && currentModel && !Number(currentModel.enabled)" class="field-help unavailable-reason">{{ currentModel.disabledReason || '此模型暂未开放' }}</p>
        <p v-if="capabilities.transport === 'websocket' && mode === 'tts'" class="field-help">实时合成模型会按原生协议生成并保存完整音频。</p>
      </section>
      <section v-if="isVoiceMode && !form.voicePresetId" class="audio-section settings-grid">
        <div class="section-heading settings-grid__heading"><label>音色信息</label></div>
        <label class="field settings-grid__wide"><span>{{ capabilities.options?.name?.label || '音色名称' }}</span><n-input v-model:value="form.name" :maxlength="capabilities.options?.name?.max" :placeholder="capabilities.options?.name?.description || '我的旁白音色'" /></label>
        <label v-if="reusableVoice" class="field settings-grid__wide"><span>合成目标模型</span><n-select v-model:value="form.targetModel" :options="targetModelOptions" filterable /></label>
        <label v-if="controls.has('prefix') || capabilities.options?.prefix" class="field settings-grid__wide"><span>音色前缀</span><n-input v-model:value="form.prefix" placeholder="英文字母或数字，最长 10 位" maxlength="10" /></label>
        <p v-if="reusableVoice" class="field-help settings-grid__wide">音色绑定选定的目标型号，创建后可在该型号中使用。</p>
      </section>
      <section v-if="form.voicePresetId" class="audio-section"><div class="section-heading"><label>正在使用已保存的声音预设</label><button type="button" @click="form.voicePresetId = null">创建新预设</button></div><p class="field-help">填写新的试听文本，继续使用保存的声音样本或音色描述。</p></section>
      <section v-if="needsAudio && !studioSpeech" class="audio-section">
        <div class="section-heading"><label>{{ mode === 'asr' ? '待识别音频' : mode === 'audio_chat' ? '输入音频（可选）' : '声音样本' }}</label><button v-if="form.audioData || form.audioUrl" type="button" @click="clearAudio">清除</button></div>
        <n-upload :custom-request="handleAudioUpload" :accept="audioAccept(currentModel)" :show-file-list="false" :disabled="generating || readingAudio">
          <button type="button" class="sample-upload" :class="{ 'has-file': form.audioName }"><SvgIcon :icon="form.audioName ? 'tabler:file-music' : 'tabler:upload'" /><span><b>{{ readingAudio ? '正在读取音频…' : form.audioName || '上传音频文件' }}</b><small>{{ inputFormatText }} · 文件最大 {{ Math.min(capabilities.maxUploadMB || 35, 35) }}MB</small></span></button>
        </n-upload>
        <audio v-if="form.audioData" class="sample-player" controls preload="metadata" :src="form.audioData" />
        <label v-if="capabilities.supportsAudioUrl !== false" class="field audio-url"><span>或使用公开音频链接</span><n-input v-model:value="form.audioUrl" placeholder="https://..." @update:value="value => { if (value) { form.audioData = ''; form.audioName = '' } }" /></label>
        <label v-if="mode === 'voice_clone' || (mode === 'tts' && capabilities.supportsReferenceAudio)" class="field audio-url"><span>样本文本（可选）</span><n-input v-model:value="form.referenceText" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="填写声音样本中说出的内容" /></label>
        <p v-if="capabilities.minReferenceDuration || capabilities.maxReferenceDuration" class="field-help">声音样本时长：{{ capabilities.minReferenceDuration || 0 }} – {{ capabilities.maxReferenceDuration || '不限' }} 秒。</p>
        <p v-if="capabilities.maxDuration" class="field-help">最长 {{ capabilities.maxDuration }} 秒。<template v-if="capabilities.convertToMonoWav">浏览器会先将音频转为单声道 WAV，再提交识别。</template></p>
      </section>
      <section v-if="mode === 'voice_design' && !form.voicePresetId" class="audio-section">
        <div class="section-heading"><label>音色描述</label></div>
        <n-input v-model:value="form.description" type="textarea" :autosize="{ minRows: 4, maxRows: 8 }" placeholder="例如：温暖自信的青年女声，语速舒缓，适合科普旁白。" />
      </section>
      <section v-if="mode !== 'asr' && !isVoiceMode" class="audio-section">
        <div class="section-heading"><label>{{ mode === 'audio_chat' ? '问题 / 指令' : '朗读文本' }}</label><button type="button" @click="form.text = ''">清空</button></div>
        <n-input v-model:value="form.text" type="textarea" :autosize="{ minRows: 6, maxRows: 14 }" :maxlength="studioSpeech ? undefined : textMaxLength" :show-count="!studioSpeech" :placeholder="mode === 'audio_chat' ? '请输入问题，或上传音频后描述希望完成的任务...' : '输入要转换为语音的文本...'" />
        <p v-if="studioSpeech && textMaxLength" class="field-help draft-limit" :class="{ exceeded: tooLong }">
          <span>{{ tooLong ? '请缩短文案，长文可在对话创作中分段配音。' : useReference ? '输出 WAV · 按参考音色朗读' : '' }}</span>
          <span>{{ form.text.length }} / {{ textMaxLength }}</span>
        </p>
        <p v-if="capabilities.textLimitUnit === 'tokens' && capabilities.maxTextLength" class="field-help">单次最多 {{ capabilities.maxTextLength }} tokens。</p>
      </section>
      <section v-if="isVoiceMode" class="audio-section">
        <div class="section-heading"><label>试听文本{{ mode === 'voice_clone' && reusableVoice ? '（可选）' : '' }}</label></div>
        <n-input v-model:value="form.previewText" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" placeholder="欢迎收听今天的故事，让我们一起发现生活中的美好。" />
        <p v-if="!reusableVoice" class="field-help">此模型根据本次样本或描述生成试听音频。</p>
      </section>
      <section v-if="!useReference && currentModel && (mode !== 'asr' || controls.size || extraControls.length || languageOptions.length || responseOptions.length)" class="audio-section settings-grid">
        <div class="section-heading settings-grid__heading"><label>设置</label></div>
        <label v-if="showVoice && !studioSpeech" class="field settings-grid__wide"><span>音色{{ capabilities.requireCustomVoice ? '（专属音色）' : '' }}</span><n-select v-if="voiceOptions.length" v-model:value="form.voice" :options="voiceOptions" filterable :tag="!capabilities.voiceLabels" /><n-input v-else v-model:value="form.voice" placeholder="填写绑定此模型的已有音色 ID" /><button v-if="capabilities.requireCustomVoice && !customVoices.length" type="button" class="text-link" @click="mode = 'voice_clone'">创建专属音色</button></label>
        <label v-if="languageOptions.length" class="field"><span>{{ mode === 'asr' ? '识别语言' : '语言' }}</span><n-select v-model:value="form.language" :options="languageOptions" filterable /></label>
        <label v-if="!languageOptions.length && (controls.has('language') || capabilities.options?.language)" class="field"><span>语言增强</span><n-input v-model:value="form.language" :placeholder="capabilities.options?.language?.description || '可选'" /></label>
        <label v-if="formatOptions.length && mode !== 'asr'" class="field"><span>输出格式</span><n-select v-model:value="form.format" :options="formatOptions" /></label>
        <label v-if="mode === 'asr' && (controls.has('task') || capabilities.options?.task)" class="field"><span>识别任务</span><n-select v-model:value="form.task" :options="taskOptions" /></label>
        <label v-if="mode === 'asr' && responseOptions.length" class="field"><span>结果格式</span><n-select v-model:value="form.responseFormat" :options="responseOptions" /></label>
        <label v-if="capabilities.streamModes?.length > 1" class="field settings-grid__wide"><span>合成通道</span><n-select v-model:value="form.values.streamMode" :options="capabilities.streamModes.map((value: string) => ({ label: value === 'sse' ? '流式合成' : value === 'websocket' ? '实时合成' : '标准合成', value }))" /><small class="field-help">完整音频会保存到生成记录，供试听和下载。</small></label>
        <label v-if="capabilities.supportsInstruction" class="field settings-grid__wide"><span>风格指令</span><n-input v-model:value="form.instruction" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="例如：缓慢而温柔地说话（可选）" /></label>
        <label v-for="control in extraControls" :key="`${model}:${control.key}`" class="field" :class="{ 'settings-grid__wide': control.type === 'json' || control.type === 'string' }"><span>{{ control.label }}</span><n-switch v-if="control.type === 'boolean'" v-model:value="form.values[control.key]" /><n-select v-else-if="control.values?.length" v-model:value="form.values[control.key]" :options="control.values.map((value: any) => ({ label: String(value), value }))" :multiple="control.multiple" clearable /><n-input-number v-else-if="control.type === 'number'" v-model:value="form.values[control.key]" :min="control.min" :max="control.max" :step="control.step || 0.1" clearable /><n-input v-else v-model:value="form.values[control.key]" :type="control.type === 'json' ? 'textarea' : 'text'" :placeholder="control.description || '可选'" /><small v-if="control.description" class="field-help">{{ control.description }}</small></label>
      </section>
      <section v-if="!km" class="audio-section"><button type="button" class="music-entry" @click="router.push('/music')"><SvgIcon icon="tabler:music" /><span><b>歌曲与音乐工具</b><small>查看歌曲创作与已开放音乐工具</small></span><SvgIcon icon="tabler:arrow-right" /></button></section>
    </template>
    <template #action>
      <button type="button" class="generate-action" :disabled="generating || readingAudio || sampleBusy || !!tooLong || (useReference && !sample) || !activeModel || !Number(activeModel.enabled)" @click="generate()">
        <SvgIcon :icon="generating ? 'svg-spinners:blocks-shuffle-2' : modes.find(item => item.value === mode)?.icon || 'tabler:sparkles'" />
        <span>{{ previewing ? '正在生成试听…' : generating ? '处理中...' : operationLabel }}</span>
        <small v-if="currentModel?.billingSource !== 'ai_paas' && accountFeatures.personalKey && modelsellStatus?.executionMode === 'modelsell_key'">自有 Key 计费</small>
      </button>
    </template>
    <template #content>
      <div v-if="activeWorkspace === 'generations'" class="audio-workspace">
        <div class="result-tabs"><button type="button" :class="{ 'is-active': resultView === 'audio' }" @click="resultView = 'audio'">音频与识别记录</button><button v-if="!km" type="button" :class="{ 'is-active': resultView === 'voices' }" @click="resultView = 'voices'; loadVoices()">我的音色 · {{ voices.length }}</button><button type="button" class="refresh-results" aria-label="刷新音频记录" @click="loadGenerations(); loadVoices()"><SvgIcon icon="tabler:refresh" /></button></div>
        <div v-if="resultView === 'voices'"><div v-if="voiceSyncOptions.length" class="voice-sync"><n-select v-model:value="voiceSyncModel" :options="voiceSyncOptions" placeholder="音色管理服务" /><n-input v-model:value="voiceSyncPrefix" placeholder="音色前缀（可选）" maxlength="10" /><button type="button" class="reuse-voice" :disabled="syncingVoices" @click="syncVoices">{{ syncingVoices ? '同步中...' : '同步供应商音色' }}</button></div><div class="audio-results">
          <article v-for="item in voices" :key="item.id" class="audio-result-card"><div class="audio-result-card__top"><span>{{ item.name }}</span><n-popconfirm positive-text="删除" negative-text="取消" @positive-click="removeVoice(item.id)"><template #trigger><button type="button" class="voice-delete" aria-label="删除音色" :disabled="deletingVoiceId === item.id"><SvgIcon icon="tabler:trash" /></button></template>删除后无法再使用此音色或预设，确认删除？</n-popconfirm></div><p>{{ item.targetModel }}</p><button v-if="supportsVoiceAction(item, 'query') || supportsVoiceAction(item, 'update')" type="button" class="text-link" @click="inspectVoice(item)">查看与管理音色</button><small class="voice-id">{{ item.localPreset ? '本地声音预设' : item.upstreamVoiceId }}</small><audio v-if="item.sampleUrl" class="audio-result-card__player" controls preload="metadata" :src="item.sampleUrl" /><button type="button" class="reuse-voice" @click="reuseVoice(item)">{{ item.localPreset ? '使用此声音预设' : '使用此音色' }}</button></article>
          <p v-if="!voices.length" class="voice-empty">还没有可复用音色。选择音色克隆或音色设计后创建。</p>
        </div></div>
        <div v-else-if="!generations.length" class="audio-empty"><div class="audio-empty__visual"><SvgIcon icon="tabler:wave-sine" /><i v-for="height in [18,34,54,28,64,42,22,48,30]" :key="height" :style="{ height: `${height}px` }" /></div><h2>开始创作你的第一段音频</h2><p>按模型能力合成语音、识别录音、创建专属音色或进行音频对话，完成的结果会显示在这里。</p></div>
        <div v-else class="audio-results">
          <article v-for="{ item, label, voiceLabel } in generationCards" :key="item.id" class="audio-result-card">
            <div class="audio-result-card__top">
              <span>{{ label }}</span>
              <div class="audio-result-card__actions">
                <small>{{ (item.format || '').toUpperCase() }}</small>
                <button v-if="item.mode !== 'recording' && item.status === 2 && item.text" type="button" aria-label="复制文本" @click="copyTranscript(item.text)"><SvgIcon icon="tabler:copy" /></button>
                <button v-if="item.status === 2 && item.resultMetadata" type="button" aria-label="下载识别详情" @click="exportResult(item)"><SvgIcon icon="tabler:file-download" /></button>
                <button v-if="item.audioUrl" type="button" aria-label="下载音频" :disabled="downloading.has(item.id)" @click="downloadAudio(item)">
                  <SvgIcon :icon="downloading.has(item.id) ? 'svg-spinners:ring-resize' : 'tabler:download'" />
                </button>
              </div>
            </div>
            <n-popconfirm positive-text="删除" negative-text="取消" @positive-click="removeGeneration(item.id)"><template #trigger><button type="button" class="audio-result-card__delete" aria-label="删除音频记录" :disabled="deletingId === item.id"><SvgIcon :icon="deletingId === item.id ? 'svg-spinners:ring-resize' : 'tabler:trash'" /></button></template>删除后无法恢复，确认删除这条记录？</n-popconfirm>
            <div class="audio-result-card__body">
              <div v-if="voiceLabel" class="audio-result-card__voice">
                <SvgIcon icon="tabler:wave-sine" aria-hidden="true" />
                <span>音色</span><strong :title="voiceLabel">{{ voiceLabel }}</strong>
              </div>
              <p :class="{ 'is-transcript': item.mode === 'asr' || item.mode === 'audio_chat' }">{{ item.text || (item.status === 3 ? '处理失败' : item.status === 1 ? '等待处理结果' : '音频处理完成') }}</p><div v-if="item.status !== 2" class="audio-result-card__status" :class="{ 'is-error': item.status === 3 }">{{ item.status === 3 ? item.errorMessage || '处理失败' : '处理中，完成后自动更新' }}</div><div v-if="item.resultMetadata?.duration || item.resultMetadata?.language" class="transcript-info"><span v-if="item.resultMetadata?.duration">{{ Number(item.resultMetadata.duration).toFixed(1) }} 秒</span><span v-if="item.resultMetadata?.language">{{ item.resultMetadata.language }}</span></div><details v-if="item.resultMetadata?.segments?.length" class="transcript-segments"><summary>查看分段与时间戳</summary><p v-for="(segment, index) in item.resultMetadata.segments" :key="index"><span>{{ segment.start ?? segment.begin_time ?? '' }} – {{ segment.end ?? segment.end_time ?? '' }}</span>{{ segment.text || segment.sentence || '' }}</p></details><p v-if="item.resultMetadata?.fallback_mode" class="field-help">本次声音复刻采用 {{ item.resultMetadata.fallback_mode }} 模式{{ item.resultMetadata.fallback_reason ? `：${item.resultMetadata.fallback_reason}` : '' }}</p></div>
            <audio v-if="item.status === 2 && item.audioUrl" class="audio-result-card__player" controls preload="metadata" :src="item.audioUrl" />
          </article>
        </div>
      </div>
      <div v-else class="audio-examples"><article v-for="item in visibleModes" :key="item.value" class="operation-card" @click="mode = item.value; activeWorkspace = 'generations'"><div class="example-icon"><SvgIcon :icon="item.icon" /></div><div><h3>{{ item.label }}</h3><p>{{ allModels.filter(model => model.mode === item.value && Number(model.enabled)).length }} 个可用模型</p></div></article><article v-if="!km" class="operation-card" @click="router.push('/music')"><div class="example-icon"><SvgIcon icon="tabler:music" /></div><div><h3>音乐工作室</h3><p>歌曲创作与音乐工具</p></div></article></div>
    </template>
  </CreationStudioShell>
  <n-modal v-model:show="voiceDialog" preset="card" title="音色详情" class="voice-dialog" style="width:min(560px,calc(100vw - 32px));background:#1b1b1b;color:#ddd">
    <template v-if="selectedVoice"><p>{{ selectedVoice.name }}</p><p class="field-help">{{ selectedVoice.targetModel }}</p><p class="voice-id">{{ selectedVoice.upstreamVoiceId }}</p><audio v-if="selectedVoice.sampleUrl" class="sample-player" controls :src="selectedVoice.sampleUrl" /><p v-if="selectedVoice.metadata?.output?.status || selectedVoice.metadata?.status" class="field-help">状态：{{ selectedVoice.metadata.output?.status || selectedVoice.metadata.status }}</p>
      <section v-if="supportsVoiceAction(selectedVoice, 'update')" class="audio-section"><div class="section-heading"><label>更新声音样本</label></div><n-upload :custom-request="uploadVoiceSample" :accept="audioAccept(selectedVoiceModel)" :max="1" :show-file-list="false" :disabled="updatingVoice"><button type="button" class="sample-upload"><SvgIcon icon="tabler:upload" /><span>{{ voiceSample.name || '上传新的声音样本' }}</span></button></n-upload><n-input v-model:value="voiceSample.audioUrl" class="audio-url" placeholder="或填写公开音频链接 https://..." /><p class="field-help">更新成功后，使用同一音色 ID 合成时将采用新的声音样本。</p><button type="button" class="generate-action" :disabled="updatingVoice" @click="saveVoiceSample">{{ updatingVoice ? '更新中...' : '更新样本' }}</button></section>
    </template>
  </n-modal>
</template>
<style scoped>
.audio-section { padding: 16px 0; border-bottom: 1px solid rgba(255,255,255,.08); }.audio-section:first-child { padding-top: 4px; }.section-heading { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:10px; }.section-heading label { color:#f5f5f5; font-size:12px; font-weight:650; }.section-heading span,.section-heading button { color:#777; font-size:10px; }.section-heading button { border:0; background:none; cursor:pointer; }.section-heading button:hover { color:#edcf83; }.audio-modes .section-heading { margin-bottom:10px; }.audio-modes :deep(.n-tabs-nav) { margin-bottom:0; }.audio-modes :deep(.n-tabs-tab) { padding:0 8px; font-size:11px; }.sample-upload span { display:flex; min-width:0; flex-direction:column; gap:2px; }.sample-upload b { max-width:250px; overflow:hidden; color:inherit; font-size:11px; text-overflow:ellipsis; white-space:nowrap; }.sample-upload small { color:#696969; font-size:9px; line-height:1.35; }.field-help { margin:8px 0 0; color:#777; font-size:10px; line-height:1.55; }.sample-upload { display:flex; width:100%; min-height:82px; align-items:center; justify-content:center; gap:9px; border:1px dashed rgba(255,255,255,.18); border-radius:7px; color:#aaa; background:#141414; cursor:pointer; }.sample-upload:hover,.sample-upload.has-file { color:#edcf83; border-color:rgba(237,207,131,.45); }.sample-upload :deep(svg) { font-size:22px; }.audio-section :deep(.n-upload),.audio-section :deep(.n-upload-trigger) { width:100%; }.settings-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px 8px; }.settings-grid__heading,.settings-grid__wide { grid-column:1/-1; }.settings-grid__heading { margin-bottom:-2px; }.field { display:flex; min-width:0; flex-direction:column; gap:7px; }.field > span { color:#999; font-size:10px; }.generate-action { display:flex; width:100%; min-height:46px; align-items:center; justify-content:center; gap:7px; border:0; border-radius:6px; color:#080808; background:#edcf83; font-size:12px; font-weight:750; cursor:pointer; }.generate-action:disabled { opacity:.55; cursor:wait; }.generate-action small { font-size:9px; font-weight:600; opacity:.62; }.audio-empty { display:flex; width:min(520px,90%); height:100%; min-height:360px; flex-direction:column; align-items:center; justify-content:center; margin:auto; text-align:center; }.audio-empty__visual { display:flex; width:190px; height:96px; align-items:center; justify-content:center; gap:6px; margin-bottom:24px; border:1px solid rgba(237,207,131,.16); border-radius:20px; color:#edcf83; background:radial-gradient(circle,rgba(237,207,131,.09),transparent 70%); }.audio-empty__visual > :deep(svg) { margin-right:5px; font-size:28px; }.audio-empty__visual i { display:block; width:4px; border-radius:999px; background:#edcf83; opacity:.55; }.audio-empty h2 { margin:0 0 8px; color:#eee; font-size:18px; }.audio-empty p { max-width:420px; margin:0; color:#777; font-size:11px; line-height:1.7; }.audio-results { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); grid-auto-rows:1fr; gap:14px; padding:24px; }.audio-result-card { position:relative; display:flex; min-width:0; height:100%; flex-direction:column; gap:12px; padding:16px; border:1px solid rgba(255,255,255,.08); border-radius:12px; background:#1b1b1b; }.audio-result-card__top { display:flex; min-width:0; align-items:center; justify-content:space-between; gap:8px; color:#edcf83; font-size:11px; }.audio-result-card__top > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }.audio-result-card__actions { display:flex; flex:0 0 auto; align-items:center; gap:5px; }.audio-result-card__actions small { margin-right:2px; color:#666; }.audio-result-card__actions button { display:grid; width:26px; height:26px; place-items:center; border:0; border-radius:6px; color:#aaa; background:#292929; cursor:pointer; }.audio-result-card__actions button:hover { color:#edcf83; }.audio-result-card__delete { position:absolute; top:-8px; right:-8px; z-index:3; display:grid; visibility:hidden; width:28px; height:28px; place-items:center; border:1px solid rgba(255,255,255,.1); border-radius:50%; color:#aaa; background:rgba(20,20,20,.94); opacity:0; pointer-events:none; cursor:pointer; box-shadow:0 4px 12px rgba(0,0,0,.35); transition:opacity .16s ease,color .16s ease,background .16s ease; backdrop-filter:blur(8px); }.audio-result-card__delete:hover { color:#ff8585; background:#2a1b1b; }.audio-result-card__delete:disabled { opacity:.5; cursor:wait; }.audio-result-card:hover .audio-result-card__delete,.audio-result-card:focus-within .audio-result-card__delete { visibility:visible; opacity:1; pointer-events:auto; }.audio-result-card__body { min-height:0; flex:1 1 auto; }.audio-result-card p { display:-webkit-box; min-height:44px; margin:0; overflow:hidden; color:#aaa; font-size:11px; line-height:1.55; -webkit-box-orient:vertical; -webkit-line-clamp:2; }.audio-result-card p.is-transcript { display:block; max-height:180px; overflow:auto; color:#ddd; white-space:pre-wrap; }.audio-result-card__player { width:100%; height:36px; flex:0 0 auto; margin-top:auto; }.audio-result-card__status { margin-top:8px; color:#edcf83; font-size:11px; }.audio-result-card__status.is-error { color:#ff8585; }.audio-examples { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:14px; padding:24px; }.audio-examples article { position:relative; display:flex; min-height:118px; align-items:center; gap:12px; padding:18px; border:1px solid rgba(255,255,255,.08); border-radius:12px; background:#1b1b1b; }.example-icon { display:grid; width:42px; height:42px; flex:0 0 auto; place-items:center; border-radius:10px; color:#edcf83; background:rgba(237,207,131,.08); }.audio-examples h3 { margin:0; color:#eee; font-size:13px; }.audio-examples article > span { position:absolute; top:10px; right:10px; color:#555; font-size:9px; }@media(hover:none){.audio-result-card__delete{visibility:visible;opacity:1;pointer-events:auto;}}@media(max-width:1100px){.audio-examples{grid-template-columns:repeat(2,minmax(0,1fr));}}@media(max-width:900px){.audio-results,.audio-examples{grid-template-columns:1fr;padding:16px;}}
</style>

<style scoped>
.audio-result-card__voice { display:flex; align-items:center; gap:6px; margin-bottom:7px; min-width:0; color:#aaa; font-size:12px; line-height:18px; }
.audio-result-card__voice :deep(svg) { flex:none; color:#edcf83; font-size:15px; }
.audio-result-card__voice span { flex:none; }
.audio-result-card__voice strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:550; color:#ecece6; }
.audio-result-card .audio-result-card__voice + p { min-height:0; }
.draft-limit { display:flex; justify-content:space-between; gap:6px; }
.draft-limit span:last-child { white-space:nowrap; }
.draft-limit.exceeded { color:#f3af85; }
.mode-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; }
.mode-grid button { display:flex; min-height:36px; align-items:center; justify-content:center; gap:6px; border:1px solid rgba(255,255,255,.08); border-radius:6px; color:#999; background:#141414; font-size:11px; cursor:pointer; }
.mode-grid button.is-active { color:#edcf83; border-color:rgba(237,207,131,.5); background:rgba(237,207,131,.08); }
.mode-grid button:disabled { cursor:wait; }
.audio-url { margin-top:12px; }
.sample-player { width:100%; height:34px; margin-top:10px; }
.text-link { padding:0; border:0; color:#edcf83; background:none; text-align:left; font-size:10px; cursor:pointer; }
.music-entry { display:flex; width:100%; align-items:center; gap:10px; padding:10px; border:1px solid rgba(255,255,255,.08); border-radius:7px; color:#edcf83; background:#141414; text-align:left; cursor:pointer; }
.music-entry > :deep(svg) { font-size:20px; }
.music-entry span { display:flex; flex:1; flex-direction:column; gap:4px; }
.music-entry b { color:#ccc; font-size:11px; }
.music-entry small { color:#777; font-size:10px; }
.audio-workspace { height:100%; overflow:auto; }
.result-tabs { display:flex; align-items:center; gap:16px; padding:12px 24px 0; }
.result-tabs button { padding:7px 0; border:0; color:#888; background:none; font-size:11px; cursor:pointer; }
.result-tabs button.is-active { color:#edcf83; }
.result-tabs .refresh-results { margin-left:auto; font-size:18px; }
.voice-delete { display:grid; width:26px; height:26px; place-items:center; border:0; border-radius:6px; color:#999; background:#292929; cursor:pointer; }
.voice-sync { display:grid; grid-template-columns:2fr 1fr auto; align-items:center; gap:10px; padding:20px 24px 0; }
.voice-sync .reuse-voice { margin-top:0; }
.voice-id { overflow-wrap:anywhere; color:#777; font-size:10px; }
.reuse-voice { margin-top:auto; padding:8px; border:1px solid rgba(237,207,131,.2); border-radius:6px; color:#edcf83; background:rgba(237,207,131,.06); font-size:11px; cursor:pointer; }
.voice-empty { grid-column:1/-1; color:#888; font-size:12px; }
.operation-card { cursor:pointer; }
.operation-card:hover { border-color:rgba(237,207,131,.3); }
.operation-card p { margin:8px 0 0; color:#777; font-size:10px; }
.transcript-info { display:flex; gap:10px; margin-top:8px; color:#777; font-size:10px; }
.transcript-segments { margin-top:12px; color:#aaa; font-size:10px; }
.transcript-segments summary { color:#edcf83; cursor:pointer; }
.transcript-segments p { display:block; min-height:0; margin-top:8px; white-space:pre-wrap; }
.transcript-segments span { display:block; color:#777; }
</style>
