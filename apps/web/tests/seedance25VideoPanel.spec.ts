import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { ref } from 'vue'
import VideoPanel from '../src/views/canvas/components/panels/VideoPanel.vue'
import { seedance25VideoCapabilities } from '../src/views/video/genericVideoPanel'

vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: {} }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: () => Promise.resolve([]) }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/canvas/composables/useFocusEdit', () => ({ useFocusEdit: () => ({ isPickingMode: ref(false), removeChip: vi.fn(), exitPickingMode: vi.fn() }) }))
vi.mock('@/components/prompt/PromptPresetSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/canvas/components/prompt/FocusPromptInput.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/video/components/GenericVideoPanel.vue', () => ({ default: { template: '<div />' } }))

const wrappers: ReturnType<typeof shallowMount>[] = []
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))
afterEach(() => vi.unstubAllGlobals())
function panel(overrides: Record<string, any> = {}) {
  const wrapper = shallowMount(VideoPanel, {
    props: {
      activeId: 'video-node', pos: null, mode: 'seedance-2.5', prompt: 'Video', aspect: '16:9', seconds: 30, resolution: '1080p',
      headImage: null, tailImage: null, refImages: [], refVideos: [], isLoading: false, embedded: true,
      modelOptions: [{ label: 'Seedance 2.5', value: 'seedance-2.5', capabilities: seedance25VideoCapabilities }],
      ...overrides,
    },
    global: { stubs: { SvgIcon: true } },
  })
  wrappers.push(wrapper)
  return wrapper
}

