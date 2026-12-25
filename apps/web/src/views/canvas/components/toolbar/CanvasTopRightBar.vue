<script setup lang="ts">
import { useAuthStore } from '@/store'
import { SvgIcon } from '@/components/common'
import { canvasFeatures } from '@/constants/canvasFeatures'
import { t } from '@/locales'
import PublishModal from '../modals/PublishModal.vue'
import type { PublishFormData } from '../modals/PublishModal.vue'

const authStore = useAuthStore()
const props = defineProps<{
  sumMjCount: number | string | null
  teamBalanceInfo: unknown
  powerTooltip: string
  unresolvedCommentCount: number
  commentsVisible: boolean
  isShareView: boolean
  isOwner: boolean
  sharePanelShow: boolean
  teamShareActive: boolean
  sharePreviewLoading: boolean
  publishModalShow: boolean
  publishInitialData: PublishFormData
  previewLink: string
}>()

const emit = defineEmits<{
  (e: 'toggle-comments'): void
  (e: 'update:share-panel-show', value: boolean): void
  (e: 'share-click'): void
  (e: 'update:team-share-active', value: boolean): void
  (e: 'sync-team-share'): void
  (e: 'open-publish'): void
  (e: 'open-publish-template'): void
  (e: 'update:publish-modal-show', value: boolean): void
  (e: 'submit-publish', payload: PublishFormData): void
  (e: 'public-toggle', value: boolean): void
  (e: 'copy-link'): void
}>()
</script>

<template>
  <div class="absolute top-3 right-3 z-[10001] flex items-center gap-3 pointer-events-auto">
    <n-tooltip v-if="!authStore.userInfo?.km && (!props.teamBalanceInfo || canvasFeatures.teamBalance)" display-directive="show" trigger="hover" placement="bottom">
      <template #trigger>
        <div class="p-1 px-2 primaryRadius flex items-center justify-center !h-[32px] bg-white/95 dark:bg-[#181818]/95 border border-[#e5e7eb] dark:border-[#333]">
          <SvgIcon icon="lets-icons:lightning-fill" class="text-[18px]" />
          <span v-if="props.teamBalanceInfo" class="text-xs text-gray-600 dark:text-gray-300 ml-1">{{ t('canvas.toolbar.team') }}</span>
          <span class="font-bold ml-1">{{ props.sumMjCount ? String(props.sumMjCount) : '0' }}</span>
        </div>
      </template>
      {{ props.powerTooltip }}
    </n-tooltip>
    <n-tooltip v-if="canvasFeatures.commentEntries" display-directive="show" trigger="hover" placement="bottom">
      <template #trigger>
        <div
          class="relative p-1 px-2 primaryRadius flex items-center justify-center !h-[32px] bg-white/95 dark:bg-[#181818]/95 border border-[#e5e7eb] dark:border-[#333] cursor-pointer"
          @click="emit('toggle-comments')"
        >
          <SvgIcon icon="mdi:comment-text-outline" />
          <span class="ml-1">{{ t('canvas.toolbar.comments') }}</span>
          <div v-if="props.unresolvedCommentCount > 0" class="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] rounded-full px-1">{{ props.unresolvedCommentCount }}</div>
        </div>
      </template>
      {{ t('canvas.toolbar.showAllComments') }}
    </n-tooltip>

    <n-popover
      v-if="canvasFeatures.shareEntry && !props.isShareView && props.isOwner"
      :show="props.sharePanelShow"
      trigger="click"
      placement="bottom-end"
      @update:show="(v:boolean)=>emit('update:share-panel-show', v)"
    >
      <template #trigger>
        <div
          class="p-1 px-2 primaryRadius flex items-center justify-center !h-[32px] bg-white/95 dark:bg-[#181818]/95 border border-[#e5e7eb] dark:border-[#333] cursor-pointer"
          :class="{ 'text-[#edcf83]': props.teamShareActive }"
          @click="emit('share-click')"
        >
          {{ t('canvas.toolbar.share') }}
        </div>
      </template>
      <div class="w-[400px]">
        <div class="flex items-center justify-between">
          <div class="text-sm font-semibold text-gray-700 dark:text-gray-200">{{ t('canvas.toolbar.teamShare') }}</div>
          <n-switch
            :value="props.teamShareActive"
            @update:value="(v:boolean)=>{ emit('update:team-share-active', v); emit('sync-team-share') }"
          />
        </div>
        <div class="mt-2 text-xs text-gray-600 dark:text-gray-400">{{ t('canvas.toolbar.teamShareDescription') }}</div>

        <div class="mt-3">
          <div class="text-xs text-gray-500 mb-1">{{ t('canvas.toolbar.shareRules') }}</div>
          <div class="text-xs text-gray-700 dark:text-gray-300" v-if="props.teamShareActive">{{ t('canvas.toolbar.shareEnabled') }}</div>
          <div class="text-xs text-gray-700 dark:text-gray-300" v-else>{{ t('canvas.toolbar.shareDisabled') }}</div>
        </div>
        <div class="h-px my-3 bg-[#e5e7eb] dark:bg-[#8c8c8c] opacity-70"></div>
        <div class="mt-4">
          <div class="bg-[#f9fafb] dark:bg-[#262626] rounded-lg p-3 border border-[#e5e7eb] dark:border-[#333]">
            <div class="flex items-center justify-between mb-2">
              <div class="flex items-center gap-2">
                <SvgIcon icon="mingcute:earth-line" class="text-lg text-[#edcf83]" />
                <span class="text-sm font-bold text-gray-800 dark:text-gray-100">{{ t('canvas.toolbar.publishToFeatured') }}</span>
              </div>
              <n-button size="small" type="primary" class="!bg-[#edcf83] !border-[#edcf83] !text-black" @click="emit('open-publish')">
                {{ t('canvas.toolbar.publish') }}
              </n-button>
            </div>
            <div class="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              {{ t('canvas.toolbar.publishDescription') }}
            </div>
          </div>

          <div class="mt-3 bg-[#f9fafb] dark:bg-[#262626] rounded-lg p-3 border border-[#e5e7eb] dark:border-[#333]">
            <div class="flex items-center justify-between mb-2">
              <div class="flex items-center gap-2">
                <SvgIcon icon="mingcute:layout-grid-line" class="text-lg text-[#d7b667]" />
                <span class="text-sm font-bold text-gray-800 dark:text-gray-100">{{ t('canvas.templates.publishToTemplate') }}</span>
              </div>
              <n-button size="small" type="primary" class="!bg-[#d7b667] !border-[#d7b667]" @click="emit('open-publish-template')">
                {{ t('canvas.toolbar.publish') }}
              </n-button>
            </div>
            <div class="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              {{ t('canvas.templates.publishHint') }}
            </div>
          </div>
        </div>
      </div>
    </n-popover>

    <PublishModal
      :show="props.publishModalShow"
      :initial-data="props.publishInitialData"
      :preview-link="props.previewLink"
      :loading="props.sharePreviewLoading"
      @update:show="(v:boolean)=>emit('update:publish-modal-show', v)"
      @submit="(payload: PublishFormData)=>emit('submit-publish', payload)"
      @public-toggle="(v:boolean)=>emit('public-toggle', v)"
      @copy-link="()=>emit('copy-link')"
    />
  </div>
</template>
