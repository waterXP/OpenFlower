<script setup lang="ts">
import { sanitizeHtml } from '@openflower/ui/safe-html'
import { NodeResizer } from '@vue-flow/node-resizer'
import CanvasNodeToolbar from '../toolbar/CanvasNodeToolbar.vue'
import { Handle, Position } from '@vue-flow/core'
import { NModal, NTooltip } from 'naive-ui'
import { computed, onMounted, watch, nextTick, ref } from 'vue'
import MarkdownIt from 'markdown-it'
import mdKatex from '@traptitech/markdown-it-katex'
import { externalLinks } from '@/utils/markdown'
import hljs from 'highlight.js'
import { useVueFlow } from '@vue-flow/core'
import { t } from '@/locales'
defineOptions({ inheritAttrs: false })
const props = defineProps<{ id: string; data: any; selected: boolean; editable: boolean; isLocked: boolean; rows: number; registerNodeEl?: (id: string, el: Element | null) => void }>()
const emit = defineEmits<{ (e: 'update:content', v: string): void; (e: 'focus'): void; (e: 'blur'): void; (e: 'start-edit-title'): void; (e: 'commit-edit-title', ev: FocusEvent): void; (e: 'connect-start'): void; (e: 'connect-start-left'): void; (e: 'updateNodeInternals'): void }>()

const mdi = new MarkdownIt({
  html: true,
  linkify: true,
  highlight(code, language) {
    const validLang = !!(language && hljs.getLanguage(language))
    if (validLang) {
      const lang = language || ''
      return hljs.highlight(code, { language: lang }).value
    }
    return hljs.highlightAuto(code).value
  }
})
mdi.use(externalLinks)
mdi.use(mdKatex, { blockClass: 'katexmath-block primaryRadius p-[10px] rounded-md', errorColor: ' #cc0000' })

const renderedHtml = computed(() => sanitizeHtml(mdi.render(String((props.data || {}).content || ''))))
const { zoomIn, zoomOut, updateNodeInternals } = useVueFlow()
const isEditing = ref(false)
const editRef = ref<HTMLElement | null>(null)
const fullscreenRef = ref<HTMLElement | null>(null)
const editableHtml = ref('')
const fullscreenVisible = ref(false)

function startEdit() {
  if (props.isLocked) return
  isEditing.value = true
  nextTick(() => {
    if (editRef.value) {
      editableHtml.value = renderedHtml.value
      editRef.value.innerHTML = editableHtml.value
      try { focusEnd(editRef.value) } catch {}
    }
  })
}

function openFullscreen() {
  if (props.isLocked) return
  fullscreenVisible.value = true
}

function getContent(): string {
  return String((props.data || {}).content || '')
}

function withEditable(fn: (el: HTMLElement | null) => void) {
  if (fullscreenVisible.value) {
    nextTick(() => fn(fullscreenRef.value))
    return
  }
  if (!isEditing.value) {
    startEdit()
    nextTick(() => fn(editRef.value))
  } else {
    fn(editRef.value)
  }
}

function applyInlineWrapper(prefix: string) {
  const cmd = prefix === '**' ? 'bold' : prefix === '*' ? 'italic' : null
  if (cmd) {
    withEditable((el) => {
      if (!el) return
      el.focus()
      document.execCommand(cmd)
      emit('update:content', el.innerHTML)
    })
  }
}

function applyHeading(level: number) {
  withEditable((el) => {
    if (!el) return
    el.focus()
    const tag = level > 0 ? `H${level}` : 'P'
    document.execCommand('formatBlock', false, tag)
    emit('update:content', el.innerHTML)
  })
}

function applyList(kind: 'ordered' | 'unordered') {
  withEditable((el) => {
    if (!el) return
    el.focus()
    document.execCommand(kind === 'ordered' ? 'insertOrderedList' : 'insertUnorderedList')
    emit('update:content', el.innerHTML)
  })
}

function insertDivider() {
  withEditable((el) => {
    if (!el) return
    el.focus()
    document.execCommand('insertHorizontalRule')
    emit('update:content', el.innerHTML)
  })
}


async function copyAll() {
  const content = getContent()
  try {
    await navigator.clipboard.writeText(content)
    window.$message && window.$message.success(t('canvas.nodes.textToolbar.copySuccess'))
  } catch (err) {
    try {
      const helper = document.createElement('textarea')
      helper.value = content
      helper.setAttribute('readonly', 'true')
      helper.style.position = 'fixed'
      helper.style.opacity = '0'
      document.body.appendChild(helper)
      helper.select()
      document.execCommand('copy')
      document.body.removeChild(helper)
      window.$message && window.$message.success(t('canvas.nodes.textToolbar.copySuccess'))
    } catch {
      window.$message && window.$message.error(t('canvas.nodes.textToolbar.copyFailed'))
    }
  }
}

function stopEdit() {
  if (!isEditing.value) return
  isEditing.value = false
}

