import { shallowRef, watch, type CSSProperties, type Ref } from 'vue'

// Measure the typed character, not the whole selection or the text before it.
function mentionAnchor(editor: HTMLElement) {
  const selection = window.getSelection()
  if (!selection?.rangeCount || !selection.isCollapsed) return
  const range = selection.getRangeAt(0).cloneRange()
  const node = range.startContainer
  if (!editor.contains(node)) return
  if (node.nodeType === Node.TEXT_NODE) {
    const index = (node.textContent || '').slice(0, range.startOffset).lastIndexOf('@')
    if (index >= 0) {
      range.setStart(node, index)
      range.setEnd(node, index + 1)
    }
  }
  return range.getBoundingClientRect?.()
}

export function useMentionMenuPosition(
  editor: Ref<HTMLElement | null>,
  menu: Ref<HTMLElement | null>,
  range: Ref<{ fromButton?: boolean } | null>,
) {
  const style = shallowRef<CSSProperties>()
  watch([editor, menu, range], ([input, popup, mention], _, onCleanup) => {
    const wrapper = input?.parentElement
    if (!input || !popup || !wrapper || !mention || mention.fromButton) {
      style.value = undefined
      return
    }

    const position = () => {
      const anchor = mentionAnchor(input)
      if (!anchor?.height) return
      const box = wrapper.getBoundingClientRect()
      const size = popup.getBoundingClientRect()
      // The canvas may scale the whole panel. Absolute offsets use local CSS pixels.
      const scale = wrapper.offsetWidth ? box.width / wrapper.offsetWidth : 1
      const above = anchor.top >= size.height + 12 || anchor.top > window.innerHeight - anchor.bottom
      const left = Math.max(0, Math.min(anchor.left - box.left, box.width - size.width))
      style.value = {
        margin: 0,
        left: size.width < box.width ? `${left / scale}px` : undefined,
        top: above ? 'auto' : `${(anchor.bottom - box.top) / scale + 6}px`,
        bottom: above ? `${(box.bottom - anchor.top) / scale + 6}px` : 'auto',
      }
    }

    position()
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    onCleanup(() => {
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
    })
  }, { flush: 'post' })
  return style
}
