<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { NModal } from 'naive-ui'
import { v4 as newId } from 'uuid'
import { uploadFileDirect } from '@/api/directUpload'
import { fetchAudioVoice } from '@/api/audio'
import { useAuthStore } from '@/store'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { transcriptionWave } from '@/views/audio/transcriptionWave'
import StudioVoicePicker, { type StudioSample } from '@/views/audio/StudioVoicePicker.vue'
import { safeMediaUrl } from '../generation'
import Icon from '../CreativeIcon.vue'
import SpeechRecording from './SpeechRecording.vue'
import CreationPicker from './CreationPicker.vue'
import { agentJson } from './api'
import { audioDataUrl, audioResultUrl, MAX_REFERENCES, MAX_SPEECH_BYTES, referenceKey, resolveReferenceAudio } from './assetReferences'
import { MAX_SPEECH_MS } from './speechCuts'
import { systemSpeechModel, systemVoice } from './speechBrief'
import { REFERENCE_VOICE_MODEL, type AgentAsset, type AgentModel, type AgentSession, type SpeechSubmission } from './types'

type Source = 'audio' | 'text' | 'speaker' | 'background'
type Panel = 'speaker' | 'voice' | 'more'
const props = defineProps<{
  sessions: AgentSession[]
  models: AgentModel[]
  disabled: boolean
  initial?: SpeechSubmission
  focus?: string
  error?: string
}>()
const emit = defineEmits<{ close: []; confirm: [data: SpeechSubmission] }>()
const auth = useAuthStore()
const initial = props.initial?.brief
const assets = props.initial?.references || []
const mode = ref(initial?.mode || 'script')
const content = ref(initial?.content || 'topic')
const topic = ref(content.value === 'topic' ? initial?.text || '' : '')
const script = ref(content.value === 'text' ? initial?.text || '' : '')
const duration = ref(initial?.duration || '')
const character = ref(initial?.character || '')
const speaker = ref(assets.find(item => item.id === initial?.speakerId))
const background = ref(assets.find(item => item.id === initial?.backgroundId))
const scene = ref(initial?.background || '')
const ratio = ref(initial?.ratio)
const direction = ref(initial?.direction || '')
const original = computed(() => mode.value === 'original')
const recordings = ref(original.value ? assets.filter(a => a.kind === 'audio') : [])
const playing = ref<string>()
const durations = ref<Record<string, number>>({})
const totalSeconds = computed(() => recordings.value.reduce((sum, a) => sum + (durations.value[a.id] || 0), 0))
const totalLabel = computed(() => {
  if (!recordings.value.length || recordings.value.some(a => !durations.value[a.id])) return ''
  const seconds = Math.round(totalSeconds.value)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
})
const sampleAsset = original.value ? undefined : assets.find(a => a.kind === 'audio')
const scroll = ref<HTMLElement>()
const panel = ref<Panel | undefined>(props.focus === 'speaker' || props.focus === 'voice' ? props.focus : undefined)
const picker = ref<Source>()
const filePicker = ref<HTMLInputElement>()
const source = ref<Source>('speaker')
const error = ref('')
const pending = ref(false)
const voiceBusy = ref(false)
const previewing = ref(false)
const busy = computed(() => pending.value || voiceBusy.value || previewing.value)
const lifetime = new AbortController()
const { signal } = lifetime
onBeforeUnmount(() => lifetime.abort())

