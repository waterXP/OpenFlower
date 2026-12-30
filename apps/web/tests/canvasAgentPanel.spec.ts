import { afterEach, describe, expect, it } from 'vitest'
import { shallowMount, type DOMWrapper } from '@vue/test-utils'
import CanvasAgentPanel from '../src/views/canvas/components/panels/CanvasAgentPanel.vue'

const wrappers: ReturnType<typeof shallowMount>[] = []
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

function panel(props: Record<string, unknown> = {}) {
  const wrapper = shallowMount(CanvasAgentPanel, {
    attachTo: document.body,
    props: {
      open: true,
      busy: false,
      phase: '',
      messages: [],
      model: 'model-a',
      models: [{ label: '模型 A', value: 'model-a', vision: true }, { label: '模型 B', value: 'model-b', vision: false }],
      selectedCount: 2,
      ...props,
    },
    global: {
      stubs: {
        Button: { props: ['disabled', 'attrType'], template: '<button :disabled="disabled" :type="attrType || \'button\'"><slot /></button>' },
        Select: { props: ['value', 'options', 'disabled'], emits: ['update:value'], template: '<select :value="value" :disabled="disabled" @change="$emit(\'update:value\', $event.target.value)"><option v-for="option in options" :key="option.value" :value="option.value" :disabled="option.disabled">{{ option.label }}</option></select>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

async function typeDraft(input: DOMWrapper<Element>, text: string) {
  const editor = input.element as HTMLElement
  editor.focus()
  editor.textContent = text
  window.getSelection()!.collapse(editor, editor.childNodes.length)
  await input.trigger('input')
}

describe('canvas agent panel', () => {
  it('allows a single fallback submission when only image generation is configured', async () => {
    const wrapper = panel({ models: [], model: '' })
    await typeDraft(wrapper.get('[role=textbox]'), '生成4张淘宝商品介绍图')
    expect(wrapper.text()).toContain('按原提示词提交一次生图')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('send')).toEqual([['生成4张淘宝商品介绍图']])
  })

  it('sends trimmed text once and clears only the submitted draft', async () => {
    const wrapper = panel()
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '  帮我整理选中的素材  ')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('send')).toEqual([['帮我整理选中的素材']])
    expect(input.element.textContent).toBe('')
    expect(wrapper.text()).toContain('已选中 2 个节点')
  })

  it('keeps a new draft across busy and phase changes, and blocks duplicate sends', async () => {
    const wrapper = panel()
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '第一条请求')
    await wrapper.get('form').trigger('submit')
    await wrapper.setProps({ busy: true, phase: '正在生成' })
    await typeDraft(input, '下一条请求')
    await wrapper.setProps({ phase: '正在整理画布' })
    await input.trigger('keydown', { key: 'Enter' })

    expect(wrapper.emitted('send')).toEqual([['第一条请求']])
    expect(input.element.textContent).toBe('下一条请求')
    expect(input.attributes('contenteditable')).toBe('true')
    await wrapper.get('[aria-label="停止助手"]').trigger('click')
    expect(wrapper.emitted('stop')).toHaveLength(1)
    expect(wrapper.text()).toContain('停止助手不会撤销已提交的生成任务。')
    await wrapper.setProps({ busy: false })
    expect(input.element.textContent).toBe('下一条请求')
  })

  it.each([
    { readonly: true },
    { models: [] },
    { model: '' },
    { model: 'removed-model' },
  ])('does not send without edit access and a currently available model: %j', async overrides => {
    const wrapper = panel(overrides)
    await typeDraft(wrapper.get('[role=textbox]'), '创建一个节点')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('send')).toBeUndefined()
    expect((wrapper.get('[aria-label="发送消息"]').element as HTMLButtonElement).disabled).toBe(true)
  })

  it('does not send during Chinese composition or when inserting a line break', async () => {
    const wrapper = panel()
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '中文输入')
    await input.trigger('keydown', { key: 'Enter', isComposing: true })
    await input.trigger('keydown', { key: 'Enter', keyCode: 229 })
    await input.trigger('keydown', { key: 'Enter', shiftKey: true })
    expect(wrapper.emitted('send')).toBeUndefined()
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toEqual([['中文输入']])
  })

  it('renders model and tool content as plain text with collapsed tool status', () => {
    const content = '<img src=x onerror="alert(1)"><script>alert(2)</script>'
    const wrapper = panel({ messages: [
      { id: 'reply', role: 'assistant', content },
      { id: 'tool', role: 'tool', content, title: '创建文本节点', status: 'success' },
      { id: 'failure', role: 'error', content },
    ] })

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('script').exists()).toBe(false)
    expect(wrapper.get('.canvas-agent-message-content').text()).toBe(content)
    expect(wrapper.get('details').attributes('open')).toBeUndefined()
    expect(wrapper.get('summary').text()).toContain('创建文本节点')
    expect(wrapper.get('summary').text()).toContain('已完成')
  })

  it('lets an example prepare a draft without immediately sending or losing it on close', async () => {
    const wrapper = panel()
    await wrapper.get('.canvas-agent-example').trigger('click')
    expect(wrapper.get('[role=textbox]').element.textContent).toContain('选中的素材')
    expect(wrapper.emitted('send')).toBeUndefined()
    await wrapper.setProps({ open: false })
    expect(wrapper.find('aside').exists()).toBe(false)
    await wrapper.setProps({ open: true })
    expect(wrapper.get('[role=textbox]').element.textContent).toContain('选中的素材')
  })

  it('emits model, clear and close actions without touching the parent-owned messages', async () => {
    const messages = [{ id: 'reply', role: 'assistant', content: '已完成' }]
    const wrapper = panel({ messages })
    await wrapper.get('select').setValue('model-b')
    await wrapper.get('[aria-label="清空会话"]').trigger('click')
    await wrapper.get('[aria-label="关闭画布助手"]').trigger('click')
    expect(wrapper.emitted('update:model')).toEqual([['model-b']])
    expect(wrapper.emitted('clear')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(messages).toEqual([{ id: 'reply', role: 'assistant', content: '已完成' }])
  })
})

