import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { mentionBoundary } from './mentionText'

// Without a layout box after the final newline, Chromium inserts the next character before it.
export function keepLastLine(editor: HTMLElement, text: string) {
  const last = editor.lastChild
  if (last instanceof HTMLBRElement && last.hasAttribute('data-caret-placeholder')) {
    if (!text.endsWith('\n')) last.remove()
    return
  }
  if (!text.endsWith('\n')) return
  const placeholder = document.createElement('br')
  placeholder.dataset.caretPlaceholder = ''
  editor.append(placeholder)
}

// Browser deletion can leave an unmarked <br> before a non-editable chip.
// Both editors store intentional newlines as text, with a separate marked caret placeholder.
export function removeEditingBreaks(editor: HTMLElement) {
  for (const br of editor.querySelectorAll(':scope > br:not([data-caret-placeholder])')) {
    const next = br.nextSibling
    if (!next || (next instanceof HTMLElement && next.matches('[data-media-token], [data-chip-id]'))) br.remove()
  }
}

export function serializeNodeToPromptText(node: Node, activeChipIds?: Set<string>) {
  let text = ''
  let afterMention = false

  function traverse(current: Node) {
    if (current.nodeType === Node.TEXT_NODE) {
      const value = (current.nodeValue || '').replace(/\u200B/g, '')
      if (!value) return
      if (afterMention && /^\d/.test(value)) text += mentionBoundary
      text += value
      afterMention = false
      return
    }
    if (current.nodeType !== Node.ELEMENT_NODE && current.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return

    const el = current as HTMLElement
    if (current.nodeType === Node.ELEMENT_NODE) {
      if (el.hasAttribute('data-media-token')) {
        const token = el.getAttribute('data-media-token')
        if (token) text += `@${token}`
        afterMention = true
        return
      }
      if (el.hasAttribute('data-chip-id')) {
        afterMention = false
        const chipId = el.getAttribute('data-chip-id')
        if (chipId) {
          activeChipIds?.add(chipId)
          text += `⟪chip:${chipId}⟫`
        }
        return
      }
      if (el.hasAttribute('data-loading') || el.hasAttribute('data-caret-placeholder')) return
      if (el.tagName === 'BR') {
        afterMention = false
        text += '\n'
        return
      }
    }

    current.childNodes.forEach(child => traverse(child))
  }

  traverse(node)
  return text
}

export type ChipOptions = {
  token: string
  label: string
  title?: string
  mediaType: 'image' | 'video' | 'audio' | 'text' | 'note' | 'model3d'
  url?: string
}

/** The display label may be shorter than the serialized token, e.g. 图1 and @图片1. */
export function createMentionChip({ token, label, title, mediaType, url }: ChipOptions) {
  const chip = document.createElement('span')
  chip.setAttribute('contenteditable', 'false')
  chip.className = `media-mention-chip ${mediaType}`
  chip.dataset.mediaToken = token
  chip.title = title ? `${label} · ${title}` : label

  const icon = document.createElement('span')
  icon.className = 'media-mention-icon'
  icon.textContent = { image: 'I', video: 'V', audio: 'A', text: 'T', note: 'N', model3d: '3D' }[mediaType]
  if (mediaType === 'image' && url) {
    const img = document.createElement('img')
    img.className = 'media-mention-thumb'
    img.alt = ''
    img.draggable = false
    img.onerror = () => img.replaceWith(icon)
    img.src = previewMediaUrl(url) ?? url
    chip.append(img)
  } else chip.append(icon)

  const name = document.createElement('span')
  name.className = 'media-mention-label'
  name.textContent = label || token
  chip.append(name)
  return chip
}

export function promptSelection(editor: HTMLElement) {
  const selection = window.getSelection()
  if (!selection?.rangeCount) return null
  const range = selection.getRangeAt(0)
  if (!editor.contains(range.commonAncestorContainer)) return null
  const prefix = document.createRange()
  prefix.selectNodeContents(editor)
  prefix.setEnd(range.startContainer, range.startOffset)
  const start = serializeNodeToPromptText(prefix.cloneContents()).length
  if (range.collapsed) return { start, end: start }
  prefix.setEnd(range.endContainer, range.endOffset)
  return { start, end: serializeNodeToPromptText(prefix.cloneContents()).length }
}

function serializedNodeLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return String(node.nodeValue || '').replace(/\u200B/g, '').length
  if (node.nodeType !== Node.ELEMENT_NODE) return 0
  const el = node as HTMLElement
  if (el.hasAttribute('data-media-token')) return `@${el.getAttribute('data-media-token') || ''}`.length
  if (el.hasAttribute('data-chip-id')) return `⟪chip:${el.getAttribute('data-chip-id') || ''}⟫`.length
  if (el.hasAttribute('data-loading') || el.hasAttribute('data-caret-placeholder')) return 0
  if (el.tagName === 'BR') return 1
  return Array.from(el.childNodes).reduce((sum, child) => sum + serializedNodeLength(child), 0)
}

export function setCaretByTextOffset(editor: HTMLElement | null, targetOffset: number) {
  if (!editor) return
  const target = Math.max(0, Number(targetOffset) || 0)
  let seen = 0
  let placed = false
  let afterMention = false
  const sel = window.getSelection()
  if (!sel) return
  if (!target) {
    sel.collapse(editor, 0)
    return
  }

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
      if (afterMention && /^\u200B*\d/.test(raw)) seen++
      if (cleanLength) afterMention = false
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
      afterMention = el.hasAttribute('data-media-token')
      const len = serializedNodeLength(el)
      if (target <= seen + len) placeAfter(el)
      else seen += len
      return
    }
    if (el.hasAttribute('data-loading') || el.hasAttribute('data-caret-placeholder')) return
    if (el.tagName === 'BR') {
      afterMention = false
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