const system = computed(() => systemSpeechModel(props.models))
const personal = computed(() => props.models.find(m => m.model === REFERENCE_VOICE_MODEL && !m.disabledReason))
const voice = ref(initial?.voice?.id || '')
const useSample = ref(!!sampleAsset || !!initial?.personalVoice || (!system.value && !!personal.value))
const sample = ref<StudioSample | undefined>(sampleAsset ? { name: sampleAsset.name, src: sampleAsset.dataUrl || sampleAsset.url || '' } : undefined)
const preview = ref('')
const voiceLabel = computed(() => useSample.value ? sample.value?.name : system.value?.capabilities.voiceLabels?.[voice.value] || voice.value)
const freeAudioSlots = computed(() => MAX_REFERENCES - 1 - Number(!!background.value) - recordings.value.length)
const modes = [
  { id: 'script', icon: 'document', title: '文稿配音', hint: '主题或讲稿，选音色朗读' },
  { id: 'original', icon: 'wave', title: '原声口播', hint: '用已有录音，保留原声' },
] as const
const contents = [{ id: 'topic', label: '帮我写稿' }, { id: 'text', label: '已有讲稿' }] as const
const ratios = [{ label: '自动', value: undefined }, { label: '横屏 16:9', value: '16:9' }, { label: '竖屏 9:16', value: '9:16' }] as const
watch(voice, () => { preview.value = '' })
watch(mode, () => { error.value = ''; panel.value = undefined })
watch(panel, async opened => {
  if (!opened) return
  await nextTick()
  const row = scroll.value?.querySelector<HTMLElement>('[aria-expanded="true"].option-toggle')?.parentElement
  if (row && scroll.value && row.getBoundingClientRect().bottom > scroll.value.getBoundingClientRect().bottom)
    scroll.value.scrollTop += row.getBoundingClientRect().top - scroll.value.getBoundingClientRect().top - 8
}, { immediate: true })

function toggle(key: Panel) {
  panel.value = panel.value === key ? undefined : key
  if (key === 'voice' && panel.value) {
    if (!system.value) useSample.value = true
    else if (!voice.value) voice.value = systemVoice(system.value).id
  }
}

async function perform(work: () => Promise<void>) {
  if (busy.value) return
  error.value = ''
  pending.value = true
  try { await work() }
  catch (cause) { if (!signal.aborted) error.value = cause instanceof Error ? cause.message : '素材处理失败，请重试。' }
  finally { pending.value = false }
}

async function previewVoice() {
  const model = system.value
  if (!model || busy.value || !voice.value) return
  error.value = ''
  previewing.value = true
  try {
    const result = await agentJson('/audio/generate', auth.token || '', {
      model: model.model, mode: 'tts', voice: voice.value, format: 'wav', text: '你好，欢迎收听。今天，让我们一起发现生活中的美好。',
    }, signal)
    const url = audioResultUrl(result.audioUrl)
    if (result.status !== 2 || !url) throw new Error(result.errorMessage || '未收到试听音频，请检查生成记录。')
    preview.value = url
    void auth.getUserInfo()
  } catch (cause) {
    if (!signal.aborted) error.value = cause instanceof Error ? cause.message : '试听失败，请核对生成记录。'
  } finally { previewing.value = false }
}

async function restoreAudio(asset: AgentAsset) {
  if (!asset.localAudio) return asset
  return resolveReferenceAudio(asset, signal, auth.token || '', MAX_SPEECH_BYTES)
}
if (assets.some(asset => asset.localAudio)) void perform(async () => {
  recordings.value = await Promise.all(recordings.value.map(restoreAudio))
  if (sampleAsset?.localAudio) sample.value = { name: sampleAsset.name, src: (await restoreAudio(sampleAsset)).dataUrl! }
})

