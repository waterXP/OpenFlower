<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import PublishModal from '../modals/PublishModal.vue'
import type { PublishFormData } from '../modals/PublishModal.vue'
import type { CanvasSwitcherItem } from '../../utils/projectNavigation'
import UserInfo from '@/layout/components/UserInfo.vue'
import { SvgIcon } from '@/components/common'
import { canvasFeatures } from '@/constants/canvasFeatures'
import { t } from '@/locales'
import { useAuthStore } from '@/store'

const authStore = useAuthStore()

const props = defineProps<{
  title: string
  editing: boolean
  projectId: number | null
  projectName: string
  currentCanvasId: string | null
  canvasSwitcherItems: CanvasSwitcherItem[]
  canvasSwitcherLoading: boolean
  sumMjCount: number | string | null
  teamBalanceInfo: unknown
  powerTooltip: string
  unresolvedCommentCount: number
  commentsVisible: boolean
  agentVisible?: boolean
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
  (e: 'update:title', value: string): void
  (e: 'start-edit'): void
  (e: 'commit-edit', event?: FocusEvent): void
  (e: 'go-projects'): void
  (e: 'go-project'): void
  (e: 'selectCanvas', canvasId: string): void
  (e: 'toggle-comments'): void
  (e: 'toggle-agent'): void
  (e: 'open-history-manager'): void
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
  (e: 'create-canvas'): void
}>()

function blurTitleInput(event: KeyboardEvent) {
  const target = event.target as HTMLInputElement | null
  target?.blur()
}

function getCanvasTitle(item: CanvasSwitcherItem) {
  return String(item.title || t('canvas.leftToolbar.untitledCanvas') || '未命名画布')
}

function selectCanvas(item: CanvasSwitcherItem) {
  const canvasId = String(item.canvasId || '')
  if (!canvasId || canvasId === String(props.currentCanvasId || ''))
    return
  emit('selectCanvas', canvasId)
}
</script>

