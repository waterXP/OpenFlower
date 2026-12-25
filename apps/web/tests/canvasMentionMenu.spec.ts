import { DOMWrapper, enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { MusicalNotesOutline, Play } from '@vicons/ionicons5'
import FocusPromptInput from '@/views/canvas/components/prompt/FocusPromptInput.vue'
import {
  buildAudioMentionOptions, buildImageMentionOptions, buildVideoMentionOptions, compileReferencePrompt,
  rewriteReferenceTokensAfterRemoval, rewriteReferenceTokensForQueueChange,
} from '@/views/canvas/composables/useReferenceMentions'

vi.mock('@/api/focusSegment', () => ({ apiFocusSegment: vi.fn() }))
enableAutoUnmount(afterEach)

const [image] = buildImageMentionOptions(['/service_file/cat.png'])
const [video] = buildVideoMentionOptions(['/service_file/dance.mp4'])
const [audio] = buildAudioMentionOptions(['/service_file/song.mp3'])

function mountEditor(value = '') {
  return mount(FocusPromptInput, {
    attachTo: document.body,
    props: { value, chips: [], mediaMentionOptions: [image, video, audio], mentionTarget: document.createElement('div') },
    global: { stubs: { NPopover: true } },
  })
}

async function openMenu() {
  const view = mountEditor()
  const editor = view.get('.focus-prompt-editor')
  editor.element.textContent = '参考@'
  window.getSelection()!.collapse(editor.element.firstChild, 3)
  await editor.trigger('input')
  expect(view.text()).toContain('@视频1')
  return view
}

describe('canvas @ menu', () => {
  const trigger = 'button[aria-label="引用素材"]'

  it.each(['Enter', 'Escape'])('%s with no selection only dismisses the menu and leaves the typed @ intact', async key => {
    const view = await openMenu()
    const editor = view.get('.focus-prompt-editor')
    expect(view.find('[aria-selected=true]').exists()).toBe(false)
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    const parent = vi.fn()
    view.element.addEventListener('keydown', parent)
    editor.element.dispatchEvent(event)
    await nextTick()
    expect(event.defaultPrevented).toBe(true)
    expect(parent).not.toHaveBeenCalled()
    expect(view.find('video').exists()).toBe(false)
    expect(editor.element.textContent).toBe('参考@')
    expect(view.emitted('media-mention')).toBeUndefined()
    await editor.trigger('keydown', { key: 'Enter' })
    expect(editor.element.textContent).toBe('参考@\n')
  })

  it('keeps the caret on the new line after dismissal without serializing an extra break', async () => {
    const view = await openMenu()
    const editor = view.get('.focus-prompt-editor')
    await editor.trigger('keydown', { key: 'Enter' })
    await editor.trigger('keydown', { key: 'Enter' })
    await editor.trigger('keydown', { key: 'Enter' })
    expect(editor.findAll('br[data-caret-placeholder]')).toHaveLength(1)
    expect(view.emitted('update:value')?.at(-1)).toEqual(['参考@\n\n'])
    const text = document.createTextNode('下一行@')
    editor.element.insertBefore(text, editor.element.lastChild)
    window.getSelection()!.collapse(text, text.length)
    await editor.trigger('input')
    expect(editor.find('br[data-caret-placeholder]').exists()).toBe(false)
    await editor.trigger('keydown', { key: 'ArrowDown' })
    await editor.trigger('keydown', { key: 'Enter' })
    expect(view.emitted('update:value')?.at(-1)).toEqual(['参考@\n\n下一行@图1'])
  })

  it('selects the first or last item, wraps, scrolls and inserts at the typed @', async () => {
    const view = await openMenu()
    const editor = view.get('.focus-prompt-editor')
    const items = view.findAll('[role=option]')
    expect(items).toHaveLength(3)
    const scroll = vi.fn()
    items[2].element.scrollIntoView = scroll
    await editor.trigger('keydown', { key: 'ArrowUp' })
    expect(items[2].attributes('aria-selected')).toBe('true')
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'nearest' }))
    await editor.trigger('keydown', { key: 'ArrowDown' })
    expect(view.get('[aria-selected=true]').text()).toContain('@图1')
    await editor.trigger('keydown', { key: 'ArrowDown' })
    expect(view.get('[aria-selected=true]').text()).toContain('@视频1')
    expect(editor.attributes('aria-activedescendant')).toBe(items[1].attributes('id'))
    await editor.trigger('keydown', { key: 'Enter' })
    expect(view.emitted('update:value')?.at(-1)).toEqual(['参考@视频1'])
    expect(view.emitted('media-mention')).toEqual([[video]])
    expect(view.find('[role=listbox]').exists()).toBe(false)
    expect(editor.attributes('aria-activedescendant')).toBeUndefined()
  })

  it('keeps edits made immediately after confirmation when the next menu is dismissed', async () => {
    const view = await openMenu()
    const editor = view.get('.focus-prompt-editor')
    await editor.trigger('keydown', { key: 'ArrowDown' })
    await editor.trigger('keydown', { key: 'Enter' })
    editor.element.append('再试@')
    window.getSelection()!.collapse(editor.element, editor.element.childNodes.length)
    await editor.trigger('input')
    await editor.trigger('keydown', { key: 'Escape' })
    expect(view.emitted('update:value')?.at(-1)).toEqual(['参考@图1再试@'])
    expect(view.emitted('media-mention')).toEqual([[image]])
    expect(view.find('[role=listbox]').exists()).toBe(false)
  })

  it('also navigates the toolbar popup without adding an extra @ or moving the insertion point', async () => {
    const view = mountEditor('前后')
    const editor = view.get('.focus-prompt-editor')
    ;(editor.element as HTMLElement).focus()
    window.getSelection()!.collapse(editor.element.firstChild, 1)
    const toolbar = new DOMWrapper(view.props('mentionTarget')!)
    await toolbar.get(trigger).trigger('click')
    await editor.trigger('keydown', { key: 'ArrowDown' })
    expect(toolbar.get('[aria-selected=true]').text()).toContain('@图1')
    await editor.trigger('keydown', { key: 'Enter' })
    expect(view.emitted('update:value')).toEqual([['前@图1后']])
    expect(view.emitted('media-mention')).toEqual([[image]])
  })

  it('leaves composition keys to the IME, clears the highlight after filtering and accepts mouse selection', async () => {
    const view = await openMenu()
    const editor = view.get('.focus-prompt-editor')
    await editor.trigger('keydown', { key: 'ArrowDown' })
    await editor.trigger('compositionstart')
    await editor.trigger('keydown', { key: 'ArrowDown' })
    await editor.trigger('keydown', { key: 'Enter', keyCode: 229 })
    await editor.trigger('keydown', { key: 'Escape', isComposing: true })
    expect(view.get('[aria-selected=true]').text()).toContain('@图1')
    editor.element.textContent = '参考@音'
    window.getSelection()!.collapse(editor.element.firstChild, 4)
    await editor.trigger('compositionend')
    expect(view.findAll('[role=option]')).toHaveLength(1)
    expect(view.find('[aria-selected=true]').exists()).toBe(false)
    await view.get('[role=option]').trigger('mousemove')
    await editor.trigger('keydown', { key: 'Enter' })
    expect(view.emitted('media-mention')).toEqual([[audio]])
    expect(view.emitted('update:value')?.at(-1)).toEqual(['参考@音频1'])
  })

  it('removes browser break placeholders left before a reference but preserves real newlines', async () => {
    const view = mountEditor('前文@图1后文')
    const editor = view.get('.focus-prompt-editor')
    const chip = editor.get('[data-media-token]').element
    editor.element.firstChild!.replaceWith(document.createElement('br'))
    window.getSelection()!.collapse(editor.element, 0)
    await editor.trigger('input', { inputType: 'deleteContentBackward' })
    expect(editor.element.firstChild).toBe(chip)
    expect(view.emitted('update:value')?.at(-1)).toEqual(['@图1后文'])
    editor.element.prepend('新行\n')
    await editor.trigger('input')
    expect(view.emitted('update:value')?.at(-1)).toEqual(['新行\n@图1后文'])
  })

  it('keeps a digit after a chip separate from its index when restoring and compiling', async () => {
    const view = await openMenu()
    const editor = view.get('.focus-prompt-editor')
    await view.get('img').trigger('click')
    expect(editor.element.textContent).toBe('参考图1')
    editor.element.append('2个')
    window.getSelection()!.collapse(editor.element, editor.element.childNodes.length)
    await editor.trigger('input')
    const prompt = view.emitted('update:value')!.at(-1)![0] as string
    const compiled = compileReferencePrompt({ prompt, imageUrls: [image.url] })
    expect(compiled.prompt).toBe('参考@Image1 2个')
    expect(compiled.invalidTokens).toEqual([])
    const restored = mountEditor(prompt).get('.focus-prompt-editor')
    expect(restored.element.textContent).toBe('参考图12个')
    expect(restored.get('[data-media-token]').attributes('data-media-token')).toBe('图1')
    expect(rewriteReferenceTokensAfterRemoval(prompt, '图', 1)).toBe('参考2个')
    expect(rewriteReferenceTokensForQueueChange({
      prompt, kind: '图', beforeUrls: [image.url], afterUrls: [],
    })).toBe('参考2个')
    const adjacent = rewriteReferenceTokensAfterRemoval(prompt.replace('参考', '@视频1'), '图', 1)
    expect(compileReferencePrompt({ prompt: adjacent, videoUrls: [video.url] }).prompt).toBe('@Video1 2个')
  })

  it('keeps the original space and number when inserting a reference before existing text', async () => {
    for (const suffix of [' 后文', '2个']) {
      const view = mountEditor('用' + suffix)
      const editor = view.get('.focus-prompt-editor')
      ;(editor.element as HTMLElement).focus()
      window.getSelection()!.collapse(editor.element.firstChild, 1)
      const toolbar = new DOMWrapper(view.props('mentionTarget')!)
      await toolbar.get(trigger).trigger('click')
      await toolbar.get('img').trigger('click')
      expect(editor.element.textContent).toBe('用图1' + suffix)
      expect(editor.get('[data-media-token]').attributes('data-media-token')).toBe('图1')
    }
  })

  it('follows the typed @ at the end of a wrapped line and flips below it near the top', async () => {
    const view = mountEditor()
    const editor = view.get('.focus-prompt-editor')
    const wrapper = view.get('.focus-prompt-wrapper').element
    const rect = (left: number, top: number, width: number, height: number) => new DOMRect(left, top, width, height)
    let top = 300
    const anchor = vi.fn(function (this: Range) {
      expect(this.toString()).toBe('@')
      return rect(650, top + 42, 14, 16)
    })
    const original = Range.prototype.getBoundingClientRect
    Range.prototype.getBoundingClientRect = anchor
    const bounds = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this === wrapper || this === editor.element ? rect(100, top, 600, 96) : rect(0, 0, 320, 156)
    })
    try {
      editor.element.textContent = '第二行 @'
      window.getSelection()!.collapse(editor.element.firstChild, 5)
      await editor.trigger('input')
      await nextTick()
      const menu = view.get('img').element.closest('.absolute') as HTMLElement
      expect(menu.style.left).toBe('280px')
      expect(menu.style.bottom).toBe('60px')
      top = 0
      window.dispatchEvent(new Event('resize'))
      await nextTick()
      expect(menu.style.top).toBe('64px')
      expect(menu.style.bottom).toBe('auto')
      await editor.trigger('keydown', { key: 'Escape' })
      anchor.mockClear()
      window.dispatchEvent(new Event('resize'))
      expect(anchor).not.toHaveBeenCalled()
    } finally {
      bounds.mockRestore()
      Range.prototype.getBoundingClientRect = original
    }
  })

  it('opens from the button without editing the prompt and inserts at the current caret', async () => {
    const view = mountEditor('保持动作')
    const editor = view.get('.focus-prompt-editor')
    ;(editor.element as HTMLElement).focus()
    window.getSelection()!.collapse(editor.element.firstChild, 2)
    const toolbar = new DOMWrapper(view.props('mentionTarget')!)
    const button = toolbar.get(trigger)
    expect(button.text()).toBe('@')
    await button.trigger('mousedown')
    await button.trigger('click')
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(toolbar.text()).toContain('@音频1')
    expect(view.emitted('update:value')).toBeUndefined()
    await toolbar.get('video').trigger('click')
    expect(view.emitted('update:value')).toEqual([['保持@视频1动作']])
    expect(view.emitted('media-mention')).toEqual([[video]])
    expect(document.activeElement).toBe(editor.element)
    const caret = window.getSelection()!.getRangeAt(0)
    expect(caret.startContainer).toBe(editor.element)
    expect(caret.startOffset).toBe(2)
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it('appends from an unfocused editor and cancels without leaving an @', async () => {
    const view = mountEditor('参考')
    const toolbar = new DOMWrapper(view.props('mentionTarget')!)
    const button = toolbar.get(trigger)
    const editor = view.get('.focus-prompt-editor')
    await button.trigger('click')
    expect(document.activeElement).toBe(editor.element)
    await editor.trigger('keydown', { key: 'Escape' })
    expect(toolbar.find('video').exists()).toBe(false)
    await button.trigger('click')
    await button.trigger('click')
    expect(toolbar.find('video').exists()).toBe(false)
    expect(view.emitted('update:value')).toBeUndefined()
    await button.trigger('click')
    await toolbar.get('img').trigger('click')
    expect(view.emitted('update:value')).toEqual([['参考@图1']])
  })

  it('dismisses the typed menu when moving away from the @ with the keyboard', async () => {
    const view = await openMenu()
    await view.get('.focus-prompt-editor').trigger('keydown', { key: 'ArrowLeft' })
    expect(view.find('video').exists()).toBe(false)
  })

  it('does not duplicate a typed @ after closing and reopening the menu', async () => {
    const view = await openMenu()
    const toolbar = new DOMWrapper(view.props('mentionTarget')!)
    await toolbar.get(trigger).trigger('click')
    await toolbar.get(trigger).trigger('click')
    await toolbar.get('img').trigger('click')
    expect(view.emitted('update:value')?.at(-1)).toEqual(['参考@图1'])
  })

  it('uses only image URLs for images and seeks a muted preview for video', async () => {
    const view = await openMenu()
    expect(view.findAll('img').map(item => item.attributes('src'))).toEqual([image.url])
    const preview = view.get('video')
    expect(preview.attributes('src')).toBe(video.url)
    expect(preview.element.muted).toBe(true)
    await preview.trigger('loadedmetadata')
    expect(preview.element.currentTime).toBeCloseTo(0.1)
  })

  it('keeps the video selectable by its play icon when the preview fails', async () => {
    const view = await openMenu()
    const preview = view.get('video')
    await preview.trigger('error')
    expect(preview.isVisible()).toBe(false)
    await view.getComponent(Play).trigger('click')
    expect(view.emitted('media-mention')).toEqual([[video]])
    expect(view.emitted('update:value')?.at(-1)).toEqual(['参考@视频1'])
  })

  it('shows a music note for audio and inserts the original reference', async () => {
    const view = await openMenu()
    await view.getComponent(MusicalNotesOutline).trigger('click')
    expect(view.emitted('media-mention')).toEqual([[audio]])
    expect(view.emitted('update:value')?.at(-1)).toEqual(['参考@音频1'])
  })
})
