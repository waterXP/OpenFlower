import { flushPromises, shallowMount } from '@vue/test-utils'
import { effectScope, nextTick, ref } from 'vue'
import { NDropdown } from 'naive-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ImagePanel from '@/views/canvas/components/panels/ImagePanel.vue'
import ImageCropperModal from '@/views/canvas/components/modals/ImageCropperModal.vue'
import LLMPanel from '@/views/canvas/components/panels/LLMPanel.vue'
import { newCanvasModelDefaults } from '@/views/canvas/utils/newCanvasModelDefaults'
import { useCanvasImageRefs } from '@/views/canvas/composables/useCanvasImageRefs'
import { canvasImageModelsKey, resolveImageExpansion, useCanvasImageModels } from '@/views/canvas/composables/useCanvasImageModels'
import { useInpaintEdit } from '@/views/canvas/composables/useInpaintEdit'
import { useFocusEdit } from '@/views/canvas/composables/useFocusEdit'

const catalog = vi.hoisted(() => vi.fn())
vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: catalog }))
vi.mock('@/api/focusSegment', () => ({ apiFocusSegment: vi.fn() }))
vi.mock('@/api/models', () => ({ fetchQueryModelsListAPI: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: { km: { models: [
  { type: 'chat', id: 'chat-a' }, { type: 'chat', id: 'deepseek-v4-pro' },
] } } }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: {} }))
vi.mock('@/components/prompt/PromptPresetSelect.vue', () => ({ default: {} }))
vi.mock('@/views/canvas/components/prompt/FocusPromptInput.vue', () => ({ default: {} }))

const pro = 'dola-seedream-5-0-pro-260628'
const flash = 'dola-seedream-5-0-flash-260915'
const storageKey = 'canvas:lastImageDefaults'

describe('canvas image expansion', () => {
  const model = { model: 'nano-banana-pro', visible: 1, enabled: true,
    capabilities: { channel: 'km', maxRefImages: 1, sizes: ['1K', '4K'] } }
  const seedream = { model: pro, visible: true, enabled: 1, capabilities: {
    channel: 'km', maxRefImages: 10, sizes: ['1K', '2K', '1.5K'], ratios: ['1:1', '16:9', '3:4'],
    outputFormats: ['jpeg', 'png'], supportsWatermark: true, supportsInpaint: false,
  } }

  it('keeps expansion hidden for Seedream even when reference images are available', () => {
    expect(resolveImageExpansion([seedream, { ...seedream, model: flash }])).toBeNull()
    expect(resolveImageExpansion([seedream, { ...model, enabled: false }])).toBeNull()
    expect(resolveImageExpansion([seedream, { ...model, visible: 0 }])).toBeNull()
  })

  it('uses only the authorized Nano Banana Pro settings regardless of catalog order', () => {
    const nano = { ...model, capabilities: { ...model.capabilities, ratios: ['16:9'] } }
    for (const models of [[seedream, nano], [nano, seedream]]) {
      expect(resolveImageExpansion(models)).toMatchObject({
        model: model.model, qualities: ['4K'], ratios: ['16:9'], kmOptions: {},
      })
    }
  })

  it('shows the permitted expansion ratios, then restores the full crop menu', async () => {
    const view = shallowMount(ImageCropperModal, {
      props: { show: false, src: 'https://example.test/source', mode: 'expand', expandQualities: ['2K', '1K'], expandRatios: ['16:9', '3:4'] },
      global: { renderStubDefaultSlot: true, stubs: { SvgIcon: true } },
    })
    const ratios = () => view.getComponent(NDropdown).props('options')?.map(option => option.key)
    try {
      await view.setProps({ show: true })
      expect(ratios()).toEqual(['16:9', '3:4'])
      expect(view.text()).toContain('16:9')
      expect(view.text()).toContain('2K')
      await view.setProps({ show: false, mode: 'crop' })
      await view.setProps({ show: true })
      expect(ratios()).toContain('free')
      expect(ratios()).toContain('1:1')
    } finally { view.unmount() }
  })

  it('shares an already loaded toolbar catalog with the generation panel', async () => {
    const view = shallowMount(ImagePanel, {
      props: { activeId: 'first', pos: null, embedded: true, prompt: '', mode: 'flux', scale: '1:1', size: '2K', refImages: [], isLoading: false },
      global: { provide: { [canvasImageModelsKey]: ref([model]) }, stubs: { SvgIcon: true } },
    })
    try {
      await flushPromises()
      expect(catalog).not.toHaveBeenCalled()
      expect(view.emitted('update:mode')).toEqual([[model.model]])
    } finally { view.unmount() }
  })

  it('defaults to the only supported expansion quality without changing crop controls', async () => {
    const view = shallowMount(ImageCropperModal, {
      props: { show: false, src: 'https://example.test/source', mode: 'expand', expandQualities: ['4K'], expandRatios: ['1:1'] },
      global: { renderStubDefaultSlot: true, stubs: { SvgIcon: true } },
    })
    try {
      await view.setProps({ show: true })
      expect(view.text()).toContain('4K')
      expect(view.text()).not.toContain('2K')
      expect(view.findAll('button').find(button => button.text().includes('canvas.cropper.confirmExpand'))!.element.disabled).toBe(false)
      await view.setProps({ show: false, mode: 'crop', expandQualities: [] })
      await view.setProps({ show: true })
      expect(view.text()).not.toContain('4K')
      expect(view.text()).toContain('canvas.cropper.confirmCrop')
    } finally { view.unmount() }
  })

  it('requires an enabled, visible expansion model with reference image and output size support', () => {
    expect(resolveImageExpansion([])).toBeNull()
    for (const changes of [
      { model: 'nano-banana' }, { visible: false }, { enabled: 0 }, { capabilities: undefined },
      { capabilities: { ...model.capabilities, maxRefImages: 0 } },
      { capabilities: { ...model.capabilities, supportsRefImages: false } },
      { capabilities: { ...model.capabilities, sizes: ['1K'] } },
      { capabilities: { ...model.capabilities, ratios: ['7:13'] } },
    ]) expect(resolveImageExpansion([{ ...model, ...changes }])).toBeNull()
    expect(resolveImageExpansion([model])).toMatchObject({ model: 'nano-banana-pro', qualities: ['4K'], kmOptions: {} })
    expect(resolveImageExpansion([{ ...model, capabilities: { maxRefImages: 5, sizes: ['1K', '2K', '4K'] } }]))
      .toMatchObject({ model: 'nano-banana-pro', qualities: ['2K', '4K'] })
  })

  it('keeps expansion hidden while loading, on errors and after a stale organization response', async () => {
    const scope = effectScope()
    const identity = ref('organization-a')
    let resolve!: (response: unknown) => void
    catalog.mockImplementationOnce(() => new Promise(done => { resolve = done }))
      .mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce({ data: [model] })
    const models = scope.run(() => useCanvasImageModels(() => identity.value))!
    try {
      expect(resolveImageExpansion(models.value)).toBeNull()
      identity.value = 'organization-b'
      await flushPromises()
      resolve({ data: [model] })
      await flushPromises()
      expect(resolveImageExpansion(models.value)).toBeNull()
      identity.value = 'organization-c'
      await flushPromises()
      expect(resolveImageExpansion(models.value)?.model).toBe(model.model)
      identity.value = ''
      await nextTick()
      expect(resolveImageExpansion(models.value)).toBeNull()
    } finally { scope.stop() }
  })
})

