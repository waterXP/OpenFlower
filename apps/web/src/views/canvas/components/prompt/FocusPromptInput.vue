<template>
  <div class="focus-prompt-wrapper w-full relative">
    <!-- 基于 contenteditable 的混排编辑器 -->
    <div
      ref="editorRef"
      class="focus-prompt-editor custom-scrollbar"
      contenteditable="true"
      spellcheck="false"
      data-gramm="false"
      @input="handleInput"
      @beforeinput="handleBeforeInput"
      @paste="pastePlainText"
      @blur="handleBlur"
      @keydown="handleKeydown"
      :data-placeholder="chips.length === 0 && !value ? placeholder : ''"
    ></div>

    <!-- 焦点芯片切换菜单 -->
    <NPopover
      v-model:show="showMenu"
      trigger="manual"
      placement="top"
      :x="menuX"
      :y="menuY"
      style="padding: 0; background: transparent; border: none; box-shadow: none;"
    >
      <div v-if="activeChipAltMenu" class="flex flex-col min-w-[120px] bg-gray-900 border border-[#edcf83]/30 rounded-lg shadow-xl overflow-hidden py-1">
        <div class="text-[11px] text-gray-500 px-3 py-1.5 select-none bg-black/20 font-medium">✦ 切换部位</div>
        <div class="max-h-[200px] overflow-y-auto custom-scrollbar">
          <button
            v-for="alt in activeChipAltMenu.alternatives"
            :key="alt.id"
            class="w-full px-3 py-2 text-[12px] text-left hover:bg-[#edcf83]/20 transition-colors flex items-center justify-between"
            :class="{ 'text-[#edcf83] font-semibold bg-[#edcf83]/10': alt.label === activeChipAltMenu?.label, 'text-gray-200': alt.label !== activeChipAltMenu?.label }"
            @click="handleReplaceChip(activeChipAltMenu!.id, alt)"
          >
            <span>{{ alt.label }}</span>
            <span v-if="alt.label === activeChipAltMenu?.label" class="text-[#edcf83]">✓</span>
          </button>
        </div>
      </div>
    </NPopover>

    <!-- @引用下拉菜单 -->
    <div
      v-if="subjectMenuOpen && filteredMentionOptions.length"
      class="absolute left-0 bottom-full mb-2 w-[320px] max-h-[220px] overflow-auto rounded-lg border border-white/10 bg-[#181818] shadow-xl z-50"
    >
      <div
        v-for="it in filteredMentionOptions"
        :key="it.key"
        class="px-3 py-2 text-sm text-white/90 hover:bg-white/10 cursor-pointer flex items-center gap-2"
        @mousedown.prevent
        @click.stop="insertMentionOption(it)"
      >
        <img v-if="it.thumb" :src="previewMediaUrl(it.thumb)" class="w-7 h-7 object-cover rounded-md border border-white/10" />
        <div class="flex flex-col min-w-0">
          <div class="font-medium truncate">{{ it.name }}</div>
          <div class="text-xs text-gray-400 truncate">@{{ it.insertText }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { ref, computed, onMounted, watch, onBeforeUnmount, nextTick } from 'vue'
import { NPopover } from 'naive-ui'
import { useFocusEdit, type FocusChip, type FocusSegment } from '../../composables/useFocusEdit'
import { pastePlainText } from '../../utils/pastePlainText'
import { renderFocusChipContent } from '../../utils/renderFocusChip'

const focusEdit = useFocusEdit()

type SubjectOption = { id: string; name: string; desc?: string; voice_id?: string; images: string[]; scope: 'mine' | 'team'; assetId: string }
type MediaMentionOption = { token: string; label: string; mediaType: 'image' | 'video' | 'audio'; url: string; index: number; sourceNodeId?: string; title?: string }
type MentionOption = { key: string; kind: 'subject' | 'media'; insertText: string; name: string; thumb?: string; raw: any }

const props = defineProps<{
  value: string
  chips: FocusChip[]
  activeMode?: boolean
  placeholder?: string
  subjectOptions?: SubjectOption[]
  mediaMentionOptions?: MediaMentionOption[]
}>()

const emit = defineEmits<{
  (e: 'update:value', val: string): void
  (e: 'update:chips', val: FocusChip[]): void
  (e: 'blur'): void
  (e: 'subject-mention', id: string): void
  (e: 'media-mention', option: MediaMentionOption): void
}>()

const editorRef = ref<HTMLDivElement | null>(null)
let isComposing = false
let observer: MutationObserver | null = null
let isProgrammaticUpdate = false

// Popover 菜单状态
const showMenu = ref(false)
const menuX = ref(0)
const menuY = ref(0)
const activeChipAltMenu = ref<FocusChip | null>(null)

// 跳过由 replaceChip 触发的全量 renderEditor
let skipNextRender = false

// 轻量级计算属性：只追踪提取中的 session 数量，避免深度监听整个 activeSessions 数组
const extractingCount = computed(() => focusEdit.activeSessions.value.filter(s => s.isExtracting).length)
const mediaOptionMap = computed(() => {
  const map = new Map<string, MediaMentionOption>()
  ;(props.mediaMentionOptions || []).forEach((it) => {
    const token = String(it?.token || '').trim()
    if (token) map.set(token, it)
  })
  return map
})

function hasMediaReferenceText(text: string) {
  return /@(图|视频|音频)\d+/.test(String(text || ''))
}

// ── DOM 与 数据同步 ──

function serializeNodeToPromptText(node: Node, activeChipIds?: Set<string>) {
  let text = ''

  function traverse(current: Node) {
    if (current.nodeType === Node.TEXT_NODE) {
      if (current.nodeValue !== '\u200B') text += current.nodeValue || ''
      return
    }
    if (current.nodeType !== Node.ELEMENT_NODE && current.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return

    const el = current as HTMLElement
    if (current.nodeType === Node.ELEMENT_NODE) {
      if (el.hasAttribute('data-media-token')) {
        const token = el.getAttribute('data-media-token')
        if (token) text += `@${token}`
        return
      }
      if (el.hasAttribute('data-chip-id')) {
        const chipId = el.getAttribute('data-chip-id')
        if (chipId) {
          activeChipIds?.add(chipId)
          text += `⟪chip:${chipId}⟫`
        }
        return
      }
      if (el.hasAttribute('data-loading')) return
      if (el.tagName === 'BR') {
        text += '\n'
        return
      }
    }

    current.childNodes.forEach(child => traverse(child))
  }

  traverse(node)
  return text
}

function parseEditorContent() {
  if (!editorRef.value) return { text: '', activeChipIds: new Set<string>() }

  const activeChipIds = new Set<string>()
  const extractText = serializeNodeToPromptText(editorRef.value, activeChipIds)

  return { text: extractText }
}

function syncToParent() {
  if (isProgrammaticUpdate || !editorRef.value) return

  const { text } = parseEditorContent()

  if (text !== props.value) {
    emit('update:value', text)
  }

  let chipsChanged = false
  // 按照 DOM 中的实际顺序重组 chips，而不只是过滤
  const nextChips: FocusChip[] = []

  // 以 activeChipIds 为基础，收集 DOM 里按序出现的芯片（保留顺序）
  editorRef.value.childNodes.forEach(child => {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement
      if (el.hasAttribute('data-chip-id')) {
        const id = el.getAttribute('data-chip-id')
        const found = props.chips.find(c => c.id === id)
        if (found) nextChips.push(found)
      }
    }
  })

  // 如果某些芯片被删除了（数量不一致）或者顺序变了，触发更新
  if (nextChips.length !== props.chips.length || nextChips.some((c, i) => c.id !== props.chips[i]?.id)) {
    chipsChanged = true
  }

  if (chipsChanged) {
    // 暂停下一次由 watch 驱动的全局 render（因为这已经是用户在编辑 DOM 了）
    skipNextRender = true
    emit('update:chips', nextChips)
    setTimeout(() => { skipNextRender = false }, 50)
  }
}

function handleInput() {
  if (isComposing) return
  syncToParent()
  // 输入时关闭芯片菜单
  showMenu.value = false
  // @主体检测
  updateSubjectMenu()
}

function handleBlur() {
  syncToParent()
  emit('blur')
  // 失焦时关闭 @主体菜单
  subjectMenuOpen.value = false
  if (hasMediaReferenceText(props.value || '')) {
    renderEditor()
  }
}

// ── @主体 提及功能 ──
const subjectMenuOpen = ref(false)
const subjectQuery = ref('')
const mentionRange = ref<{ start: number; end: number } | null>(null)
const mentionOptions = computed<MentionOption[]>(() => {
  const media = (props.mediaMentionOptions || []).map((it) => ({
    key: `media-${it.mediaType}-${it.index}-${it.url}`,
    kind: 'media' as const,
    insertText: it.token,
    name: it.title ? `${it.label} · ${it.title}` : it.label,
    thumb: it.mediaType === 'audio' ? '' : it.url,
    raw: it,
  }))
  const subjects = (props.subjectOptions || []).map((it) => ({
    key: `subject-${it.id}`,
    kind: 'subject' as const,
    insertText: String(it.id || ''),
    name: String(it.name || it.id || ''),
    thumb: Array.isArray(it.images) ? it.images[0] : '',
    raw: it,
  }))
  return [...media, ...subjects]
})

const filteredMentionOptions = computed(() => {
  const opts = mentionOptions.value
  if (!opts.length) return []
  const q = subjectQuery.value.trim().toLowerCase()
  if (!q) return opts
  return opts.filter((s) =>
    String(s.insertText || '').toLowerCase().includes(q) ||
    String(s.name || '').toLowerCase().includes(q)
  )
})

function serializedNodeLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return String(node.nodeValue || '').replace(/\u200B/g, '').length
  if (node.nodeType !== Node.ELEMENT_NODE) return 0
  const el = node as HTMLElement
  if (el.hasAttribute('data-media-token')) return `@${el.getAttribute('data-media-token') || ''}`.length
  if (el.hasAttribute('data-chip-id')) return `⟪chip:${el.getAttribute('data-chip-id') || ''}⟫`.length
  if (el.hasAttribute('data-loading')) return 0
  if (el.tagName === 'BR') return 1
  return Array.from(el.childNodes).reduce((sum, child) => sum + serializedNodeLength(child), 0)
}

