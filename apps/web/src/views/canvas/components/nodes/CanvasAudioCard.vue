<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { isFixedSpeedSeed } from '@/views/audio/audioForm'
import VoiceAvatar from '../VoiceAvatar.vue'

const props = defineProps<{ data: any; src?: string; canEdit: boolean; busy?: boolean }>()
defineEmits<{ (event: 'upload'): void }>()
const player = ref<HTMLAudioElement>()
const playing = ref(false)
const failed = ref(false)
const elapsed = ref(0)
const measured = ref(0)
const info = computed(() => props.data.musicGenInfo || {})
const voice = computed(() => props.data.voiceInfo && (info.value.spoken || props.data.voiceInfo))
const label = computed(() => String(voice.value?.label || '').split(' · '))
const voiceSpeed = computed(() => isFixedSpeedSeed(voice.value?.model) ? undefined : voice.value?.speed)
const duration = computed(() => measured.value || Number(info.value.duration || 0))
const progress = computed(() => duration.value ? 100 * elapsed.value / duration.value : 0)
const peaks = computed<number[]>(() => info.value.waveform?.length ? info.value.waveform : [])
function time(seconds: number) {
  const n = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  return [Math.floor(n / 60), n % 60].map(part => String(part).padStart(2, '0')).join(':')
}
function metadata() {
  const seconds = player.value?.duration
  if (seconds && Number.isFinite(seconds)) measured.value = seconds
}
async function toggle() {
  const audio = player.value
  if (!audio) return
  if (!audio.paused) return audio.pause()
  if (failed.value) audio.load()
  failed.value = false
  try { await audio.play() } catch (error) {
    if (audio === player.value && (error as Error).name !== 'AbortError') failed.value = true
  }
}
function seek(e: Event) {
  const audio = player.value
  if (audio && duration.value) audio.currentTime = Number((e.target as HTMLInputElement).value)
}
watch(() => props.src, () => {
  player.value?.pause()
  playing.value = failed.value = false
  elapsed.value = measured.value = 0
})
onBeforeUnmount(() => player.value?.pause())
</script>

<template>
  <div class="sound" :class="{ speech: voice }">
    <template v-if="voice">
      <div class="identity">
        <VoiceAvatar v-if="label[0]" :label="voice.label" />
        <span v-else class="mic">
          <svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round">
            <rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
          </svg>
        </span>
        <div>
          <b>{{ label[0] || '选择音色' }}</b>
          <small>{{ [label[1] || '角色配音', voiceSpeed ? voiceSpeed + '×' : ''].filter(Boolean).join(' · ') }}</small>
        </div>
      </div>
      <p>{{ busy && src ? '正在重新生成配音…' : voice.text || (canEdit ? '点击编辑台词，或连接文本节点' : '暂无台词') }}</p>
    </template>
    <template v-else>
      <div class="filename">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
          <path d="M2 6v4M5 3v10M8 5v6M11 2v12M14 6v4" />
        </svg>
        <b>{{ info.name || (src && data.title) || '音频' }}</b>
        <button v-if="src && canEdit" class="upload nodrag" @click.stop="$emit('upload')">替换</button>
      </div>
      <div v-if="peaks.length" class="wave">
        <i v-for="(peak, i) in peaks" :key="i" :class="{ played: i * 100 < progress * peaks.length }" :style="{ height: Math.max(6, peak) + '%' }" />
        <input class="nodrag" type="range" aria-label="音频进度" min="0" :max="duration" step="0.01" :value="elapsed" :disabled="!duration" @input="seek" @click.stop @keydown.stop />
      </div>
      <div v-else-if="src" class="audio-format">{{ info.mimeType?.split('/')[1]?.toUpperCase() || '音频' }}<template v-if="info.size"> · {{ (info.size / 1048576).toFixed(2) }} MB</template></div>
      <div v-else class="empty">
        <button v-if="canEdit" class="upload nodrag" @click.stop="$emit('upload')">＋ 上传音频</button>
        <span v-else>暂无音频</span>
      </div>
    </template>
    <div v-if="src" class="playback">
      <audio :key="src" ref="player" :src="src" preload="metadata" @loadedmetadata="metadata" @durationchange="metadata"
        @timeupdate="elapsed = player?.currentTime || 0" @play="playing = true" @pause="playing = false" @error="failed = true; playing = false" />
      <button class="play nodrag" :aria-label="playing ? '暂停' : '播放'" @click.stop="toggle" @keydown.stop>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path v-if="playing" d="M4 3h3v10H4zm5 0h3v10H9z" />
          <path v-else d="M4.5 2.8 13 8l-8.5 5.2Z" />
        </svg>
      </button>
      <span v-if="failed" class="status">播放失败，点击重试</span>
      <input v-else-if="voice || !peaks.length" class="track nodrag" type="range" aria-label="播放进度" min="0" :max="duration" step="0.01"
        :value="elapsed" :disabled="!duration" :style="{ '--progress': progress + '%' }" @input="seek" @click.stop @keydown.stop />
      <span v-else class="status">{{ time(elapsed) }}</span>
      <span>{{ time(duration) }}</span>
    </div>
    <small v-if="busy && !src" role="status">正在生成配音…</small>
    <small v-else-if="voice && !src && canEdit" class="edit">编辑配音 ›</small>
  </div>
