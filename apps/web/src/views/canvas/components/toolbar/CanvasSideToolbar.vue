<script setup lang="ts">
import { canvasFeatures } from '@/constants/canvasFeatures'
import { t } from '@/locales'
import {
  TextOutline,
  ImageOutline,
  VideocamOutline,
  GridOutline,
  ScanOutline,
  AlbumsOutline,
  TimeOutline,
  ChatbubbleEllipsesOutline,
  FolderOutline,
  HandLeftOutline,
  NavigateOutline,
  DocumentTextOutline,
  VolumeHighOutline,
  MicOutline,
  ColorWandOutline,
  MusicalNotesOutline,
  ShapesOutline,
  LayersOutline,
} from '@vicons/ionicons5'

const props = defineProps<{
  isPanMode: boolean
  spacePressed: boolean
  layerPanelVisible?: boolean
}>()

const emit = defineEmits<{
  (e: 'add-text'): void
  (e: 'add-video-to-text'): void
  (e: 'add-image-to-text'): void
  (e: 'add-audio-to-text'): void
  (e: 'add-note'): void
  (e: 'add-image'): void
  (e: 'add-video'): void
  (e: 'add-video-hd'): void
  (e: 'show-dev-tip', message: string): void
  (e: 'add-music'): void
  (e: 'open-template-gallery'): void
  (e: 'open-asset-manager'): void
  (e: 'open-history-manager'): void
  (e: 'add-comment'): void
  (e: 'toggle-pan-mode'): void
  (e: 'toggle-layer-panel'): void
}>()
</script>

