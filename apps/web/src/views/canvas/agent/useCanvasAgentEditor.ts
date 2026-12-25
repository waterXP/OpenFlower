import { watch, type Ref } from 'vue'
import { mentionBoundary, plainMentionText, replacePromptRange } from '../utils/mentionText'
import { createMentionChip, keepLastLine, promptSelection, removeEditingBreaks, serializeNodeToPromptText, setCaretByTextOffset } from '../utils/promptEditor'
import { mentionPattern, type mentionCandidates } from './canvasAgentMentions'

type Reference = { token: string; nodeId?: string; item?: ReturnType<typeof mentionCandidates>[number] }
const limit = 8000

/** Keep native text editing and IME composition intact. Only rebuild for external edits
 * or changes to the inline chips, preserving offsets in the serialized prompt. */
export function useCanvasAgentEditor(
  composer: Ref<HTMLDivElement | null>,
  draft: Ref<string>,
  references: Readonly<Ref<Reference[]>>,
  readonly: () => boolean,
  search: () => void,
  closeMenu: () => void,
) {
  let composing = false

  function render(editor: HTMLElement, caret?: number) {
    const parts = document.createDocumentFragment()
    let cursor = 0
    for (const match of draft.value.matchAll(mentionPattern)) {
      const token = match[0]
      const ref = references.value.find(entry => entry.token === token)
      if (!ref?.nodeId) continue
      const { item } = ref
      const label = token.slice(1).replace(/^图片/, '图')
      const chip = createMentionChip({
        token: token.slice(1), label, title: item?.name || '已失效',
        mediaType: item?.type === 'music' ? 'audio' : item?.type || 'text',
        url: item?.preview,
      })
      if (!item || item.unavailable) chip.classList.add('is-unavailable')
      if (!readonly()) {
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.tabIndex = -1
        remove.className = 'agent-mention-remove'
        remove.setAttribute('aria-label', '移除引用 ' + token)
        remove.title = '移除引用'
        remove.onmousedown = event => event.preventDefault()
        remove.onclick = () => {
          const before = document.createRange()
          before.selectNodeContents(editor)
          before.setEndBefore(chip)
          const start = serializeNodeToPromptText(before.cloneContents()).length
          replace(start, start + token.length, '')
        }
        chip.append(remove)
      }
      if (cursor < match.index) parts.append(draft.value.slice(cursor, match.index))
      parts.append(chip)
      cursor = match.index + token.length
      if (draft.value[cursor] === mentionBoundary) cursor++
    }
    if (cursor < draft.value.length) parts.append(draft.value.slice(cursor))
    editor.replaceChildren(parts)
    keepLastLine(editor, draft.value)
    if (caret !== undefined) setCaretByTextOffset(editor, caret)
  }

  const chipState = () => JSON.stringify(references.value.map(({ token, nodeId, item }) =>
    [token, nodeId, item?.name, item?.preview, item?.unavailable]))
  watch([composer, draft, chipState, readonly], ([editor, text, chips, locked], [, , oldChips, wasLocked]) => {
    if (!editor || composing) return
    if (chips === oldChips && locked === wasLocked && serializeNodeToPromptText(editor) === text) return
    render(editor, promptSelection(editor)?.end)
  }, { flush: 'post' })

  function replace(start: number, end: number, value: string) {
    const editor = composer.value
    if (!editor || readonly()) return
    const insertion = value.slice(0, limit - draft.value.length + end - start)
    const next = replacePromptRange(draft.value, start, end, insertion)
    if (next.text.length > limit) return
    draft.value = next.text
    closeMenu()
    editor.focus()
    render(editor, next.caret)
  }

  function input() {
    const editor = composer.value
    if (!editor || composing || readonly()) return
    removeEditingBreaks(editor)
    const text = serializeNodeToPromptText(editor)
    if (text.length > limit) {
      render(editor, Math.min(limit, promptSelection(editor)?.end ?? limit))
      return
    }
    keepLastLine(editor, text)
    draft.value = text
    search()
  }

  function composition(event: CompositionEvent) {
    composing = event.type === 'compositionstart'
    if (!composing) input()
  }

  function paste(event: ClipboardEvent) {
    event.preventDefault()
    const selection = composer.value && promptSelection(composer.value)
    const text = event.clipboardData?.getData('text/plain')?.replace(/\r\n?/g, '\n')
    if (!selection || !text || readonly()) return
    replace(selection.start, selection.end, text)
    search()
  }

  function copy(event: ClipboardEvent) {
    const selection = composer.value && promptSelection(composer.value)
    if (!event.clipboardData || !selection || selection.start === selection.end) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', plainMentionText(draft.value.slice(selection.start, selection.end).replace(/^\u2060/, '')))
    if (event.type === 'cut') replace(selection.start, selection.end, '')
  }

  function lineBreak(event: Event) {
    const selection = composer.value && promptSelection(composer.value)
    if (!selection || composing || readonly()) return
    event.preventDefault()
    replace(selection.start, selection.end, '\n')
  }

  function beforeInput(event: InputEvent) {
    if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') lineBreak(event)
    if (event.inputType.startsWith('format')) event.preventDefault()
  }

  function deleteChip(event: KeyboardEvent) {
    if (event.key !== 'Backspace' && event.key !== 'Delete') return
    const selection = composer.value && promptSelection(composer.value)
    if (!selection || selection.start !== selection.end) return
    for (const match of draft.value.matchAll(mentionPattern)) {
      const end = match.index + match[0].length
      if (selection.start !== (event.key === 'Backspace' ? end : match.index)) continue
      if (!references.value.some(ref => ref.nodeId && ref.token === match[0])) continue
      event.preventDefault()
      replace(match.index, end, '')
      return
    }
  }

  return { input, composition, isComposing: () => composing, beforeInput, lineBreak, deleteChip, paste, copy }
}
