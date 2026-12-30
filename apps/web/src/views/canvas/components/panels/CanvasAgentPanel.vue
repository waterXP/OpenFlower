<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { NButton, NIcon, NSelect } from 'naive-ui'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import type { CanvasAgentMention } from '@/api/canvasAgent'
import { imageSeriesCount } from '../../agent/imageSeries'
import { plainMentionText } from '../../utils/mentionText'
import { useMentionMenuNavigation } from '../../composables/useMentionMenuNavigation'
import { useMentionMenuPosition } from '../../composables/useMentionMenuPosition'
import { useCanvasAgentMentions } from '../../agent/useCanvasAgentMentions'
import type { MentionNode } from '../../agent/canvasAgentMentions'
import { AtOutline, DocumentTextOutline, FilmOutline, ImageOutline, MusicalNotesOutline, ReaderOutline, ArrowUpOutline, ChatbubbleEllipsesOutline, ChevronForwardOutline, CloseOutline, StopOutline, TrashOutline } from '@vicons/ionicons5'

type AgentMessage = {
  id: string
  role: 'user' | 'assistant' | 'tool' | 'error'
  content: string
  title?: string
  status?: 'running' | 'success' | 'error'
}

const props = defineProps<{
  open: boolean
  busy: boolean
  phase: string
  messages: AgentMessage[]
  model: string
  models: Array<{ label: string; value: string; vision?: boolean }>
  nodes?: MentionNode[]
  selectedCount: number
  readonly?: boolean
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'send', prompt: string, mentions?: CanvasAgentMention[]): void
  (event: 'stop'): void
  (event: 'clear'): void
  (event: 'update:model', model: string): void
}>()

const draft = ref('')
const composer = ref<HTMLDivElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const activeModel = computed(() => props.models.find(option => option.value && option.value === props.model))
const supportsImages = computed(() => activeModel.value?.vision === true)
const mentions = useCanvasAgentMentions(props, draft, composer, supportsImages)
const { editor, range, options, hiddenImages, references } = mentions
const { menuId, active, activeId, handleKey } = useMentionMenuNavigation(menu, options, mentions.insert, mentions.closeMenu)
const mentionMenuStyle = useMentionMenuPosition(composer, menu, range)
const icons = { image: ImageOutline, video: FilmOutline, music: MusicalNotesOutline, note: ReaderOutline, text: DocumentTextOutline }
const messageList = ref<HTMLElement | null>(null)
const followingLatest = ref(true)
const imageCount = computed(() => references.value.filter(ref => ref.item?.type === 'image').length)
const incompatibleImages = computed(() => imageCount.value > 0 && !supportsImages.value)
const modelOptions = computed(() => !imageCount.value ? props.models : props.models.map(option =>
  option.vision ? option : { ...option, disabled: true, label: option.label + '（不支持图片附件）' }))
const seriesCount = computed(() => imageSeriesCount(draft.value, true))
const canSend = computed(() => !props.busy && !props.readonly && (seriesCount.value || (activeModel.value && !incompatibleImages.value)) && !mentions.invalid.value && Boolean(draft.value.trim()))
const inputHint = computed(() => {
  if (props.readonly) return '当前画布为只读，暂时无法使用助手。'
  if (seriesCount.value) return activeModel.value
    ? `将规划 ${seriesCount.value} 张图片，规划和生图分别计费。规划失败时最多提交一次生图。`
    : '暂无助手模型，将按原提示词提交一次生图。'
  if (!props.models.length) return '暂无可用模型，请联系管理员配置。'
  if (!activeModel.value) return '请选择一个可用模型。'
  if (incompatibleImages.value) return '当前助手模型不支持图片附件，请切换模型或移除图片引用。'
  if (mentions.invalid.value?.item?.unavailable) return `${mentions.invalid.value.token} 暂不可用，请等待上传完成或更换素材。`
  if (mentions.invalid.value) return `${mentions.invalid.value.token} 已失效，请重新选择素材。`
  if (mentions.error.value) return mentions.error.value
  const hints = []
  if (imageCount.value > 4) hints.push('助手最多查看 4 张图片，生成时按生成模型的限制使用。')
  if (references.value.some(ref => ['music', 'video'].includes(ref.item?.type || ''))) hints.push('视频和音频可用于生成，助手暂不能直接分析其内容。')
  return hints.join('')
})
const statusLabel = computed(() => props.phase || (props.busy ? '正在处理…' : '就绪'))
const modelThemeOverrides = {
  peers: {
    InternalSelection: {
      textColor: 'var(--agent-text)',
      textColorDisabled: 'var(--agent-muted)',
      placeholderColorDisabled: 'var(--agent-muted)',
    },
    InternalSelectMenu: {
      optionTextColorActive: 'var(--agent-model-accent)',
      optionTextColorPressed: 'var(--agent-model-accent)',
      optionCheckColor: 'var(--agent-model-accent)',
    },
  },
}
const examples = [
  { title: '整理选中素材', prompt: '把选中的素材整理成清晰的布局，保留原有内容。' },
  { title: '生成海报', prompt: '参考选中的素材，帮我设计并生成一张海报。' },
  { title: '拆分文案', prompt: '把选中的文案拆分为标题、正文和行动提示，分别放到文本节点中。' },
]