function getTextBeforeCaret() {
  const editor = editorRef.value
  const sel = window.getSelection()
  if (!editor || !sel || sel.rangeCount === 0 || !sel.isCollapsed) return null
  const range = sel.getRangeAt(0)
  if (!editor.contains(range.startContainer)) return null

  const beforeRange = document.createRange()
  beforeRange.selectNodeContents(editor)
  beforeRange.setEnd(range.startContainer, range.startOffset)
  return serializeNodeToPromptText(beforeRange.cloneContents())
}

function setCaretByTextOffset(targetOffset: number) {
  const editor = editorRef.value
  if (!editor) return
  const target = Math.max(0, Number(targetOffset) || 0)
  let seen = 0
  let placed = false
  const sel = window.getSelection()
  if (!sel) return

  const placeInText = (node: Text, offset: number) => {
    const range = document.createRange()
    range.setStart(node, Math.max(0, Math.min(offset, node.nodeValue?.length || 0)))
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
    placed = true
  }

  const placeAfter = (node: Node) => {
    const range = document.createRange()
    range.setStartAfter(node)
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
    placed = true
  }

  function walk(node: Node) {
    if (placed) return
    if (node.nodeType === Node.TEXT_NODE) {
      const raw = String(node.nodeValue || '')
      const cleanLength = raw.replace(/\u200B/g, '').length
      if (target <= seen + cleanLength) {
        let cleanSeen = 0
        let rawOffset = 0
        for (; rawOffset < raw.length; rawOffset++) {
          if (raw[rawOffset] === '\u200B') continue
          if (seen + cleanSeen >= target) break
          cleanSeen++
        }
        placeInText(node as Text, rawOffset)
      } else {
        seen += cleanLength
      }
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    if (el.hasAttribute('data-media-token') || el.hasAttribute('data-chip-id')) {
      const len = serializedNodeLength(el)
      if (target <= seen + len) placeAfter(el)
      else seen += len
      return
    }
    if (el.hasAttribute('data-loading')) return
    if (el.tagName === 'BR') {
      if (target <= seen + 1) placeAfter(el)
      else seen += 1
      return
    }
    Array.from(el.childNodes).forEach(walk)
  }

  Array.from(editor.childNodes).forEach(walk)
  if (!placed) {
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
  }
}

function updateSubjectMenu() {
  if (!mentionOptions.value.length) return
  const beforeCaret = getTextBeforeCaret()
  if (beforeCaret === null) { subjectMenuOpen.value = false; subjectQuery.value = ''; mentionRange.value = null; return }
  const idx = beforeCaret.lastIndexOf('@')
  if (idx < 0) { subjectMenuOpen.value = false; subjectQuery.value = ''; mentionRange.value = null; return }
  const query = beforeCaret.slice(idx + 1)
  // 只看光标前的查询片段，避免在两个字中间输入 @ 时把光标后的文字吞进查询。
  if (/[\s\n]/.test(query)) { subjectMenuOpen.value = false; subjectQuery.value = ''; mentionRange.value = null; return }
  // 光标停在已完成的媒体 token 后面时，不再弹出候选菜单。
  if (mediaOptionMap.value.has(query)) { subjectMenuOpen.value = false; subjectQuery.value = ''; mentionRange.value = null; return }
  subjectQuery.value = query
  mentionRange.value = { start: idx, end: beforeCaret.length }
  subjectMenuOpen.value = true
}

function insertMentionText(insertText: string) {
  const id = String(insertText || '').trim()
  if (!id) return ''
  // 替换当前光标前正在输入的 @query，而不是整段文本最后一个 @。
  const { text } = parseEditorContent()
  const range = mentionRange.value
  let next: string
  let caretAfterInsert = 0
  if (range) {
    const prefix = text.slice(0, range.start)
    const suffix = text.slice(range.end)
    const inserted = `@${id}`
    const separator = suffix ? (/^\s/.test(suffix) ? '' : ' ') : ' '
    next = `${prefix}${inserted}${separator}${suffix}`
    caretAfterInsert = prefix.length + inserted.length + (separator ? separator.length : 0)
  } else {
    next = `${text}${text && !/\s$/.test(text) ? ' ' : ''}@${id} `
    caretAfterInsert = next.length
  }
  // 更新编辑器内容
  isProgrammaticUpdate = true
  emit('update:value', next)
  renderEditor(next)
  requestAnimationFrame(() => setCaretByTextOffset(caretAfterInsert))
  subjectMenuOpen.value = false
  subjectQuery.value = ''
  mentionRange.value = null
  return id
}

function insertMentionOption(option: MentionOption) {
  const id = insertMentionText(option.insertText)
  if (!id) return
  if (option.kind === 'subject') emit('subject-mention', id)
  else emit('media-mention', option.raw as MediaMentionOption)
}

function insertPlainTextLineBreak() {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return

  const range = sel.getRangeAt(0)
  if (editorRef.value && !editorRef.value.contains(range.commonAncestorContainer)) return

  range.deleteContents()
  const newline = document.createTextNode('\n')
  range.insertNode(newline)
  // 将光标放到文本节点内部，而不是停在 <br> 这类元素边界。
  const offset = newline.nodeValue?.length || 1
  range.setStart(newline, offset)
  range.setEnd(newline, offset)
  sel.removeAllRanges()
  sel.addRange(range)
  syncToParent()
}

function handleBeforeInput(e: InputEvent) {
  if (isComposing || e.isComposing) return
  if (e.inputType !== 'insertParagraph' && e.inputType !== 'insertLineBreak') return

  e.preventDefault()
  insertPlainTextLineBreak()
}

function handleKeydown(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) return

  // 任何键盘操作都关闭菜单
  showMenu.value = false

  if (e.key === 'Backspace') {
    // 检测光标前面是否紧邻一个 chip（中间可能隔着零宽空格 \u200B）
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
      const range = sel.getRangeAt(0)
      let node = range.startContainer
      let offset = range.startOffset

      // 如果光标在文本节点的起始位置，往前找兄弟
      if (node.nodeType === Node.TEXT_NODE && offset === 0) {
        node = node.previousSibling as Node
        if (!node) return // 无前兄弟，正常退格
      } else if (node.nodeType === Node.TEXT_NODE && offset === 1 && node.nodeValue === '\u200B') {
        // 光标在零宽空格之后
        node = node.previousSibling as Node
        if (!node) return
      } else if (node.nodeType === Node.ELEMENT_NODE && offset > 0) {
        // 光标在元素节点内，看offset前的子节点
        node = (node as HTMLElement).childNodes[offset - 1] as Node
      } else {
        return // 其他情况，走浏览器默认
      }

      if (!node) return

      // 跳过零宽空格文本节点
      if (node.nodeType === Node.TEXT_NODE && node.nodeValue === '\u200B') {
        node = node.previousSibling as Node
      }

      if (!node) return

      // 检查这个节点是否是 chip 或媒体引用 token
      if (node.nodeType === Node.ELEMENT_NODE && ((node as HTMLElement).hasAttribute?.('data-chip-id') || (node as HTMLElement).hasAttribute?.('data-media-token'))) {
        e.preventDefault()
        const chipEl = node as HTMLElement
        // 连同后面的零宽空格一起删除
        const nextSibling = chipEl.nextSibling
        if (nextSibling && nextSibling.nodeType === Node.TEXT_NODE && nextSibling.nodeValue === '\u200B') {
          nextSibling.remove()
        }
        chipEl.remove()
        skipNextRender = true // 删除后禁止全屏刷，只触发向上的 emit
        syncToParent()
        setTimeout(() => { skipNextRender = false }, 50)
        return
      }
    }
  }

  if (e.key === 'Enter') {
    e.preventDefault()
    insertPlainTextLineBreak()
  }
}