describe('canvas agent mentions', () => {
  const nodes = [
    { id: 'a', type: 'image', data: { title: '白猫', content: 'https://cdn.test/a.png' } },
    { id: 'b', type: 'image', selected: true, data: { title: '白猫', content: 'https://cdn.test/b.png' } },
    { id: 'c', type: 'note', data: { content: '场景大纲' } },
    { id: 'd', type: 'music', data: { musicGenInfo: { musicUrl: 'https://cdn.test/song.mp3' } } },
    { id: 'e', type: 'video', data: { content: 'https://cdn.test/movie.mp4' } },
    { id: 'f', type: 'text', data: { content: '剧本' } },
    { id: 'g', type: 'group', data: {} },
  ]
  it('allows a second @ right after Latin letters and digits without changing the preceding text', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '@')
    await wrapper.get('[role=option]').trigger('click')
    input.element.append('dfjakfjadkf42@')
    window.getSelection()!.collapse(input.element, input.element.childNodes.length)
    await input.trigger('input')
    expect(wrapper.findAll('[role=option]')).toHaveLength(6)
    await wrapper.findAll('[role=option]')[1].trigger('click')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toEqual([['@图片1dfjakfjadkf42@图片2', [
      { nodeId: 'b', token: '@图片1' }, { nodeId: 'a', token: '@图片2' },
    ]]])
  })

  it('keeps the chip bound through deleting the prefix and typing a digit directly after it', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '前文@')
    await wrapper.get('[role=option]').trigger('click')
    expect(input.element.textContent).toBe('前文图1')
    input.element.firstChild!.replaceWith(document.createElement('br'))
    window.getSelection()!.collapse(input.element, 0)
    await input.trigger('input', { inputType: 'deleteContentBackward' })
    expect(input.find('br').exists()).toBe(false)
    input.element.prepend('画')
    input.element.append('2个')
    window.getSelection()!.collapse(input.element, input.element.childNodes.length)
    await input.trigger('input')
    expect(wrapper.find('[role=listbox]').exists()).toBe(false)
    expect(input.get('[data-media-token]').attributes('data-media-token')).toBe('图片1')
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    const restored = wrapper.get('[role=textbox]')
    expect(restored.element.textContent).toBe('画图12个')
    await restored.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toEqual([['画@图片1 2个', [{ token: '@图片1', nodeId: 'b' }]]])
  })

  it('can paste a number next to a chip, remove the chip, and keep the number intact', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '画@')
    await wrapper.get('[role=option]').trigger('click')
    await input.trigger('paste', { clipboardData: { getData: () => '20秒' } })
    expect(input.element.textContent).toBe('画图120秒')
    expect(input.get('[data-media-token]').attributes('data-media-token')).toBe('图片1')
    await wrapper.get('[aria-label="移除引用 @图片1"]').trigger('click')
    expect(input.element.textContent).toBe('画20秒')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toEqual([['画20秒']])
  })

  it('hides image choices on a text-only assistant without hiding other materials', async () => {
    const wrapper = panel({ nodes, model: 'model-b' })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '参考@')
    expect(wrapper.findAll('[role=option]')).toHaveLength(4)
    expect(wrapper.find('[role=option] img').exists()).toBe(false)
    expect(wrapper.find('[role=option] video').exists()).toBe(true)
    expect(wrapper.text()).toContain('不支持图片附件')
    await wrapper.setProps({ model: 'model-a' })
    expect(wrapper.findAll('[role=option] img')).toHaveLength(2)
    await wrapper.get('[role=option]').trigger('click')
    expect(wrapper.get('option[value=model-b]').attributes('disabled')).toBeDefined()
    await wrapper.setProps({ model: 'model-b' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toBeUndefined()
    expect(wrapper.get('.canvas-agent-hint[role=status]').text()).toContain('不支持图片附件')
    expect(input.find('.media-mention-chip.image').exists()).toBe(true)
    await wrapper.setProps({ model: 'model-a' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toEqual([['参考@图片1', [{ nodeId: 'b', token: '@图片1' }]]])
  })

  it.each(['Enter', 'Escape'])('%s dismisses unselected results without sending or closing the assistant', async key => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '参考@')
    expect(wrapper.find('[aria-selected=true]').exists()).toBe(false)
    await input.trigger('keydown', { key })
    expect(wrapper.find('[role=listbox]').exists()).toBe(false)
    expect(input.element.textContent).toBe('参考@')
    expect(wrapper.emitted('send')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('starts at the last item on Up and clears selection when filtering or cancelling', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '参考@')
    await input.trigger('keydown', { key: 'ArrowUp' })
    expect(wrapper.get('[aria-selected=true]').text()).toContain('剧本')
    await typeDraft(input, '参考@白猫')
    expect(wrapper.find('[aria-selected=true]').exists()).toBe(false)
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.get('[aria-selected=true] img').attributes('src')).toBe('https://cdn.test/b.png')
    await input.trigger('keydown', { key: 'Escape' })
    expect(input.element.textContent).toBe('参考@白猫')
    expect(wrapper.emitted('close')).toBeUndefined()
    await wrapper.get('[aria-label="引用画布素材"]').trigger('click')
    expect(wrapper.find('[aria-selected=true]').exists()).toBe(false)
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toBeUndefined()
  })

  it('does not take over composition keys, even when the browser omits isComposing', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '参考@')
    await input.trigger('compositionstart')
    for (const key of ['ArrowDown', 'Enter', 'Escape']) await input.trigger('keydown', { key })
    expect(wrapper.find('[role=listbox]').exists()).toBe(true)
    expect(wrapper.find('[aria-selected=true]').exists()).toBe(false)
    expect(wrapper.emitted('send')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    await input.trigger('compositionend')
  })

  it('lists five supported types, prioritizes selection and binds same-title nodes by id across reordering', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '参考@')
    expect(wrapper.findAll('[role=option]')).toHaveLength(6)
    expect(wrapper.get('[role=option] img').attributes('src')).toBe('https://cdn.test/b.png')
    expect(wrapper.find('video').exists()).toBe(true)
    await input.trigger('keydown', { key: 'Enter', isComposing: true })
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toBeUndefined()
    await wrapper.setProps({ nodes: [...nodes].reverse() })
    await typeDraft(input, '参考@图片1 和@大纲')
    await wrapper.get('[role=option]').trigger('click')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toEqual([['参考@图片1 和@便签1', [{ nodeId: 'b', token: '@图片1' }, { nodeId: 'c', token: '@便签1' }]]])
  })
  it('inserts at the caret from the button, cancels with Escape and blocks a deleted node', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '参考画面')
    window.getSelection()!.collapse(input.element.firstChild, 2)
    const button = wrapper.get('[aria-label="引用画布素材"]')
    await button.trigger('click')
    await input.trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(input.element.textContent).toBe('参考画面')
    await button.trigger('click')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(input.element.textContent).toBe('参考图1画面')
    expect(input.get('.media-mention-chip img').attributes('src')).toBe('https://cdn.test/a.png')
    await wrapper.setProps({ nodes: nodes.filter(n => n.id !== 'a') })
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('send')).toBeUndefined()
    expect(wrapper.text()).toContain('已失效')
    await typeDraft(input, '改成纯文字')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('send')).toEqual([['改成纯文字']])
  })
})

