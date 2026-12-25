<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { NPopover, NInput, NButton, NScrollbar, NModal, NSpin } from 'naive-ui'
import { useAssetStoreWithOut } from '@/store/modules/assets/index'
import { listTeamAssets } from '@/api/assets'
import { getMyJoinedTeamsAPI } from '@/api/team'
import type { AssetItem } from '@/api/assets'
import { fetchPromptOptimizeAPI } from '@/api'
import { useAuthStore } from '@/store'
const props = withDefaults(defineProps<{ prompt: string; nodeType?: 'text'|'image'|'video'|'music'|'audio'; size?: 'small'|'medium'; placement?: 'top'|'bottom'|'left'|'right'; canvasId?: string; readonly?: boolean; refreshBalance?: () => void | Promise<void>; protectedPromptTokens?: string[] }>(), { size: 'small', placement: 'top', nodeType: 'text', readonly: false, protectedPromptTokens: () => [] })
const emit = defineEmits<{ (e: 'select', v: string, mode?: 'append' | 'replace'): void; (e: 'saved'): void }>()
const showPreset = ref(false)
const showResult = ref(false)
const q = ref('')
const store = useAssetStoreWithOut()
const authStore = useAuthStore()
const loading = ref(false)
const optimizing = ref(false)
const savingOptimized = ref(false)
const optimizedPrompt = ref('')
const optimizedMissingRefs = ref(false)
const teamText = ref<AssetItem[]>([])
const normalizeNodeType = (v: any) => {
  const s = String(v || '').toLowerCase()
  if (s === 'image' || s === 'img') return 'image'
  if (s === 'video') return 'video'
  if (s === 'music' || s === 'audio') return 'music'
  return 'text'
}
const scene = computed<'text' | 'image' | 'video'>(() => {
  const nt = normalizeNodeType(props.nodeType)
  if (nt === 'image') return 'image'
  if (nt === 'video') return 'video'
  return 'text'
})
const sceneLabel = computed(() => scene.value === 'image' ? '图片' : scene.value === 'video' ? '视频' : '文本')
const canvasId = computed(() => {
  if (props.canvasId) return props.canvasId
  try {
    return new URLSearchParams(window.location.search).get('canvasId') || ''
  } catch {
    return ''
  }
})
const autoProtectedTokens = computed(() => {
  const matches = String(props.prompt || '').match(/@(图|视频)\d+/g) || []
  return matches
})
const protectedTokens = computed(() => {
  const all = [...(props.protectedPromptTokens || []), ...autoProtectedTokens.value]
    .map((token) => String(token || '').trim())
    .filter((token) => token.startsWith('@') && token.length > 1)
  return Array.from(new Set(all)).sort((a, b) => b.length - a.length)
})

