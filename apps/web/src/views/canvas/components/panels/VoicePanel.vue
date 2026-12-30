<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { fetchAudioModels, type AudioModelConfig } from '@/api/audio'
import { audioSpeedOption, buildAudioPayload, createAudioForm, stringOptions, validateAudioForm } from '@/views/audio/audioForm'
import type { VoiceDraft } from '../../composables/useCanvasVoice'
import VoiceAvatar from '../VoiceAvatar.vue'

const props = defineProps<{
  draft: Partial<VoiceDraft>
  connectedText: string
  busy: boolean
  generated?: boolean
}>()
const emit = defineEmits<{
  (event: 'change', draft: VoiceDraft): void
  (event: 'generate', draft: VoiceDraft, payload: Record<string, unknown>): void
}>()
const models = ref<AudioModelConfig[]>([])
const loading = ref(true)
const loadError = ref('')
const modelId = ref('')
const model = computed(() => models.value.find(item => item.model === modelId.value))
const caps = computed(() => model.value?.capabilities || {})
const voices = computed(() => stringOptions(caps.value.voices).map(id => ({
  id, label: String(caps.value.voiceLabels?.[id] || id),
})))
const voice = ref('')
const selected = computed(() => voices.value.find(item => item.id === voice.value))
const speed = ref(1)
const speedOption = computed(() => audioSpeedOption(model.value))
const text = ref(props.draft.text || props.connectedText)
const maxLength = computed(() => caps.value.textLimitUnit === 'tokens' ? 0 : Number(caps.value.maxTextLength) || 0)
const form = computed(() => {
  const value = createAudioForm(model.value)
  value.text = text.value
  value.voice = voice.value
  if (speedOption.value) value.values.speed = speed.value
  return value
})
const validation = computed(() => validateAudioForm('tts', model.value, form.value))
const disabled = computed(() => loading.value || props.busy || !selected.value || !!validation.value)

watch(() => props.connectedText, (value, previous) => {
  if (!props.draft.text && text.value === previous) text.value = value
})

function chooseModel(saved?: Partial<VoiceDraft>) {
  const speedConfig = speedOption.value
  const savedSpeed = Number(saved?.speed)
  speed.value = speedConfig && savedSpeed >= speedConfig.min && savedSpeed <= speedConfig.max
    ? savedSpeed : Number(speedConfig?.default ?? 1)
  voice.value = saved?.voice
    ? (saved.model === modelId.value ? saved.voice : '')
    : caps.value.defaultVoice || voices.value[0]?.id || ''
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const { data } = await fetchAudioModels('tts')
    models.value = data.filter(item => item.mode === 'tts' && Number(item.enabled) && Number(item.visible)
      && !item.capabilities?.requireCustomVoice && stringOptions(item.capabilities?.voices).length)
    modelId.value = models.value.find(item => item.model === props.draft.model)?.model || models.value[0]?.model || ''
    chooseModel(props.draft)
    if (!model.value) loadError.value = '暂无可用的系统音色'
  } catch {
    loadError.value = '音色加载失败'
  } finally {
    loading.value = false
  }
}
onMounted(load)

function draft(): VoiceDraft {
  return {
    model: modelId.value, voice: voice.value, label: selected.value?.label || '', text: text.value,
    ...(speedOption.value ? { speed: speed.value } : {}),
  }
}
function change() {
  emit('change', draft())
}
function generate() {
  if (disabled.value || !model.value) return
  emit('generate', draft(), buildAudioPayload('tts', model.value, form.value))
}
</script>

