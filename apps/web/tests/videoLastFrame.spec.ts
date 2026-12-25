import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'
import VideoCard from '../src/views/video/components/videoCard.vue'
import VideoNode from '../src/views/canvas/components/nodes/VideoNode.vue'
import { useVideoGen } from '../src/views/canvas/composables/useVideoGen'
import { downloadVideoLastFrame, normalizeVideoLastFrameUrl } from '../src/views/video/videoLastFrame'
import AiLumaVideoApi from '../src/api/aiVideo'

vi.mock('@/api/aiVideo', () => ({ default: { list: vi.fn(), add: vi.fn() } }))
vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/views/canvas/composables/useFakeProgress', () => ({
  createFakeProgress: () => ({ has: () => true, start: vi.fn(), stop: vi.fn(), bump: (_id: string, value: number) => value, getCurrentValue: () => 0 }),
}))

const frame = 'https://example.com/result-last-frame.png?signature=test'
const wrappers: ReturnType<typeof shallowMount>[] = []
const active: ReturnType<typeof useVideoGen>[] = []
vi.mock('@/api/sse/mediaTaskStream', () => ({
  get MediaTaskStream() { return FakeMediaTaskStream },
}))

class FakeMediaTaskStream {
  static latest: FakeMediaTaskStream
  onmessage?: (event: { data: string }) => void
  onerror?: () => void
  listeners: Record<string, (event: { data: string }) => void> = {}
  constructor(_url: string) { FakeMediaTaskStream.latest = this }
  addEventListener(name: string, handler: (event: { data: string }) => void) { this.listeners[name] = handler }
  close() {}
}

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  active.splice(0).forEach(api => api.settle('node'))
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function videoGeneration() {
  const updateNodeData = vi.fn()
  const collab = vi.fn()
  const api = useVideoGen({ updateNodeData, setEdgesRunningFor: vi.fn(), safeSendCanvasCollabEvent: collab, cleanUrl: String })
  active.push(api)
  api.resume('node', 'task-25')
  return { api, updateNodeData, collab, source: FakeMediaTaskStream.latest }
}

describe('returned video last frame', () => {
  it('accepts only HTTP(S) links and does not substitute a generated cover', () => {
    expect(normalizeVideoLastFrameUrl(` ${frame} `)).toBe(frame)
    for (const value of ['javascript:alert(1)', 'data:image/png;base64,x', 'file:///tmp/image.png', '/relative.png', null])
      expect(normalizeVideoLastFrameUrl(value)).toBe('')
  })

  it('shows view and download actions on completed creation cards', () => {
    const wrapper = shallowMount(VideoCard, { props: { item: { id: 1, status: 'completed', createdAt: '2026-09-13T10:00:00Z', video_url: 'https://example.com/video.mp4', video_info: { last_frame_url: frame } } as any }, global: { stubs: { SvgIcon: true } } })
    wrappers.push(wrapper)
    expect(wrapper.get('a').attributes()).toMatchObject({ href: frame, target: '_blank', rel: 'noopener noreferrer' })
    expect(wrapper.text()).toContain('下载尾帧')
  })

  it('shows the returned frame on the canvas without changing reference materials', () => {
    const wrapper = shallowMount(VideoNode, {
      props: { id: 'node', data: { content: 'https://example.com/video.mp4', lastFrameUrl: frame }, selected: true, editable: true },
      global: { renderStubDefaultSlot: true, stubs: { SvgIcon: true } },
    })
    wrappers.push(wrapper)
    expect(wrapper.get('a').attributes('href')).toBe(frame)
    expect(wrapper.emitted('node-patch')).toBeUndefined()
  })

  it.each(['message', 'end'])('persists frame URLs from the SSE %s completion branch', (eventType) => {
    const { source, updateNodeData, collab } = videoGeneration()
    const event = { data: JSON.stringify({ state: 'completed', videoUrl: 'https://example.com/video.mov', lastFrameUrl: frame }) }
    if (eventType === 'message') source.onmessage?.(event)
    else source.listeners.end(event)
    expect(updateNodeData).toHaveBeenCalledWith('node', expect.objectContaining({ lastFrameUrl: frame, content: 'https://example.com/video.mov', isLoading: false }))
    expect(collab).toHaveBeenCalledWith('node_update', expect.objectContaining({ patch: { data: expect.objectContaining({ lastFrameUrl: frame }) } }))
  })

  it.each([false, true])('persists frames through the polling completion path (upstream=%s)', async (upstream) => {
    vi.mocked(AiLumaVideoApi.list).mockResolvedValue({ rows: [{ id: 'task-25', status: 'completed', video_url: upstream ? undefined : 'https://example.com/video.mp4', video_info: { last_frame_url: frame, ...(upstream ? { progress: 100, video: { url: 'https://example.com/video.mov' } } : {}) } }] } as any)
    const { source, updateNodeData } = videoGeneration()
    source.onerror?.()
    await flushPromises()
    expect(updateNodeData).toHaveBeenCalledWith('node', expect.objectContaining({ lastFrameUrl: frame, isLoading: false }))
  })

  it('clears a previous frame when a newer result does not include one', () => {
    const { source, updateNodeData } = videoGeneration()
    source.listeners.end({ data: JSON.stringify({ state: 'completed', videoUrl: 'https://example.com/new.mp4' }) })
    expect(updateNodeData).toHaveBeenCalledWith('node', expect.objectContaining({ lastFrameUrl: '' }))
  })

  it('refuses downloads with unsupported URL schemes before fetching', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await downloadVideoLastFrame('javascript:alert(1)')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('downloads a fetched frame as a file and revokes its temporary URL', async () => {
    vi.useFakeTimers()
    const NativeURL = URL
    const createObjectURL = vi.fn(() => 'blob:downloaded-frame')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', class extends NativeURL {
      static createObjectURL = createObjectURL
      static revokeObjectURL = revokeObjectURL
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['frame']) }))
    const clicked: Array<{ href: string; name: string }> = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push({ href: this.href, name: this.download }) })
    await downloadVideoLastFrame(frame)
    expect(clicked).toEqual([{ href: 'blob:downloaded-frame', name: 'video-last-frame.png' }])
    vi.runAllTimers()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:downloaded-frame')
  })

})
