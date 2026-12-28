<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { modelDisplayName } from '@/utils/modelDisplayName'
import type { ModelDisplayConfig } from '@/api/modelDisplayConfig'
import { formatDate } from '@/utils/date'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { downloadVideoLastFrame, normalizeVideoLastFrameUrl } from '../videoLastFrame'
import { getSeedanceDraftEligibility, readSeedanceDraftTask } from '../seedanceDraft'

type VideoCreation = lumaVideo.lumaInfo & {
  catalogModel?: string
  model?: string
  cnPrompt?: string
}

const props = defineProps<{
  item: VideoCreation
  models?: Pick<ModelDisplayConfig, 'model' | 'displayName' | 'capabilities'>[]
  progress?: number
  finalizingDraft?: boolean
}>()

const emit = defineEmits<{
  (event: 'delete'): void
  (event: 'finalize-draft'): void
}>()

const now = ref(Date.now())
let expiryTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => { expiryTimer = setInterval(() => { now.value = Date.now() }, 60_000) })
onUnmounted(() => { if (expiryTimer) clearInterval(expiryTimer) })
const draftTask = computed(() => readSeedanceDraftTask(props.item))
const draftEligibility = computed(() => getSeedanceDraftEligibility(draftTask.value, now.value))
const finalizeDraft = () => {
  if (!props.finalizingDraft && getSeedanceDraftEligibility(draftTask.value).allowed) emit('finalize-draft')
}

const lastFrameUrl = computed(() => previewMediaUrl(normalizeVideoLastFrameUrl((props.item.video_info as any)?.last_frame_url)))
const prompt = computed(() => props.item.cnPrompt || props.item.user_prompt || '未命名视频')
const modelName = computed(() => {
  const { catalogModel, model, mode } = props.item
  const id = catalogModel || model || mode || 'AI Video'
  const config = props.models?.find(row => row.model === id)
    ?? props.models?.find(row => row.capabilities?.runtimeModel === id)
  return modelDisplayName(id, config?.displayName)
})
const detail = computed(() => {
  if (props.item.status === 'failed') return '生成失败'
  if (props.item.status === 'pending') return '排队中'
  if (props.item.status === 'processing') return '生成中'
  return modelName.value
})
const createdTime = computed(() => formatDate(props.item.createdAt, 'MM-dd HH:mm'))
const statusLabel = computed(() => props.item.status === 'completed' ? modelName.value : ({
  processing: '生成中',
  pending: '排队中',
  failed: '失败',
})[props.item.status])

const showFirstFrame = (event: Event) => {
  const video = event.currentTarget as HTMLVideoElement
  if (video.currentTime === 0 && Number.isFinite(video.duration) && video.duration > 0)
    video.currentTime = Math.min(0.01, video.duration)
}

const playVideo = (event: MouseEvent) => {
  const video = event.currentTarget as HTMLVideoElement
  video.controls = true
  video.muted = false
  video.volume = 1
  void video.play().catch(() => undefined)
}

const pauseVideo = (event: MouseEvent) => {
  const video = event.currentTarget as HTMLVideoElement
  video.pause()
  video.currentTime = 0
  video.controls = false
}

const toggleVideo = (event: MouseEvent) => {
  const video = event.currentTarget as HTMLVideoElement
  if (video.paused)
    void video.play().catch(() => undefined)
  else
    video.pause()
}
</script>

<template>
  <article class="creation-video-card" :class="`is-${item.status}`">
    <div class="creation-video-card__media">
      <video
        v-if="item.status === 'completed' && item.video_url"
        :src="previewMediaUrl(item.video_url)"
        :poster="previewMediaUrl(item.cover_url || undefined)"
        preload="auto"
        loop
        playsinline
        @loadeddata="showFirstFrame"
        @mouseenter="playVideo"
        @mouseleave="pauseVideo"
        @click="toggleVideo"
      />

      <div v-else-if="item.status === 'failed'" class="creation-video-card__state creation-video-card__state--failed">
        <SvgIcon icon="tabler:video-off" />
        <span>生成失败</span>
      </div>

      <div v-else class="creation-video-card__state">
        <SvgIcon icon="svg-spinners:ring-resize" />
        <span>{{ progress !== undefined ? `${progress}%` : detail }}</span>
      </div>
    </div>

    <div class="creation-video-card__info">
      <div class="creation-video-card__copy">
        <div class="creation-video-card__heading">
          <span class="creation-video-card__status" :class="`is-${item.status}`">{{ statusLabel }}</span>
          <strong :title="prompt">{{ prompt }}</strong>
        </div>
        <div class="creation-video-card__meta">
          <span><SvgIcon icon="tabler:clock" />{{ createdTime }}</span>
          <span v-if="draftTask.draft">480p 草稿</span>
          <span v-else-if="item.video_info?.draft_task_id">1080p 正式视频</span>
          <span v-if="item.aspect_ratio"><SvgIcon icon="tabler:aspect-ratio" />{{ item.aspect_ratio }}</span>
        </div>
      </div>
      <button
        v-if="draftTask.draft && item.status === 'completed'"
        type="button"
        class="creation-video-card__finalize"
        :disabled="finalizingDraft || !draftEligibility.allowed"
        :title="draftEligibility.reason || '使用此草稿生成独立的 1080p 正式视频；草稿与正式视频分别计费，需保持相同模型及 API 账号'"
        @click.stop="finalizeDraft"
      >{{ finalizingDraft ? '提交中…' : draftEligibility.allowed ? '生成 1080p 正式视频' : '草稿不可转正式' }}</button>
      <div v-if="item.status === 'completed' && lastFrameUrl" class="creation-video-card__last-frame" title="上游尾帧链接有效期为 24 小时，请及时保存">
        <a :href="lastFrameUrl" target="_blank" rel="noopener noreferrer" @click.stop>查看尾帧</a>
        <button type="button" @click.stop="downloadVideoLastFrame(lastFrameUrl)">下载尾帧</button>
      </div>
      <n-popconfirm v-if="item.status === 'completed' || item.status === 'failed'" @positive-click="emit('delete')">
        <template #trigger>
          <button type="button" class="creation-video-card__delete" title="删除视频">
            <SvgIcon icon="tabler:trash" />
          </button>
        </template>
        确认删除这条视频创作吗？
      </n-popconfirm>
    </div>
  </article>
