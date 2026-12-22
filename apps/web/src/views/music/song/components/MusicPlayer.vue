<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SvgIcon } from '@/components/common'

const props = defineProps<{
  currentMusic: Tp.MusicInfo | null
  musicList: Tp.MusicInfo[]
}>()

const emit = defineEmits<{
  (event: 'changeMusic', music: Tp.MusicInfo): void
  (event: 'showLyrics', music: Tp.MusicInfo): void
}>()

const audioRef = ref<HTMLAudioElement | null>(null)
const isPlaying = ref(false)
const currentTime = ref(0)
const duration = ref(0)
const volume = ref(0.7)

const formatTime = (time: number) => {
  if (!Number.isFinite(time)) return '00:00'
  const minutes = Math.floor(time / 60)
  const seconds = Math.floor(time % 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

const formattedCurrentTime = computed(() => formatTime(currentTime.value))
const formattedDuration = computed(() => formatTime(duration.value))
const progressPercentage = computed(() => duration.value ? (currentTime.value / duration.value) * 100 : 0)
const volumeIcon = computed(() => {
  if (volume.value === 0) return 'mingcute:volume-mute-line'
  if (volume.value < 0.5) return 'mingcute:volume-low-line'
  return 'mingcute:volume-line'
})
const hasLyrics = computed(() => Boolean(
  props.currentMusic &&
  !props.currentMusic.instrumental &&
  (props.currentMusic.lyrics || '').trim()
))

const togglePlay = async () => {
  if (!audioRef.value || !props.currentMusic) return
  if (isPlaying.value) {
    audioRef.value.pause()
    return
  }
  await audioRef.value.play()
}

const changeTrack = (offset: number) => {
  if (!props.currentMusic || !props.musicList.length) return
  const currentIndex = props.musicList.findIndex(item => item.id === props.currentMusic?.id)
  const targetIndex = (currentIndex + offset + props.musicList.length) % props.musicList.length
  emit('changeMusic', props.musicList[targetIndex])
}

const updateProgress = (event: MouseEvent) => {
  if (!audioRef.value || !duration.value) return
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  audioRef.value.currentTime = ((event.clientX - rect.left) / rect.width) * duration.value
}

const updateVolume = (event: Event) => {
  volume.value = Number((event.target as HTMLInputElement).value)
  if (audioRef.value) audioRef.value.volume = volume.value
}

const toggleMute = () => {
  volume.value = volume.value ? 0 : 0.7
  if (audioRef.value) audioRef.value.volume = volume.value
}

const handleTimeUpdate = () => {
  if (audioRef.value) currentTime.value = audioRef.value.currentTime
}
const handleLoadedMetadata = () => {
  if (audioRef.value) duration.value = audioRef.value.duration
}
const handlePlay = () => { isPlaying.value = true }
const handlePause = () => { isPlaying.value = false }
const handleEnded = () => changeTrack(1)

const loadMusic = async (music: Tp.MusicInfo | null) => {
  if (!music) return
  if (!audioRef.value) {
    await nextTick()
  }
  const audio = audioRef.value
  if (!audio) return
  currentTime.value = 0
  duration.value = 0
  isPlaying.value = false
  audio.src = music.musicUrl
  audio.load()
  try {
    await audio.play()
  } catch (error) {
    // Changing tracks or closing the player can interrupt an earlier play request.
    if (error instanceof DOMException && error.name === 'AbortError') return
    isPlaying.value = false
    console.error('Error playing audio:', error)
  }
}

watch(() => props.currentMusic, loadMusic, { flush: 'post' })

onMounted(() => {
  const audio = audioRef.value
  if (!audio) return
  audio.volume = volume.value
  audio.addEventListener('timeupdate', handleTimeUpdate)
  audio.addEventListener('loadedmetadata', handleLoadedMetadata)
  audio.addEventListener('play', handlePlay)
  audio.addEventListener('pause', handlePause)
  audio.addEventListener('ended', handleEnded)
  // The first prop update can happen before this component is mounted.
  void loadMusic(props.currentMusic)
})

onBeforeUnmount(() => {
  const audio = audioRef.value
  if (!audio) return
  audio.pause()
  audio.removeEventListener('timeupdate', handleTimeUpdate)
  audio.removeEventListener('loadedmetadata', handleLoadedMetadata)
  audio.removeEventListener('play', handlePlay)
  audio.removeEventListener('pause', handlePause)
  audio.removeEventListener('ended', handleEnded)
})
</script>

<template>
  <div class="compact-player">
    <audio ref="audioRef" />

    <div class="compact-player__track">
      <img v-if="currentMusic?.imageUrl" :src="currentMusic.imageUrl" alt="" />
      <div v-else class="compact-player__cover-placeholder">
        <SvgIcon icon="mingcute:music-line" />
      </div>
      <div class="compact-player__info">
        <strong>{{ currentMusic?.title || '无标题' }}</strong>
        <span>{{ currentMusic?.categoryName || currentMusic?.songMood || '音乐作品' }}</span>
      </div>
    </div>

    <div class="compact-player__center">
      <div class="compact-player__controls">
        <button type="button" aria-label="上一首" @click="changeTrack(-1)">
          <SvgIcon icon="mingcute:skip-previous-fill" />
        </button>
        <button type="button" class="compact-player__play" :aria-label="isPlaying ? '暂停' : '播放'" @click="togglePlay">
          <SvgIcon :icon="isPlaying ? 'mingcute:pause-fill' : 'mingcute:play-fill'" />
        </button>
        <button type="button" aria-label="下一首" @click="changeTrack(1)">
          <SvgIcon icon="mingcute:skip-forward-fill" />
        </button>
      </div>
      <div class="compact-player__timeline">
        <span>{{ formattedCurrentTime }}</span>
        <button type="button" class="compact-player__progress" aria-label="播放进度" @click="updateProgress">
          <i :style="{ width: `${progressPercentage}%` }" />
        </button>
        <span>{{ formattedDuration }}</span>
      </div>
    </div>

    <div class="compact-player__volume">
      <button
        v-if="hasLyrics && currentMusic"
        type="button"
        class="compact-player__lyrics"
        aria-label="查看歌词"
        @click="emit('showLyrics', currentMusic)"
      >
        <SvgIcon icon="tabler:microphone-2" />
        <span>歌词</span>
      </button>
      <button type="button" aria-label="静音" @click="toggleMute">
        <SvgIcon :icon="volumeIcon" />
      </button>
      <input type="range" min="0" max="1" step="0.01" :value="volume" aria-label="音量" @input="updateVolume" />
    </div>
  </div>
</template>

<style scoped>
.compact-player {
  display: grid;
  grid-template-columns: minmax(150px, 1fr) minmax(260px, 1.5fr) minmax(100px, .6fr);
  min-height: 72px;
  align-items: center;
  gap: 18px;
  padding: 10px 18px;
  border: 1px solid rgba(255,255,255,.1);
  border-radius: 14px;
  color: #fff;
  background: rgba(24,24,24,.96);
  box-shadow: 0 12px 36px rgba(0,0,0,.42);
  backdrop-filter: blur(16px);
}
.compact-player audio { display: none; }
.compact-player__track { display: flex; min-width: 0; align-items: center; gap: 10px; }
.compact-player__track img,
.compact-player__cover-placeholder { width: 46px; height: 46px; flex: 0 0 46px; border-radius: 8px; object-fit: cover; }
.compact-player__cover-placeholder { display: flex; align-items: center; justify-content: center; color: #777; background: #292929; }
.compact-player__info { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.compact-player__info strong,
.compact-player__info span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.compact-player__info strong { color: #f5f5f5; font-size: 13px; font-weight: 650; }
.compact-player__info span { color: #757575; font-size: 10px; }
.compact-player__center { min-width: 0; }
.compact-player__controls { display: flex; align-items: center; justify-content: center; gap: 14px; }
.compact-player button { display: inline-flex; align-items: center; justify-content: center; border: 0; color: #9b9b9b; background: transparent; cursor: pointer; }
.compact-player button:hover { color: #fff; }
.compact-player__controls button { width: 28px; height: 28px; font-size: 18px; }
.compact-player__controls .compact-player__play { width: 34px; height: 34px; border-radius: 50%; color: #111; background: #edcf83; font-size: 19px; }
.compact-player__timeline { display: grid; grid-template-columns: 34px 1fr 34px; align-items: center; gap: 7px; margin-top: 4px; color: #686868; font-size: 9px; text-align: center; }
.compact-player__progress { position: relative; width: 100%; height: 12px; padding: 0; }
.compact-player__progress::before { position: absolute; right: 0; left: 0; height: 3px; border-radius: 99px; background: #3b3b3b; content: ''; }
.compact-player__progress i { position: absolute; left: 0; height: 3px; border-radius: 99px; background: #edcf83; pointer-events: none; }
.compact-player__volume { display: flex; align-items: center; justify-content: flex-end; gap: 7px; }
.compact-player__volume button { width: 26px; height: 26px; font-size: 17px; }
.compact-player__volume .compact-player__lyrics { width: auto; gap: 5px; padding: 0 8px; border: 1px solid rgba(255,255,255,.08); border-radius: 6px; font-size: 14px; }
.compact-player__lyrics span { font-size: 10px; }
.compact-player__lyrics:hover { border-color: rgba(237,207,131,.35); color: #edcf83; }
.compact-player__volume input { width: 70px; height: 3px; accent-color: #edcf83; cursor: pointer; }

@media (max-width: 760px) {
  .compact-player { grid-template-columns: minmax(0, 1fr) auto; gap: 10px; padding: 9px 11px; border-radius: 12px; }
  .compact-player__track img,
  .compact-player__cover-placeholder { width: 40px; height: 40px; flex-basis: 40px; }
  .compact-player__center { display: flex; flex-direction: row-reverse; align-items: center; gap: 8px; }
  .compact-player__controls { gap: 4px; }
  .compact-player__controls button:not(.compact-player__play),
  .compact-player__timeline span,
  .compact-player__volume { display: none; }
  .compact-player__timeline { display: block; width: 70px; margin: 0; }
}
</style>
