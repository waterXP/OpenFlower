import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { effectScope, ref } from 'vue'
import { NSelect } from 'naive-ui'
import ImagePanel from '../src/views/canvas/components/panels/ImagePanel.vue'
import ImageForm from '../src/views/image/aiDrawInputItem.vue'
import SeedreamAdvancedOptions from '../src/views/image/SeedreamAdvancedOptions.vue'
import { useImageGen } from '../src/views/canvas/composables/useImageGen'
import { getDefaultSizeForMode, useCanvasImageRefs } from '../src/views/canvas/composables/useCanvasImageRefs'
import { createImageGenerationForm, createSeedreamImageOptions, resolveImageModelOptions } from '../src/views/image/imageModelCatalog'
import { buildCreativeRequest } from '../src/views/creativeChat/generation'
import type { ModelDisplayConfig } from '../src/api/modelDisplayConfig'

const api = vi.hoisted(() => ({ draw: vi.fn(), config: vi.fn(), inpaint: vi.fn(), message: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }))
vi.mock('naive-ui', async importOriginal => ({ ...await importOriginal<typeof import('naive-ui')>(), useMessage: () => api.message }))
vi.mock('@/api/mjDraw', () => ({ fetchDrawTaskAPI: api.draw, fetchTaskProgressAPI: vi.fn() }))
vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: api.config }))
vi.mock('@/api/sse/fetchsse', () => ({ fetchSSE: vi.fn() }))
vi.mock('@/api/imgActions', () => ({ default: { modifyPic: api.inpaint } }))
vi.mock('@/api/focusSegment', () => ({ apiFocusSegment: vi.fn() }))
vi.mock('@/store/modules/auth', () => ({ useAuthStore: () => ({ token: 'test-token' }) }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: {} }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/composables/useModelsellSuppliers', () => ({ isModelsellSupplierSwitching: () => false }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/prompt/PromptPresetSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/common/WishUpload.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/canvas/components/prompt/FocusPromptInput.vue', () => ({ default: { template: '<div />' } }))

const models = [
  { id: 'gemini-nano-banana-2.1', sizes: ['1K', '2K', '4K'], defaultSize: '1K', max: 14 },
  { id: 'dola-seedream-5-0-flash-260915', sizes: ['2K', '1.5K', '1K'], defaultSize: '2K', max: 10 },
  { id: 'dola-seedream-5-0-pro-260628', sizes: ['2K', '1.5K', '1K'], defaultSize: '2K', max: 10 },
]
const wrappers: ReturnType<typeof shallowMount>[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  api.draw.mockResolvedValue({ data: {} })
  api.config.mockResolvedValue([])
  api.inpaint.mockResolvedValue({ imageURL: 'https://cdn.example.com/result.png' })
})