</template>

<style scoped>
.creation-video-card { overflow: hidden; border-radius: 8px; background: #0d0d0d; transition: background 160ms ease; }
.creation-video-card__media { position: relative; overflow: hidden; aspect-ratio: 16 / 9; background: #080808; }
.creation-video-card video { display: block; width: 100%; height: 100%; object-fit: cover; background: #050505; cursor: pointer; transition: filter 180ms ease; }
.creation-video-card video:hover { filter: brightness(1.04); }
.creation-video-card__state { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 10px; color: #edcf83; background: #0c0c0c; font-size: 28px; }
.creation-video-card__state span { color: #777; font-size: 10px; }
.creation-video-card__state--failed { color: #ff7066; }
.creation-video-card__info { display: flex; min-height: 58px; min-width: 0; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 10px 9px; border-top: 1px solid rgba(255,255,255,.055); }
.creation-video-card__copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 6px; }
.creation-video-card__heading { display: flex; min-width: 0; align-items: center; gap: 7px; }
.creation-video-card__heading strong { overflow: hidden; color: #cfcfcd; font-size: 10px; font-weight: 550; text-overflow: ellipsis; white-space: nowrap; }
.creation-video-card__status { flex: 0 0 auto; padding: 2px 5px; border-radius: 3px; color: #0a0a0a; background: #edcf83; font-size: 7px; font-weight: 750; }
.creation-video-card__status.is-failed { color: #ff827a; background: rgba(255,112,102,.12); }
.creation-video-card__status.is-processing,.creation-video-card__status.is-pending { color: #edcf83; background: rgba(237,207,131,.09); }
.creation-video-card__meta { display: flex; min-width: 0; align-items: center; gap: 11px; color: #5e5e5e; font-size: 8px; }
.creation-video-card__meta span { display: inline-flex; min-width: 0; align-items: center; gap: 4px; white-space: nowrap; }
.creation-video-card__meta svg { flex: 0 0 auto; font-size: 10px; }
.creation-video-card__last-frame { display: flex; flex: 0 0 auto; flex-direction: column; gap: 5px; font-size: 10px; color: #edcf83; }
.creation-video-card__last-frame a, .creation-video-card__last-frame button { color: inherit; cursor: pointer; white-space: nowrap; background: transparent; border: 0; padding: 0; text-align: left; }
.creation-video-card__last-frame a:hover, .creation-video-card__last-frame button:hover { text-decoration: underline; }
.creation-video-card__finalize { flex: 0 0 auto; max-width: 135px; padding: 7px 9px; border: 1px solid rgba(237,207,131,.3); border-radius: 6px; color: #edcf83; background: rgba(237,207,131,.08); font-size: 10px; cursor: pointer; }
.creation-video-card__finalize:disabled { color: #777; border-color: rgba(255,255,255,.1); cursor: not-allowed; }
.creation-video-card__delete { display: grid; flex: 0 0 auto; width: 30px; height: 30px; place-items: center; border: 1px solid rgba(255,255,255,.07); border-radius: 6px; color: #666; background: #181818; cursor: pointer; opacity: 0; transform: translateX(5px); transition: opacity 160ms ease, transform 160ms ease, color 160ms ease, border-color 160ms ease; }
.creation-video-card:hover .creation-video-card__delete { opacity: 1; transform: translateX(0); }
.creation-video-card__delete:hover { border-color: rgba(255,112,102,.34); color: #ff827a; }
@media (max-width: 720px) {
  .creation-video-card { border-radius: 6px; }
  .creation-video-card__delete { opacity: 1; transform: none; }
}
</style>
