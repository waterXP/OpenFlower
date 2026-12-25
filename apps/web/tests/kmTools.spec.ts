import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { uploadFileDirect } from '@/api/directUpload'
import { useCanvasAssets } from '@/views/canvas/composables/useCanvasAssets'
import { canvasFeatures } from '@/constants/canvasFeatures'
import CanvasSideToolbar from '@/views/canvas/components/toolbar/CanvasSideToolbar.vue'
import VideoNode from '@/views/canvas/components/nodes/VideoNode.vue'
import ImageNode from '@/views/canvas/components/nodes/ImageNode.vue'
import { normalizeMenuItems } from '@/router/paths'

const { post, get } = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }))
vi.mock('@/utils/request/axios', () => ({ default: { post, get } }))
vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: {} }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
const ms = { success: vi.fn(), error: vi.fn(), warning: vi.fn() }
const original = window.$message
const originalVideoEnhance = canvasFeatures.videoEnhance
beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  window.$message = ms as any
})
afterEach(() => {
  vi.advanceTimersByTime(2500)
  canvasFeatures.videoEnhance = originalVideoEnhance
  window.$message = original
  vi.useRealTimers()
})

const props = { platformTools: true, id: 'n', editable: true, selected: true, data: { content: 'https://example.test/media' } }
const global = { stubs: {
  SvgIcon: true, CanvasNodeToolbar: { template: '<div><slot /></div>' },
  Tooltip: { template: '<div><slot name="trigger" /><slot /></div>' },
  Popover: { template: '<div><slot name="trigger" /><slot /></div>' },
} }
it('hides both enhancement entries without a supported model, even on a finished video', () => {
  const view = shallowMount(VideoNode, { props, global })
  const side = shallowMount(CanvasSideToolbar, {
    props: { platformTools: true, isPanMode: false, spacePressed: false },
    global: { stubs: { ...global.stubs, NPopover: global.stubs.Popover } },
  })
  expect(side.text()).toContain('canvas.leftToolbar.generateVideo')
  expect(side.text()).not.toContain('canvas.leftToolbar.hdVideo')
  expect(view.text()).not.toMatch(/videoEnhance|720P|1080P/)
  view.unmount()
  side.unmount()
})
it('ignores a stale HD action without a supported enhancement model', async () => {
  const state = setup()
  await state.onVideoHd('n', '1080P')
  expect(post).not.toHaveBeenCalled()
  expect(state.createNodeAt).not.toHaveBeenCalled()
})
it('only offers HD on a ready video with platform tools enabled', async () => {
  canvasFeatures.videoEnhance = true
  const view = shallowMount(VideoNode, { props, global })
  expect(view.text()).toContain('1080P')
  expect(view.text()).toContain('canvas.nodes.videoEnhance')
  await view.setProps({ toolPending: true })
  expect(view.text()).not.toContain('1080P')
  await view.setProps({ toolPending: false })
  for (const data of [{ content: '' }, { content: 'old', isLoading: true, progress: 52 }, { content: 'tmp', uploading: true }]) {
    await view.setProps({ data })
    expect(view.text()).not.toContain('1080P')
  }
  await view.setProps({ data: props.data, platformTools: false })
  expect(view.text()).not.toContain('1080P')
  view.unmount()
})
it('hides unconnected image tools and preserves crop', () => {
  const view = shallowMount(ImageNode, { props: { ...props, platformTools: false }, global })
  expect(view.text()).toContain('canvas.nodes.crop')
  expect(view.text()).not.toMatch(/upscale|segment|multiAngle|removeWatermark/)
  view.unmount()
})
it('only offers expansion on a ready image with an authorized expansion model', async () => {
  const view = shallowMount(ImageNode, { props, global })
  try {
    expect(view.text()).not.toContain('canvas.nodes.expand')
    expect(view.text()).toContain('canvas.nodes.crop')
    await view.setProps({ platformTools: false, canExpand: true })
    const expand = view.findAll('button').find(button => button.text() === 'canvas.nodes.expand')
    await expand!.trigger('click')
    expect(view.emitted('expand')).toHaveLength(1)
    for (const data of [{ content: '' }, { ...props.data, isLoading: true }, { ...props.data, uploading: true }]) {
      await view.setProps({ data })
      expect(view.text()).not.toContain('canvas.nodes.expand')
    }
    await view.setProps({ data: props.data, canExpand: false })
    expect(view.text()).not.toContain('canvas.nodes.expand')
    expect(view.text()).toContain('canvas.nodes.crop')
  } finally { view.unmount() }
})
it('filters platform-only links for KM including old links', () => {
  const menus = ['/image', '/video', '/audio', '/scale', '/segmentation', '/music', '/modeling', '/pay', '/image/batch'].map(menuPath => ({ menuPath }))
  expect(normalizeMenuItems(menus, true)).toEqual(menus.slice(0, 3))
  expect(normalizeMenuItems(menus)).toContainEqual({ menuPath: '/image/upscale' })
})

