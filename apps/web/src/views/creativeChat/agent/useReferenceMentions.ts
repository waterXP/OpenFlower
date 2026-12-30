import { computed, nextTick, ref, watch, type Ref } from 'vue'
import { useMentionMenuNavigation } from '@/views/canvas/composables/useMentionMenuNavigation'
import { referenceMentions, remapMentions, type ReferenceMention } from './referenceMentions'
import type { AgentAsset } from './types'

export function useReferenceMentions(
  input: Ref<HTMLTextAreaElement | undefined>, prompt: Ref<string>, references: Ref<AgentAsset[]>,
) {
  const menu = ref<HTMLElement | null>(null)
  const range = ref<{ start: number; end: number; query: string }>()
  const items = computed(() => referenceMentions(references.value))
  const options = computed(() => {
    const query = range.value?.query.toLowerCase() || ''
    return items.value.filter(({ token, asset }) =>
      (token + ' ' + asset.name).toLowerCase().includes(query) ||
      (asset.kind === 'image' && '图片'.includes(query)) || (asset.kind === 'text' && '文字'.includes(query)))
  })
  const { menuId, active, activeId, handleKey } = useMentionMenuNavigation(menu, options, insert, close)

  watch(items, (after, before) => {
    prompt.value = remapMentions(prompt.value, before, after)
    close()
  })

  function close() {
    range.value = undefined
  }

  function match(editor: HTMLTextAreaElement) {
    const end = editor.selectionStart
    if (editor.selectionEnd !== end) return
    const trigger = /(?:^|[^a-zA-Z0-9_.%+-])[@＠]([^@＠\s，。；、！？,;!?]{0,40})$/.exec(editor.value.slice(0, end))
    if (!trigger) return
    const query = trigger[1]
    return { start: end - query.length - 1, end, query }
  }

  function update(event: Event) {
    if ((event as InputEvent).isComposing) return
    const editor = input.value
    const found = editor && match(editor)
    // Stop capturing Enter once the user has typed a complete token or
    // continued writing a sentence. Ordinary @ text stays editable.
    range.value = found
    if (found?.query && (!options.value.length || items.value.some(item => item.token.slice(1) === found.query))) close()
  }

  function toggle() {
    const editor = input.value
    if (!editor || range.value) return close()
    editor.focus()
    const typed = match(editor)
    range.value = typed && !typed.query ? typed : { start: editor.selectionStart, end: editor.selectionEnd, query: '' }
  }

  function insert(item: ReferenceMention) {
    const editor = input.value, target = range.value
    if (!editor || !target) return
    const { start, end } = target
    const suffix = prompt.value.slice(end)
    const token = item.token + (/^\s/.test(suffix) ? '' : ' ')
    const next = prompt.value.slice(0, start) + token + suffix
    if (next.length > editor.maxLength) return
    prompt.value = next
    close()
    nextTick(() => {
      editor.focus()
      editor.setSelectionRange(start + token.length, start + token.length)
    })
  }

  function keydown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return true
    if (!range.value) return false
    if (!event.shiftKey && (event.key === 'Enter' || event.key === 'Tab') && options.value.length) {
      event.preventDefault()
      insert(options.value[Math.max(0, active.value)])
      return true
    }
    if (handleKey(event)) return true
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Tab'].includes(event.key)) close()
    return false
  }
  return { menu, menuId, active, activeId, range, items, options, insert, close, toggle, update, keydown }
}