function choose(field: Source, items: AgentAsset[]) {
  picker.value = undefined
  const asset = items[0]
  if (!asset) return
  error.value = ''
  if (field === 'audio') {
    const keys = new Set(recordings.value.map(referenceKey))
    if (items.some(a => keys.has(referenceKey(a)))) { error.value = '录音已添加。'; return }
    if (items.length > freeAudioSlots.value) { error.value = '请为讲者和背景留出素材位置。'; return }
    recordings.value.push(...items)
  } else if (field === 'text') {
    if (!asset.text || asset.text.length > 8000) { error.value = '请选择 8000 字以内的讲稿。'; return }
    script.value = asset.text
  } else if (field === 'speaker') {
    speaker.value = asset
    panel.value = undefined
  } else background.value = asset
}
function move(index: number, delta: number) {
  const list = recordings.value
  list.splice(index + delta, 0, ...list.splice(index, 1))
}
function browse(field: Source) {
  source.value = field
  const input = filePicker.value!
  input.accept = field === 'audio' ? '.mp3,.wav,audio/mpeg,audio/wav' : 'image/*'
  input.multiple = field === 'audio'
  input.value = ''
  input.click()
}
async function upload(files: FileList | null) {
  if (!files?.length) return
  const field = source.value
  const list = Array.from(files)
  await perform(async () => {
    const items: AgentAsset[] = []
    if (field === 'audio' && list.length > freeAudioSlots.value) throw new Error('请为讲者和背景留出素材位置。')
    for (const file of list) {
      signal.throwIfAborted()
      const id = newId(), name = file.name
      if (field === 'audio') {
        if (!/\.(mp3|wav)$/i.test(name) || file.size > 180 * 1024 * 1024) throw new Error('请上传 180 MB 以内的 MP3 或 WAV 录音。')
        const audio = file.size > MAX_SPEECH_BYTES ? await transcriptionWave(file, MAX_SPEECH_MS / 1000) : file
        items.push({ id, name, kind: 'audio', dataUrl: await audioDataUrl(audio, name, MAX_SPEECH_BYTES) })
      } else {
        if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) throw new Error('请上传 20 MB 以内的人物图或背景图。')
        const url = safeMediaUrl((await uploadFileDirect(file, { dir: 'creative-chat' })).data)
        if (!url) throw new Error('上传未返回可用的图片地址。')
        items.push({ id, name, kind: 'image', url })
      }
    }
    if (!signal.aborted) choose(field, items)
  })
}
function submit() {
  void perform(async () => {
    const references = [speaker.value, background.value].filter(Boolean) as AgentAsset[]
    const brief: SpeechSubmission['brief'] = {
      mode: mode.value, content: original.value ? 'topic' : content.value,
      text: original.value ? '' : (content.value === 'topic' ? topic.value : script.value).trim(),
      duration: !original.value && content.value === 'topic' ? duration.value : undefined,
      speakerId: speaker.value?.id, character: speaker.value ? undefined : character.value.trim(),
      backgroundId: background.value?.id, background: scene.value.trim(), ratio: ratio.value, direction: direction.value.trim(),
    }
    if (original.value) {
      if (totalSeconds.value > MAX_SPEECH_MS / 1000 + 0.1) throw new Error('口播录音合计不能超过 15 分钟，请缩短录音后重试。')
      if (freeAudioSlots.value < 0) throw new Error('素材过多，请减少一段录音或移除背景图。')
      references.push(...recordings.value)
    } else if (useSample.value && !sample.value) {
      brief.personalVoice = true
    } else if (useSample.value && sample.value) {
      const { id, name, src } = sample.value
      let dataUrl = src
      if (!src.startsWith('data:')) {
        const url = audioResultUrl(id ? (await fetchAudioVoice(id)).data.sampleUrl : src)
        if (!url) throw new Error('音色已失效，请重新选择。')
        const asset = await resolveReferenceAudio({ id: newId(), name, kind: 'audio', url }, signal, auth.token || '')
        dataUrl = asset.dataUrl!
      }
      references.push({ id: newId(), name, kind: 'audio', dataUrl })
    } else if (!useSample.value && voice.value && system.value) {
      brief.voice = systemVoice(system.value, voice.value)
    }
    signal.throwIfAborted()
    emit('confirm', { brief, references })
  })
}
</script>