function setup(data: any = props.data, platformTools = true, getImageExpansion = vi.fn()) {
  const createNodeAt = vi.fn(() => 'result'), onConnect = vi.fn()
  const currentCanvasId = { value: 'canvas' }
  const updateNodeData = vi.fn()
  const assets = useCanvasAssets({
    ms, currentCanvasId, findNode: () => ({ data }), getNodeRect: () => null,
    createNodeAt, onConnect, canUsePlatformTools: () => platformTools, getImageExpansion,
    updateNodeData, updateNodeInternals: vi.fn(), safeSendCanvasCollabEvent: vi.fn(),
  } as any)
  return { ...assets, createNodeAt, onConnect, updateNodeData, currentCanvasId }
}
it('does not upload or create a node for stale expansion actions and unsupported sizes', async () => {
  const expansion = { model: 'nano-banana-pro', qualities: ['4K'], ratios: ['1:1'], kmOptions: {} }
  const getExpansion = vi.fn().mockReturnValue(null)
  const state = setup(props.data, false, getExpansion)
  const expand = () => state.onImageExpand('n', new Blob(), { expandQuality: '2K', ratio: '1:1' })
  await expand()
  getExpansion.mockReturnValue(expansion)
  await expand()
  expect(uploadFileDirect).not.toHaveBeenCalled()
  expect(state.createNodeAt).not.toHaveBeenCalled()
})
it('rechecks expansion access after uploading and never submits a temporary image', async () => {
  const expansion = { model: 'nano-banana-pro', qualities: ['2K'], ratios: ['1:1'], kmOptions: {} }
  const getExpansion = vi.fn().mockReturnValue(expansion)
  const state = setup(props.data, false, getExpansion)
  const refUrl = 'https://example.test/expanded.png'
  vi.mocked(uploadFileDirect).mockResolvedValue({ data: refUrl } as any)
  const expand = () => state.onImageExpand('n', new Blob(), { expandQuality: '2K', ratio: '1:1' })
  const uploading = expand()
  getExpansion.mockReturnValue(null)
  await uploading
  getExpansion.mockReturnValue(expansion)
  vi.mocked(uploadFileDirect).mockRejectedValueOnce(new Error('upload failed'))
  expect(await expand()).toBeUndefined()
  expect(state.createNodeAt).not.toHaveBeenCalled()
  expect(await expand()).toMatchObject({ id: 'result', refUrl, quality: '2K', expansion })
  expect(state.onConnect).toHaveBeenCalledTimes(1)
})
it('checks the requested expansion ratio before uploading a padded reference', async () => {
  const expansion = { model: 'nano-banana-pro', qualities: ['2K'], ratios: ['16:9'] }
  const state = setup(props.data, false, vi.fn().mockReturnValue(expansion))
  const refUrl = 'https://example.test/padded.png'
  vi.mocked(uploadFileDirect).mockResolvedValue({ data: refUrl } as any)
  const expand = (ratio: string) => state.onImageExpand('n', new Blob(), { ratio, expandQuality: '2K' })
  await expand('1:1')
  expect(uploadFileDirect).not.toHaveBeenCalled()
  expect(await expand('16:9')).toMatchObject({ id: 'result', ratio: '16:9', refUrl, quality: '2K', expansion })
  expect(state.onConnect).toHaveBeenCalledTimes(1)
})
it('ignores unavailable tools, empty nodes and videos still generating', async () => {
  canvasFeatures.videoEnhance = true
  for (const state of [setup(props.data, false), setup({}), setup({ ...props.data, isLoading: true })]) {
    await state.onVideoHd('n', '1080P')
    await state.onImageSegment('n')
    await state.onImageUpscale('n', 2)
    expect(state.createNodeAt).not.toHaveBeenCalled()
  }
  expect(post).not.toHaveBeenCalled()
  expect(ms.warning).not.toHaveBeenCalled()
})
it('does not create orphan nodes or repeat the HTTP error after a rejected submission', async () => {
  canvasFeatures.videoEnhance = true
  vi.advanceTimersByTime(5000)
  const state = setup()
  const failure = { response: { status: 402, data: { success: false, message: '余额不足' } } }
  post.mockRejectedValue(failure)
  await Promise.all([state.onVideoHd('n', '1080P'), state.onVideoHd('n', '1080P')])
  expect(post).toHaveBeenCalledTimes(1)
  await state.onImageSegment('n')
  await state.onImageUpscale('n', 4)
  expect(ms.error).toHaveBeenCalledTimes(1)
  expect(state.onConnect).not.toHaveBeenCalled()
  expect(state.createNodeAt).not.toHaveBeenCalled()
})
it('only connects an accepted task to its original canvas', async () => {
  canvasFeatures.videoEnhance = true
  const state = setup()
  post.mockResolvedValue({ data: { code: 200, data: { job_id: 'task' } } })
  const start = state.onVideoHd('n', '1080P')
  expect(state.createNodeAt).not.toHaveBeenCalled()
  await start
  expect(state.createNodeAt).toHaveBeenCalledTimes(1)
  expect(state.onConnect).toHaveBeenCalledWith({ source: 'n', target: 'result' })
  state.cleanupPollingTimers()
  const late = state.onVideoHd('n', '1080P')
  state.currentCanvasId.value = 'other'
  await late
  expect(state.createNodeAt).toHaveBeenCalledTimes(1)
})