const list = computed(() => {
  const target = normalizeNodeType(props.nodeType || 'text')
  const mine = (store.myAssets || []).filter(x => x && x.type === 'text')
  const team = (teamText.value || []).filter(x => x && x.type === 'text')
  const merged = [...mine, ...team]
  const uniqMap: Record<string, AssetItem> = {}
  for (const it of merged) {
    const key = String(it.id)
    if (!uniqMap[key]) uniqMap[key] = it
  }
  const arr = Object.values(uniqMap)
  const filtered = arr.filter((x) => {
    const nt = normalizeNodeType((x as any)?.nodeType || (x as any)?.source?.nodeType || (x as any)?.type || 'text')
    return nt === target
  })
  const keyword = String(q.value || '').trim().toLowerCase()
  if (!keyword) return filtered
  return filtered.filter(x => ((x.title || '').toLowerCase().includes(keyword) || (x.url || '').toLowerCase().includes(keyword)))
})
watch(showPreset, async (v) => {
  if (!v) return
  loading.value = true
  teamText.value = []
  try {
    await store.fetchMy({ type: 'text', category: 'prompt', q: q.value })
    const resp: any = await getMyJoinedTeamsAPI<any>()
    const teams: any[] = (resp as any)?.rows || (resp as any)?.data?.rows || []
    const ids = Array.isArray(teams) ? teams.map((t: any) => {
      const tid = Number(t?.teamId || t?.team?.id || t?.id || 0)
      return isNaN(tid) ? 0 : tid
    }).filter(n => n > 0) : []
    for (const tid of ids) {
      try {
        const r = await listTeamAssets({ teamId: Number(tid), type: 'text', category: 'prompt', q: q.value || undefined } as any)
        const arr: AssetItem[] = (r as any)?.data || []
        if (arr && arr.length) teamText.value = [...teamText.value, ...arr]
      } catch {}
    }
  } finally { loading.value = false }
})
async function saveCurrent() {
  const content = String(props.prompt || '').trim()
  if (!content) return
  const title = content.slice(0, 30)
  await store.addAsset({ type: 'text', category: 'prompt', url: content, title, nodeType: props.nodeType || 'text' })
  emit('saved')
  try { (window as any).$message?.success('已保存为预设') } catch {}
}
async function saveOptimized() {
  const content = String(optimizedPrompt.value || '').trim()
  if (!content || savingOptimized.value) return
  savingOptimized.value = true
  try {
    const title = content.slice(0, 30)
    await store.addAsset({ type: 'text', category: 'prompt', url: content, title, nodeType: props.nodeType || 'text', canvasId: canvasId.value || undefined })
    emit('saved')
    try { (window as any).$message?.success('已保存为预设') } catch {}
  } finally {
    savingOptimized.value = false
  }
}
async function refreshBalanceAfterOptimize() {
  try {
    if (props.refreshBalance) {
      await props.refreshBalance()
      return
    }
    await authStore.getUserBalance()
  } catch {}
}
function protectPromptReferences(prompt: string) {
  let protectedPrompt = String(prompt || '')
  const refs: Array<{ placeholder: string; token: string }> = []
  protectedTokens.value.forEach((token) => {
    if (!protectedPrompt.includes(token)) return
    const placeholder = `{{REF_${refs.length + 1}}}`
    refs.push({ placeholder, token })
    protectedPrompt = protectedPrompt.split(token).join(placeholder)
  })
  return { protectedPrompt, refs }
}
function restorePromptReferences(text: string, refs: Array<{ placeholder: string; token: string }>) {
  let restored = String(text || '')
  const missing = refs.filter((ref) => !restored.includes(ref.placeholder))
  refs.forEach((ref) => {
    restored = restored.split(ref.placeholder).join(ref.token)
  })
  return { ok: missing.length === 0, text: restored }
}
async function choose(item: any) {
  const txt = String(item?.url || '')
  if (!txt) return
  emit('select', txt)
  showPreset.value = false
  try { await store.markUsed(String(item.id || '')) } catch {}
}
async function optimizePrompt() {
  if (props.readonly) return
  if (optimizing.value) return
  const content = String(props.prompt || '').trim()
  if (!content) {
    try { (window as any).$message?.warning?.('请先输入提示词') } catch {}
    return
  }
  optimizing.value = true
  try {
    optimizedMissingRefs.value = false
    const protectedInput = protectPromptReferences(content)
    const res: any = await fetchPromptOptimizeAPI({
      prompt: protectedInput.protectedPrompt,
      scene: scene.value,
      canvasId: canvasId.value || undefined,
    })
    const rawOptimized = String(res?.data?.optimizedPrompt || res?.optimizedPrompt || '').trim()
    if (!rawOptimized) throw new Error('empty optimized prompt')
    const restored = restorePromptReferences(rawOptimized, protectedInput.refs)
    if (!restored.ok) {
      optimizedPrompt.value = rawOptimized
      optimizedMissingRefs.value = true
      showResult.value = true
      try { (window as any).$message?.warning?.('优化结果缺少引用标记，请手动确认后复制使用') } catch {}
      await refreshBalanceAfterOptimize()
    } else {
      optimizedPrompt.value = restored.text.trim()
      if (!optimizedPrompt.value) throw new Error('empty optimized prompt')
      showResult.value = true
      await refreshBalanceAfterOptimize()
    }
  } catch (error) {
    console.error(error)
    try { (window as any).$message?.error?.('提示词优化失败') } catch {}
  } finally {
    optimizing.value = false
  }
}
function replaceCurrent() {
  const txt = String(optimizedPrompt.value || '').trim()
  if (!txt) return
  emit('select', txt, 'replace')
  showResult.value = false
}
async function copyOptimized() {
  const txt = String(optimizedPrompt.value || '').trim()
  if (!txt) return
  try {
    await navigator.clipboard.writeText(txt)
    ;(window as any).$message?.success?.('已复制')
  } catch {
    ;(window as any).$message?.error?.('复制失败')
  }
}
</script>
<template>
  <div class="flex items-center gap-1">
    <slot name="before-optimize" />
    <div class="prompt-action-wrap">
      <button
        class="w-7 h-7 flex items-center justify-center rounded-full border border-white/10 bg-transparent text-white/70 hover:text-[#edcf83] hover:border-[#edcf83]/70 hover:bg-[#0b0d11] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
        :disabled="optimizing || readonly"
        :aria-label="`优化当前${sceneLabel}提示词`"
        @click.stop="optimizePrompt"
      >
        <NSpin v-if="optimizing" size="small" />
        <SvgIcon v-else icon="material-symbols:tips-and-updates-outline" class="w-4 h-4" />
      </button>
      <span v-if="!optimizing && !readonly" class="prompt-action-tooltip">优化提示词</span>
    </div>

    <NPopover v-model:show="showPreset" trigger="click" placement="top-start" :show-arrow="false" style="padding: 0; background: transparent;">
      <template #trigger>
        <div class="prompt-action-wrap">
          <button class="w-7 h-7 flex items-center justify-center rounded-full border border-white/10 bg-transparent text-white/60 hover:text-[#edcf83] hover:border-[#edcf83]/70 hover:bg-[#0b0d11] transition-colors disabled:opacity-60 disabled:cursor-not-allowed" :disabled="readonly" aria-label="提示词预设">
            <SvgIcon icon="material-symbols:bookmark-outline" class="w-4 h-4" />
          </button>
          <span v-if="!readonly && !showPreset" class="prompt-action-tooltip">提示词预设</span>
        </div>
      </template>
    <div class="w-[420px] rounded-xl bg-[#050505] border border-white/10 shadow-2xl overflow-hidden">
      <div class="p-3 bg-[#080808] border-b border-white/10 sticky top-0 z-10">
        <div class="flex items-center gap-2">
          <NInput v-model:value="q" placeholder="搜索预设提示词" size="small" class="flex-1" @keyup.enter="store.fetchMy({ type: 'text', q })" />
          <NButton size="small" type="primary" @click="saveCurrent" :disabled="!String(prompt||'').trim()">保存为预设</NButton>
        </div>
        <div class="text-[11px] text-gray-400 mt-1" v-if="loading">加载中...</div>
      </div>
      <div class="p-2">
        <NScrollbar style="max-height: 280px">
          <div v-for="it in list" :key="it.id" class="mb-2 rounded-xl border border-white/5 bg-white/5 px-3 py-3 cursor-pointer hover:bg-white/10 transition-colors" @click="choose(it)">
            <div class="flex items-center justify-between mb-1">
              <div class="text-sm text-gray-100 truncate">{{ it.title || (it.url || '').slice(0, 18) }}</div>
              <span v-if="Number((it as any).teamId || 0) > 0" class="text-[10px] px-2 py-0.5 rounded-full bg-black/40 text-gray-200 border border-white/10">团队</span>
            </div>
            <div class="text-xs text-gray-400 line-clamp-2">{{ it.url }}</div>
          </div>
          <div v-if="!list.length && !loading" class="px-2 py-6 text-center text-xs text-gray-400">暂无预设</div>
        </NScrollbar>
      </div>
    </div>
    </NPopover>

    <NModal v-model:show="showResult" preset="card" :title="`优化后的${sceneLabel}提示词`" :style="{ width: 'min(720px, 92vw)' }" :bordered="false">
      <div class="space-y-3">
        <NInput v-model:value="optimizedPrompt" type="textarea" :autosize="{ minRows: 8, maxRows: 14 }" />
        <div v-if="optimizedMissingRefs" class="text-xs text-amber-500">优化结果缺少引用标记，请手动确认后复制使用。</div>
        <div class="flex justify-end gap-2">
          <NButton @click="showResult = false">取消</NButton>
          <NButton @click="copyOptimized">复制</NButton>
          <NButton :loading="savingOptimized" @click="saveOptimized">保存为预设</NButton>
          <NButton type="primary" @click="replaceCurrent">替换当前提示词</NButton>
        </div>
      </div>
    </NModal>
  </div>
</template>
<style scoped>
.line-clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.prompt-action-wrap {
  position: relative;
  display: inline-flex;
}
.prompt-action-tooltip {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  z-index: 30;
  padding: 4px 7px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  background: rgba(10, 10, 10, 0.88);
  color: rgba(255, 255, 255, 0.82);
  font-size: 11px;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transform: translate(-50%, 2px);
  transition: opacity 120ms ease, transform 120ms ease;
}
.prompt-action-wrap:hover .prompt-action-tooltip {
  opacity: 1;
  transform: translate(-50%, 0);
}
</style>