function panel(mode: string, models: string[], readonly = false, capabilities: Record<string, Record<string, boolean>> = {}) {
  catalog.mockResolvedValue({ data: models.map(model => ({ model, displayName: model, capabilities: capabilities[model] })) })
  return shallowMount(ImagePanel, {
    props: { activeId: 'first', pos: null, embedded: true, prompt: '', mode, scale: '1:1', size: '2K', refImages: [], isLoading: false, readonly },
    global: { stubs: { SvgIcon: true } },
  })
}

afterEach(() => {
  localStorage.removeItem(storageKey)
  catalog.mockReset()
})

it('uses the first authorized KM model for new text nodes while keeping a saved choice', async () => {
  const options = [{ children: ['chat-a', 'deepseek-flash-official', 'deepseek-v4-pro'].map(value => ({ value, label: value })) }]
  const view = shallowMount(LLMPanel, {
    props: { activeId: 'first', pos: null, prompt: '', model: 'deepseek-v4-pro', options, isLoading: false, embedded: true },
    global: { stubs: { SvgIcon: true } },
  })
  try {
    expect(view.emitted('update:model')).toBeUndefined()
    await view.setProps({ activeId: 'new', model: 'deepseek-flash-official' })
    expect(view.emitted('update:model')).toEqual([['chat-a']])
    await view.setProps({ activeId: 'readonly', model: '', readonly: true })
    expect(view.emitted('update:model')).toHaveLength(1)
  } finally { view.unmount() }
})

it('initializes new nodes with local model IDs and preserves an available manual video choice', () => {
  const image = { mode: pro, scale: '16:9', size: '2K' }
  const models = [
    { type: 'chat', localModel: 'kimi-k3.1-pro' },
    { type: 'image', localModel: 'nano-banana' },
    { type: 'image', localModel: pro },
    { type: 'video', localModel: 'seedance-2.0' },
    { type: 'video', localModel: 'seedance-2.5' },
  ]
  expect(newCanvasModelDefaults(models, image, 'veo3.1')).toEqual({
    text: 'kimi-k3.1-pro', image: { mode: 'nano-banana', scale: '1:1', size: '1K' }, video: 'seedance-2.0',
  })
  expect(newCanvasModelDefaults(models, image, 'seedance-2.5').video).toBe('seedance-2.5')
  expect(newCanvasModelDefaults(undefined, image, 'veo3.1')).toEqual({
    text: 'deepseek-flash-official', image, video: 'veo3.1',
  })
})

