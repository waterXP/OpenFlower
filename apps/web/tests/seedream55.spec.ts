import { describe, expect, it, vi, beforeEach } from 'vitest'
import { nextTick, ref } from 'vue'
import { NSelect } from 'naive-ui'
import { flushPromises, mount } from '@vue/test-utils'
import { fetchDrawTaskAPI } from '@/api/mjDraw'
import { fetchModelDisplayConfig } from '@/api/modelDisplayConfig'
import ImgActionsApi from '@/api/imgActions'
import ImageForm from '@/views/image/aiDrawInputItem.vue'
import ImagePanel from '@/views/canvas/components/panels/ImagePanel.vue'
import { useImageGen } from '@/views/canvas/composables/useImageGen'
import { getDefaultSizeForMode, useCanvasImageRefs } from '@/views/canvas/composables/useCanvasImageRefs'
import { createImageGenerationForm, SEEDREAM_55_MODEL } from '@/views/image/imageModelCatalog'

vi.mock('@/api/mjDraw', () => ({ fetchDrawTaskAPI: vi.fn(), fetchTaskProgressAPI: vi.fn() }))
vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: vi.fn() }))
vi.mock('@/api/sse/fetchsse', () => ({ fetchSSE: vi.fn() }))
vi.mock('@/api/imgActions', () => ({ default: { modifyPic: vi.fn() } }))
vi.mock('@/store/modules/auth', () => ({ useAuthStore: () => ({ token: 'test-token' }) }))
vi.mock('@/composables/useModelsellSuppliers', () => ({ isModelsellSupplierSwitching: () => false }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/common/WishUpload.vue', () => ({ default: { name: 'WishUploadImgs', template: '<div />' } }))
vi.mock('@/components/creation/CreationModelSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/prompt/PromptPresetSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/canvas/components/prompt/FocusPromptInput.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: {} }) }))
vi.mock('@/views/canvas/composables/useFocusEdit', async () => {
  const { ref } = await import('vue')
  return { useFocusEdit: () => ({ isPickingMode: ref(false), selectedChips: ref([]) }) }
})
vi.mock('@/views/canvas/composables/useInpaintEdit', async () => {
  const { ref } = await import('vue')
  return { useInpaintEdit: () => ({ isPickingMode: ref(false), area: ref(null), selectedSourceUrl: ref(''), sourceImageWidth: ref(0), sourceImageHeight: ref(0) }) }
})
vi.mock('naive-ui', async importOriginal => ({
  ...await importOriginal<typeof import('naive-ui')>(),
  useMessage: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(fetchDrawTaskAPI).mockResolvedValue({ data: {} })
  vi.mocked(ImgActionsApi.modifyPic).mockResolvedValue({ imageURL: 'https://example.com/result.png' } as any)
  vi.mocked(fetchModelDisplayConfig).mockResolvedValue({ data: [{
    model: SEEDREAM_55_MODEL, displayName: 'Seedream 5.5',
    capabilities: { sizes: ['2K', '1.5K', '1K'], ratios: ['1:1', '16:9'], maxRefImages: 10 },
  }] } as any)
})

describe('Seedream 5.5 creation controls', () => {
  it('resets incompatible output formats and limits references when changing models', () => {
    expect(createImageGenerationForm(SEEDREAM_55_MODEL, { maxRefImages: 10, sizes: ['2K'] }, {
      outputFormat: 'webp', background: 'transparent', referenceImages: Array(11).fill('ref'),
    })).toMatchObject({ outputFormat: 'png', background: 'auto', resolution: '2K', referenceImages: Array(10).fill('ref') })
  })

  it('shows only JPEG/PNG, switches transparent output to PNG and submits the selected settings', async () => {
    const wrapper = mount(ImageForm, {
      global: { stubs: {
        CreationModelSelect: true, WishUploadImgs: true, SvgIcon: true,
      } },
    })
    await flushPromises()
    await wrapper.find('textarea').setValue('a red boot')
    const selects = wrapper.findAllComponents(NSelect)
    expect(selects).toHaveLength(4)
    expect(selects[2].props('options')?.map(option => option.value)).toEqual(['png', 'jpeg'])
    selects[1].vm.$emit('update:value', '1.5K')
    selects[2].vm.$emit('update:value', 'jpeg')
    await nextTick()
    selects[3].vm.$emit('update:value', 'transparent')
    await nextTick()
    expect(selects[2].props('options')?.map(option => option.value)).toEqual(['png'])
    await (wrapper.vm as any).createFluxImg()
    expect(fetchDrawTaskAPI).toHaveBeenCalledWith(expect.objectContaining({
      catalogModel: SEEDREAM_55_MODEL, prompt: 'a red boot', outputFormat: 'png',
      background: 'transparent', resolution: '1.5K', aspectRatio: '1:1',
    }))
    wrapper.unmount()
  })

  it('submits the same settings from canvas and keeps them in node history', async () => {
    const node: any = { id: 'image-1', data: {} }
    const generator = useImageGen({
      updateNodeData: (_id, patch) => Object.assign(node.data, patch), findNode: () => node,
      setEdgesRunningFor: vi.fn(), safeSendCanvasCollabEvent: vi.fn(),
    })
    await generator.send('image-1', 'a boot', SEEDREAM_55_MODEL, '16:9', '1.5K', ['https://example.com/ref.png'], 'canvas-1', { background: 'transparent' })
    expect(fetchDrawTaskAPI).toHaveBeenCalledWith(expect.objectContaining({
      catalogModel: SEEDREAM_55_MODEL, model: SEEDREAM_55_MODEL, resolution: '1.5K',
      aspectRatio: '16:9', outputFormat: 'png', background: 'transparent', image: ['https://example.com/ref.png'],
    }))
    expect(node.data.imgGenInfo).toMatchObject({ mode: SEEDREAM_55_MODEL, size: '1.5K', background: 'transparent' })
    generator.stop('image-1')
  })

  it('restores 1.5K in the canvas panel and emits its supported controls', async () => {
    const wrapper = mount(ImagePanel, {
      props: { activeId: 'image-1', pos: null, embedded: true, prompt: 'a boot', mode: SEEDREAM_55_MODEL,
        size: '1.5K', scale: '16:9', background: 'transparent', refImages: [], isLoading: false },
      global: { stubs: { SvgIcon: true } },
    })
    await flushPromises()
    expect(wrapper.text()).not.toContain('canvas.imagePanel.power')
    const selects = wrapper.findAllComponents(NSelect)
    const resolution = selects.find(select => select.props('options')?.some(option => option.value === '1.5K'))!
    const background = selects.find(select => select.props('options')?.some(option => option.value === 'transparent'))!
    expect(resolution.props('value')).toBe('1.5K')
    expect(resolution.props('options')?.map(option => option.value)).toEqual(['1K', '1.5K', '2K'])
    resolution.vm.$emit('update:value', '1K')
    background.vm.$emit('update:value', 'opaque')
    expect(wrapper.emitted('update:size')?.at(-1)).toEqual(['1K'])
    expect(wrapper.emitted('update:background')?.at(-1)).toEqual(['opaque'])
    wrapper.unmount()
  })

  it('submits transparent canvas inpainting with 5.5 settings', async () => {
    const generator = useImageGen({ updateNodeData: vi.fn(), setEdgesRunningFor: vi.fn(), safeSendCanvasCollabEvent: vi.fn() })
    await generator.sendInpaint('image-1', 'https://example.com/ref.png', { x: 0, y: 0, w: 20, h: 20 }, 'a boot', SEEDREAM_55_MODEL, 100, 100, 'canvas-1', {
      background: 'transparent', outputFormat: 'jpeg', size: '1.5K', scale: '16:9',
    })
    expect(ImgActionsApi.modifyPic).toHaveBeenCalledWith(expect.objectContaining({
      model: SEEDREAM_55_MODEL, background: 'transparent', outputFormat: 'png', size: '1.5K', scale: '16:9',
    }))
  })

  it('persists background changes and caps canvas references at ten', () => {
    const updateNodeData = vi.fn()
    const controls = useCanvasImageRefs({
      imgActiveNodeId: ref('image-1'), findNode: () => ({ data: {} }), updateNodeData,
      safeSendCanvasCollabEvent: vi.fn(),
    })
    controls.imgMode.value = SEEDREAM_55_MODEL
    controls.imgBackground.value = 'transparent'
    controls.onImagePromptBlur()
    expect(updateNodeData).toHaveBeenCalledWith('image-1', expect.objectContaining({ imgGenInfo: expect.objectContaining({ background: 'transparent' }) }))
    expect(controls.getImgGroupLimit('ref')).toBe(10)
    expect(getDefaultSizeForMode(SEEDREAM_55_MODEL)).toBe('2K')
    controls.imgMode.value = 'dola-seedream-5-0-pro-260628'
    controls.onImagePromptBlur()
    expect(updateNodeData).toHaveBeenLastCalledWith('image-1', expect.objectContaining({ imgGenInfo: expect.objectContaining({ background: 'opaque' }) }))
  })
})