function onInputBlur() {
  stopEdit()
  emit('blur')
}
function focusEnd(el: HTMLElement) {
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const sel = window.getSelection()
  if (!sel) return
  sel.removeAllRanges()
  sel.addRange(range)
}
function findBlock(node: Node | null): HTMLElement | null {
  let cur: Node | null = node
  while (cur && cur !== document.body) {
    if (cur instanceof HTMLElement) {
      const tag = cur.tagName.toLowerCase()
      if (['div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li'].includes(tag)) return cur
    }
    cur = cur.parentNode
  }
  return null
}
function applyHeadingShortcut() {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount) return
  const range = sel.getRangeAt(0)
  const block = findBlock(range.startContainer)
  if (!block) return
  const text = block.textContent || ''
  const match = text.match(/^(#{1,4})\s+(.*)$/)
  if (!match) return
  const level = match[1].length
  const content = match[2]
  const newEl = document.createElement(`h${level}`)
  newEl.textContent = content
  block.replaceWith(newEl)
  focusEnd(newEl)
}
function onEditableInput(e: Event) {
  const el = e.target as HTMLElement
  if (!el) return
  emit('update:content', el.innerHTML)
}
function onEditableKeyup(e: KeyboardEvent) {
  if (e.key !== ' ') return
  const el = e.currentTarget as HTMLElement
  if (!el) return
  applyHeadingShortcut()
  emit('update:content', el.innerHTML)
}

watch(fullscreenVisible, (v) => {
  if (!v) return
  nextTick(() => {
    if (fullscreenRef.value) {
      editableHtml.value = renderedHtml.value
      fullscreenRef.value.innerHTML = editableHtml.value
      try { focusEnd(fullscreenRef.value) } catch {}
    }
  })
})
function onMarkdownWheel(e: WheelEvent) {
  const isCmd = (e as any).metaKey || (e as any).ctrlKey
  if (!isCmd) return
  e.preventDefault()
  e.stopPropagation()
  if (e.deltaY < 0) zoomIn()
  else zoomOut()
}

onMounted(() => {
  nextTick(() => updateNodeInternals([props.id]))
})

watch(renderedHtml, () => {
  nextTick(() => updateNodeInternals([props.id]))
})

watch(() => props.selected, (v) => {
  if (!v) stopEdit()
})
</script>

<template>
  <div
    class="node-card relative w-full min-h-[120px] h-full box-border bg-white dark:bg-[#181818] border rounded-lg shadow-md hover:shadow-lg p-2.5 flex flex-col gap-2 transition-shadow duration-200"
    :class="[selected ? 'border-[#666666] shadow-[0_0_10px_rgba(102,102,102,0.3)]' : 'border-[#e5e7eb] dark:border-[#333]']"
    :ref="el => registerNodeEl && registerNodeEl(id, el as Element | null)"
    @dblclick.stop="startEdit"
  >
    <CanvasNodeToolbar v-if="selected">
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(1)">
              H1
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.heading1') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(2)">
              H2
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.heading2') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(3)">
              H3
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.heading3') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(4)">
              H4
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.heading4') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(0)">
              <SvgIcon icon="tabler:pilcrow" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.paragraph') }}
        </NTooltip>
        <div class="w-[1px] h-4 bg-gray-200 dark:bg-gray-700 mx-0.5"></div>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyInlineWrapper('**')">
              <SvgIcon icon="tabler:bold" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.bold') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyInlineWrapper('*')">
              <SvgIcon icon="tabler:italic" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.italic') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyList('ordered')">
              <SvgIcon icon="tabler:list-numbers" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.orderedList') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyList('unordered')">
              <SvgIcon icon="tabler:list" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.unorderedList') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="insertDivider">
              <SvgIcon icon="tabler:separator-horizontal" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.divider') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="copyAll">
              <SvgIcon icon="tabler:copy" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.copyAll') }}
        </NTooltip>
        <NTooltip trigger="hover" placement="bottom">
          <template #trigger>
            <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="openFullscreen">
              <SvgIcon icon="tabler:arrows-maximize" class="w-4 h-4" />
            </button>
          </template>
          {{ t('canvas.nodes.textToolbar.fullscreen') }}
        </NTooltip>
    </CanvasNodeToolbar>
    <NodeResizer v-if="selected" class="node-resizer" :min-width="160" :min-height="60" />
    <Handle type="target" :position="Position.Left" @mousedown="emit('connect-start-left')" />
    <div
      class="node-title-gray absolute -top-5 left-[5px] text-gray-400 dark:text-gray-300 text-[12px] outline-none cursor-text"
      :contenteditable="editable"
      @mousedown.stop
      @click="emit('start-edit-title')"
      @blur="(e)=>emit('commit-edit-title', e)"
    >{{ (data || {}).title || '' }}</div>
    <div class="node-content text w-full overflow-hidden flex flex-col flex-1 break-words min-h-0 relative">
      <div
        v-if="!isEditing"
        class="text-display markdown-body p-0 leading-[1.6] flex-1 min-h-0 overflow-auto text-gray-700 dark:text-gray-200"
        v-safe-html="renderedHtml"
        @wheel="onMarkdownWheel"
      ></div>
      <div v-else class="text-edit flex flex-col gap-2 flex-1 min-h-0">
        <div
          ref="editRef"
          class="text-editor text-editor-ce markdown-body flex-1 min-h-0 overflow-y-auto"
          :contenteditable="!isLocked"
          spellcheck="false"
          @input="onEditableInput"
          @keyup="onEditableKeyup"
          @focus="()=>emit('focus')"
          @blur="onInputBlur"
        ></div>
      </div>
      <div v-if="(data || {}).isLoading" class="glass-gradient">
        <div class="beam-loading"></div>
      </div>
    </div>
    <Handle type="source" :position="Position.Right" @mousedown="emit('connect-start')" />
  </div>
  <NModal
    v-model:show="fullscreenVisible"
    preset="card"
    :mask-closable="true"
    :style="{ width: 'min(1100px, 92vw)', height: 'min(82vh, 900px)' }"
    :content-style="{ padding: '0', height: '100%' }"
    :header-style="{ display: 'none' }"
    class="text-fullscreen-modal"
  >
    <div class="w-full h-full flex flex-col">
      <div class="flex items-center gap-2 px-3 py-2 border-b border-gray-200 dark:border-[#333]">
        <div class="min-w-0 flex-1 text-sm text-gray-600 dark:text-gray-300 truncate">
          {{ (data || {}).title || t('canvas.nodes.text') }}
        </div>
        <div class="flex items-center justify-center flex-wrap gap-1">
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(1)">
                H1
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.heading1') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(2)">
                H2
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.heading2') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(3)">
                H3
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.heading3') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(4)">
                H4
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.heading4') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded text-sm hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyHeading(0)">
                {{ t('canvas.nodes.textToolbar.paragraph') }}
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.paragraph') }}
          </NTooltip>
          <div class="w-[1px] h-4 bg-gray-200 dark:bg-gray-700 mx-0.5"></div>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyInlineWrapper('**')">
                <SvgIcon icon="tabler:bold" class="w-4 h-4" />
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.bold') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyInlineWrapper('*')">
                <SvgIcon icon="tabler:italic" class="w-4 h-4" />
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.italic') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyList('ordered')">
                <SvgIcon icon="tabler:list-numbers" class="w-4 h-4" />
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.orderedList') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="applyList('unordered')">
                <SvgIcon icon="tabler:list" class="w-4 h-4" />
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.unorderedList') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="insertDivider">
                <SvgIcon icon="tabler:separator-horizontal" class="w-4 h-4" />
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.divider') }}
          </NTooltip>
          <NTooltip trigger="hover" placement="bottom">
            <template #trigger>
              <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 hover:text-[#edcf83] transition-colors" @click.stop="copyAll">
                <SvgIcon icon="tabler:copy" class="w-4 h-4" />
              </button>
            </template>
            {{ t('canvas.nodes.textToolbar.copyAll') }}
          </NTooltip>
        </div>
        <div class="flex-1 flex justify-end">
          <button class="px-2 py-1.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 transition-colors" @click="fullscreenVisible = false">
            <SvgIcon icon="tabler:x" class="w-4 h-4" />
          </button>
        </div>
      </div>
      <div class="flex-1 p-4 text-fullscreen-body">
        <div
          ref="fullscreenRef"
          class="text-editor text-fullscreen-editor text-editor-ce markdown-body"
          :contenteditable="!isLocked"
          spellcheck="false"
          @input="onEditableInput"
          @keyup="onEditableKeyup"
        ></div>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
.markdown-body { font-size: 14px; background: transparent !important; line-height: 1.5 !important; }
.markdown-body p { white-space: pre-wrap; margin: 0.15rem 0; }
.markdown-body h1 { font-size: 1.5rem; font-weight: 700; margin: 0.35rem 0; }
.markdown-body h2 { font-size: 1.25rem; font-weight: 700; margin: 0.3rem 0; }
.markdown-body h3 { font-size: 1.125rem; font-weight: 700; margin: 0.25rem 0; }
.markdown-body h4, .markdown-body h5, .markdown-body h6 { font-weight: 700; margin: 0.2rem 0; }
.markdown-body ul { list-style-type: disc; padding-left: 1.25rem; margin: 0.15rem 0; }
.markdown-body ol { list-style-type: decimal; padding-left: 1.25rem; margin: 0.15rem 0; }
.markdown-body li { margin: 0.08rem 0; }
.markdown-body blockquote { border-left: 4px solid rgba(59,130,246,0.6); padding-left: 0.75rem; margin: 0.3rem 0; color: #374151; }
.markdown-body pre { margin: 0.2rem 0; padding: 0.75rem; border-radius: 0.5rem; overflow: auto; }
.markdown-body code { border-radius: 0.25rem; padding: 0 0.25rem; }
html.dark .markdown-body blockquote { border-left-color: rgba(59,130,246,0.6); color: #d1d5db; }
html.dark .markdown-body pre { }
:deep(.text-editor-ce) {
  width: 100%;
  flex: 1;
  min-height: 0;
  box-sizing: border-box;
  line-height: 1.6 !important;
  user-select: text;
  padding: 0 !important;
  outline: none;
  background: transparent !important;
  overflow-y: auto;
}
:deep(.text-fullscreen-body) {
  min-height: 0;
  overflow: auto;
}
</style>