function handleReplaceChip(oldChipId: string, alt: FocusSegment) {
  // 先在 DOM 上做原位替换，避免全量重建导致文字跑位
  const oldChipEl = editorRef.value?.querySelector(`[data-chip-id="${oldChipId}"]`) as HTMLElement | null

  // 标记跳过下一次由 watch 驱动的全量重建
  skipNextRender = true

  // 调用底层：原位替换 selectedChips 并通知持久层
  const newChip = focusEdit.replaceChip(oldChipId, alt)
  showMenu.value = false

  // 如果 DOM 上找到了旧元素且底层返回了新 chip，直接原位刷新
  if (oldChipEl && newChip) {
    oldChipEl.setAttribute('data-chip-id', newChip.id)

    const isActive = props.activeMode && focusEdit.currentSessionNewChipIds.value.has(newChip.id)
    oldChipEl.className = `focus-chip-inline ${isActive ? 'active' : 'inactive'}`

    renderFocusChipContent(oldChipEl, newChip, isActive)
  }

  // 延迟重置跳过标记，并在原位 DOM 修改后手动同步给父组件（触发数据持久化，但不触发下发全量重绘）
  syncToParent()
  nextTick(() => { skipNextRender = false })
}

// 用户点击事件代理，由容器代理提升性能并绕过 DOM 重建丢失事件的问题
function handleEditorClick(e: MouseEvent) {
  const target = e.target as HTMLElement

  // 寻找点击的是否是 chip
  const chipEl = target.closest('[data-chip-id]') as HTMLElement
  if (!chipEl) {
    showMenu.value = false
    return
  }

  const chipId = chipEl.getAttribute('data-chip-id')
  if (!chipId) return

  // 只有当前拾取期间产生的新芯片，在开启模式时才具有交互性！非本次拾取的只能删
  const isTargetChipNewlyMined = focusEdit.currentSessionNewChipIds.value.has(chipId)
  const isChipInteractive = props.activeMode && isTargetChipNewlyMined

  const chip = props.chips.find(c => c.id === chipId)
  if (!chip) return

  if (isChipInteractive && target.closest('.close-btn')) {
    e.stopPropagation()
    editorRef.value?.removeChild(chipEl)
    syncToParent()
    showMenu.value = false
    return
  }

  if (isChipInteractive && chip.alternatives && chip.alternatives.length > 1) {
    e.stopPropagation()
    e.preventDefault()

    // 打开菜单机制：定位
    const rect = chipEl.getBoundingClientRect()
    // 菜单居中于 Chip
    menuX.value = rect.left + rect.width / 2
    menuY.value = rect.top - 8
    activeChipAltMenu.value = chip
    showMenu.value = true
  } else {
    showMenu.value = false
  }
}