<template>
  <div class="canvas-toolbar-left absolute top-1/2 left-3 -translate-y-1/2 z-[10000] flex flex-col gap-2 pointer-events-auto bg-white/70 dark:bg-[#111]/70 backdrop-blur-md border border-[#e5e7eb]/60 dark:border-[#333]/60 rounded-full shadow-lg px-2 py-2">
    <n-popover placement="right-start" trigger="hover" :show-arrow="false" style="padding: 0; background: transparent; box-shadow: none;" raw>
      <template #trigger>
        <div class="py-1">
          <n-button quaternary circle>
            <n-icon size="20"><TextOutline /></n-icon>
          </n-button>
        </div>
      </template>
      <div class="flex flex-col gap-1 p-2 bg-white/90 dark:bg-[#181818]/90 backdrop-blur-md rounded-xl shadow-xl ml-4 min-w-[140px]">
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-text')">
          <n-icon size="16"><DocumentTextOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.generateText') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-video-to-text')">
          <n-icon size="16"><VideocamOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.videoToText') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-image-to-text')">
          <n-icon size="16"><ImageOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.imageToText') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-audio-to-text')">
          <n-icon size="16"><MicOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.audioToText') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-note')">
          <n-icon size="16"><AlbumsOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.note') }}</span>
        </div>
      </div>
    </n-popover>

    <n-popover placement="right-start" trigger="hover" :show-arrow="false" style="padding: 0; background: transparent; box-shadow: none;" raw>
      <template #trigger>
        <div class="py-1">
          <n-button quaternary circle>
            <n-icon size="20"><ImageOutline /></n-icon>
          </n-button>
        </div>
      </template>
      <div class="flex flex-col gap-1 p-2 bg-white/90 dark:bg-[#181818]/90 backdrop-blur-md rounded-xl shadow-xl ml-4 min-w-[140px]">
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-image')">
          <n-icon size="16"><ImageOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.generateImage') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-image')">
          <n-icon size="16"><ScanOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.hdImage') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-image')">
          <n-icon size="16"><ShapesOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.segment') }}</span>
        </div>
      </div>
    </n-popover>

    <n-popover placement="right-start" trigger="hover" :show-arrow="false" style="padding: 0; background: transparent; box-shadow: none;" raw>
      <template #trigger>
        <div class="py-1">
          <n-button quaternary circle>
            <n-icon size="20"><VideocamOutline /></n-icon>
          </n-button>
        </div>
      </template>
      <div class="flex flex-col gap-1 p-2 bg-white/90 dark:bg-[#181818]/90 backdrop-blur-md rounded-xl shadow-xl ml-4 min-w-[160px]">
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-video')">
          <n-icon size="16"><VideocamOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.generateVideo') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-video-hd')">
          <n-icon size="16"><ScanOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.hdVideo') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('show-dev-tip', t('canvas.leftToolbar.videoCompose'))">
          <n-icon size="16"><ColorWandOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.videoCompose') }}</span>
        </div>
      </div>
    </n-popover>

    <n-popover placement="right-start" trigger="hover" :show-arrow="false" style="padding: 0; background: transparent; box-shadow: none;" raw>
      <template #trigger>
        <div class="py-1">
          <n-button quaternary circle>
            <n-icon size="20"><MusicalNotesOutline /></n-icon>
          </n-button>
        </div>
      </template>
      <div class="flex flex-col gap-1 p-2 bg-white/90 dark:bg-[#181818]/90 backdrop-blur-md rounded-xl shadow-xl ml-4 min-w-[160px]">
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('show-dev-tip', '音频克隆')">
          <n-icon size="16"><ChatbubbleEllipsesOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.audioClone') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('show-dev-tip', t('canvas.leftToolbar.audioCompose'))">
          <n-icon size="16"><VolumeHighOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.audioCompose') }}</span>
        </div>
        <div class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition-colors" @click="emit('add-music')">
          <n-icon size="16"><MusicalNotesOutline /></n-icon>
          <span class="text-sm font-medium">{{ t('canvas.leftToolbar.generateMusic') }}</span>
        </div>
      </div>
    </n-popover>

    <n-tooltip placement="right">
      <template #trigger>
        <n-button quaternary circle @click="emit('open-template-gallery')">
          <n-icon size="20"><GridOutline /></n-icon>
        </n-button>
      </template>
      {{ t('canvas.leftToolbar.template') }}
    </n-tooltip>

    <div class="h-px my-1 bg-[#e5e7eb] dark:bg-[#353944] opacity-70"></div>

    <n-tooltip placement="right">
      <template #trigger>
        <n-button quaternary circle @click="emit('open-asset-manager')">
          <n-icon size="20"><FolderOutline /></n-icon>
        </n-button>
      </template>
      {{ t('canvas.leftToolbar.asset') }}
    </n-tooltip>

    <n-tooltip placement="right">
      <template #trigger>
        <n-button quaternary circle @click="emit('open-history-manager')">
          <n-icon size="20"><TimeOutline /></n-icon>
        </n-button>
      </template>
      {{ t('canvas.leftToolbar.history') }}
    </n-tooltip>

    <n-tooltip v-if="canvasFeatures.commentEntries" placement="right">
      <template #trigger>
        <n-button quaternary circle @click="emit('add-comment')">
          <n-icon size="20"><ChatbubbleEllipsesOutline /></n-icon>
        </n-button>
      </template>
      {{ t('canvas.leftToolbar.comments') }}
    </n-tooltip>

    <n-tooltip placement="right">
      <template #trigger>
        <n-button
          quaternary
          circle
          @click="emit('toggle-layer-panel')"
          :class="{'!bg-[#edcf83]/20 text-[#edcf83]': props.layerPanelVisible}"
        >
          <n-icon size="20"><LayersOutline /></n-icon>
        </n-button>
      </template>
      图层
    </n-tooltip>

    <n-tooltip placement="right">
      <template #trigger>
        <n-button
          tertiary
          circle
          class="transition-colors"
          :class="{'!bg-[#edcf83]/20 text-[#edcf83]': props.isPanMode}"
          @click="emit('toggle-pan-mode')"
        >
          <n-icon size="20">
            <HandLeftOutline v-if="props.isPanMode || props.spacePressed" />
            <NavigateOutline v-else class="transform -rotate-90" />
          </n-icon>
        </n-button>
      </template>
      {{ props.isPanMode ? t('canvas.leftToolbar.panMode') : t('canvas.leftToolbar.selectMode') }}
    </n-tooltip>
  </div>
</template>
