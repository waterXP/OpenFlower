import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { effectScope, ref } from 'vue'
import { NSelect } from 'naive-ui'
import ImageForm from '../src/views/image/aiDrawInputItem.vue'
import ImagePanel from '../src/views/canvas/components/panels/ImagePanel.vue'
import GptImage26OptionsPanel from '../src/views/image/GptImage26Options.vue'
import { createGptImage26Options, normalizeGptImage26Options, validateGptImage26Options, GPT_IMAGE_26_MODELS } from '../src/views/image/gptImage26Options'
import { useImageGen } from '../src/views/canvas/composables/useImageGen'
import { getDefaultSizeForMode, useCanvasImageRefs } from '../src/views/canvas/composables/useCanvasImageRefs'
import { buildCanvasAgentImageRequest } from '../src/views/canvas/agent/canvasAgentImage'
import { buildCreativeRequest } from '../src/views/creativeChat/generation'

const api = vi.hoisted(() => ({ draw: vi.fn(), config: vi.fn(), inpaint: vi.fn(), message: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }))
vi.mock('naive-ui', async original => ({ ...await original<typeof import('naive-ui')>(), useMessage: () => api.message }))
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
const wrappers: ReturnType<typeof shallowMount>[] = []
const source = 'https://cdn.example.com/source.webp'
const overlay = 'https://cdn.example.com/overlay.png'
const makeGenerator = () => {
  const updateNodeData = vi.fn()
  return { updateNodeData, image: useImageGen({ updateNodeData, setEdgesRunningFor: vi.fn(), safeSendCanvasCollabEvent: vi.fn() }) }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  api.draw.mockResolvedValue({ data: {} })
  api.config.mockResolvedValue([])
  api.inpaint.mockResolvedValue({ imageURL: 'https://cdn.example.com/result.png' })
})
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.clearAllTimers(); vi.useRealTimers() })

describe('GPT Image 2.6 option transitions', () => {
  it('preserves explicit zero compression and zero previews', () => {
    expect(normalizeGptImage26Options({ outputFormat: 'webp', outputCompression: 0, stream: true, partialImages: 0 }, 0))
      .toMatchObject({ outputCompression: 0, stream: true, partialImages: 0 })
  })
  it('clears incompatible options and fills GIF defaults', () => {
    const gif = normalizeGptImage26Options({ outputFormat: 'gif', background: 'transparent', outputCompression: 0, stream: true, partialImages: 3, mask: { image_url: overlay }, svg: { model: 'author' } }, 1)
    expect(gif).toMatchObject({ outputFormat: 'gif', background: 'auto', stream: false, frameCount: 9, frameDurationMs: 200 })
    for (const field of ['outputCompression', 'partialImages', 'mask', 'svg']) expect(gif).not.toHaveProperty(field)
    const png = normalizeGptImage26Options({ ...gif, outputFormat: 'png' }, 1)
    expect(png).not.toHaveProperty('frameCount')
    expect(png).not.toHaveProperty('frameDurationMs')
  })
  it('restricts SVG count and switches to PNG when references are added', () => {
    const svg = normalizeGptImage26Options({ outputFormat: 'svg', n: 4, stream: true, outputCompression: 50 }, 0)
    expect(svg).toMatchObject({ n: 1, stream: false })
    expect(normalizeGptImage26Options({ ...svg, svg: { model: 'author' } }, 1)).toMatchObject({ outputFormat: 'png' })
    expect(normalizeGptImage26Options({ ...svg, svg: { model: 'author' } }, 1)).not.toHaveProperty('svg')
  })
  it.each([
    [{ size: '1025x1024' }, [], '倍数'],
    [{ size: '4096x1024' }, [], '宽高比'],
    [{ outputFormat: 'svg', n: 2 }, [], '一次'],
    [{ outputFormat: 'svg' }, [source], 'SVG'],
    [{ outputFormat: 'gif', frameCount: 1 }, [], '帧数'],
    [{ outputFormat: 'gif', frameDurationMs: 10 }, [], '时长'],
    [{ outputFormat: 'jpeg', background: 'transparent' }, [], '透明'],
    [{ outputFormat: 'png', outputCompression: 0 }, [], '压缩'],
    [{ mask: { image_url: overlay }, markup: { image_url: overlay } }, [source], '同时'],
    [{ markup: { file_id: 'file-overlay' } }, [], '参考图'],
    [{ outputFormat: 'gif', stream: true }, [], '流式'],
    [{ partialImages: 2 }, [], '预览'],
  ] as const)('rejects incompatible or invalid options %j', (patch, references, message) => {
    const error = validateGptImage26Options(createGptImage26Options(patch as any), [...references], 'test')
    expect(error).toBeTruthy()
    if (message !== '一次') expect(error).toContain(message)
  })
  it('validates reference limits and permitted formats', () => {
    expect(validateGptImage26Options(createGptImage26Options(), Array(17).fill(source), 'test')).toContain('16')
    expect(validateGptImage26Options(createGptImage26Options(), ['https://cdn.example.com/image.svg'], 'test')).toContain('PNG')
    expect(validateGptImage26Options(createGptImage26Options({ outputFormat: 'gif', size: '256x256' }), [source], 'test')).toBeUndefined()
  })
})