// ── 渲染器：将数据变为 DOM ──

function renderEditor(valueOverride?: string) {
  if (!editorRef.value) return
  isProgrammaticUpdate = true
  const renderValue = valueOverride ?? props.value

  // 保存光标信息以便还原 (简化版)
  const selection = window.getSelection()
  if (selection && selection.rangeCount > 0 && editorRef.value.contains(selection.anchorNode)) {
     // 简单的光标保存省略，全量重刷会导致光标回到起点。在此只应对外部强刷情况。
  }

  editorRef.value.innerHTML = ''

  // 全局事件脱附处理由外层的 @click 等管理，只渲染内部结构
  editorRef.value.removeEventListener('click', handleEditorClick)
  editorRef.value.addEventListener('click', handleEditorClick)

  // 跳过重新渲染：防止在编辑时通过 watch 触发死循环冲掉光标
  // 这里我们已经做过了 skipNextRender 的规避

  const chipsMap = new Map(props.chips.map(c => [c.id, c]))

  function renderMediaMentionNode(option: MediaMentionOption) {
    const token = String(option.token || '').trim()
    if (!token) return
    const chipEl = document.createElement('span')
    chipEl.contentEditable = 'false'
    chipEl.className = `media-mention-chip ${option.mediaType === 'video' ? 'video' : option.mediaType === 'audio' ? 'audio' : 'image'}`
    chipEl.setAttribute('data-media-token', token)
    chipEl.setAttribute('title', option.title ? `${option.label} · ${option.title}` : option.label)

    if (option.mediaType === 'image' && option.url) {
      const img = document.createElement('img')
      img.src = previewMediaUrl(option.url) ?? option.url
      img.className = 'media-mention-thumb'
      img.alt = ''
      chipEl.appendChild(img)
    } else {
      const icon = document.createElement('span')
      icon.className = 'media-mention-icon'
      icon.textContent = option.mediaType === 'video' ? 'V' : option.mediaType === 'audio' ? 'A' : 'I'
      chipEl.appendChild(icon)
    }

    const label = document.createElement('span')
    label.className = 'media-mention-label'
    label.textContent = option.label || token
    chipEl.appendChild(label)
    editorRef.value?.appendChild(chipEl)
    editorRef.value?.appendChild(document.createTextNode('\u200B'))
  }

  function appendTextWithMediaMentions(text: string) {
    const value = String(text || '')
    if (!value) return
    const pattern = /@(图|视频|音频)(\d+)/g
    let lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = pattern.exec(value))) {
      const raw = match[0]
      const token = `${match[1]}${match[2]}`
      const option = mediaOptionMap.value.get(token)
      if (!option) continue
      if (match.index > lastIndex) {
        editorRef.value?.appendChild(document.createTextNode(value.slice(lastIndex, match.index)))
      }
      renderMediaMentionNode(option)
      lastIndex = match.index + raw.length
    }
    if (lastIndex < value.length) {
      editorRef.value?.appendChild(document.createTextNode(value.slice(lastIndex)))
    }
  }

  function renderChipNode(chip: FocusChip) {
    const chipEl = document.createElement('span')
    chipEl.contentEditable = 'false'
    chipEl.setAttribute('data-chip-id', chip.id)

    // UI 降维：当前是 PickingMode，且此 chip 属于本次产生的，才是 active
    const isActive = props.activeMode && focusEdit.currentSessionNewChipIds.value.has(chip.id)

    chipEl.className = `focus-chip-inline ${isActive ? 'active' : 'inactive'}`

    renderFocusChipContent(chipEl, chip, isActive)
    editorRef.value?.appendChild(chipEl)
    editorRef.value?.appendChild(document.createTextNode('\u200B'))
  }

  let hasPlaceholder = renderValue && renderValue.includes('⟪chip:')

  if (hasPlaceholder) {
    const parts = renderValue.split(/(⟪chip:[^⟫]+⟫)/g)
    const renderedChipIds = new Set<string>()

    parts.forEach(part => {
      const match = part.match(/^⟪chip:([^⟫]+)⟫$/)
      if (match) {
        const chipId = match[1]
        const chip = chipsMap.get(chipId)
        if (chip) {
          renderChipNode(chip)
          renderedChipIds.add(chipId)
        }
      } else if (part) {
        appendTextWithMediaMentions(part)
      }
    })

    // 把 props 中存在但没在文本占位符里渲染出来的 chip 插在所有已渲染chip之后、第一个文本节点之前
    const unmatchedChips = props.chips.filter(chip => !renderedChipIds.has(chip.id))
    if (unmatchedChips.length > 0) {
      // 找到第一个纯文本节点（非空白符节点）的位置，在它之前插入
      const children = Array.from(editorRef.value?.childNodes || [])
      let firstTextNode: Node | null = null
      for (const child of children) {
        if (child.nodeType === Node.TEXT_NODE && child.nodeValue && child.nodeValue !== '\u200B') {
          firstTextNode = child
          break
        }
      }
      unmatchedChips.forEach(chip => {
        if (firstTextNode && editorRef.value) {
          // 插入 chip 节点和零宽空格在第一个文本节点之前
          const chipEl = document.createElement('span')
          chipEl.contentEditable = 'false'
          chipEl.setAttribute('data-chip-id', chip.id)
          const isActive = props.activeMode && focusEdit.currentSessionNewChipIds.value.has(chip.id)
          chipEl.className = `focus-chip-inline ${isActive ? 'active' : 'inactive'}`
          renderFocusChipContent(chipEl, chip, isActive)
          editorRef.value.insertBefore(chipEl, firstTextNode)
          editorRef.value.insertBefore(document.createTextNode('\u200B'), firstTextNode)
        } else {
          renderChipNode(chip)
        }
      })
    }
  } else {
    // 兼容历史数据：没有占位符，统一前排芯片，后排文本
    props.chips.forEach(chip => {
      renderChipNode(chip)
    })
    if (renderValue) {
      appendTextWithMediaMentions(renderValue)
    }
  }

  // 渲染正在识别中的 session 为 inline loading chip
  const extractingSessions = focusEdit.activeSessions.value.filter(s => s.isExtracting)
  if (extractingSessions.length > 0) {
    // 找到插入位置：第一个文本节点之前
    const children = Array.from(editorRef.value?.childNodes || [])
    let insertBefore: Node | null = null
    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE && child.nodeValue && child.nodeValue !== '\u200B') {
        insertBefore = child
        break
      }
    }
    extractingSessions.forEach(() => {
      const loadingEl = document.createElement('span')
      loadingEl.contentEditable = 'false'
      loadingEl.setAttribute('data-loading', 'true')
      loadingEl.className = 'focus-chip-inline focus-chip-loading'
      loadingEl.innerHTML = '<span class="extracting-dot-inline"></span><span class="chip-label">识别中...</span>'
      if (insertBefore && editorRef.value) {
        editorRef.value.insertBefore(loadingEl, insertBefore)
        editorRef.value.insertBefore(document.createTextNode('\u200B'), insertBefore)
      } else {
        editorRef.value?.appendChild(loadingEl)
        editorRef.value?.appendChild(document.createTextNode('\u200B'))
      }
    })
  }

  // ⚠️ 延迟恢复：MutationObserver 回调是异步（microtask），如果这里同步设为 false，
  // Observer 触发时 isProgrammaticUpdate 已为 false，会误调 syncToParent() 把旧 prompt emit 出去。
  // 用 requestAnimationFrame 确保所有 DOM mutation 回调先被跳过。
  requestAnimationFrame(() => { isProgrammaticUpdate = false })
}