const accepted = { data: { code: 200, data: { job_id: 'job' } } }
it('prevents duplicate HD jobs while polling, recovers from network errors and applies the result once', async () => {
  canvasFeatures.videoEnhance = true
  const state = setup()
  post.mockResolvedValue(accepted)
  get.mockRejectedValueOnce(new Error('Network Error'))
    .mockResolvedValueOnce({ data: { data: { state: 'RUNNING', progress: '52%' } } })
    .mockResolvedValueOnce({ data: { data: { state: 'SUCCEEDED', video_url: 'https://example.test/hd.mp4' } } })
  await state.onVideoHd('n', '1080P')
  expect(state.getMediaToolState('n').platformTools).toBe(false)
  await vi.advanceTimersByTimeAsync(6000)
  expect(state.updateNodeData).toHaveBeenLastCalledWith('result', { progress: 52 })
  await state.onVideoHd('n', '1080P')
  expect(post).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(9000)
  expect(get).toHaveBeenCalledTimes(3)
  expect(state.getMediaToolState('n').platformTools).toBe(true)
  expect(state.updateNodeData).toHaveBeenLastCalledWith('result', expect.objectContaining({
    isLoading: false, content: 'https://example.test/hd.mp4', progress: 100,
  }))
  expect(ms.success).toHaveBeenCalledTimes(1)
  expect(ms.error).not.toHaveBeenCalled()
})
it('stops on a terminal provider failure even if its message mentions a timeout, and permits retry', async () => {
  canvasFeatures.videoEnhance = true
  const state = setup()
  post.mockResolvedValue(accepted)
  get.mockResolvedValue({ data: { data: { state: 'FAILED', message: 'Provider timeout' } } })
  await state.onVideoHd('n', '1080P')
  await vi.advanceTimersByTimeAsync(9000)
  expect(get).toHaveBeenCalledTimes(1)
  expect(state.updateNodeData).toHaveBeenLastCalledWith('result', expect.objectContaining({
    isLoading: false, error: { message: 'Provider timeout' },
  }))
  expect(ms.error).toHaveBeenCalledTimes(1)
  await state.onVideoHd('n', '1080P')
  expect(post).toHaveBeenCalledTimes(2)
  state.cleanupPollingTimers()
})
it('ignores an in-flight result after canvas cleanup', async () => {
  canvasFeatures.videoEnhance = true
  const state = setup()
  post.mockResolvedValue(accepted)
  let resolve!: (value: any) => void
  get.mockImplementation(() => new Promise(done => { resolve = done }))
  await state.onVideoHd('n', '1080P')
  await vi.advanceTimersByTimeAsync(3000)
  state.cleanupPollingTimers()
  resolve({ data: { data: { state: 'SUCCEEDED', video_url: 'old' } } })
  await vi.advanceTimersByTimeAsync(6000)
  expect(state.updateNodeData).toHaveBeenCalledTimes(1)
  expect(ms.success).not.toHaveBeenCalled()
})
it('handles a direct image response and rejects a missing HD job id without connecting it', async () => {
  canvasFeatures.videoEnhance = true
  const state = setup()
  post.mockResolvedValueOnce({ data: { data: { imageURL: 'https://example.test/result.jpg', taskId: 'image' } } })
    .mockResolvedValueOnce({ data: { data: {} } })
  await state.onImageUpscale('n', 2)
  await state.onVideoHd('n', '1080P')
  expect(state.createNodeAt).toHaveBeenCalledTimes(1)
  expect(state.onConnect).toHaveBeenCalledTimes(1)
  expect(state.updateNodeData).toHaveBeenLastCalledWith('result', expect.objectContaining({ isLoading: false, upscaleStatus: 'done' }))
  expect(ms.error).toHaveBeenCalledWith('视频高清任务创建失败')
  expect(get).not.toHaveBeenCalled()
})

it('does not enhance a reference image when there is no finished video', async () => {
  canvasFeatures.videoEnhance = true
  const state = setup({ contentImages: ['https://example.test/reference.jpg'] })
  await state.onVideoHd('n', '1080P')
  expect(post).not.toHaveBeenCalled()
})