function send() {
  if (!canSend.value) return
  const prompt = plainMentionText(draft.value.trim())
  const refs = mentions.takeMentions()
  draft.value = ''
  followingLatest.value = true
  if (refs.length) emit('send', prompt, refs)
  else emit('send', prompt)
}

function onComposerKeydown(event: KeyboardEvent) {
  if (editor.isComposing() || event.isComposing || event.keyCode === 229) {
    event.stopPropagation()
    return
  }
  if (handleKey(event)) return
  if (event.key !== 'Enter') return editor.deleteChip(event)
  if (event.shiftKey) return editor.lineBreak(event)
  event.preventDefault()
  send()
}

function chooseExample(prompt: string) {
  if (props.readonly) return
  mentions.closeMenu()
  draft.value = prompt
  composer.value?.focus()
}

function trackScroll() {
  const element = messageList.value
  if (element) followingLatest.value = element.scrollHeight - element.scrollTop - element.clientHeight < 56
}

function toolStatus(message: AgentMessage) {
  if (message.status === 'running') return '处理中'
  if (message.status === 'success') return '已完成'
  if (message.status === 'error') return '未完成'
  return '操作记录'
}

watch(
  [() => props.open, () => props.messages.length, () => props.messages.at(-1)?.content, () => props.phase],
  async ([open], [wasOpen]) => {
    if (!open || (wasOpen && !followingLatest.value)) return
    await nextTick()
    const element = messageList.value
    if (element) element.scrollTop = element.scrollHeight
  },
  { flush: 'post' },
)
</script>