<template>
  <!-- vueuc's modal focus trap expects a div as the content root. -->
  <NModal :show="true" :mask-closable="!busy" :close-on-esc="!busy && !picker" @update:show="value => { if (!value && !busy && !picker) emit('close') }">
    <div class="creative-chat speech-setup" role="dialog" aria-modal="true" aria-labelledby="speech-setup-title">
      <header>
        <div>
          <h2 id="speech-setup-title">制作口播视频</h2>
          <p>所有内容都可选，稍后也可以在对话里补充。</p>
        </div>
        <button class="icon-btn" type="button" aria-label="关闭" :disabled="busy" @click="emit('close')"><Icon icon="x" /></button>
      </header>
      <div ref="scroll" class="setup-scroll">
        <div class="setup-modes" role="group" aria-label="口播类型">
          <button v-for="item in modes" :key="item.id" type="button" :data-mode="item.id" :aria-pressed="mode === item.id"
            :disabled="busy" @click="mode = item.id">
            <Icon :icon="item.icon" /><span><strong>{{ item.title }}</strong><small>{{ item.hint }}</small></span>
            <Icon v-if="mode === item.id" icon="circle-check" class="chosen" />
          </button>
        </div>
        <template v-if="!original">
          <div class="section-heading">
            <h3>演讲内容</h3>
            <div class="segments" role="group" aria-label="文稿来源">
              <button v-for="item in contents" :key="item.id" :data-content="item.id" :aria-pressed="content === item.id"
                @click="content = item.id">{{ item.label }}</button>
            </div>
          </div>
          <textarea v-if="content === 'topic'" v-model="topic" maxlength="1800" aria-label="演讲主题"
            placeholder="例如，给零基础同学讲讲前端技术栈，时长 1 分钟。" />
          <template v-else>
            <textarea v-model="script" maxlength="8000" rows="5" aria-label="演讲稿" placeholder="粘贴讲稿，或从「我的创作」选择文字。将按原文朗读。" />
            <div class="script-tools">
              <button data-source="text" @click="picker = 'text'"><Icon icon="folder" />从我的创作选择</button>
              <small>{{ script.length }} / 8000</small>
            </div>
          </template>
        </template>
        <template v-else>
          <div class="section-heading">
            <h3>口播录音 <small v-if="totalLabel">共 {{ totalLabel }}</small></h3>
            <button v-if="recordings.length" class="link" :disabled="busy || freeAudioSlots <= 0" @click="browse('audio')"><Icon icon="plus" />添加录音</button>
          </div>
          <SpeechRecording v-for="(audio, i) in recordings" :key="audio.id" :asset="audio"
            :active="playing" @play="playing = audio.id" @duration="seconds => durations[audio.id] = seconds">
            <button v-if="recordings.length > 1" class="icon-btn" :disabled="i === 0" :aria-label="'前移 ' + audio.name" @click="move(i, -1)"><Icon icon="arrow-up" /></button>
            <button v-if="recordings.length > 1" class="icon-btn" :disabled="i === recordings.length - 1" :aria-label="'后移 ' + audio.name" @click="move(i, 1)"><Icon icon="arrow-down" /></button>
            <button class="icon-btn" :aria-label="'移除 ' + audio.name" @click="recordings.splice(i, 1)"><Icon icon="x" /></button>
          </SpeechRecording>
          <div class="source-options">
            <button v-if="!recordings.length" :disabled="busy" @click="browse('audio')"><Icon icon="upload" />上传录音</button>
            <button data-source="audio" :disabled="busy || freeAudioSlots <= 0" @click="picker = 'audio'"><Icon icon="folder" />我的创作</button>
          </div>
          <p class="help">保留录音的声音和内容，多段按顺序播放，合计最长 15 分钟。</p>
        </template>
        <div class="setup-lists">
          <div class="option">
            <button class="option-toggle" :class="{ portrait: !!speaker }" data-panel="speaker" :aria-expanded="panel === 'speaker'" :disabled="busy" @click="toggle('speaker')">
              <img v-if="speaker" :src="previewMediaUrl(speaker.url)" alt="" />
              <Icon v-else icon="person" />
              <strong>出镜角色</strong><span>{{ speaker?.name || character || '选择人物图' }}</span>
              <em v-if="speaker">更换</em><Icon icon="chevron-right" />
            </button>
            <div v-if="panel === 'speaker'" class="option-body">
              <div class="source-options">
                <button :disabled="busy" @click="browse('speaker')"><Icon icon="upload" />上传人物图</button>
                <button data-source="speaker" :disabled="busy" @click="picker = 'speaker'"><Icon icon="folder" />我的创作</button>
                <button v-if="speaker" @click="speaker = undefined">移除</button>
              </div>
              <label v-if="!speaker">或让 AI 生成角色
                <input v-model="character" maxlength="300" placeholder="描述人物，例如一位穿藏青色衬衫的年轻讲师" />
              </label>
            </div>
          </div>
          <div v-if="!original" class="option">
            <button class="option-toggle" data-panel="voice" :aria-expanded="panel === 'voice'" :disabled="busy" @click="toggle('voice')">
              <Icon icon="wave" /><strong>朗读音色</strong><span>{{ voiceLabel || '选择音色' }}</span><Icon icon="chevron-right" />
            </button>
            <div v-if="panel === 'voice'" class="option-body">
              <StudioVoicePicker v-if="personal || system"
                v-model:voice="voice" v-model:reference="useSample" v-model:sample="sample" v-model:busy="voiceBusy"
                :disabled="previewing || pending" :previewing="previewing" :preview-url="preview"
                :system="system && { ...system, displayName: system.name }"
                :personal="personal && { ...personal, displayName: personal.name }" @preview="previewVoice" />
              <p v-else class="help">当前没有可用音色，可以切换到原声口播。</p>
              <p v-if="useSample" class="help">录音仅用于参考音色，朗读内容以讲稿为准。</p>
            </div>
          </div>
          <div class="option">
            <button class="option-toggle" data-panel="more" :aria-expanded="panel === 'more'" :disabled="busy" @click="toggle('more')">
              <Icon icon="sliders" /><strong>更多设置</strong><span>{{ [background?.name || scene, ratio, direction, !original && content === 'topic' && duration].filter(Boolean).join(' · ') || '背景、画幅、画面要求' }}</span><Icon icon="chevron-right" />
            </button>
            <div v-if="panel === 'more'" class="option-body">
              <label>画面背景<input v-model="scene" maxlength="300" placeholder="例如，明亮的办公室，窗外是城市街景" /></label>
              <div class="source-options">
                <button :disabled="busy" @click="browse('background')"><Icon icon="upload" />上传背景图</button>
                <button data-source="background" :disabled="busy" @click="picker = 'background'"><Icon icon="folder" />我的创作</button>
              </div>
              <div v-if="background" class="setup-take"><img :src="previewMediaUrl(background.url)" alt="背景图" /><strong>{{ background.name }}</strong>
                <button class="icon-btn" aria-label="移除背景图" @click="background = undefined"><Icon icon="x" /></button>
              </div>
              <div class="section-heading"><h3>画幅</h3>
                <div class="segments">
                  <button v-for="item in ratios" :key="item.label" :aria-pressed="ratio === item.value" @click="ratio = item.value">{{ item.label }}</button>
                </div>
              </div>
              <label>画面要求<input v-model="direction" maxlength="500" placeholder="例如，语气亲切，手势自然，保持固定机位" /></label>
              <label v-if="!original && content === 'topic'">期望时长<input v-model="duration" maxlength="32" placeholder="例如 2 分钟，最长 15 分钟" /></label>
            </div>
          </div>
        </div>
        <input ref="filePicker" type="file" hidden @change="upload(($event.target as HTMLInputElement).files)" />
      </div>
      <p v-if="error || props.error" class="setup-error" role="alert">{{ error || props.error }}</p>
      <footer>
        <span>{{ pending ? '正在读取素材…' : '确认方案后再生成视频' }}</span>
        <button class="setup-continue" :disabled="busy || disabled" @click="submit">在对话中继续 <Icon icon="arrow-right" /></button>
      </footer>
      <CreationPicker v-if="picker" :sessions="sessions" :references="picker === 'audio' ? recordings : [speaker, background].filter(Boolean) as AgentAsset[]"
        :only-kind="picker === 'audio' || picker === 'text' ? picker : 'image'" :max-items="picker === 'audio' ? freeAudioSlots : 1"
        confirm-label="使用所选素材" @close="picker = undefined" @confirm="items => picker && choose(picker, items)" />
    </div>
  </NModal>
</template>

<style scoped src="./speechSetup.css"></style>