describe('Seedream advanced modes', () => {
  const source = 'https://cdn.example.com/source.png'
  const pro = 'dola-seedream-5-0-pro-260628'
  const flash = 'dola-seedream-5-0-flash-260915'
  const generator = () => {
    const updateNodeData = vi.fn()
    return { updateNodeData, image: useImageGen({ updateNodeData, setEdgesRunningFor: vi.fn(), safeSendCanvasCollabEvent: vi.fn() }) }
  }

  it.each([pro, flash])('submits and saves layer decomposition for %s without a ratio', async model => {
    const f = generator()
    const options = createSeedreamImageOptions(model, { layerDecomposition: true, watermark: false, optimizePromptMode: 'fast' })
    await f.image.send('node', '拆分文字与主体', model, '16:9', 'auto', [source], undefined, options)
    const payload = api.draw.mock.calls[0][0]
    expect(payload).toMatchObject({ ...options, catalogModel: model, resolution: 'auto', size: 'auto', outputFormat: 'png', image: [source] })
    expect(payload).not.toHaveProperty('aspectRatio')
    expect(payload).not.toHaveProperty('scale')
    expect(f.updateNodeData.mock.calls.some(([, patch]) => patch.imgGenInfo?.layerDecomposition === true && patch.imgGenInfo.watermark === false)).toBe(true)
  })

  it.each(models)('blocks hidden excess references for $id before submitting', async ({ id, max }) => {
    const f = generator()
    await f.image.send('node', 'test', id, '1:1', '2K', Array.from({ length: max + 1 }, (_, index) => `https://cdn.example.com/${index}.png`))
    expect(api.draw).not.toHaveBeenCalled()
    expect(f.updateNodeData).not.toHaveBeenCalled()
  })

  it.each([{ layerDecomposition: true }, { background: 'transparent' as const }])('requires the documented reference input: %j', async options => {
    await generator().image.send('node', 'test', pro, '1:1', 'auto', [], undefined, options)
    expect(api.draw).not.toHaveBeenCalled()
  })

  it('preserves explicit advanced settings for coordinate editing', async () => {
    await generator().image.sendInpaint('node', source, { x: 0, y: 0, w: 20, h: 20 }, '改成蓝色', pro, 100, 100, undefined, { watermark: false, optimizePromptMode: 'fast', background: 'transparent' })
    expect(api.inpaint).toHaveBeenCalledWith(expect.objectContaining({ model: pro, watermark: false, optimizePromptMode: 'fast', background: 'transparent', outputFormat: 'png' }))
  })

  it('normalizes unsupported ratios and resolutions when switching image families', async () => {
    const wrapper = shallowMount(ImagePanel, { props: { activeId: 'node', pos: null, embedded: true, prompt: '', mode: models[0].id, scale: '1:8', size: '4K', refImages: [], isLoading: false }, global: { stubs: { SvgIcon: true } } })
    wrappers.push(wrapper)
    await wrapper.setProps({ mode: flash })
    expect(wrapper.emitted('update:scale')?.at(-1)).toEqual(['1:1'])
    expect(wrapper.emitted('update:size')?.at(-1)).toEqual(['2K'])
    await wrapper.setProps({ size: '1.5K', scale: '1:1' })
    await wrapper.setProps({ mode: 'doubao-seedream-4-5-251128' })
    const control = wrapper.findAllComponents(NSelect).find(component => component.props('options')?.some((option: { value: string }) => option.value === '2K'))!
    expect(control.props('value')).toBe('2K')
  })

  it('keeps excessive references visible so they can be removed', () => {
    const refs = Array.from({ length: 14 }, (_, index) => `https://cdn.example.com/${index}.png`)
    const wrapper = shallowMount(ImagePanel, { props: { activeId: 'node', pos: null, embedded: true, prompt: '', mode: flash, scale: '1:1', size: '2K', refImages: refs, isLoading: false }, global: { stubs: { SvgIcon: true } } })
    wrappers.push(wrapper)
    expect(wrapper.findAll('[data-ref-sort-list="image-ref"] img')).toHaveLength(14)
    expect(wrapper.text()).toContain('最多支持 10 张')
  })

  it('submits layer options from the image workbench and uses auto size without aspectRatio', async () => {
    api.config.mockResolvedValue([{ model: pro, displayName: 'Seedream Pro', capabilities: { maxRefImages: 10, sizes: ['2K', '1.5K', '1K'], ratios: ['1:1', '16:9'] } }])
    const wrapper = shallowMount(ImageForm, { props: { puvaluet: '拆分海报' }, global: { stubs: { SvgIcon: true } } })
    wrappers.push(wrapper)
    await Promise.resolve()
    await wrapper.vm.$nextTick()
    wrapper.vm.imgUrlQuery(source)
    wrapper.findComponent(SeedreamAdvancedOptions).vm.$emit('update:options', createSeedreamImageOptions(pro, { layerDecomposition: true, watermark: false, optimizePromptMode: 'fast' }))
    await wrapper.vm.$nextTick()
    await wrapper.vm.createFluxImg()
    const payload = api.draw.mock.calls[0][0]
    expect(payload).toMatchObject({ catalogModel: pro, layerDecomposition: true, watermark: false, optimizePromptMode: 'fast', resolution: 'auto', image: [source] })
    expect(payload).not.toHaveProperty('aspectRatio')
  })
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('latest image models across creation surfaces', () => {
  it.each(models)('preserves $id and applies backend capabilities in the image catalog and creative chat', ({ id, sizes, max }) => {
    const config: ModelDisplayConfig = {
      id: 1, scene: 'image', model: id, displayName: id, sort: 1, visible: 1, enabled: 1,
      capabilities: { sizes, ratios: ['16:9', '1:1'], maxRefImages: max },
    }
    const refs = Array.from({ length: max + 1 }, (_, index) => `https://cdn.example.com/${index}.png`)
    expect(resolveImageModelOptions([config])[0].value).toBe(id)
    const form = createImageGenerationForm(id, config.capabilities, { referenceImages: refs, outputFormat: 'jpeg' })
    expect(form).toMatchObject({ modelId: id, resolution: sizes[0], aspectRatio: '16:9', outputFormat: 'jpeg' })
    expect(form.referenceImages).toHaveLength(max)
    expect(buildCreativeRequest(config, '生成海报', [], { ratio: '16:9', resolution: sizes[0], duration: '' }).data)
      .toMatchObject({ catalogModel: id, model: id, version: id, mode: id, resolution: sizes[0], aspectRatio: '16:9' })
  })

  it.each(models)('sends $id with unchanged settings and standard image references on canvas', async ({ id, defaultSize }) => {
    const generator = useImageGen({ updateNodeData: vi.fn(), setEdgesRunningFor: vi.fn(), safeSendCanvasCollabEvent: vi.fn() })
    await generator.send('node', '生成海报', id, '16:9', defaultSize, ['https://cdn.example.com/reference.png', 'blob:unfinished'])
    expect(api.draw).toHaveBeenCalledWith(expect.objectContaining({
      catalogModel: id, mode: id, model: id, version: id, prompt: '生成海报',
      aspectRatio: '16:9', resolution: defaultSize, outputFormat: 'png',
      scale: '16:9', size: defaultSize, image: ['https://cdn.example.com/reference.png'],
    }))
  })

  it.each(models)('uses $id defaults and reference limits for canvas and agent requests', ({ id, defaultSize, max }) => {
    expect(getDefaultSizeForMode(id)).toBe(defaultSize)
    const scope = effectScope()
    const refs = scope.run(() => useCanvasImageRefs({
      imgActiveNodeId: ref(null), findNode: vi.fn(), updateNodeData: vi.fn(), safeSendCanvasCollabEvent: vi.fn(),
    }))!
    refs.imgMode.value = id
    expect(refs.getImgGroupLimit('ref')).toBe(max)
    expect(refs.applyImgGroupLimit('ref', Array.from({ length: max + 1 }, (_, index) => String(index)))).toHaveLength(max)
    scope.stop()
  })

  it.each(models)('shows backend sizes for $id in the canvas controls', async ({ id, sizes, defaultSize }) => {
    api.config.mockResolvedValue([{ model: id, displayName: id, capabilities: { sizes, ratios: ['16:9', '2:3'] } }])
    const wrapper = shallowMount(ImagePanel, {
      props: { activeId: 'node', pos: null, embedded: true, prompt: '', mode: id, scale: '16:9', size: defaultSize, refImages: [], isLoading: false },
      global: { stubs: { SvgIcon: true } },
    })
    wrappers.push(wrapper)
    await Promise.resolve()
    await wrapper.vm.$nextTick()
    const sizeControl = wrapper.findAllComponents(NSelect).find(component =>
      component.props('options')?.some((option: { value: string }) => option.value === '2K'))!
    expect(sizeControl).toBeDefined()
    expect(sizeControl.props('options').map((option: { value: string }) => option.value)).toEqual(sizes)
    if (id.startsWith('dola-')) {
      sizeControl.vm.$emit('update:value', '1.5K')
      expect(wrapper.emitted('update:size')?.at(-1)).toEqual(['1.5K'])
    }
  })

  it.each(models)('keeps official controls for $id when the remote catalog is unavailable', ({ id, sizes, defaultSize }) => {
    const wrapper = shallowMount(ImagePanel, {
      props: { activeId: 'node', pos: null, embedded: true, prompt: '', mode: id, scale: '16:9', size: defaultSize, refImages: [], isLoading: false },
      global: { stubs: { SvgIcon: true } },
    })
    wrappers.push(wrapper)
    const controls = wrapper.findAllComponents(NSelect)
    const sizeOptions = controls.find(component => component.props('value') === defaultSize)!.props('options')
    expect(sizeOptions.map((option: { value: string }) => option.value)).toEqual(sizes)
    const ratios = controls.find(component => component.props('value') === '16:9')!.props('options')
    expect(ratios).toHaveLength(id.startsWith('gemini-') ? 14 : 8)
    if (id.startsWith('gemini-')) expect(ratios.map((option: { value: string }) => option.value)).toContain('1:8')
  })
})