describe('Seedance 2.5 canvas request', () => {
  it.each([
    ['seedance-2.0-mini', 'doubao-seedance-2-0-mini-260615', '480p'],
    ['seedance-2.5-flash', 'doubao-seedance-2-5-flash-261115', '720p'],
  ])('uses the runtime ID for %s with KM reference media', (mode, runtimeModel, resolution) => {
    const capabilities = {
      channel: 'km', runtimeMode: 'seedanceModel', runtimeModel, inputSchema: 'generic-video',
      supportsRefImages: true, maxRefImages: 9, supportsRefVideo: true, maxRefVideos: 1,
      supportsAudio: true, maxRefAudios: 1, resolutions: [resolution], durations: [4, 5], taskTypes: [],
    }
    const view = panel({
      mode, resolution, seconds: 4, seedanceAdvancedEnabled: true, videoInputType: 'reference',
      refImages: ['https://example.com/ref.png'], refVideos: ['https://example.com/ref.mp4'],
      referenceAudioMetas: [{ url: 'https://example.com/ref.wav', duration: 4 }],
      modelOptions: [{ label: mode, value: mode, capabilities }],
    })
    expect((view.vm as any).buildRequest()).toMatchObject({ mode: 'seedanceModel', body: {
      model: runtimeModel, resolution, seconds: 4, images: ['https://example.com/ref.png'],
      reference_video_urls: ['https://example.com/ref.mp4'], audio_url: 'https://example.com/ref.wav',
    } })
  })

  it('hides the focus control when unsupported and keeps ordinary reference uploads', async () => {
    const view = panel()
    expect(view.find('.focus-pick-btn').exists()).toBe(true)
    const option = { label: 'Seedance 2.5', value: 'seedance-2.5' }
    await view.setProps({ modelOptions: [{ ...option, capabilities: { ...seedance25VideoCapabilities, supportsFocusEdit: false } }] })
    expect(view.find('.focus-pick-btn').exists()).toBe(false)
    expect(view.find('reference-image-upload-stub').exists()).toBe(true)
    await view.setProps({ modelOptions: [{ ...option, capabilities: { ...seedance25VideoCapabilities, channel: 'km' } }] })
    expect(view.find('.focus-pick-btn').exists()).toBe(false)
  })

  it('previews local references on the page origin and submits their stored URLs', () => {
    const page = 'http://127.0.0.1:12002'
    const stored = 'http://localhost:12002'
    vi.stubGlobal('location', new URL(page))
    const image = '/service_file/cabin.png'
    const video = '/service_file/cabin.mp4'
    const wrapper = panel({ refImages: [stored + image], refVideos: [stored + video] })
    expect(wrapper.get('img[src*="service_file"]').attributes('src')).toBe(page + image)
    expect(wrapper.get('video').attributes('src')).toBe(page + video)
    expect((wrapper.vm as any).buildRequest().body).toMatchObject({
      images: [stored + image], reference_video_urls: [stored + video],
    })
  })

  it('hides credit estimates while keeping the active generation stoppable', async () => {
    const wrapper = panel({
      isLoading: true,
      modelOptions: [{ label: 'Seedance 2.5', value: 'seedance-2.5', deduct: 5, priceLabel: '5~20', capabilities: seedance25VideoCapabilities }],
    })
    expect(wrapper.text()).not.toMatch(/5~20|canvas.videoPanel.power/)
    await wrapper.get('button.rounded-full.w-8').trigger('click')
    expect(wrapper.emitted('stop')).toHaveLength(1)
  })

  it('preserves all reference media and output controls on the canvas request path', () => {
    const wrapper = panel({
      refImages: Array.from({ length: 30 }, (_, n) => `https://example.com/${n}.png`),
      refVideos: Array.from({ length: 10 }, (_, n) => `https://example.com/${n}.mp4`),
      referenceAudioMetas: Array.from({ length: 10 }, (_, n) => ({ url: `https://example.com/${n}.mp3`, duration: 3 })),
      seedanceOptions: { taskType: 'reference', outputFormat: 'mov', returnLastFrame: true, webSearch: true, watermark: true },
    })
    const request = (wrapper.vm as any).buildRequest()
    expect(request.mode).toBe('seedanceModel')
    expect(request.body).toMatchObject({ model: 'seedance-2.5', catalogModel: 'seedance-2.5', seconds: 30, resolution: '1080p', output_format: 'mov', return_last_frame: true, watermark: true, tools: [{ type: 'web_search' }] })
    expect(request.body.images).toHaveLength(30)
    expect(request.body.reference_video_urls).toHaveLength(10)
    expect(request.body.reference_audio_urls).toHaveLength(10)
    expect(request.body.reference_audio_metas).toHaveLength(10)
  })

  it('keeps frame roles separate and excludes stale multimodal references', () => {
    const wrapper = panel({ videoInputType: 'head-tail', headImage: 'https://example.com/head.png', tailImage: 'https://example.com/tail.png', refImages: ['https://example.com/old.png'], refVideos: ['https://example.com/old.mp4'] })
    const { body } = (wrapper.vm as any).buildRequest()
    expect(body).toMatchObject({ head_image: 'https://example.com/head.png', tail_image: 'https://example.com/tail.png', aspect_ratio: 'adaptive' })
    expect(body.images).toBeUndefined()
    expect(body.reference_video_urls).toBeUndefined()
    expect(body.omni_reference_task_type).toBeUndefined()
  })

  it('restores a draft switch and always submits a 480p draft', () => {
    const wrapper = panel({ resolution: '1080p', seedanceOptions: { draft: true } })
    expect((wrapper.vm as any).buildRequest().body).toMatchObject({ draft: true, resolution: '480p' })
    expect(wrapper.emitted('update:resolution')?.flat()).toContain('480p')
  })

  it('allows audio-only generation and applies source-video edit constraints', () => {
    const audio = panel({ prompt: '', referenceAudioMetas: [{ url: 'https://example.com/song.mp3', duration: 10 }] })
    expect((audio.vm as any).buildRequest().body.reference_audio_urls).toEqual(['https://example.com/song.mp3'])
    const edit = panel({ refVideos: ['https://example.com/source.mov'], seedanceOptions: { taskType: 'edit', outputFormat: 'mov', watermark: false, webSearch: false, returnLastFrame: false } })
    expect((edit.vm as any).buildRequest().body).toMatchObject({ seconds: -1, aspect_ratio: 'adaptive', omni_reference_task_type: 'edit' })
    const invalid = panel({ seedanceOptions: { taskType: 'edit' } })
    expect((invalid.vm as any).buildRequest()).toBeNull()
  })
})