<template>
  <Transition name="canvas-agent-slide">
    <aside
      v-if="open"
      class="canvas-agent-panel"
      aria-label="画布助手"
      @pointerdown.stop
      @mousedown.stop
      @click.stop
      @dblclick.stop
      @wheel.stop
      @keydown.stop
      @keyup.stop
      @keydown.esc.stop="emit('close')"
    >
      <header class="canvas-agent-header">
        <div class="canvas-agent-title">
          <span class="canvas-agent-symbol"><NIcon :size="18"><ChatbubbleEllipsesOutline /></NIcon></span>
          <div><h2>画布助手</h2><p>把想法变成画布上的内容</p></div>
        </div>
        <div class="canvas-agent-header-actions">
          <NButton quaternary circle size="small" aria-label="清空会话" title="清空会话，不影响画布内容" :disabled="busy || !messages.length" @click="emit('clear')">
            <NIcon :size="16"><TrashOutline /></NIcon>
          </NButton>
          <NButton quaternary circle size="small" aria-label="关闭画布助手" @click="emit('close')">
            <NIcon :size="18"><CloseOutline /></NIcon>
          </NButton>
        </div>
      </header>

      <div class="canvas-agent-context">
        <span>{{ selectedCount > 0 ? `已选中 ${selectedCount} 个节点` : '当前画布' }}</span>
        <span v-if="readonly" class="canvas-agent-readonly">只读</span>
        <span v-else class="canvas-agent-phase" role="status" :title="statusLabel">
          <span class="canvas-agent-status-dot" :class="{ 'is-busy': busy }" />{{ statusLabel }}
        </span>
      </div>

      <div ref="messageList" class="canvas-agent-messages" role="log" aria-label="助手会话" aria-live="polite" @scroll="trackScroll">
        <div v-if="!messages.length" class="canvas-agent-empty">
          <h3>从一个想法开始</h3>
          <p>选中素材或输入 @ 引用画布节点。</p>
          <button v-for="example in examples" :key="example.title" type="button" class="canvas-agent-example" :disabled="readonly" @click="chooseExample(example.prompt)">
            <span>{{ example.title }}</span><NIcon :size="14"><ChevronForwardOutline /></NIcon>
          </button>
        </div>

        <template v-for="message in messages" :key="message.id">
          <details v-if="message.role === 'tool'" class="canvas-agent-tool" :class="{ 'has-error': message.status === 'error' }">
            <summary>
              <NIcon :size="13" class="canvas-agent-tool-chevron"><ChevronForwardOutline /></NIcon>
              <span class="canvas-agent-tool-title">{{ message.title || '画布操作' }}</span>
              <span class="canvas-agent-tool-status">{{ toolStatus(message) }}</span>
            </summary>
            <p class="canvas-agent-message-content">{{ message.content }}</p>
          </details>
          <article v-else class="canvas-agent-message" :class="`canvas-agent-message--${message.role}`">
            <div class="canvas-agent-message-author">{{ message.role === 'user' ? '你' : message.role === 'error' ? '暂时未能完成' : '画布助手' }}</div>
            <p class="canvas-agent-message-content">{{ message.content }}</p>
          </article>
        </template>
      </div>

      <form class="canvas-agent-composer" @submit.prevent="send">
        <label class="canvas-agent-model-label" for="canvas-agent-model">助手模型</label>
        <NSelect
          id="canvas-agent-model"
          :value="model || null"
          :options="modelOptions"
          :theme-overrides="modelThemeOverrides"
          :disabled="busy || readonly || !models.length"
          :to="false"
          placement="top-start"
          size="small"
          placeholder="选择模型"
          aria-label="助手模型"
          @update:value="(value: string) => emit('update:model', value)"
        />
        <div class="canvas-agent-input-wrap">
          <div v-if="range" ref="menu" :id="menuId" class="agent-mention-menu" :style="mentionMenuStyle" role="listbox" aria-label="画布素材" @mousedown.prevent>
            <button
              v-for="(item, i) in options" :key="item.nodeId" :id="`${menuId}-${i}`" type="button"
              role="option" :aria-selected="active === i" tabindex="-1"
              :title="item.name + ' · ' + item.nodeId" @mousemove="active = i" @click="mentions.insert(item)"
            >
              <span class="agent-mention-thumb" aria-hidden="true">
                <NIcon :size="17"><component :is="icons[item.type]" /></NIcon>
                <img v-if="item.type === 'image' && item.preview" :src="previewMediaUrl(item.preview)" :key="item.preview" alt="" loading="lazy" @error="($event.target as HTMLElement).hidden = true" />
                <video v-else-if="item.type === 'video' && item.preview" :src="previewMediaUrl(item.preview)" :key="'video-' + item.preview" muted playsinline preload="metadata" @error="($event.target as HTMLElement).hidden = true" />
              </span>
              <span class="agent-mention-name">
                <strong>{{ item.name }}</strong>
                <small>{{ item.label }}<template v-if="item.unavailable"> · 暂不可用</template><template v-if="item.snippet && item.snippet !== item.name"> · {{ item.snippet }}</template></small>
              </span>
              <small v-if="item.selected" class="agent-mention-selected">已选中</small>
            </button>
            <p v-if="hiddenImages">当前助手模型不支持图片附件，可切换模型后引用图片。</p>
            <p v-else-if="!options.length">{{ range.query ? '没有匹配的素材' : '画布上暂无可引用的素材' }}</p>
          </div>
          <div
            ref="composer"
            class="canvas-agent-input"
            role="textbox"
            aria-multiline="true"
            aria-label="发送给画布助手的消息"
            aria-autocomplete="list"
            :aria-controls="range ? menuId : undefined"
            :aria-activedescendant="activeId"
            :contenteditable="!readonly"
            :aria-readonly="!!readonly"
            :data-placeholder="busy ? '可以先写下一个想法…' : '描述你的想法，输入 @ 引用素材…'"
            :aria-expanded="!!range"
            @input="editor.input"
            @beforeinput="editor.beforeInput"
            @compositionstart="editor.composition"
            @compositionend="editor.composition"
            @paste="editor.paste"
            @copy="editor.copy"
            @cut="editor.copy"
            @drop.prevent
            @click="mentions.closeMenu"
            @keyup.left="mentions.closeMenu" @keyup.right="mentions.closeMenu"
            @blur="mentions.closeMenu"
            @keydown="onComposerKeydown"
          />
          <div class="canvas-agent-composer-actions">
            <button type="button" class="agent-mention-trigger" aria-label="引用画布素材" title="引用画布素材" :disabled="readonly" :aria-expanded="!!range" @mousedown.prevent @click="mentions.toggleMenu">
              <NIcon :size="17"><AtOutline /></NIcon>
            </button>
            <span class="canvas-agent-keyboard-hint">Enter 发送 · Shift+Enter 换行</span>
            <NButton v-if="busy" quaternary size="small" class="canvas-agent-stop" aria-label="停止助手" @click="emit('stop')">
              <template #icon><NIcon :size="14"><StopOutline /></NIcon></template>停止
            </NButton>
            <NButton v-else circle type="primary" size="small" attr-type="submit" aria-label="发送消息" :disabled="!canSend">
              <NIcon :size="18"><ArrowUpOutline /></NIcon>
            </NButton>
          </div>
        </div>
        <p v-if="inputHint" class="canvas-agent-hint" role="status">{{ inputHint }}</p>
        <p v-if="busy" class="canvas-agent-hint">停止助手不会撤销已提交的生成任务。</p>
        <p v-else class="canvas-agent-hint">对话和内容生成按所选模型计费。</p>
      </form>
    </aside>
  </Transition>