it('allows typing a search after pressing the @ button and removing a token without losing other bindings', async () => {
  const wrapper = panel({ nodes: [
    { id: 'a', type: 'text', data: { title: '剧本', content: '雪山' } },
    { id: 'b', type: 'note', data: { title: '背景', content: '高原' } },
  ] })
  const input = wrapper.get('[role=textbox]')
  await typeDraft(input, '参考')
  await wrapper.get('[aria-label="引用画布素材"]').trigger('click')
  await typeDraft(input, '参考高原')
  expect(wrapper.findAll('[role=option]')).toHaveLength(1)
  await input.trigger('keydown', { key: 'ArrowDown' })
  await input.trigger('keydown', { key: 'Enter' })
  await typeDraft(input, '参考@便签1 @雪山')
  await input.trigger('keydown', { key: 'ArrowDown' })
  await input.trigger('keydown', { key: 'Enter' })
  await wrapper.get('[aria-label="移除引用 @便签1"]').trigger('click')
  await input.trigger('keydown', { key: 'Enter' })
  expect(wrapper.emitted('send')?.[0][1]).toEqual([{ nodeId: 'a', token: '@文本1' }])
})

it('preserves the draft while a referenced image is still uploading on an image-capable model', async () => {
  const wrapper = panel({ nodes: [{ id: 'img', type: 'image', data: { title: '参考', content: 'blob:local' } }] })
  const input = wrapper.get('[role=textbox]')
  await typeDraft(input, '分析@')
  await input.trigger('keydown', { key: 'ArrowDown' })
  await input.trigger('keydown', { key: 'Enter' })
  await wrapper.get('form').trigger('submit')
  expect(wrapper.emitted('send')).toBeUndefined()
  expect(wrapper.text()).toContain('暂不可用')
  await wrapper.setProps({ nodes: [{ id: 'img', type: 'image', data: { title: '参考', content: 'https://example.org/img.png' } }] })
  expect(wrapper.find('.canvas-agent-hint[role=status]').exists()).toBe(false)
  await wrapper.get('form').trigger('submit')
  expect(wrapper.emitted('send')).toEqual([['分析@图片1', [{ token: '@图片1', nodeId: 'img' }]]])
})

