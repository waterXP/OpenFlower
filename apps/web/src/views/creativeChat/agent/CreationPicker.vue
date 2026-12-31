<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { NModal, NSpin } from 'naive-ui'
import { useAuthStore } from '@/store'
import { syncRequestToken } from '@/store/modules/auth/helper'
import { ss } from '@/utils/storage'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import '../creativeChat.css'
import Icon from '../CreativeIcon.vue'
import { resolveCreativeUserId } from '../identity'
import { MAX_REFERENCES, referenceKey } from './assetReferences'
import {
  conversationTexts, historySources, loadCreationPage, newestCreations,
  type Creation, type HistorySource,
} from './creationHistory'
import type { AgentAsset, AgentSession } from './types'

const props = defineProps<{
  references: AgentAsset[]
  sessions: AgentSession[]
  replaceAudio?: boolean
  onlyKind?: 'audio' | 'image' | 'text'
  maxItems?: number
  confirmLabel?: string
}>()
const emit = defineEmits<{ close: []; confirm: [items: AgentAsset[]] }>()
const auth = useAuthStore()
const ownerId = resolveCreativeUserId(syncRequestToken(auth))
const controller = new AbortController()
const tabs = { all: '全部', image: '图片', video: '视频', audio: '音频', text: '文字' }
const fixedKind = props.replaceAudio ? 'audio' : props.onlyKind
const visibleTabs = fixedKind ? { [fixedKind]: tabs[fixedKind] } : tabs
const kind = ref<keyof typeof tabs>(fixedKind || 'all')
const search = ref('')
const preview = ref<AgentAsset>()
const selected = ref(new Map<string, AgentAsset>())
const limit = computed(() => props.replaceAudio ? 1 : Math.min(props.maxItems ?? MAX_REFERENCES, MAX_REFERENCES - props.references.length))
const excluded = computed(() => new Set(props.references.map(referenceKey)))
const sources = reactive((Object.keys(historySources) as HistorySource[])
  .filter(key => !auth.userInfo.km || ['image', 'video', 'audio'].includes(key))
  .map(key => ({ key, page: 1, items: [] as Creation[], more: true, loading: false, failure: 0 })))
const relevant = computed(() => sources.filter(source =>
  kind.value === 'all' || historySources[source.key].kinds.includes(kind.value)))
const loading = computed(() => relevant.value.some(source => source.loading))
const errors = computed(() => relevant.value.filter(source => source.failure))
const needsLogin = computed(() => !ownerId || errors.value.some(source => source.failure === 401))
const more = computed(() => relevant.value.some(source => source.more && !source.failure))
const texts = computed(() => conversationTexts(props.sessions))
const results = computed(() => newestCreations([...sources.flatMap(source => source.items), ...texts.value]))
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return results.value.filter(({ asset }) => (kind.value === 'all' || asset.kind === kind.value)
    && (!q || [asset.name, asset.text, asset.model].some(value => value?.toLowerCase().includes(q))))
})
const date = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

async function load(source: typeof sources[number]) {
  if (source.loading || !source.more || controller.signal.aborted) return
  const token = syncRequestToken(auth)
  if (!token || !ownerId || resolveCreativeUserId(token) !== ownerId) {
    source.failure = 401
    return
  }
  source.loading = true
  source.failure = 0
  try {
    const result = await loadCreationPage(source.key, source.page, ownerId, token, controller.signal)
    if (controller.signal.aborted || ownerId !== resolveCreativeUserId(auth.token)) return
    source.items.push(...result.items)
    source.more = result.more
    source.page++
  } catch (error) {
    if (!controller.signal.aborted) source.failure = Number((error as { status?: number })?.status) || -1
  } finally {
    source.loading = false
    // Only retry a read when the same account has already renewed its session.
    if (!controller.signal.aborted && source.failure === 401 && token !== syncRequestToken(auth)
      && ownerId === resolveCreativeUserId(auth.token)) void load(source)
  }
}
function signIn() {
  const current = auth.token
  if (syncRequestToken(auth) !== current) return
  ss.set('loginRedirect', location.pathname + location.search + location.hash)
  auth.setLoginDialog(true)
}
watch(() => auth.token, token => {
  if (!ownerId || resolveCreativeUserId(token) !== ownerId) {
    controller.abort()
    emit('close')
    return
  }
  sources.filter(source => source.failure === 401).forEach(load)
})
onMounted(() => relevant.value.forEach(load))
onBeforeUnmount(() => controller.abort())

function disabled(asset: AgentAsset) {
  const key = referenceKey(asset)
  return excluded.value.has(key) || (!selected.value.has(key) && selected.value.size >= limit.value)
}
function toggle(asset: AgentAsset) {
  if (disabled(asset)) return
  const key = referenceKey(asset)
  if (!selected.value.delete(key)) selected.value.set(key, asset)
}
function close() {
  if (preview.value) preview.value = undefined
  else emit('close')
}
</script>

