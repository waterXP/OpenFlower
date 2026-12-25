<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { computed, ref, watch } from 'vue'
import { t } from '@/locales'

import type { CanvasTemplateItem as TemplateItem } from '@/api/canvasTemplate'

const props = defineProps<{
  show: boolean
  templates: TemplateItem[]
  loading?: boolean
}>()

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
  (e: 'select-template', tpl: TemplateItem): void
}>()

const CATEGORIES = ['text', 'image', 'video', 'music', 'workflow']
const categoryTabs = computed(() => {
  if (!props.templates.length) return []
  const available = new Set(props.templates.map(tpl => tpl.category))
  return ['all', ...CATEGORIES.filter(category => available.has(category))]
})
const activeCategory = ref('all')
watch(categoryTabs, tabs => {
  if (!tabs.includes(activeCategory.value)) activeCategory.value = 'all'
})

const filteredTemplates = computed(() => {
  if (activeCategory.value === 'all') return props.templates
  return props.templates.filter(tpl => tpl.category === activeCategory.value)
})
</script>

<template>
  <n-modal
    :show="props.show"
    preset="card"
    :title="t('canvas.templates.title')"
    :mask-closable="true"
    :style="{ width: 'min(1024px, 96vw)', height: 'min(82vh, 720px)' }"
    @update:show="(v: boolean) => emit('update:show', v)"
  >
    <div class="mb-3 text-sm text-gray-500 dark:text-gray-400">
      {{ t('canvas.templates.subtitle') }}
    </div>

    <div class="flex items-center gap-2 mb-4 overflow-x-auto no-scrollbar">
      <button
        v-for="category in categoryTabs"
        :key="category"
        class="h-9 px-4 rounded-full text-sm font-medium transition-all whitespace-nowrap border shrink-0"
        :class="activeCategory === category ? 'bg-white text-black border-white' : 'bg-white/5 text-gray-400 border-transparent hover:bg-white/10 hover:text-white'"
        @click="activeCategory = category"
      >
        {{ t(`canvas.categories.${category}`) }}
      </button>
    </div>

    <n-spin :show="props.loading">
      <div
        v-if="!props.loading && filteredTemplates.length === 0"
        class="flex flex-col items-center justify-center py-20 text-gray-400"
      >
        <div class="w-16 h-16 mb-3 rounded-2xl bg-gray-100 dark:bg-[#222] flex items-center justify-center text-2xl">
          📋
        </div>
        <div class="text-sm">{{ t('canvas.templates.empty') }}</div>
      </div>

      <div
        v-else
        class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4"
      >
        <div
          v-for="tpl in filteredTemplates"
          :key="tpl.id"
          class="group rounded-xl overflow-hidden cursor-pointer relative bg-white dark:bg-[#181818] border border-[#e5e7eb] dark:border-[#333] hover:border-[#edcf83]/50 hover:shadow-[0_4px_20px_rgba(237,207,131,0.12)] transition-all"
          @click="emit('select-template', tpl)"
        >
          <div class="relative w-full aspect-[16/10] bg-gray-100 dark:bg-[#222] overflow-hidden">
            <img
              v-if="tpl.coverUrl"
              :src="previewMediaUrl(tpl.coverUrl)"
              :alt="tpl.title"
              class="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              draggable="false"
            />
            <div v-else class="w-full h-full flex items-center justify-center text-gray-300 text-xs">
              {{ tpl.title }}
            </div>
          </div>
          <div class="px-3 py-2.5">
            <div class="text-sm font-medium truncate text-gray-900 dark:text-white">
              {{ tpl.title }}
            </div>
            <div class="mt-1 text-xs text-gray-500 dark:text-gray-400 line-clamp-2 min-h-[32px]">
              {{ tpl.description || ' ' }}
            </div>
          </div>
        </div>
      </div>
    </n-spin>
  </n-modal>
</template>

<style scoped>
.line-clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.no-scrollbar::-webkit-scrollbar {
  display: none;
}
</style>