<template>
  <div class="canvas-topbar pointer-events-auto">
    <div class="canvas-topbar-left">
      <button
        type="button"
        class="topbar-action topbar-clickable canvas-back-button"
        :aria-label="t('canvas.leftToolbar.backToProject')"
        :title="t('canvas.leftToolbar.backToProject')"
        @click.stop="emit('go-project')"
      >
        <SvgIcon icon="mdi:arrow-left" aria-hidden="true" />
      </button>

      <div class="title-status-wrap">
        <div v-if="props.editing" class="title-control is-editing">
          <n-input
            size="small"
            :value="props.title"
            class="title-input"
            @click.stop
            @update:value="(v:string) => emit('update:title', v)"
            @blur="(e: FocusEvent) => emit('commit-edit', e)"
            @keydown.enter.prevent="blurTitleInput"
          />
          <n-tooltip display-directive="show" trigger="hover" placement="bottom">
            <template #trigger>
              <button
                class="title-edit-button is-confirm"
                type="button"
                @mousedown.prevent
                @click.stop="emit('commit-edit')"
              >
                <SvgIcon icon="mdi:check" />
              </button>
            </template>
            {{ t('common.confirm') || '确定' }}
          </n-tooltip>
        </div>

        <n-popover
          v-else-if="!props.isShareView"
          trigger="click"
          placement="bottom-start"
          :show-arrow="false"
          raw
          class="!bg-transparent !p-0 !shadow-none !border-none"
        >
          <template #trigger>
            <div class="title-control title-switcher-control">
              <span class="title-text">{{ props.title }}</span>
              <span class="title-action-group">
                <n-tooltip display-directive="show" trigger="hover" placement="bottom">
                  <template #trigger>
                    <button class="title-edit-button" type="button" @click.stop="emit('start-edit')">
                      <SvgIcon icon="mdi:pencil-outline" />
                    </button>
                  </template>
                  {{ t('canvas.toolbar.rename') || '重命名' }}
                </n-tooltip>
                <button class="canvas-switcher-trigger" type="button" aria-label="切换画布">
                  <SvgIcon icon="mdi:chevron-down" class="canvas-switcher-chevron" />
                </button>
              </span>
            </div>
          </template>

          <div class="canvas-switcher-panel">
            <div class="canvas-switcher-panel-title">
              <span>切换画布</span>
              <button class="canvas-switcher-add-btn" type="button" aria-label="新建画布" @click="emit('create-canvas')">
                <SvgIcon icon="mdi:plus" />
              </button>
            </div>
            <div v-if="props.canvasSwitcherLoading" class="canvas-switcher-state">
              加载中...
            </div>
            <div v-else-if="!props.canvasSwitcherItems.length" class="canvas-switcher-state">
              暂无可切换画布
            </div>
            <template v-else>
              <button
                v-for="item in props.canvasSwitcherItems"
                :key="item.canvasId"
                class="canvas-switcher-item"
                :class="{ 'is-active': String(item.canvasId) === String(props.currentCanvasId || '') }"
                type="button"
                :disabled="String(item.canvasId) === String(props.currentCanvasId || '')"
                @click="selectCanvas(item)"
              >
                <span class="canvas-switcher-thumb">
                  <img v-if="item.snapshotUrl" :src="previewMediaUrl(item.snapshotUrl)" alt="">
                  <SvgIcon v-else icon="mdi:file-document-outline" />
                </span>
                <span class="canvas-switcher-item-main">
                  <span class="canvas-switcher-item-title">{{ getCanvasTitle(item) }}</span>
                  <span v-if="item.updatedAt" class="canvas-switcher-item-time">{{ item.updatedAt }}</span>
                </span>
                <SvgIcon
                  v-if="String(item.canvasId) === String(props.currentCanvasId || '')"
                  icon="mdi:check"
                  class="canvas-switcher-check"
                />
              </button>
            </template>
          </div>
        </n-popover>

        <div v-else class="title-control">
          <n-tooltip display-directive="show" trigger="hover" placement="bottom">
            <template #trigger>
              <button class="title-edit-button" type="button" @click.stop="emit('start-edit')">
                <SvgIcon icon="mdi:pencil-outline" />
              </button>
            </template>
            {{ t('canvas.toolbar.rename') || '重命名' }}
          </n-tooltip>
          <span class="title-text">{{ props.title }}</span>
        </div>
      </div>
    </div>

    <div class="canvas-topbar-right">
      <button class="topbar-action topbar-clickable" type="button" @click="emit('open-history-manager')">
        <SvgIcon icon="mdi:clock-outline" class="action-icon" />
        <span>{{ t('canvas.leftToolbar.history') }}</span>
      </button>
      <button v-if="!props.isShareView" class="topbar-action topbar-clickable" type="button" :aria-pressed="!!props.agentVisible" @click="emit('toggle-agent')">
        <SvgIcon icon="mdi:creation-outline" class="action-icon" />
        <span>画布助手</span>
      </button>
      <n-tooltip v-if="!authStore.userInfo?.km && (!props.teamBalanceInfo || canvasFeatures.teamBalance)" display-directive="show" trigger="hover" placement="bottom">
        <template #trigger>
          <button class="topbar-action" type="button">
            <SvgIcon icon="lets-icons:lightning-fill" class="action-icon power-icon" />
            <span v-if="props.teamBalanceInfo" class="action-muted">{{ t('canvas.toolbar.team') }}</span>
            <span class="action-strong">{{ props.sumMjCount ? String(props.sumMjCount) : '0' }}</span>
          </button>
        </template>
        {{ props.powerTooltip }}
      </n-tooltip>

      <n-tooltip v-if="canvasFeatures.commentEntries" display-directive="show" trigger="hover" placement="bottom">
        <template #trigger>
          <button class="topbar-action topbar-clickable" type="button" @click="emit('toggle-comments')">
            <SvgIcon icon="mdi:comment-text-outline" class="action-icon" />
            <span>{{ t('canvas.toolbar.comments') }}</span>
            <span v-if="props.unresolvedCommentCount > 0" class="comment-badge">{{ props.unresolvedCommentCount }}</span>
          </button>
        </template>
        {{ t('canvas.toolbar.showAllComments') }}
      </n-tooltip>

      <n-popover
        v-if="canvasFeatures.shareEntry && !props.isShareView && props.isOwner"
        :show="props.sharePanelShow"
        trigger="click"
        placement="bottom-end"
        @update:show="(v:boolean) => emit('update:share-panel-show', v)"
      >
        <template #trigger>
          <button
            class="topbar-action topbar-clickable share-action"
            type="button"
            :class="{ 'is-active': props.teamShareActive }"
            @click="emit('share-click')"
          >
            {{ t('canvas.toolbar.share') }}
          </button>
        </template>
        <div class="w-[400px]">
          <div class="flex items-center justify-between">
            <div class="text-sm font-semibold text-gray-700 dark:text-gray-200">
              {{ t('canvas.toolbar.teamShare') }}
            </div>
            <n-switch
              :value="props.teamShareActive"
              @update:value="(v:boolean) => { emit('update:team-share-active', v); emit('sync-team-share') }"
            />
          </div>
          <div class="mt-2 text-xs text-gray-600 dark:text-gray-400">
            {{ t('canvas.toolbar.teamShareDescription') }}
          </div>

          <div class="mt-3">
            <div class="text-xs text-gray-500 mb-1">
              {{ t('canvas.toolbar.shareRules') }}
            </div>
            <div v-if="props.teamShareActive" class="text-xs text-gray-700 dark:text-gray-300">
              {{ t('canvas.toolbar.shareEnabled') }}
            </div>
            <div v-else class="text-xs text-gray-700 dark:text-gray-300">
              {{ t('canvas.toolbar.shareDisabled') }}
            </div>
          </div>
          <div class="h-px my-3 bg-[#e5e7eb] dark:bg-[#8c8c8c] opacity-70" />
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

      <div v-if="authStore.isEmbeddedAuthorizedLogin" class="canvas-account-control">
        <UserInfo show-user account-only />
      </div>
    </div>

    <PublishModal
      :show="props.publishModalShow"
      :initial-data="props.publishInitialData"
      :preview-link="props.previewLink"
      :loading="props.sharePreviewLoading"
      @update:show="(v:boolean) => emit('update:publish-modal-show', v)"
      @submit="(payload: PublishFormData) => emit('submit-publish', payload)"
      @public-toggle="(v:boolean) => emit('public-toggle', v)"
      @copy-link="() => emit('copy-link')"
    />
  </div>