</template>

<style scoped src="../prompt/mentionChip.css"></style>
<style scoped>
.canvas-agent-panel {
  --agent-text: #333;
  --agent-muted: #666;
  --agent-model-accent: #765d20;
  --agent-border: rgba(0, 0, 0, 0.08);
  --agent-subtle: rgba(0, 0, 0, 0.025);
  position: absolute;
  top: 72px;
  right: 16px;
  bottom: 16px;
  z-index: 10020;
  display: flex;
  flex-direction: column;
  width: 360px;
  max-width: calc(100% - 24px);
  max-height: calc(100dvh - 96px);
  overflow: hidden;
  color: var(--agent-text);
  background: #fff;
  border: 1px solid var(--agent-border);
  border-radius: 16px;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.16);
  pointer-events: auto;
}
.dark .canvas-agent-panel {
  --agent-text: #e4e4e2;
  --agent-muted: #94948e;
  --agent-model-accent: var(--brand-accent, #edcf83);
  --agent-border: rgba(255, 255, 255, 0.09);
  --agent-subtle: rgba(255, 255, 255, 0.035);
  background: var(--brand-surface, #181816);
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.3);
}
.canvas-agent-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 16px 12px 14px 16px; }
.canvas-agent-title { display: flex; align-items: center; gap: 10px; min-width: 0; }
.canvas-agent-symbol { display: grid; place-items: center; width: 34px; height: 34px; flex-shrink: 0; border-radius: 10px; color: #887037; background: var(--brand-accent-soft, rgba(237, 207, 131, 0.12)); }
.dark .canvas-agent-symbol { color: var(--brand-accent, #edcf83); }
.canvas-agent-title h2 { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.5; }
.canvas-agent-title p { margin: 2px 0 0; color: var(--agent-muted); font-size: 11px; }
.canvas-agent-header-actions { display: flex; flex-shrink: 0; gap: 2px; }
.canvas-agent-context { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; border-block: 1px solid var(--agent-border); color: var(--agent-muted); font-size: 11px; }
.canvas-agent-context > :first-child { flex-shrink: 0; }
.canvas-agent-phase { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.canvas-agent-status-dot { flex-shrink: 0; width: 5px; height: 5px; border-radius: 50%; background: currentColor; opacity: 0.55; }
.canvas-agent-status-dot.is-busy { background: var(--brand-accent, #edcf83); opacity: 1; animation: agent-pulse 1.4s ease-in-out infinite; }
.canvas-agent-readonly { border: 1px solid var(--agent-border); border-radius: 4px; padding: 0 4px; }
.canvas-agent-messages { flex: 1; min-height: 72px; overflow-y: auto; overscroll-behavior: contain; padding: 18px 16px; scrollbar-width: thin; }
.canvas-agent-empty { padding: 20px 0; }
.canvas-agent-empty h3 { margin: 0 0 6px; font-size: 16px; font-weight: 600; }
.canvas-agent-empty > p { margin: 0 0 22px; color: var(--agent-muted); font-size: 12px; line-height: 1.7; }
.canvas-agent-example { display: flex; align-items: center; justify-content: space-between; width: 100%; margin-top: 8px; padding: 11px 12px; border: 1px solid var(--agent-border); border-radius: 9px; color: var(--agent-text); background: var(--agent-subtle); text-align: left; font-size: 12px; cursor: pointer; transition: border-color 150ms; }
.canvas-agent-example:hover:not(:disabled) { border-color: var(--brand-accent, #edcf83); }
.canvas-agent-example:disabled { cursor: not-allowed; opacity: 0.5; }
.canvas-agent-example:focus-visible { outline: 2px solid var(--brand-accent, #edcf83); outline-offset: 2px; }
.canvas-agent-message { margin-bottom: 18px; }
.canvas-agent-message--user { margin-left: 20px; padding: 10px 12px; border-radius: 10px; background: var(--agent-subtle); }
.canvas-agent-message-author { margin-bottom: 5px; color: var(--agent-muted); font-size: 10px; }
.canvas-agent-message-content { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; line-height: 1.8; }
.canvas-agent-message--error { padding: 10px 12px; border: 1px solid rgba(214, 91, 91, 0.24); border-radius: 9px; }
.canvas-agent-message--error .canvas-agent-message-author, .canvas-agent-tool.has-error .canvas-agent-tool-status { color: #cf6969; }
.canvas-agent-tool { margin-bottom: 12px; border: 1px solid var(--agent-border); border-radius: 8px; }
.canvas-agent-tool summary { display: flex; align-items: center; gap: 6px; padding: 9px 10px; cursor: pointer; list-style: none; font-size: 11px; }
.canvas-agent-tool summary::-webkit-details-marker { display: none; }
.canvas-agent-tool-chevron { flex-shrink: 0; color: var(--agent-muted); transition: transform 150ms; }
.canvas-agent-tool[open] .canvas-agent-tool-chevron { transform: rotate(90deg); }
.canvas-agent-tool-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.canvas-agent-tool-status { margin-left: auto; flex-shrink: 0; color: var(--agent-muted); font-size: 10px; }
.canvas-agent-tool .canvas-agent-message-content { padding: 0 12px 10px; color: var(--agent-muted); font-size: 12px; }
.canvas-agent-composer { flex-shrink: 0; padding: 12px 14px 14px; border-top: 1px solid var(--agent-border); }
.canvas-agent-model-label { display: block; margin-bottom: 6px; color: var(--agent-text); font-size: 12px; font-weight: 500; }
.canvas-agent-input-wrap { position: relative; margin-top: 10px; padding: 10px; border: 1px solid var(--agent-border); border-radius: 11px; background: var(--agent-subtle); transition: border-color 150ms; }
.agent-mention-trigger { display: grid; place-items: center; width: 26px; height: 26px; margin-right: auto; border-radius: 7px; color: var(--agent-muted); }
.agent-mention-trigger:hover, .agent-mention-trigger[aria-expanded=true] { background: var(--agent-border); color: var(--agent-text); }
.agent-mention-menu { position: absolute; inset: auto -1px calc(100% + 6px); z-index: 5; max-height: min(248px, 32dvh); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 4px; background: white; border: 1px solid var(--agent-border); border-radius: 12px; box-shadow: 0 6px 24px #0002; }
.dark .agent-mention-menu { background: var(--brand-surface, #181816); }
.agent-mention-menu button { display: flex; align-items: center; width: 100%; padding: 7px 8px; gap: 10px; text-align: left; border-radius: 8px; }
.agent-mention-menu button[aria-selected=true] { background: var(--agent-border); }
.agent-mention-thumb { position: relative; width: 34px; height: 34px; display: grid; place-items: center; border-radius: 6px; background: var(--agent-subtle); flex-shrink: 0; overflow: hidden; }
.agent-mention-thumb img, .agent-mention-thumb video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.agent-mention-name { min-width: 0; }
.agent-mention-name strong, .agent-mention-name small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agent-mention-name strong { font-size: 12px; font-weight: 500; }
.agent-mention-name small, .agent-mention-menu p { color: var(--agent-muted); font-size: 11px; }
.agent-mention-menu p { padding: 12px; text-align: center; }
.agent-mention-selected { flex-shrink: 0; margin-left: auto; color: var(--agent-model-accent); font-size: 11px; }
.canvas-agent-input-wrap:focus-within { border-color: var(--brand-accent, #edcf83); }
.canvas-agent-input { display: block; width: 100%; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; scrollbar-width: thin; min-height: 66px; max-height: 160px; resize: vertical; border: 0; outline: 0; color: inherit; background: transparent; font: inherit; font-size: 13px; line-height: 1.7; }
.canvas-agent-input:empty::before { content: attr(data-placeholder); pointer-events: none; color: var(--agent-muted); }
.canvas-agent-input[aria-readonly=true] { cursor: not-allowed; }
.canvas-agent-input :deep(.media-mention-chip) { position: relative; }
.canvas-agent-input :deep(.media-mention-chip.is-unavailable) { border-color: #e88080; }
.canvas-agent-input :deep(.agent-mention-remove) { position: absolute; left: 3px; width: 16px; height: 16px; border-radius: 50%; opacity: 0; background: #444; color: white; cursor: pointer; }
.canvas-agent-input :deep(.agent-mention-remove::before) { content: '×'; }
.canvas-agent-input :deep(.media-mention-chip:hover .agent-mention-remove) { opacity: 1; }
.canvas-agent-composer-actions { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 8px; }
.canvas-agent-keyboard-hint { color: var(--agent-muted); font-size: 9px; }
.canvas-agent-stop { color: var(--agent-muted); }
.canvas-agent-hint { margin: 8px 2px 0; color: var(--agent-muted); font-size: 10px; line-height: 1.6; }
.canvas-agent-slide-enter-active, .canvas-agent-slide-leave-active { transition: transform 180ms ease, opacity 180ms ease; }
.canvas-agent-slide-enter-from, .canvas-agent-slide-leave-to { transform: translateX(12px); opacity: 0; }
@keyframes agent-pulse { 50% { opacity: 0.35; } }
@media (max-width: 640px) { .canvas-agent-panel { top: 64px; right: 12px; bottom: 12px; max-height: calc(100dvh - 88px); } .canvas-agent-keyboard-hint { display: none; } .canvas-agent-composer-actions { justify-content: flex-end; } }
@media (max-height: 540px) { .canvas-agent-panel { top: 56px; bottom: 8px; max-height: calc(100dvh - 72px); } .canvas-agent-header { padding-block: 8px; } .canvas-agent-composer { padding-block: 8px; } .canvas-agent-input { min-height: 40px; max-height: 80px; } }
@media (prefers-reduced-motion: reduce) { .canvas-agent-slide-enter-active, .canvas-agent-slide-leave-active { transition: none; } .canvas-agent-status-dot.is-busy { animation: none; } }
</style>
