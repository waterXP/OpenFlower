<script setup lang="ts">
import { Handle, Position } from '@vue-flow/core'
import { NodeResizer } from '@vue-flow/node-resizer'
import CanvasAudioCard from './CanvasAudioCard.vue'
import CanvasNodeToolbar from '../toolbar/CanvasNodeToolbar.vue'
import { NTooltip } from 'naive-ui'
import { ref, computed } from 'vue'
import { t } from '@/locales'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
const props = defineProps<{ id: string; data: any; selected: boolean; editable: boolean; canEdit?: boolean; voicePending?: boolean; registerNodeEl?: (id: string, el: Element | null) => void }>()
const emit = defineEmits<{ (e: 'start-edit-title'): void; (e: 'commit-edit-title', ev: FocusEvent): void; (e: 'upload-audio', ev: Event): void; (e: 'connect-start'): void; (e: 'connect-start-left'): void; (e: 'delete-node'): void }>()
const audioRefs = ref<Record<number, HTMLAudioElement | null>>({})
const audioControlsVisible = ref<Record<number, boolean>>({})
const fileInput = ref<HTMLInputElement | null>(null)
const visibleTrackUrls = computed<string[]>(() => {
  const urls = props.data?.musicGenInfo?.musicUrls
  return Array.isArray(urls) ? urls.slice(0, 2) : []
})
function coverSrc(index: number) {
  const info = props.data?.musicGenInfo
  return previewMediaUrl(info?.imageUrls?.length ? info.imageUrls[index] : info?.imageUrl)
}
function audioSrc(url?: string) {
  return previewMediaUrl(String(url || '').replace(/`/g, '').trim())
}
const hasAudio = computed(() => {
  const data: any = props.data || {}
  const info: any = data.musicGenInfo || {}
  const urls = Array.isArray(info.musicUrls) ? info.musicUrls : []
  return !!(info.musicUrl || urls.length || data.content)
})
function setAudioRef(i: number, el: HTMLAudioElement | null) { audioRefs.value[i] = el }
function play(i: number) { const a = audioRefs.value[i]; a && a.play?.() }
function showControls(i: number) { audioControlsVisible.value[i] = true }
function hideControls(i: number) { audioControlsVisible.value[i] = false }
const compact = computed(() => {
  const info = props.data?.musicGenInfo || {}
  return !!props.data?.voiceInfo || (!info.runId && !info.imageUrl && !info.imageUrls?.length && visibleTrackUrls.value.length <= 1)
})
const nodeTitle = computed(() => {
  const title = props.data?.title || ''
  if (!props.editable && compact.value && !props.data?.voiceInfo && title === props.data?.musicGenInfo?.name) {
    return t('canvas.leftToolbar.audioNode')
  }
  return title
})
function triggerAudioUpload() {
  if (props.canEdit && !props.data.voiceInfo && !props.data.isLoading) fileInput.value?.click()
}
</script>

<template>
  <div class="group node-card relative w-full min-h-[120px] h-full box-border bg-white dark:bg-[#181818] border rounded-lg shadow-md hover:shadow-lg p-0 flex flex-col gap-0 transition-shadow duration-200"
    :class="[selected ? 'border-[#666666] shadow-[0_0_10px_rgba(102,102,102,0.3)]' : 'border-[#e5e7eb] dark:border-[#333]']">
    <input v-if="canEdit && !data.voiceInfo" ref="fileInput" type="file" accept="audio/*" class="hidden" @change="(e)=>emit('upload-audio', e)" />
    <CanvasNodeToolbar v-if="selected && canEdit">
        <NTooltip v-if="!compact" trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer" @click.stop="triggerAudioUpload">
              <SvgIcon icon="solar:upload-linear" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.upload') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="p-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 text-red-500 transition-colors cursor-pointer" @click.stop="emit('delete-node')">
              <SvgIcon icon="solar:trash-bin-trash-linear" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.delete') }}
        </NTooltip>
    </CanvasNodeToolbar>
    <NodeResizer v-if="selected && canEdit" class="node-resizer" :min-width="compact ? 192 : 160" :min-height="compact ? 158 : 60" />
    <Handle type="target" :position="Position.Left" @mousedown="emit('connect-start-left')" />
    <div
      class="node-title-gray absolute -top-5 left-[5px] text-gray-400 dark:text-gray-300 text-[12px] outline-none cursor-text"
      :contenteditable="editable"
      @mousedown.stop
      @click="canEdit && emit('start-edit-title')"
      @blur="(e)=>emit('commit-edit-title', e)"
    >{{ nodeTitle }}</div>
    <div class="node-content flex items-center justify-center relative w-full h-full" @dblclick="!hasAudio && triggerAudioUpload()">
      <CanvasAudioCard v-if="compact" :data="data" :src="audioSrc(data.musicGenInfo?.musicUrl || visibleTrackUrls[0] || data.content)"
        :can-edit="!!canEdit" :busy="voicePending" @upload="triggerAudioUpload" />
      <div v-else class="flex items-center justify-center w-full h-full p-2">
        <template v-if="((data || {}).musicGenInfo?.musicUrls && (data || {}).musicGenInfo?.musicUrls.length) || (data || {}).musicGenInfo?.musicUrl">
          <template v-if="(((data || {}).musicGenInfo?.musicUrls || []).length) <= 1">
            <div class="relative w-full h-[200px] rounded-lg overflow-hidden border border-black/5 dark:border-white/10 group/item" @mouseenter="showControls(0)" @mouseleave="hideControls(0)">
              <template v-if="(((data || {}).musicGenInfo?.imageUrls || []).length) || (data || {}).musicGenInfo?.imageUrl">
                <img :src="coverSrc(0)" class="w-full h-full object-cover" />
                <div class="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group/item:hover:opacity-100 transition-opacity">
                </div>
              </template>
              <template v-else>
                <div class="absolute inset-0 bg-gradient-to-br from-blue-500/20 via-purple-500/20 to-pink-500/20"></div>
                <div class="absolute inset-0 flex items-center justify-center">
                  <button class="w-12 h-12 rounded-full bg-white/90 text-black flex items-center justify-center shadow" @click.stop="play(0)">
                    <SvgIcon icon="mdi:play" class="w-6 h-6" />
                  </button>
                </div>
              </template>
              <div class="absolute left-2 right-2 bottom-2 z-30" v-show="audioControlsVisible[0]">
                <audio :src="audioSrc(data.musicGenInfo.musicUrl || visibleTrackUrls[0])" :ref="(el:any)=>setAudioRef(0, el)" controls class="w-full rounded bg-black/30"></audio>
              </div>
            </div>
          </template>
          <template v-else>
            <div class="flex flex-col gap-2 w-full">
              <div v-for="(u,i) in visibleTrackUrls" :key="String(u)+i" class="relative w-full h-[200px] rounded-lg overflow-hidden border border-black/5 dark:border-white/10 group/item" @mouseenter="showControls(i)" @mouseleave="hideControls(i)">
                <template v-if="(((data || {}).musicGenInfo?.imageUrls || []).length) || (data || {}).musicGenInfo?.imageUrl">
                  <img :src="coverSrc(i)" class="w-full h-full object-cover" />
                </template>
                <template v-else>
                  <div class="absolute inset-0 bg-gradient-to-br from-gray-200 to-gray-300 dark:from-[#2a2a2a] dark:to-[#333]"></div>
                  <div class="absolute inset-0 flex items-center justify-center">
                    <SvgIcon icon="mdi:music-note-outline" class="w-14 h-14 text-gray-500 dark:text-gray-400" />
                  </div>
                </template>

                <div class="absolute left-2 right-2 bottom-2 z-30" v-show="audioControlsVisible[i]">
                  <audio :src="audioSrc(u)" :ref="(el:any)=>setAudioRef(i, el)" controls class="w-full rounded bg-black/30"></audio>
                </div>
              </div>
            </div>
          </template>
        </template>
        <template v-else>
          <div class="relative w-full h-[220px] rounded-lg overflow-hidden border border-black/5 dark:border-white/10">
            <div class="absolute inset-0 bg-gradient-to-br from-gray-200 to-gray-300 dark:from-[#2a2a2a] dark:to-[#333]"></div>
            <div class="absolute inset-0 flex items-center justify-center">
              <SvgIcon icon="mdi:music-note-outline" class="w-14 h-14 text-gray-500 dark:text-gray-400" />
            </div>
          </div>
        </template>
      </div>
      <div v-if="(data || {}).isLoading" class="glass-gradient">
        <div class="absolute inset-0 flex items-center justify-center">
          <div class="text-white text-[18px] font-semibold">
            <span v-if="(data || {}).progress !== undefined">{{ t('canvas.nodes.generatingPercent', { n: (data || {}).progress }) }}</span>
            <span v-else>{{ t('canvas.nodes.generating') }}</span>
          </div>
        </div>
        <div class="beam-loading"></div>
      </div>
      <div v-else-if="(data || {}).error && !(data || {}).isLoading && !hasAudio" class="glass-gradient">
        <div class="absolute inset-0 flex items-center justify-center">
          <div class="text-white text-[14px] font-semibold px-4 text-center">{{ (data || {}).error.message || '生成失败，请重试' }}</div>
        </div>
      </div>
    </div>
    <Handle type="source" :position="Position.Right" @mousedown="emit('connect-start')" />
  </div>
</template>
