<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { readAudioWaveform } from '@/views/canvas/composables/utils/audioWaveform'
import Icon from '../CreativeIcon.vue'
import { recordingFile } from './assetReferences'
import type { AgentAsset } from './types'
import { useAudioPreview } from './useAudioPreview'

const props = defineProps<{ asset: AgentAsset; active?: string }>()
const emit = defineEmits<{ play: []; duration: [seconds: number] }>()
const panel = ref<HTMLElement>()
const player = ref<HTMLAudioElement>()
const { src, playing, failed, onError, retry } = useAudioPreview(() => props.asset, panel)
const url = computed(() => props.asset.dataUrl || src.value)
const duration = ref(0)
const elapsed = ref(0)
const peaks = ref<number[]>([])
const progress = computed(() => duration.value ? elapsed.value / duration.value : 0)
const time = computed(() => {
  if (!duration.value) return '--:--'
  const seconds = Math.floor(playing.value || elapsed.value > 0 ? elapsed.value : duration.value)
  return [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':')
})
async function metadata() {
  const seconds = player.value?.duration
  if (!seconds || !Number.isFinite(seconds) || duration.value === seconds) return
  duration.value = seconds
  emit('duration', seconds)
  if (props.asset.dataUrl && seconds <= 300 && props.asset.dataUrl.length < 16 * 1024 * 1024)
    peaks.value = await readAudioWaveform(recordingFile(props.asset), seconds)
}
async function toggle() {
  const audio = player.value
  if (!audio) return
  if (!audio.paused) return audio.pause()
  if (failed.value) {
    if (!url.value) return retry()
    failed.value = false
    audio.load()
  }
  try { await audio.play() }
  catch (error) { if ((error as Error).name !== 'AbortError') failed.value = true }
}
function seek(event: Event) {
  if (player.value && duration.value) player.value.currentTime = (event.target as HTMLInputElement).valueAsNumber
}
function stop() {
  if (playing.value) player.value?.pause()
}
watch(() => props.active, id => { if (id !== props.asset.id) stop() })
onBeforeUnmount(stop)
</script>

<template>
  <div ref="panel" class="speech-track">
    <audio ref="player" :src="url" preload="metadata" @loadedmetadata="metadata" @durationchange="metadata"
      @timeupdate="elapsed = player?.currentTime || 0" @play="playing = true; emit('play')" @pause="playing = false"
      @ended="elapsed = 0" @error="onError(); if (url) failed = true" />
    <button class="play" :aria-label="(playing ? '暂停 ' : '试听 ') + asset.name" :disabled="!url && !failed" @click="toggle">
      <Icon v-if="failed" icon="refresh" />
      <svg v-else width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path :d="playing ? 'M3 2h4v12H3zm6 0h4v12H9z' : 'M4 2 14 8 4 14z'" />
      </svg>
    </button>
    <strong :title="asset.name">{{ asset.name }}</strong>
    <span v-if="failed" class="failure">试听失败，请重试</span>
    <div v-else class="wave">
      <i v-for="(peak, i) in peaks" :key="i" :class="{ played: i < progress * peaks.length }" :style="{ height: Math.max(8, peak) + '%' }" />
      <input type="range" :aria-label="asset.name + ' 播放进度'" min="0" step="0.01" :max="duration" :disabled="!duration"
        :value="elapsed" :class="{ overlay: peaks.length }" @input="seek" />
    </div>
    <time>{{ time }}</time>
    <div class="tools"><slot /></div>
  </div>
</template>

<style scoped>
.speech-track {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 10px 0;
  border: 1px solid var(--setup-edge);
  padding: 12px;
  border-radius: 9px;
  background: var(--cc-surface);
}
.play {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  color: #251f13;
  background: var(--cc-gold);
  border-radius: 50%;
}
.play:enabled:hover { background: #f9db91; }
strong { max-width: 32%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wave { display: flex; position: relative; flex: 1; min-width: 0; align-items: center; justify-content: space-between; height: 27px; }
.wave i { width: 2px; background: var(--setup-muted); border-radius: 1px; }
.wave .played { background: var(--cc-accent); }
input { width: 100%; height: 100%; margin: 0; accent-color: var(--cc-accent); cursor: pointer; }
input.overlay { position: absolute; inset: 0; opacity: 0; }
.wave:focus-within { outline: 2px solid var(--cc-accent); outline-offset: 2px; }
.failure { flex: 1; color: var(--cc-accent); }
time { color: var(--setup-muted); font-variant-numeric: tabular-nums; }
.tools { display: flex; margin-left: auto; }
@media (max-width: 560px) {
  .speech-track { flex-wrap: wrap; gap: 6px; padding: 9px; }
  .wave, .failure { order: 2; flex-basis: 100%; }
  strong { flex: 1; max-width: none; }
}
</style>