</template>

<style scoped>
.canvas-topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10001;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 0 28px;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 0;
  background: #040507;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.36), inset 0 -1px 0 rgba(255, 255, 255, 0.03);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  isolation: isolate;
  contain: paint;
}

.canvas-topbar-left,
.canvas-topbar-right,
.title-status-wrap,
.topbar-action,
.title-control {
  display: flex;
  align-items: center;
}

.canvas-topbar-left {
  min-width: 0;
  gap: 12px;
  flex: 1 1 auto;
}

.canvas-topbar-right {
  flex: 0 0 auto;
  gap: 10px;
}

.canvas-account-control {
  display: flex;
  min-height: 40px;
  align-items: center;
}

.canvas-account-control:not(:first-child) {
  margin-left: 2px;
  padding-left: 10px;
  border-left: 1px solid rgba(255, 255, 255, 0.1);
}

.topbar-action.canvas-back-button {
  flex: 0 0 auto;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  font-size: 22px;
}

.canvas-back-button:focus-visible {
  outline: 2px solid #edcf83;
  outline-offset: 2px;
}

.title-status-wrap {
  min-width: 0;
  gap: 10px;
}

.title-control {
  min-width: 210px;
  max-width: 360px;
  height: 40px;
  gap: 12px;
  padding: 0 12px 0 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 9px;
  color: rgba(255, 255, 255, 0.92);
  background: rgba(255, 255, 255, 0.025);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
  cursor: text;
  transition: border-color 0.18s ease, background 0.18s ease;
}

.title-switcher-control {
  cursor: pointer;
}

.title-control:hover,
.title-control.is-editing {
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
}

.title-control.title-switcher-control:hover {
  border-color: rgba(237,207,131, 0.26);
  background: rgba(255, 255, 255, 0.055);
}

.title-text {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0 4px 0 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 18px;
  font-weight: 700;
  line-height: 1;
}

.title-action-group {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 5px;
}

.title-edit-button {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  border-radius: 8px;
  border: 0;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease;
}

.title-edit-button {
  width: 26px;
  height: 26px;
  color: rgba(255, 255, 255, 0.54);
  background: rgba(255, 255, 255, 0.04);
}

.title-edit-button:hover {
  color: rgba(255, 255, 255, 0.88);
  background: rgba(255, 255, 255, 0.08);
}

