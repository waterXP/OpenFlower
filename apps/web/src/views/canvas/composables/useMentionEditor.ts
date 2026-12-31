import { watch, type Ref } from 'vue'
import { mentionBoundary, plainMentionText, replacePromptRange } from '../utils/mentionText'
import { type ChipOptions, createMentionChip, keepLastLine, promptSelection, removeEditingBreaks, serializeNodeToPromptText, setCaretByTextOffset } from '../utils/promptEditor'

export type MentionReference = Omit<ChipOptions, 'label'> & { unavailable?: boolean }
const limit = 8000

export function renderMentionPrompt(
  editor: HTMLElement,
  text: string,
  mentionPattern: RegExp,
  references: MentionReference[],
  onRemove?: (start: number, end: number) => void,
) {
  const parts = document.createDocumentFragment()
  let cursor = 0
  for (const match of text.matchAll(mentionPattern)) {
    const token = '@' + match[0].slice(1)
    const ref = references.find(entry => entry.token === token)
    if (!ref) continue
    const chip = createMentionChip({ ...ref, token: token.slice(1), label: token.slice(1).replace(/^图片/, '图') })
    if (ref.unavailable) chip.classList.add('is-unavailable')
    if (onRemove) {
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
        onRemove(start, start + token.length)
      }
      chip.append(remove)
    }
    if (cursor < match.index) parts.append(text.slice(cursor, match.index))
    parts.append(chip)
    cursor = match.index + token.length
    if (text[cursor] === mentionBoundary) cursor++
  }
  if (cursor < text.length) parts.append(text.slice(cursor))
  editor.replaceChildren(parts)
}

/** Keep native text editing and IME composition intact. Only rebuild for external edits
 * or changes to the inline chips, preserving offsets in the serialized prompt. */
export function useMentionEditor(
  composer: Ref<HTMLDivElement | null>,
  draft: Ref<string>,
  mentionPattern: RegExp,
  references: Readonly<Ref<MentionReference[]>>,
  readonly: () => boolean,
  search: () => void,
  closeMenu: () => void,
) {
  let composing = false

  function render(editor: HTMLElement, caret?: number) {
    renderMentionPrompt(editor, draft.value, mentionPattern, references.value,
      readonly() ? undefined : (start, end) => replace(start, end, ''))
    keepLastLine(editor, draft.value)
    if (caret !== undefined) setCaretByTextOffset(editor, caret)
  }

  const chipState = () => JSON.stringify(references.value)
  watch([composer, draft, chipState, readonly], ([editor, text, chips, locked], [, , oldChips, wasLocked]) => {
    if (!editor || composing) return
    if (chips === oldChips && locked === wasLocked && serializeNodeToPromptText(editor) === text) {
      // A complete reference may also have been typed directly, including via IME.
      const expected = (text.match(mentionPattern) || []).filter(token =>
        references.value.some(ref => ref.token === '@' + token.slice(1)))
      if (editor.querySelectorAll('[data-media-token]').length === expected.length) return
    }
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
      if (!references.value.some(ref => ref.token === '@' + match[0].slice(1))) continue
      event.preventDefault()
      replace(match.index, end, '')
      return
    }
  }

  return { replace, input, composition, isComposing: () => composing, beforeInput, lineBreak, deleteChip, paste, copy }
}
