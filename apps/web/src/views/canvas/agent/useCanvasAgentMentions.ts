import { computed, nextTick, ref, watch, type Ref } from 'vue'
import { replacePromptRange } from '../utils/mentionText'
import { promptSelection, setCaretByTextOffset } from '../utils/promptEditor'
import { useMentionEditor, type MentionReference } from '../composables/useMentionEditor'
import type { CanvasAgentMention } from '@/api/canvasAgent'
import { mentionCandidates, mentionPattern, type MentionNode } from './canvasAgentMentions'

export function useCanvasAgentMentions(
  props: { nodes?: MentionNode[]; open: boolean; readonly?: boolean },
  draft: Ref<string>,
  composer: Ref<HTMLDivElement | null>,
  supportsImages: Readonly<Ref<boolean>>,
) {
  const choices = computed(() => mentionCandidates(props.nodes || []))
  const byId = computed(() => new Map(choices.value.map(item => [item.nodeId, item])))
  const bindings = ref<CanvasAgentMention[]>([])
  const range = ref<{ start: number; end: number; query: string; fromButton?: boolean } | null>(null)
  const tokens = computed(() => [...new Set(draft.value.match(mentionPattern) || [])])
  const references = computed(() => tokens.value.map(token => {
    const nodeId = bindings.value.find(entry => entry.token === token)?.nodeId
    const item = nodeId ? byId.value.get(nodeId) : undefined
    return { token, nodeId, item: item && token.startsWith('@' + item.label) ? item : undefined }
  }))
  const invalid = computed(() => references.value.find(ref => !ref.item || ref.item.unavailable))
  // Keep all bindings intact if the model changes while the user is editing.
  const hiddenImages = computed(() => !supportsImages.value && choices.value.some(item => item.type === 'image'))
  const options = computed(() => {
    const available = hiddenImages.value ? choices.value.filter(item => item.type !== 'image') : choices.value
    const query = range.value?.query.toLowerCase()
    if (!query) return available
    return available.filter(item => [item.label + item.number, item.name, item.snippet, item.nodeId]
      .some(value => value.toLowerCase().includes(query)))
  })
  const error = ref('')

  function closeMenu() {
    range.value = null
  }

  function search() {
    const input = composer.value
    const buttonStart = range.value?.fromButton ? range.value.start : undefined
    closeMenu()
    if (!input || props.readonly) return
    const selection = promptSelection(input)
    if (!selection || selection.start !== selection.end) return
    const { end } = selection
    if (buttonStart !== undefined && end >= buttonStart) {
      const query = draft.value.slice(buttonStart, end)
      if (!/[@\s，。！？、,!?]/.test(query)) {
        range.value = { start: buttonStart, end, query, fromButton: true }
        return
      }
    }
    const match = /@([^@\s，。！？、,!?]{0,60})$/.exec(draft.value.slice(0, end))
    if (!match) return
    const query = match[1]
    const boundToken = ('@' + query).match(mentionPattern)?.[0]
    if (boundToken && bindings.value.some(item => item.token === boundToken)) return
    range.value = { start: end - query.length - 1, end, query }
  }

  function toggleMenu() {
    const input = composer.value
    if (!input || props.readonly) return
    if (range.value) return closeMenu()
    const selection = promptSelection(input)
    input.focus()
    if (!selection) setCaretByTextOffset(input, draft.value.length)
    search()
    if (!range.value) range.value = { ...(selection || { start: draft.value.length, end: draft.value.length }), query: '', fromButton: true }
  }

  async function insert(item: typeof choices.value[number]) {
    if (!range.value || props.readonly || (item.type === 'image' && !supportsImages.value)) return
    const { start, end } = range.value
    const existing = bindings.value.find(entry => entry.nodeId === item.nodeId)
    let index = 1
    const remaining = draft.value.slice(0, start) + draft.value.slice(end)
    const occupied = new Set([...(remaining.match(mentionPattern) || []), ...bindings.value.map(entry => entry.token)])
    while (occupied.has('@' + item.label + index)) index++
    const token = existing?.token || '@' + item.label + index
    const { text: next, caret } = replacePromptRange(draft.value, start, end, token)
    closeMenu()
    if (next.length > 8000) {
      error.value = '消息过长，请缩短后再引用素材'
      return
    }
    if (!existing) bindings.value.push({ nodeId: item.nodeId, token })
    draft.value = next
    await nextTick()
    composer.value?.focus()
    setCaretByTextOffset(composer.value, caret)
  }

  function takeMentions(): CanvasAgentMention[] {
    closeMenu()
    const result = references.value.map(({ token, nodeId }) => ({ token, nodeId: nodeId! }))
    bindings.value = []
    return result
  }

  watch(draft, () => {
    error.value = ''
    if (!tokens.value.length) bindings.value = []
  })
  watch([() => props.open, () => props.readonly], closeMenu)
  const chips = computed<MentionReference[]>(() => references.value.filter(ref => ref.nodeId).map(({ token, item }) => ({
    token, title: item?.name || '已失效', url: item?.preview, unavailable: !item || item.unavailable,
    mediaType: item?.type === 'music' ? 'audio' : item?.type || 'text',
  })))
  const editor = useMentionEditor(composer, draft, mentionPattern, chips, () => !!props.readonly, search, closeMenu)
  return { editor, range, options, hiddenImages, references, invalid, error, closeMenu, toggleMenu, insert, takeMentions }
}