<template>
  <NModal :show="true" @update:show="value => { if (!value) close() }">
    <div class="creative-chat creation-picker" role="dialog" aria-modal="true" aria-label="我的创作">
      <header>
        <button v-if="preview" class="back" aria-label="返回我的创作" @click="preview = undefined"><Icon icon="arrow-up" /></button>
        <h2>{{ preview?.name || '我的创作' }}</h2>
        <button class="close" aria-label="关闭" @click="close"><Icon icon="x" /></button>
      </header>
      <div v-if="preview" class="preview">
        <img v-if="preview.kind === 'image'" :src="previewMediaUrl(preview.url)" :alt="preview.name" />
        <video v-else-if="preview.kind === 'video'" :src="previewMediaUrl(preview.url)" playsinline controls autoplay />
        <audio v-else-if="preview.kind === 'audio'" :src="previewMediaUrl(preview.url)" controls autoplay />
        <p v-else>{{ preview.text }}</p>
      </div>
      <div v-show="!preview" class="browser">
        <div class="filters">
          <div class="tabs">
            <button v-for="(label, key) in visibleTabs" :key="key" :data-kind="key" :aria-pressed="kind === key" @click="kind = key as keyof typeof tabs">
              {{ label }}
            </button>
          </div>
          <label><Icon icon="search" /><input v-model="search" type="search" aria-label="搜索创作结果" placeholder="搜索作品、文字或模型" /></label>
        </div>
        <div v-if="needsLogin" role="alert">
          <template v-if="auth.isAuthorizedLogin">登录已失效，请从原平台重新进入。</template>
          <template v-else>
            登录已失效，请重新登录后查看我的创作。
            <button @click="signIn">重新登录</button>
          </template>
        </div>
        <div v-for="source in needsLogin ? [] : errors" :key="source.key" role="alert">
          {{ historySources[source.key].name }}加载失败{{ source.failure > 0 ? '（' + source.failure + '）' : '' }}
          <button @click="load(source)">重试</button>
        </div>
        <div :key="kind" class="scroll">
          <div v-if="filtered.length" class="results">
            <article v-for="{ asset, createdAt } in filtered" :key="asset.id">
              <button class="result" :aria-label="asset.name" :title="asset.name" :disabled="disabled(asset)"
                :aria-pressed="selected.has(referenceKey(asset))" @click="toggle(asset)">
                <span class="media">
                  <img v-if="asset.kind === 'image' || asset.cover" :src="previewMediaUrl(asset.cover || asset.url)" loading="lazy" alt="" />
                  <video v-else-if="asset.kind === 'video'" :src="previewMediaUrl(asset.url)" muted playsinline preload="metadata" />
                  <span v-else-if="asset.kind === 'text'" class="excerpt">{{ asset.text }}</span>
                  <Icon v-else icon="microphone" />
                  <span v-if="excluded.has(referenceKey(asset))" class="added">已添加</span>
                  <span v-else class="check"><Icon v-if="selected.has(referenceKey(asset))" icon="circle-check" /></span>
                </span>
                <strong>{{ asset.name }}</strong>
                <small>{{ tabs[asset.kind as keyof typeof tabs] }}<template v-if="createdAt"> · {{ date.format(createdAt) }}</template></small>
              </button>
              <button class="expand" :aria-label="'预览' + asset.name" title="预览" @click="preview = asset">
                <Icon :icon="asset.kind === 'audio' || asset.kind === 'video' ? 'play' : 'expand'" />
              </button>
            </article>
          </div>
          <div v-else-if="!loading && !errors.length && !needsLogin" class="empty">
            <Icon icon="folder" />
            {{ search.trim() ? '已加载的作品中没有匹配结果' : more ? '这批记录中没有可引用的作品' : '暂无可引用的创作结果' }}
          </div>
          <div v-if="loading" class="progress"><NSpin :size="22" /></div>
          <button v-else-if="more" class="load-more" @click="relevant.filter(item => !item.failure).forEach(load)">加载更多</button>
        </div>
      </div>
      <footer>
        <span aria-live="polite">已选 {{ selected.size }} / {{ limit }}</span>
        <template v-if="preview">
          <button @click="preview = undefined">返回</button>
          <button class="confirm" :disabled="disabled(preview)" @click="toggle(preview); preview = undefined">
            {{ excluded.has(referenceKey(preview)) ? '已添加' : selected.has(referenceKey(preview)) ? '取消选择' : '选择作品' }}
          </button>
        </template>
        <template v-else>
          <button v-if="selected.size" class="clear" @click="selected.clear()">清空</button>
          <button @click="close">取消</button>
          <button class="confirm" :disabled="!selected.size || selected.size > limit" @click="emit('confirm', Array.from(selected.values()))">
            {{ confirmLabel || (replaceAudio ? '替换录音' : '添加到对话') }}
          </button>
        </template>
      </footer>
    </div>
  </NModal>
</template>