// ── 生命周期与侦听 ──

onMounted(() => {
  renderEditor()

  if (editorRef.value) {
    observer = new MutationObserver((mutations) => {
      if (!isProgrammaticUpdate) {
        // 防止退格键导致节点碎片化，只触发同步
        syncToParent()
      }
    })
    observer.observe(editorRef.value, { childList: true, subtree: true, characterData: true })

    editorRef.value.addEventListener('compositionstart', () => { isComposing = true })
    editorRef.value.addEventListener('compositionend', () => {
      isComposing = false
      syncToParent()
    })
  }

  window.addEventListener('scroll', () => { showMenu.value = false }, true)
})

onBeforeUnmount(() => {
  if (observer) observer.disconnect()
})

// 数据变动引起全量重绘
watch([() => props.chips, () => props.activeMode, extractingCount, () => props.mediaMentionOptions], () => {
  if (!isProgrammaticUpdate && !skipNextRender) {
    renderEditor()
  }
}, { deep: true })

// 外部 prompt 值变化时刷新编辑器（如切换节点导致 props.value 改变）
// 仅在编辑器未聚焦时触发，避免用户打字过程中重建 DOM 导致光标丢失
watch(() => props.value, () => {
  if (isProgrammaticUpdate || skipNextRender) return
  if (editorRef.value && document.activeElement === editorRef.value) {
    const current = parseEditorContent().text
    if (current === props.value) return
    if (!hasMediaReferenceText(current) && !hasMediaReferenceText(props.value || '')) return
  }
  renderEditor()
})