it('does not reopen search when continuing a sentence directly after a bound token', async () => {
  const wrapper = panel({ nodes: [{ id: 'n', type: 'text', data: { content: '开场' } }] })
  const input = wrapper.get('[role=textbox]')
  await typeDraft(input, '仿照@')
  await input.trigger('keydown', { key: 'ArrowDown' })
  await input.trigger('keydown', { key: 'Enter' })
  await typeDraft(input, '仿照@文本1的语气')
  expect(wrapper.find('[role=listbox]').exists()).toBe(false)
  await input.trigger('keydown', { key: 'Enter' })
  expect(wrapper.emitted('send')).toEqual([['仿照@文本1的语气', [{ nodeId: 'n', token: '@文本1' }]]])
})

describe('inline assistant reference chips', () => {
  const nodes = [
    { id: 'img', type: 'image', data: { title: '场景', content: 'https://cdn.test/p.png' } },
    { id: 'video', type: 'video', data: { title: '动作', content: 'https://cdn.test/a.mp4' } },
    { id: 'audio', type: 'music', data: { title: '伴奏', content: 'https://cdn.test/b.mp3' } },
  ]

  it('shows the same thumbnail and short label as the prompt editor without a second tag row', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '参考@场景')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    const chip = input.get('.media-mention-chip.image')
    expect(chip.attributes('contenteditable')).toBe('false')
    expect(chip.attributes('title')).toContain('场景')
    expect(chip.get('.media-mention-thumb').attributes('src')).toBe('https://cdn.test/p.png')
    expect(chip.get('.media-mention-label').text()).toBe('图1')
    expect(wrapper.find('.agent-mention-tags').exists()).toBe(false)
    expect(input.text()).not.toContain('@图片1')
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    const restored = wrapper.get('[role=textbox]')
    expect(restored.get('.media-mention-chip').text()).toBe('图1')
    await restored.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toEqual([['参考@图片1', [{ token: '@图片1', nodeId: 'img' }]]])
    expect(restored.element.childNodes).toHaveLength(0)
  })

  it('keeps the raw token offsets when entering more mentions and deletes a chip as a unit', async () => {
    const wrapper = panel({ nodes })
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '用@动作')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    input.element.append('配@伴奏')
    window.getSelection()!.collapse(input.element, input.element.childNodes.length)
    await input.trigger('input')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(input.get('.media-mention-chip.video .media-mention-icon').text()).toBe('V')
    expect(input.get('.media-mention-chip.audio .media-mention-icon').text()).toBe('A')
    window.getSelection()!.collapse(input.element, 2)
    await input.trigger('keydown', { key: 'Backspace' })
    expect(input.find('.media-mention-chip.video').exists()).toBe(false)
    expect(input.find('.media-mention-chip.audio').exists()).toBe(true)
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')?.[0][1]).toEqual([{ token: '@音频1', nodeId: 'audio' }])
  })

  it('pastes only plain text, keeps line breaks and caps the serialized draft at 8000 characters', async () => {
    const wrapper = panel()
    const input = wrapper.get('[role=textbox]')
    await typeDraft(input, '第一行')
    await input.trigger('keydown', { key: 'Enter', shiftKey: true })
    expect(input.element.lastChild?.nodeName).toBe('BR')
    await input.trigger('paste', { clipboardData: { getData: () => '<img src=x>' + '文'.repeat(8000) } })
    expect(input.find('img').exists()).toBe(false)
    await input.trigger('keydown', { key: 'Enter' })
    const sent = wrapper.emitted('send')?.[0][0] as string
    expect(sent.startsWith('第一行\n<img src=x>')).toBe(true)
    expect(sent.length).toBe(8000)
  })
})