describe('canvas image node defaults', () => {
  it('shows redraw only for a supported model and exits picking when switching away', async () => {
    const view = panel(pro, [pro, flash, 'flux'], false, {
      [pro]: { supportsInpaint: false, supportsFocusEdit: true },
      [flash]: { supportsInpaint: true, supportsFocusEdit: false },
      flux: { supportsInpaint: true },
    })
    const edit = useInpaintEdit()
    try {
      expect(view.text()).not.toContain('重绘')
      await flushPromises()
      expect(view.text()).not.toContain('重绘')
      expect(view.text()).toContain('聚焦')
      await view.setProps({ mode: flash })
      expect(view.text()).not.toContain('聚焦')
      await view.get('button[title="点击在图片上框选要重绘的区域"]').trigger('click')
      expect(view.emitted('enter-inpaint-pick')).toHaveLength(1)
      edit.enterPickingMode('first')
      await view.setProps({ mode: pro })
      expect(edit.isPickingMode.value).toBe(false)
      expect(view.text()).not.toContain('重绘')
      await view.setProps({ mode: 'flux' })
      expect(view.text()).not.toContain('重绘')
      await view.setProps({ mode: flash, readonly: true })
      expect(view.get('button[title="点击在图片上框选要重绘的区域"]').attributes('disabled')).toBeDefined()
    } finally {
      edit.exitPickingMode()
      view.unmount()
    }
  })

  it('hides focus until authorized and exits picking without clearing saved selections', async () => {
    const edit = useFocusEdit()
    const view = panel(pro, [pro, flash, 'midjourney'], false, {
      [pro]: { supportsFocusEdit: true }, [flash]: { supportsFocusEdit: false },
    })
    try {
      expect(view.text()).not.toContain('聚焦')
      await flushPromises()
      await view.get('button[title="点击开启焦点编辑"]').trigger('click')
      expect(view.emitted('enter-focus-pick')).toHaveLength(1)
      edit.enterPickingMode('first')
      await view.setProps({ mode: flash })
      expect(edit.isPickingMode.value).toBe(false)
      expect(view.text()).not.toContain('聚焦')
      expect(view.emitted('update:focusRefs')).toBeUndefined()
      await view.setProps({ mode: 'midjourney', omniRefImages: ['https://example.com/image.png'] })
      expect(view.text()).not.toContain('聚焦')
    } finally {
      edit.exitPickingMode()
      view.unmount()
    }
  })

  it.each(['', 'flux', 'gpt-image-2'])('starts with Seedream Pro even with a previous %s selection', async mode => {
    if (mode) localStorage.setItem(storageKey, JSON.stringify({ mode, scale: '1:1', size: '1024x1024' }))
    const scope = effectScope()
    const controls = scope.run(() => useCanvasImageRefs({
      imgActiveNodeId: ref(null), findNode: vi.fn(), updateNodeData: vi.fn(), safeSendCanvasCollabEvent: vi.fn(),
    }))!
    try {
      expect(controls.imgMode.value).toBe(pro)
      expect(controls.lastImageDefaults.value).toEqual({ mode: pro, scale: '1:1', size: '2K' })
      controls.imgMode.value = 'gpt-image-2'
      await nextTick()
      expect(controls.imgMode.value).toBe('gpt-image-2')
      expect(controls.lastImageDefaults.value.mode).toBe(pro)
    } finally {
      scope.stop()
    }
  })

  it('repairs an unavailable Flux default when the KM catalog arrives and when switching nodes', async () => {
    const view = panel('flux', [pro, 'gpt-image-2', flash])
    expect(view.emitted('update:mode')).toBeUndefined()
    await flushPromises()
    expect(view.emitted('update:mode')).toEqual([[pro]])
    expect(view.emitted('update:size')).toEqual([['2K']])
    await view.setProps({ activeId: 'second', mode: 'gpt-image-2' })
    expect(view.emitted('update:mode')).toHaveLength(1)
    await view.setProps({ activeId: 'third', mode: 'flux' })
    expect(view.emitted('update:mode')).toEqual([[pro], [pro]])
    view.unmount()
  })

  it.each([
    { models: ['gpt-image-2', flash], expected: 'gpt-image-2' },
    { models: ['gpt-image-2'], expected: 'gpt-image-2' },
  ])('selects an authorized alternative when Pro is missing from $models', async ({ models, expected }) => {
    const view = panel(pro, models)
    await flushPromises()
    expect(view.emitted('update:mode')).toEqual([[expected]])
    view.unmount()
  })

  it.each([
    { mode: 'gpt-image-2', models: [pro, 'gpt-image-2'], readonly: false },
    { mode: 'flux', models: ['flux', pro], readonly: false },
    { mode: pro, models: ['gpt-image-2', pro], readonly: false },
    { mode: 'flux', models: [pro], readonly: true },
    { mode: pro, models: [], readonly: false },
  ])('keeps an explicit selection, a read-only node or an empty catalog unchanged ($mode)', async ({ mode, models, readonly }) => {
    const view = panel(mode, models, readonly)
    await flushPromises()
    expect(view.emitted('update:mode')).toBeUndefined()
    view.unmount()
  })
})
