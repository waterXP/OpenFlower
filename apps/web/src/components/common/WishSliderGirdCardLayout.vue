<script setup lang="ts" generic="T">
import WishGridLayout from "@/components/common/WishGridLayout.vue"
import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'
import { creationGridColumns } from '@/components/creation/creationStudio'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import {
  sliderNumProvideKey,
  defaultSliderNum,
} from "@/views/imgActions/provideKeys"
import HotToast from '@/views/image/components/HotToast.vue'

/**
 * @description: 栅格布局的每行限制个数
 */
provide(sliderNumProvideKey, defaultSliderNum)

const isCollapse = ref(false)
const activeWorkspace = defineModel<'generations' | 'examples'>('activeWorkspace', { default: 'generations' })
const { isMobile } = useBasicLayout()

const props = withDefaults(
  defineProps<{
    showFixedImg?: boolean
    items: Array<T>
    hostMsg?: string
    targetMenu: string
    createDisabled?: boolean

    panelWidth?: number
  }>(),
  {
    targetMenu: "discover",
    panelWidth: 320,
  }
)

const $emits = defineEmits<{
  (e: "touchEnd"): void
  (e: "delTask", item: T): void
  (e: "createTask"): void
}>()

</script>
<template>
  <CreationStudioShell
    v-model:collapsed="isCollapse"
    v-model:active-workspace="activeWorkspace"
    title="音乐生成器"
    :panel-width="props.panelWidth"
    generation-label="我的音乐"
    examples-label="灵感作品"
  >
    <template #slider>
      <div class="creation-form music-creation-form">
        <HotToast v-if="hostMsg" :msg="hostMsg" />
        <slot name="slider"></slot>
      </div>
    </template>
    <template #action>
      <button type="button" class="music-generate-action" :disabled="props.createDisabled" @click="$emits('createTask')">
        <SvgIcon icon="tabler:sparkles" />
        <span>生成音乐</span>
      </button>
    </template>
    <template #content>
      <WishGridLayout
        :key="activeWorkspace"
        :fixed="props.targetMenu === 'aiMusic' ? (isMobile ? 2 : 4) : creationGridColumns(isMobile)"
        :items="items"
        @touchEnd="$emits('touchEnd')"
        layout-type="grid"
      >
        <template #default="{ item }">
          <slot name="content" :item="item"></slot>
        </template>
        <template #empty>
          <slot name="empty" />
        </template>
      </WishGridLayout>

      <!-- 添加列表后插槽，用于插入播放器等内容 -->
      <slot name="after-list"></slot>
    </template>
  </CreationStudioShell>
</template>

<style scoped>
.music-creation-form :deep(> .n-tabs) { padding-top: 12px; }
.music-creation-form :deep(.n-tab-pane) { padding-top: 0; }
.music-creation-form :deep(.n-tabs-nav) { margin-bottom: 0; }
.music-generate-action { display: flex; width: 100%; min-height: 46px; align-items: center; justify-content: center; gap: 7px; padding: 0 12px; border: 0; border-radius: 6px; color: #080808; background: #edcf83; font-size: 12px; font-weight: 750; cursor: pointer; transition: filter 160ms ease, transform 160ms ease; }
.music-generate-action:disabled { color: #999; background: #333; cursor: not-allowed; }
.music-generate-action:enabled:hover { filter: brightness(1.06); }
.music-generate-action:enabled:active { transform: scale(.985); }
</style>