.title-edit-button.is-confirm {
  color: #edcf83;
  background: rgba(237,207,131, 0.1);
}

.title-edit-button.is-confirm:hover {
  color: #f6dda0;
  background: rgba(237,207,131, 0.15);
}

.title-input {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
}

.title-input :deep(.n-input) {
  background: transparent;
}

.topbar-action {
  position: relative;
  height: 36px;
  gap: 9px;
  padding: 0 13px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 9px;
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.035);
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.topbar-clickable {
  cursor: pointer;
  transition: border-color 0.18s ease, background 0.18s ease, transform 0.18s ease;
}

.topbar-clickable:hover {
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.07);
}

.topbar-clickable:active {
  transform: translateY(1px);
}

.action-icon {
  font-size: 18px;
}

.power-icon {
  color: #fff;
}

.action-muted {
  font-weight: 600;
  color: rgba(255, 255, 255, 0.78);
}

.action-strong {
  font-weight: 800;
}

.comment-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: #ef4444;
  color: #fff;
  font-size: 10px;
  line-height: 18px;
  text-align: center;
}

.canvas-switcher-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 30px;
  height: 28px;
  padding: 0;
  border: 1px solid rgba(237,207,131, 0.14);
  border-radius: 8px;
  color: rgba(237,207,131, 0.78);
  background: rgba(237,207,131, 0.032);
  cursor: pointer;
  transition: border-color 0.18s ease, background 0.18s ease, color 0.18s ease;
}

.canvas-switcher-trigger:hover {
  border-color: rgba(237,207,131, 0.32);
  color: rgba(224, 255, 77, 0.92);
  background: rgba(237,207,131, 0.075);
}

.canvas-switcher-chevron {
  flex: 0 0 auto;
  font-size: 18px;
  color: currentColor;
}

.canvas-switcher-panel {
  width: 300px;
  max-height: 380px;
  overflow-y: auto;
  margin-top: 10px;
  padding: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  background: #151518;
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.42);
}

.canvas-switcher-panel-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 6px 10px;
  color: rgba(255, 255, 255, 0.56);
  font-size: 14px;
  font-weight: 700;
}

.canvas-switcher-add-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 5px;
  color: rgba(255, 255, 255, 0.56);
  background: rgba(255, 255, 255, 0.08);
  cursor: pointer;
  font-size: 15px;
  transition: background 0.18s, color 0.18s;
}

.canvas-switcher-add-btn:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.15);
}

.canvas-switcher-state {
  padding: 18px 8px;
  color: rgba(255, 255, 255, 0.48);
  font-size: 13px;
  text-align: center;
}

.canvas-switcher-item {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 52px;
  gap: 10px;
  padding: 7px 8px;
  border: 0;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.82);
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease;
}

.canvas-switcher-item:hover,
.canvas-switcher-item.is-active {
  color: #fff;
  background: rgba(255, 255, 255, 0.07);
}

.canvas-switcher-item:disabled {
  cursor: default;
}

.canvas-switcher-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  flex: 0 0 auto;
  overflow: hidden;
  border-radius: 7px;
  color: rgba(255, 255, 255, 0.45);
  background: rgba(255, 255, 255, 0.06);
}

.canvas-switcher-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.canvas-switcher-item-main {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.canvas-switcher-item-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 700;
}

.canvas-switcher-item-time {
  color: rgba(255, 255, 255, 0.42);
  font-size: 11px;
}

.canvas-switcher-check {
  flex: 0 0 auto;
  color: #edcf83;
  font-size: 18px;
}

.share-action {
  min-width: 72px;
  justify-content: center;
  border-color: rgba(237,207,131, 0.3);
  color: #edcf83;
  background: rgba(237,207,131, 0.07);
}

.share-action.is-active,
.share-action:hover {
  border-color: rgba(237,207,131, 0.46);
  background: rgba(237,207,131, 0.11);
}

@media (max-width: 900px) {
  .canvas-topbar {
    gap: 14px;
    padding: 0 16px;
  }

  .title-control {
    min-width: 130px;
    max-width: 260px;
  }

  .title-actions {
    display: none;
  }

  .canvas-topbar-right {
    gap: 8px;
  }

  .topbar-action {
    padding: 0 12px;
    font-size: 15px;
  }
}
</style>