<template>
  <section class="voice-editor" @keydown.stop @keyup.stop>
    <header>
      <strong>选择音色</strong>
      <select v-if="models.length > 1" v-model="modelId" aria-label="配音模型" :disabled="busy" @change="chooseModel(); change()">
        <option v-for="item in models" :key="item.model" :value="item.model">{{ item.displayName }}</option>
      </select>
      <span v-else>{{ model?.displayName }}</span>
    </header>
    <div v-if="loading" class="notice">正在加载音色…</div>
    <div v-else-if="loadError" class="notice" role="status">{{ loadError }} <button @click="load">重试</button></div>
    <div v-else class="voices" role="group" aria-label="系统音色">
      <button v-for="item in voices" :key="item.id" :data-voice="item.id" :aria-pressed="item.id === voice"
        :disabled="busy" :title="item.label" @click="voice = item.id; change()">
        <VoiceAvatar :label="item.label" />
        <span><b>{{ item.label.split(' · ')[0] }}</b><small>{{ item.label.split(' · ')[1] || '系统音色' }}</small></span>
        <svg v-if="item.id === voice" width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="m3 8 3 3 7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>
    <div class="script">
      <textarea v-model="text" :disabled="busy || loading || !!loadError" aria-label="配音台词" rows="3"
        placeholder="输入口播或角色台词，也可以连接文本节点…" @input="change" />
      <div class="meta">
        <button v-if="connectedText" :disabled="busy || loading || !!loadError || text === connectedText" @click="text = connectedText; change()">
          {{ text === connectedText ? '已引用连接文本' : '使用连接文本' }}
        </button>
        <span v-if="model && !selected" class="problem">请重新选择音色</span>
        <span v-else-if="model && text.trim() && validation" class="problem">{{ validation }}</span>
        <span class="count">{{ text.length }}<template v-if="maxLength"> / {{ maxLength }}</template></span>
      </div>
    </div>
    <footer>
      <label v-if="speedOption">语速
        <input v-model.number="speed" type="range" aria-label="语速" :min="speedOption.min" :max="speedOption.max"
          :step="speedOption.step || 0.1" :disabled="busy" @input="change" />
        <b>{{ speed }}×</b>
      </label>
      <span class="billing">{{ model ? '按音频工作室规则计费' : '' }}</span>
      <button class="generate" :disabled="disabled" @click="generate">
        <svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
          <path d="M2 7v4M5.5 4v10M9 2v14M12.5 5v8M16 7v4" />
        </svg>
        {{ busy ? '生成中…' : generated ? '重新生成' : '生成配音' }}
      </button>
    </footer>
  </section>
</template>

<style scoped>
.voice-editor {
  --gold: #f3d58a; --muted: #a6a6a6; --soft: #ffffff0c; --line: #ffffff1a;
  width: min(576px, calc(100vw - 48px)); max-height: 58vh; overflow: auto;
  padding: 6px; font-size: 13px; color: #f4f4f4; display: grid; gap: 12px;
}
:global(html:not(.dark) .voice-editor) {
  --gold: #886018; --soft: #12121208; --line: #0002; --muted: #676767; color: #202020;
}
header, footer, .meta, label, .generate { display: flex; align-items: center; gap: 10px; }
header { justify-content: space-between; }
header span, header select, small, .meta, .notice, .billing { font-size: 11px; color: var(--muted); }
header select { background: var(--soft); padding: 3px; border-radius: 5px; max-width: 60%; }
header option { color: #222; }
button { cursor: pointer; }
button:disabled { cursor: default; }
.voices { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; max-height: 124px; overflow: auto; }
.voices button { position: relative; display: flex; gap: 8px; align-items: center; padding: 8px; text-align: left; background: var(--soft); border: 1px solid var(--line); border-radius: 10px; }
.voices button:hover:not(:disabled), .voices [aria-pressed=true] { border-color: var(--gold); }
.voices [aria-pressed=true] { background: #e5b34b14; }
.voices button > span { min-width: 0; }
.voices b, small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 18px; }
.voices b { font-weight: 550; }
.voices svg:last-child { position: absolute; color: var(--gold); bottom: 7px; right: 7px; }
.script { border: 1px solid var(--line); background: var(--soft); border-radius: 10px; padding: 10px 12px 7px; }
.script:focus-within { border-color: var(--gold); }
textarea { display: block; resize: none; background: transparent; width: 100%; font-size: 14px; line-height: 1.6; outline: none; }
.meta { margin-top: 3px; }
.meta button:not(:disabled), .notice button { color: var(--gold); }
.problem { color: #e78172; }
.count { margin-left: auto; white-space: nowrap; }
label { font-size: 12px; white-space: nowrap; }
label b { min-width: 32px; font-variant-numeric: tabular-nums; }
input { width: 108px; height: 4px; accent-color: var(--gold); cursor: pointer; }
.billing { margin-left: auto; }
.generate { background: #f3d58a; color: #262014; border-radius: 20px; padding: 9px 16px; font-weight: 600; gap: 7px; white-space: nowrap; }
.generate:hover { background: #ffe19e; }
.generate:disabled { opacity: .45; }
/* Leave the left canvas toolbar accessible even when the panel is open. */
@media (max-width: 740px) {
  :global(.canvas-bottom-panel:has(.voice-editor)) { left: calc(50% + 30px); }
  .voice-editor { width: min(576px, calc(100vw - 100px)); }
}
@media (max-width: 640px) {
  .voices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  input { width: 14vw; }
  .billing { display: none; }
  footer { justify-content: space-between; }
  .generate { margin-left: auto; padding: 8px 10px; }
}
@media (max-width: 370px) {
  .voices button { gap: 4px; padding: 5px; }
  .voices .voice-avatar { width: 24px; height: 24px; }
  label, footer { gap: 4px; }
  .generate { padding: 8px; }
}
</style>
