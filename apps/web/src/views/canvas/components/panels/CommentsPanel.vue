<script setup lang="ts">
import { onMounted, watch, computed, ref } from 'vue'
import { NDrawer, NDrawerContent, NAvatar, NSelect } from 'naive-ui'
import { useCanvasCommentsStoreWithOut } from '@/stores/canvasComments'
import { t } from '@/locales'

const props = defineProps<{ show: boolean; canvasId: string; existingNodeIds?: string[] }>()
const emit = defineEmits<{ (e: 'update:show', v: boolean): void; (e: 'locate', threadId: number | string): void; (e: 'locateNode', nodeId: string): void }>()
const store = useCanvasCommentsStoreWithOut()
const filter = ref<'all'|'open'|'resolved'>('all')

onMounted(async () => { if (props.canvasId) { try { await store.fetchAll(props.canvasId) } catch {} } })
watch(() => props.canvasId, async (v) => { if (v) { try { await store.fetchAll(v) } catch {} } })

const grouped = computed(() => {
  const list = store.threadsWithComments
  const filtered = filter.value === 'open' ? list.filter(x => !x.resolved) : filter.value === 'resolved' ? list.filter(x => !!x.resolved) : list
  const map: Record<string, { threads: any[] }> = {}
  const unlinkedKey = t('canvas.commentsPanel.unlinked')
  for (const t of filtered) {
    const key = String(t.nodeId || unlinkedKey)
    if (!map[key]) map[key] = { threads: [] }
    map[key].threads.push(t)
  }
  const groups: Array<{ key: string; rows: any[]; comments: any[]; status: string; latestTs: string }> = []
  for (const [key, val] of Object.entries(map)) {
    const rows = val.threads
    const allComments: any[] = []
    for (const th of rows) {
      const tid = String((th as any).id)
      const items = (store.commentsByThread[tid] || [])
      for (const it of items) allComments.push(it)
    }
    const sorted = allComments.sort((a,b)=> String(b.createdAt||'').localeCompare(String(a.createdAt||'')))
    const top5 = sorted.slice(0,5)
    const latestTs = String((sorted[0]?.createdAt) || (rows[0]?.updatedAt) || '')
    let status: string = t('canvas.commentsPanel.statusOpen')
    const allResolved = rows.length > 0 && rows.every((r:any)=>!!r.resolved)
    if (key !== unlinkedKey && Array.isArray(props.existingNodeIds) && !props.existingNodeIds.includes(key)) status = t('canvas.commentsPanel.statusDeleted')
    else status = allResolved ? t('canvas.commentsPanel.statusResolved') : t('canvas.commentsPanel.statusOpen')
    groups.push({ key, rows, comments: top5, status, latestTs })
  }
  return groups.sort((a, b) => b.latestTs.localeCompare(a.latestTs))
})

function locate(tid: string | number) { emit('locate', tid); emit('update:show', false) }
function handleGroupClick(g: any) {
  const unlinkedKey = t('canvas.commentsPanel.unlinked')
  if (g && g.key && g.key !== unlinkedKey) emit('locateNode', g.key)
  else if (g && g.rows && g.rows[0]) locate(g.rows[0].id)
  emit('update:show', false)
}
</script>

<template>
  <NDrawer :show="props.show" placement="right" width="360" @update:show="(v:boolean)=>emit('update:show', v)">
    <NDrawerContent :title="t('canvas.nodes.comment')">
      <div class="mb-2">
        <NSelect size="small" :options="[{label:t('canvas.commentsPanel.all'),value:'all'},{label:t('canvas.commentsPanel.open'),value:'open'},{label:t('canvas.commentsPanel.resolved'),value:'resolved'}]" v-model:value="filter" />
      </div>
      <div class="max-h-[70vh] overflow-auto">
        <div v-if="!store.loading && !grouped.length" class="py-8 text-center text-sm text-gray-500">
          {{ t('canvas.commentsPanel.noComments') }}
        </div>
        <div v-for="g in grouped" :key="g.key" class="mb-3">
          <div class="p-2 border border-[#e5e7eb] dark:border-[#333] rounded mb-2 cursor-pointer hover:bg-[#f5f5f5] dark:hover:bg-[#262626]"
               @click="handleGroupClick(g)">
            <div class="flex items-center justify-between mb-2">
              <div class="text-xs text-gray-500">{{ g.key === t('canvas.commentsPanel.unlinked') ? t('canvas.commentsPanel.unlinkedNode') : t('canvas.commentsPanel.node') }}</div>
              <div class="text-[10px] px-2 py-[2px] rounded bg-[#e5e7eb] text-gray-600 dark:bg-[#333] dark:text-gray-300">{{ g.status }}</div>
            </div>
            <div class="grid grid-cols-1 gap-2">
              <div v-for="c in g.comments" :key="c.id" class="flex items-start gap-2">
                <NAvatar :size="20" :src="c.author?.avatar||''" />
                <div class="flex-1">
                  <div class="text-xs flex items-center gap-2">
                    <span>{{ c.author?.username || t('canvas.nodes.user') }}</span>
                    <span class="text-[10px] text-gray-400">{{ new Date(c.createdAt || Date.now()).toLocaleString() }}</span>
                  </div>
                  <div class="text-sm truncate">{{ c.content }}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </NDrawerContent>
  </NDrawer>
</template>

<style scoped>
</style>