// 向外暴露原有兼容的方法签名
defineExpose({
  insertChip: (_chip: FocusChip) => {},     // 由外部数据流驱动
  removeChipById: (_chipId: string) => {}, // 由外部数据流驱动
  editorRef
})
</script>

<style scoped>
.focus-prompt-wrapper {
  color: white;
  line-height: 1.6;
}

.focus-prompt-editor {
  min-height: 56px;
  max-height: 120px;
  overflow-y: auto;
  outline: none;
  border: none;
  font-size: 14px;
  padding: 8px 0;
  white-space: pre-wrap;
  word-wrap: break-word;
}

.focus-prompt-editor[data-placeholder]:empty::before {
  content: attr(data-placeholder);
  color: #6b7280;
  pointer-events: none;
}

/* 识别中 inline loading chip */
@keyframes extracting-pulse {
  0%, 100% { opacity: 0.4; transform: scale(0.8); }
  50% { opacity: 1; transform: scale(1.2); }
}
@keyframes extracting-shimmer {
  0% { opacity: 0.5; }
  50% { opacity: 1; }
  100% { opacity: 0.5; }
}

/* 芯片：全局作用域，因为是动态插进 contenteditable 的 */
:deep(.focus-chip-inline) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(30, 41, 59, 1); /* 实体深蓝灰背景，不再透明 */
  border: 1px solid rgba(255, 255, 255, 0.3); /* 显著增强边框白线 */
  padding: 2px 8px 2px 4px; /* 右侧留稍微多的空间给关闭按钮 */
  border-radius: 9999px; /* 胶囊圆角 */
  font-size: 13px;
  color: #fff;
  user-select: none;
  vertical-align: middle;
  margin: 0 4px 2px 0;
  cursor: default;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  box-shadow: 0 2px 6px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.15); /* 增强阴影，增加内高光 */
}

