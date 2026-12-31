import { computed, ref, watch, type Ref, type Directive } from 'vue'
import { useMentionMenuNavigation } from '@/views/canvas/composables/useMentionMenuNavigation'
import { renderMentionPrompt, useMentionEditor } from '@/views/canvas/composables/useMentionEditor'
import { promptSelection } from '@/views/canvas/utils/promptEditor'
import { referenceMentions, remapMentions, tokenPattern, type ReferenceMention } from './referenceMentions'
import type { AgentAsset, AgentRun } from './types'

function chips(items: ReferenceMention[]) {
  return items.map(({ token, asset }) => ({
    token, title: asset.name, mediaType: asset.kind, url: asset.kind === 'image' ? asset.url : undefined,
  }))
}

export const vRunPrompt: Directive<HTMLElement, AgentRun> = {
  mounted(el, { value }) {
    renderMentionPrompt(el, value.prompt, tokenPattern, chips(referenceMentions(value.references)))
  },
}

export function useReferenceMentions(
  input: Ref<HTMLDivElement | null>, prompt: Ref<string>, references: Ref<AgentAsset[]>,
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

  const editor = useMentionEditor(input, prompt, tokenPattern, computed(() => chips(items.value)), () => false, update, close)
  watch(items, close)

  // Only removal and reordering change the meaning of existing numbers.
  // Replacing a recording in place or restoring a draft keeps its tokens.
  function reorder(next: AgentAsset[]) {
    prompt.value = remapMentions(prompt.value, items.value, referenceMentions(next))
    references.value = next
  }

  function close() {
    range.value = undefined
  }

  function match(el: HTMLDivElement) {
    const selection = promptSelection(el)
    if (!selection || selection.start !== selection.end) return
    const { end } = selection
    const trigger = /(?:^|[^a-zA-Z0-9_.%+-])[@＠]([^@＠\s，。；、！？,;!?]{0,40})$/.exec(prompt.value.slice(0, end))
    if (!trigger) return
    const query = trigger[1]
    return { start: end - query.length - 1, end, query }
  }

  function update() {
    const found = input.value ? match(input.value) : undefined
    // Stop capturing Enter once the user has typed a complete token or
    // continued writing a sentence. Ordinary @ text stays editable.
    range.value = found
    if (found?.query && (!options.value.length || items.value.some(item => item.token.slice(1) === found.query))) close()
  }

  function toggle() {
    const el = input.value
    if (!el || range.value) return close()
    el.focus()
    const typed = match(el)
    const selection = promptSelection(el) || { start: prompt.value.length, end: prompt.value.length }
    range.value = typed && !typed.query ? typed : { ...selection, query: '' }
  }

  function insert(item: ReferenceMention) {
    if (!range.value) return
    const { start, end } = range.value
    const suffix = prompt.value.slice(end)
    const token = item.token + (/^\s/.test(suffix) ? '' : ' ')
    if (prompt.value.length - (end - start) + token.length > 8000) return
    editor.replace(start, end, token)
  }

  function keydown(event: KeyboardEvent) {
    if (editor.isComposing() || event.isComposing || event.keyCode === 229) return true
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
  return { editor, reorder, menu, menuId, active, activeId, range, items, options, insert, close, toggle, keydown }
}