<style scoped>
.creation-picker {
  width: min(960px, 94vw);
  height: min(720px, 86dvh);
  flex-direction: column;
  border: 1px solid var(--cc-line);
  border-radius: 16px;
  padding: 0 24px;
  box-shadow: 0 18px 60px #0003;
  overflow: hidden;
}
.browser { display: flex; flex: 1; min-height: 0; flex-direction: column; }
header, .filters, .tabs, label, footer, .media, .check, .expand, .preview, .empty, .progress {
  display: flex;
  align-items: center;
}
button { border: 0; padding: 0; background: transparent; color: inherit; }
header { gap: 12px; padding: 21px 0 16px; }
h2, strong { margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
h2 { font-size: 18px; font-weight: 600; flex: 1; }
.close, .back { display: grid; place-items: center; width: 30px; height: 30px; font-size: 21px; color: var(--cc-muted); }
.back { transform: rotate(-90deg); }
.filters { justify-content: space-between; gap: 14px; padding-bottom: 18px; }
.tabs { gap: 4px; }
.tabs button, .load-more, footer button { padding: 8px 15px; border-radius: 8px; }
.tabs button:hover, footer button:not(.confirm):enabled:hover, .load-more:hover { background: var(--cc-hover); }
.tabs button[aria-pressed="true"], footer .confirm { background: var(--cc-gold); color: #231e15; font-weight: 600; }
label { background: var(--cc-surface); border: 1px solid var(--cc-line); border-radius: 9px; padding: 8px 11px; gap: 7px; color: var(--cc-muted); }
label:focus-within { border-color: var(--cc-accent); }
.creation-picker input { width: 185px; background: transparent; outline: none; border: 0; color: var(--cc-text); font-size: 13px; }
.scroll, .preview { flex: 1; min-height: 0; overflow: auto; }
.scroll { padding: 3px 3px 18px; margin: 0 -3px; }
.results { display: grid; grid-template-columns: repeat(auto-fill, minmax(155px, 1fr)); gap: 18px 12px; }
article { position: relative; min-width: 0; }
.result { width: 100%; text-align: left; border-radius: 10px; }
.media {
  position: relative; justify-content: center; background: var(--cc-surface); aspect-ratio: 1.28;
  border-radius: 10px; overflow: hidden; box-shadow: 0 0 0 1px var(--cc-line); color: var(--cc-accent); font-size: 32px;
}
.result:hover .media { box-shadow: 0 0 0 1px var(--cc-accent); }
.result[aria-pressed="true"] .media { box-shadow: 0 0 0 2px var(--cc-accent); }
.media img, .media video { width: 100%; height: 100%; object-fit: cover; }
.excerpt { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; margin: 30px 14px 0; color: var(--cc-text); font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
.check, .added, .expand { position: absolute; color: white; background: #12120fa3; }
.check { right: 9px; top: 9px; border: 1px solid #fffa; border-radius: 50%; width: 19px; height: 19px; justify-content: center; font-size: 21px; }
[aria-pressed="true"] .check, .added { color: #211d16; background: var(--cc-gold); border-color: var(--cc-gold); }
.added { right: 8px; top: 8px; padding: 3px 6px; font-size: 11px; border-radius: 5px; }
.creation-picker .expand { left: 8px; top: 8px; border-radius: 7px; font-size: 16px; justify-content: center; width: 28px; height: 28px; }
strong, small { display: block; padding: 0 2px; }
strong { margin-top: 9px; font-size: 13px; font-weight: 500; }
small { margin-top: 4px; font-size: 11px; color: var(--cc-muted); }
.empty, .progress { flex-direction: column; justify-content: center; gap: 12px; padding: 25px 0; color: var(--cc-muted); }
.empty { height: 58%; }
.empty .svg-icon { font-size: 32px; }
.load-more { display: block; margin: 12px auto 0; color: var(--cc-accent); }
[role="alert"] { color: #d67d58; padding-bottom: 10px; }
[role="alert"] button, footer .clear { color: var(--cc-accent); margin-left: 8px; }
.preview { justify-content: center; }
.preview img, .preview video { max-width: 100%; max-height: 100%; object-fit: contain; }
.preview p { margin: auto; max-width: 630px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; }
footer { gap: 9px; padding: 16px 0; border-top: 1px solid var(--cc-line); }
footer span { margin-right: auto; font-size: 13px; }
footer button { border: 1px solid var(--cc-line); }
footer .confirm, footer .clear { border-color: transparent; }
footer .confirm:enabled:hover { background: color-mix(in srgb, var(--cc-gold) 80%, white); }
footer .confirm:enabled:active { background: color-mix(in srgb, var(--cc-gold) 90%, #231e15); }
footer .confirm:disabled {
  background: var(--cc-hover);
  color: color-mix(in srgb, var(--cc-text) 68%, var(--cc-hover));
  opacity: 1;
}
@media (max-width: 660px) {
  .creation-picker { padding: 0 14px; height: 90dvh; }
  .filters { align-items: stretch; flex-direction: column-reverse; }
  .tabs { justify-content: space-between; }
  .tabs button, footer button { padding: 7px 9px; }
  .creation-picker input { flex: 1; min-width: 0; }
  .results { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  footer { flex-wrap: wrap; gap: 5px; }
  footer .clear { margin-left: 0; padding: 4px; }
}
</style>