:deep(.focus-chip-inline.active) {
  cursor: pointer;
  background: rgba(237,207,131, 0.1); /* 轻微荧光绿底色 */
  border-color: rgba(237,207,131, 0.5); /* 荧光绿边框 */
  box-shadow: 0 2px 8px rgba(237,207,131, 0.2), inset 0 1px 0 rgba(255,255,255,0.2);
}
:deep(.focus-chip-inline.active:hover) {
  background: rgba(237,207,131, 0.2);
  border-color: rgba(237,207,131, 0.7);
  box-shadow: 0 0 12px rgba(237,207,131, 0.4);
}

:deep(.focus-chip-inline.inactive) {
  opacity: 0.95; /* 几近不透明 */
  background: rgba(30, 41, 59, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.25); /* 闲置状态边框也清晰 */
}

:deep(.focus-chip-thumb) {
  width: 18px; /* 稍微调大一点点适应胶囊形状 */
  height: 18px;
  border-radius: 50%; /* 缩略图也改为纯圆 */
  object-fit: cover;
  flex-shrink: 0;
  border: 1px solid rgba(255,255,255,0.1);
}

:deep(.chip-arrow) {
  opacity: 0.6;
  margin-left: -2px;
  color: #edcf83; /* 绿色箭头 */
}
:deep(.focus-chip-inline.active:hover .chip-arrow) {
  opacity: 1;
  filter: drop-shadow(0 0 4px #edcf83);
}

:deep(.close-btn) {
  background: none;
  border: none;
  color: #9ca3af;
  font-size: 14px;
  line-height: 1;
  padding: 0 0 0 2px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
:deep(.close-btn:hover) {
  color: #ff4d4f; /* 删除按钮更明显的红 */
  filter: drop-shadow(0 0 4px rgba(255,77,79,0.5));
}

:deep(.focus-chip-loading) {
  background: rgba(237,207,131, 0.08); /* 荧光绿背景 */
  border: 1px dashed rgba(237,207,131, 0.4);
  animation: extracting-shimmer 1.5s ease-in-out infinite;
}
:deep(.focus-chip-loading .chip-label) {
  color: #edcf83;
  font-size: 12px;
  text-shadow: 0 0 8px rgba(237,207,131,0.4);
}
:deep(.extracting-dot-inline) {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #edcf83;
  margin-right: 4px;
  box-shadow: 0 0 6px #edcf83;
  animation: extracting-pulse 1s ease-in-out infinite;
}

:deep(.media-mention-chip) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 120px;
  height: 22px;
  padding: 2px 7px 2px 3px;
  margin: 0 4px 2px 0;
  vertical-align: middle;
  user-select: none;
  cursor: default;
  color: rgba(255, 255, 255, 0.92);
  font-size: 12px;
  line-height: 1;
  border-radius: 9999px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(18, 18, 18, 0.92);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 2px 8px rgba(0, 0, 0, 0.26);
  transition: border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
}

:deep(.media-mention-chip:hover) {
  border-color: rgba(255, 255, 255, 0.38);
  background: rgba(28, 28, 28, 0.96);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 0 0 2px rgba(255, 255, 255, 0.04), 0 3px 10px rgba(0, 0, 0, 0.32);
}

:deep(.media-mention-thumb),
:deep(.media-mention-icon) {
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  border-radius: 50%;
}

:deep(.media-mention-thumb) {
  object-fit: cover;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(255, 255, 255, 0.08);
}

:deep(.media-mention-icon) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: linear-gradient(135deg, rgba(237,207,131, 0.28), rgba(99, 102, 241, 0.3));
}

:deep(.media-mention-chip.video .media-mention-icon) {
  background: linear-gradient(135deg, rgba(167, 139, 250, 0.34), rgba(59, 130, 246, 0.3));
}

:deep(.media-mention-chip.audio .media-mention-icon) {
  background: linear-gradient(135deg, rgba(251, 191, 36, 0.34), rgba(244, 114, 182, 0.3));
}

:deep(.media-mention-label) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