</template>

<style scoped>
.sound {
  --accent: #91d5e8; --muted: #b2b5bb;
  display: flex; flex-direction: column; justify-content: space-between; width: 100%; min-width: 0;
  min-height: 156px; height: 100%; padding: 14px; gap: 12px; font-size: 13px; color: #f7f7f7;
  border-radius: 8px; background: linear-gradient(120deg, #202c32, #171b20 85%);
}
.sound.speech { --accent: #f3d58a; --muted: #bdb6aa; background: linear-gradient(120deg, #322c23, #1e1d1c 82%); }
.identity, .filename, .playback, .mic, .play, .empty { display: flex; align-items: center; gap: 9px; }
.mic, .play, .empty { justify-content: center; }
.voice-avatar, .mic { width: 39px; height: 39px; }
.mic { color: var(--accent); border-radius: 50%; background: #edcb7221; }
.identity > div, b { min-width: 0; }
b { display: block; font-weight: 600; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.identity b { font-size: 15px; }
small, .playback { font-size: 11px; color: var(--muted); }
small { display: block; }
p { margin: 0; font-size: 12px; color: #e4e0d9; line-height: 1.6; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.edit, button.upload, .filename svg { color: var(--accent); }
.filename svg, .upload { flex-shrink: 0; }
button { cursor: pointer; }
button:hover { filter: brightness(1.14); }
.filename .upload { margin-left: auto; font-size: 11px; }
.empty { flex: 1; border-radius: 7px; border: 1px dashed #91d5e857; }
.empty button { font-weight: 500; align-self: stretch; flex: 1; }
.playback { font-variant-numeric: tabular-nums; white-space: nowrap; }
.play { width: 27px; height: 27px; flex-shrink: 0; border-radius: 50%; color: #16181c; background: var(--accent); }
.status, .track { flex: 1; min-width: 0; }
.status { overflow: hidden; text-overflow: ellipsis; }
.track { appearance: none; height: 4px; border-radius: 8px; background: linear-gradient(to right, var(--accent) var(--progress), #ffffff30 var(--progress)); cursor: pointer; }
.track::-webkit-slider-thumb { appearance: none; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); }
.wave { position: relative; display: flex; align-items: center; justify-content: space-between; height: 50px; gap: 1.5px; }
.wave i { background: var(--accent); border-radius: 2px; flex: 1; opacity: .68; }
.wave .played { opacity: 1; }
.wave input { cursor: pointer; position: absolute; inset: 0; width: 100%; opacity: 0; }
.audio-format { font-size: 12px; color: var(--muted); }
.wave:has(input:focus-visible) { outline: 1px solid var(--accent); outline-offset: 2px; border-radius: 3px; }
</style>