describe('GPT Image 2.6 creation surfaces', () => {
  it.each(GPT_IMAGE_26_MODELS)('sends exact model and options through canvas: %s', async model => {
    const generator = makeGenerator()
    const options = createGptImage26Options({ size: '1536x1024', outputFormat: 'webp', quality: 'max', complexity: 'low', background: 'transparent', outputCompression: 0, moderation: 'low', n: 3, stream: true, partialImages: 0, markup: { image_url: overlay } })
    await generator.image.send('node', '修改背景', model, '16:9', '4K', [source], undefined, { gptImage26Options: options })
    expect(api.draw).toHaveBeenCalledOnce()
    expect(api.draw).toHaveBeenCalledWith(expect.objectContaining({ ...options, catalogModel: model, version: model, mode: model, model, image: [source] }))
    const request = api.draw.mock.calls[0][0]
    for (const key of ['aspectRatio', 'resolution', 'scale']) expect(request).not.toHaveProperty(key)
    expect(generator.updateNodeData.mock.calls.some(([, patch]) => patch.imgGenInfo?.gptImage26Options?.outputCompression === 0)).toBe(true)
  })
  it('preserves data URI editing references and rejects unfinished references before submission', async () => {
    const model = GPT_IMAGE_26_MODELS[0]
    const data = 'data:image/webp;base64,UklGRg=='
    await makeGenerator().image.send('node', 'test', model, '', 'auto', [data], undefined, { gptImage26Options: { markup: { image_url: overlay } } })
    expect(api.draw).toHaveBeenCalledWith(expect.objectContaining({ image: [data], markup: { image_url: overlay } }))
    api.draw.mockClear()
    await makeGenerator().image.send('other', 'test', model, '', 'auto', ['blob:unfinished'])
    expect(api.draw).not.toHaveBeenCalled()
  })
  it('submits advanced options from the image workbench', async () => {
    const model = GPT_IMAGE_26_MODELS[0]
    api.config.mockResolvedValue([{ model, displayName: model, capabilities: { maxRefImages: 16, sizes: ['auto'], hideRatio: true } }])
    const wrapper = shallowMount(ImageForm, { props: { puvaluet: '生成循环动画' }, global: { stubs: { SvgIcon: true } } })
    wrappers.push(wrapper)
    await Promise.resolve(); await wrapper.vm.$nextTick()
    const options = normalizeGptImage26Options({ outputFormat: 'gif', frameCount: 12, frameDurationMs: 100, n: 2, quality: 'xhigh', complexity: 'medium' }, 0)
    wrapper.findComponent(GptImage26OptionsPanel).vm.$emit('update:options', options)
    await wrapper.vm.$nextTick(); await wrapper.vm.createFluxImg()
    expect(api.draw).toHaveBeenCalledWith(expect.objectContaining({ ...options, model, image: [] }))
    expect(api.draw.mock.calls[0][0]).not.toHaveProperty('resolution')
  })
  it('resets advanced settings when switching away and back', async () => {
    const model = GPT_IMAGE_26_MODELS[0]
    api.config.mockResolvedValue([{ model, displayName: model, capabilities: { maxRefImages: 16 } }, { model: 'nano-banana', displayName: 'Banana', capabilities: { maxRefImages: 10 } }])
    const wrapper = shallowMount(ImageForm, { props: { modelValue: model, puvaluet: 'test' }, global: { stubs: { SvgIcon: true } } })
    wrappers.push(wrapper); await Promise.resolve(); await wrapper.vm.$nextTick()
    wrapper.findComponent(GptImage26OptionsPanel).vm.$emit('update:options', createGptImage26Options({ outputFormat: 'svg', quality: 'max' }))
    await wrapper.setProps({ modelValue: 'nano-banana' }); await wrapper.vm.$nextTick()
    await wrapper.setProps({ modelValue: model }); await wrapper.vm.$nextTick()
    expect(wrapper.findComponent(GptImage26OptionsPanel).props('options')).toMatchObject({ outputFormat: 'png', quality: 'auto' })
  })
  it('uses a shared advanced panel on canvas and does not offer a second quantity control', () => {
    const wrapper = shallowMount(ImagePanel, { props: { activeId: 'node', pos: null, embedded: true, prompt: '', mode: GPT_IMAGE_26_MODELS[1], scale: '1:1', size: 'auto', refImages: [], isLoading: false }, global: { stubs: { SvgIcon: true } } })
    wrappers.push(wrapper)
    expect(wrapper.findComponent(GptImage26OptionsPanel).exists()).toBe(true)
    expect(wrapper.findAllComponents(NSelect).some(select => select.props('options')?.some((option: any) => option.value === 4))).toBe(false)
  })
  it('preserves static quality options for rectangle editing', async () => {
    const options = createGptImage26Options({ outputFormat: 'webp', outputCompression: 0, quality: 'xhigh', complexity: 'low' })
    await makeGenerator().image.sendInpaint('node', source, { x: 0, y: 0, w: 20, h: 20 }, '改成蓝色', GPT_IMAGE_26_MODELS[0], 100, 100, undefined, { gptImage26Options: options })
    expect(api.inpaint).toHaveBeenCalledWith(expect.objectContaining(options))
  })
  it.each([{ outputFormat: 'gif' }, { n: 2 }, { markup: { image_url: overlay } }])('blocks unsupported rectangle edit options %j', async patch => {
    await makeGenerator().image.sendInpaint('node', source, { x: 0, y: 0, w: 20, h: 20 }, '改成蓝色', GPT_IMAGE_26_MODELS[0], 100, 100, undefined, { gptImage26Options: patch as any })
    expect(api.inpaint).not.toHaveBeenCalled()
  })
  it('restores saved options in canvas agent and uses auto size with 16 references', () => {
    const model = GPT_IMAGE_26_MODELS[0]
    const request = buildCanvasAgentImageRequest({ nodeId: 'node', model, prompt: 'test', imageRefs: [], nodeData: { imgGenInfo: { mode: model, gptImage26Options: { quality: 'max', n: 2 } } } })
    expect(request.options).toMatchObject({ gptImage26Options: { quality: 'max', n: 2 } })
    expect(getDefaultSizeForMode(model)).toBe('auto')
    const scope = effectScope()
    const refs = scope.run(() => useCanvasImageRefs({ imgActiveNodeId: ref(null), findNode: vi.fn(), updateNodeData: vi.fn(), safeSendCanvasCollabEvent: vi.fn() }))!
    refs.imgMode.value = model
    expect(refs.getImgGroupLimit('ref')).toBe(16)
    scope.stop()
  })
  it('maps creative chat image size correctly', () => {
    const model = GPT_IMAGE_26_MODELS[0]
    const request = buildCreativeRequest({ id: 1, scene: 'image', model, displayName: model, enabled: true, visible: true, sort: 0, capabilities: { sizes: ['auto', '1024x1024'], hideRatio: true, maxRefImages: 16 } }, 'test', [], { ratio: '', resolution: '1024x1024', duration: '' })
    expect(request.data).toMatchObject({ model, size: '1024x1024' })
    expect(request.data).not.toHaveProperty('resolution')
  })
})
