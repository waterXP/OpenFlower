import { afterEach, describe, expect, it, vi } from 'vitest'
import canvasSource from '../src/views/canvas/index.vue?raw'
import { flushPromises, shallowMount } from '@vue/test-utils'
import VideoNode from '../src/views/canvas/components/nodes/VideoNode.vue'
import { buildCanvasSeedanceDraftTask, buildCanvasSeedanceFinalSource, getCanvasSeedanceDraftEligibility, getCanvasSeedanceFinalEligibility } from '../src/views/canvas/composables/utils/seedanceDraftCanvas'
import { createCanvasSeedanceDraftFinalHandler, createCanvasSeedanceFinalRetryHandler } from '../src/views/canvas/composables/useCanvasSeedanceDraftFinal'
import { useVideoGen } from '../src/views/canvas/composables/useVideoGen'
import { buildSeedanceDraftFinalPayload } from '../src/views/video/seedanceDraft'
import AiLumaVideoApi from '../src/api/aiVideo'

vi.mock('@/api/aiVideo', () => ({ default: { list: vi.fn(), add: vi.fn() } }))
vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/views/canvas/composables/useFakeProgress', () => ({ createFakeProgress: () => ({ has: () => true, start: vi.fn(), stop: vi.fn(), bump: (_id: string, value: number) => value, getCurrentValue: () => 0 }) }))

const now = Date.UTC(2026, 9, 12)
const draftRow = { id: 41, model: 'seedance-2.5', userId: 7, status: 'completed', luma_video_id: 'task_gateway_draft', video_info: { draft: true, created_at: now / 1000, output_format: 'mov' } }
const video = 'https://example.com/draft.mov'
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
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals()
})
function generation(data: Record<string, any> = {}) {
  const node: any = { id: 'node', data: { ...data } }
  const updateNodeData = vi.fn((_id: string, patch: any) => Object.assign(node.data, patch))
  const collab = vi.fn()
  const api = useVideoGen({ findNode: () => node, getUserId: () => '7', updateNodeData, setEdgesRunningFor: vi.fn(), safeSendCanvasCollabEvent: collab, cleanUrl: String })
  active.push(api)
  return { api, node, updateNodeData, collab }
}

describe('canvas Seedance draft result identity', () => {
  it('persists immutable result metadata independently of editable form options', () => {
    const task = buildCanvasSeedanceDraftTask('node', '41', draftRow, null, '7', 'seedance-2.5')!
    const data = { content: video, videoGenRunId: '41', seedanceDraftTask: JSON.parse(JSON.stringify(task)), videoGenInfo: { mode: 'seedance-2.0', seedanceOptions: { draft: false } } }
    expect(task).toMatchObject({ taskId: 'task_gateway_draft', createdAt: now / 1000, outputFormat: 'mov', userId: '7' })
    expect(getCanvasSeedanceDraftEligibility('node', data, now, '7').allowed).toBe(true)
    expect(getCanvasSeedanceDraftEligibility('copy', data, now, '7').allowed).toBe(false)
    expect(getCanvasSeedanceDraftEligibility('node', { ...data, videoGenRunId: '42' }, now, '7').allowed).toBe(false)
    expect(getCanvasSeedanceDraftEligibility('node', data, now, '8').allowed).toBe(false)
    expect(getCanvasSeedanceDraftEligibility('node', data, now + 7 * 86400000, '7').allowed).toBe(false)
  })

  it('never carries source draft identity into a different run or task', () => {
    const task = buildCanvasSeedanceDraftTask('node', '41', draftRow)!
    expect(buildCanvasSeedanceDraftTask('node', '42', {}, task)).toBeNull()
    expect(buildCanvasSeedanceDraftTask('copy', '41', {}, task)).toBeNull()
    expect(buildCanvasSeedanceDraftTask('node', '41', { taskId: 'task_new' }, task)).toBeNull()
  })

  it('restores the catalog alias and original draft lifetime for recovered final tasks', () => {
    const source = buildCanvasSeedanceFinalSource('final', { model: 'doubao-seedance-2-5-260628', userId: 7, video_info: { draft: false, draft_task_id: 'task_gateway_draft', draft_source_created_at: now / 1000, catalogModel: 'seedance-studio', output_format: 'mov' } })
    expect(source.task).toMatchObject({ catalogModel: 'seedance-studio', taskId: 'task_gateway_draft', createdAt: now / 1000 })
    expect(getCanvasSeedanceFinalEligibility('final', { seedanceFinalSource: source, error: { message: 'failed' } }, now, '7').allowed).toBe(true)
    expect(getCanvasSeedanceFinalEligibility('copy', { seedanceFinalSource: source }, now, '7').allowed).toBe(false)
  })

  it.each(['message', 'end'])('persists completion metadata from SSE %s', async event => {
    const { api, node, collab } = generation({ videoGenRunId: '41' })
    api.resume('node', '41')
    const payload = { data: JSON.stringify({ state: 'completed', videoUrl: video, draft: true, model: 'seedance-2.5', taskId: draftRow.luma_video_id, draftCreatedAt: now / 1000, userId: 7 }) }
    if (event === 'message') FakeMediaTaskStream.latest.onmessage?.(payload)
    else FakeMediaTaskStream.latest.listeners.end(payload)
    expect(node.data.seedanceDraftTask).toMatchObject({ draft: true, status: 'completed', taskId: draftRow.luma_video_id, nodeId: 'node', runId: '41' })
    expect(getCanvasSeedanceDraftEligibility('node', node.data, now, '7').allowed).toBe(true)
    expect(collab).toHaveBeenCalledWith('node_update', expect.objectContaining({ patch: { data: expect.objectContaining({ seedanceDraftTask: node.data.seedanceDraftTask }) } }))
  })

  it('recovers completed draft metadata through polling', async () => {
    vi.mocked(AiLumaVideoApi.list).mockResolvedValue({ rows: [{ ...draftRow, video_url: video }] } as any)
    const { api, node } = generation({ videoGenRunId: '41' })
    api.resume('node', '41'); FakeMediaTaskStream.latest.onerror?.(); await flushPromises()
    expect(getCanvasSeedanceDraftEligibility('node', node.data, now, '7').allowed).toBe(true)
  })

  it('restores a finalizable draft when the creation response was lost before the run ID was saved', () => {
    // Execute the actual pending-success patch without mounting the collaboration-dependent canvas.
    const expression = canvasSource.match(/const patch = (\{ title: '生成视频', content: finalUrl,[\s\S]*?)\n\s*setEdgesRunningFor\(nid, false\)/)?.[1]
    expect(expression).toBeTruthy()
    const recover = new Function('nid', 'task', 'result', 'd', 'authStore', 'finalUrl', 'coverUrl', 'buildCanvasSeedanceDraftTask', 'buildCanvasSeedanceFinalSource', `return (${expression})`)
    const data: any = { videoGenRunId: '', content: '', isLoading: true }
    const result = { draft: true, model: draftRow.model, taskId: draftRow.luma_video_id, draftCreatedAt: now / 1000, userId: 7 }
    Object.assign(data, recover('node', { dbId: 41, taskId: draftRow.luma_video_id }, result, data, { userInfo: { id: 7 } }, video, '', buildCanvasSeedanceDraftTask, buildCanvasSeedanceFinalSource))
    expect(data.videoGenRunId).toBe('41')
    expect(getCanvasSeedanceDraftEligibility('node', data, now, '7').allowed).toBe(true)
  })

  it('clears source identity before a new generation and sends only final controls plus canvas routing', async () => {
    let resolve: (value: any) => void = () => {}
    vi.mocked(AiLumaVideoApi.add).mockImplementation(() => new Promise(done => { resolve = done }) as any)
    const task = buildCanvasSeedanceDraftTask('node', '41', draftRow)!
    const { api, node } = generation({ seedanceDraftTask: task, videoGenRunId: '41', content: video })
    const body = buildSeedanceDraftFinalPayload({ model: task.model, catalogModel: 'seedance-2.5', draftTaskId: task.taskId, outputFormat: 'mov', returnLastFrame: true })
    const request = api.sendBuilt('node', { mode: 'seedanceModel', body }, 'canvas')
    expect(node.data.seedanceDraftTask).toBeNull()
    expect(AiLumaVideoApi.add).toHaveBeenCalledWith({ mode: 'seedanceModel', model: 'seedance-2.5', catalogModel: 'seedance-2.5', draft: false, draft_task_id: 'task_gateway_draft', resolution: '1080p', output_format: 'mov', return_last_frame: true, canvasId: 'canvas', canvasNodeId: 'node' })
    resolve({ id: 42, model: task.model, video_info: { draft: false } }); await request
    expect(node.data.seedanceDraftTask).toBeNull()
  })

  it('creates one separate final node on double-click and retries the same draft without creative input', async () => {
    vi.useFakeTimers(); vi.setSystemTime(now)
    const task = buildCanvasSeedanceDraftTask('draft', '41', draftRow, null, '7', 'seedance-2.5')!
    const source: any = { id: 'draft', data: { seedanceDraftTask: task, videoGenRunId: '41', content: video, videoGenInfo: { prompt: 'Inherited prompt', referenceImages: ['image.png'] } } }
    const before = structuredClone(source)
    const nodes = new Map<string, any>([['draft', source]])
    let resolve: () => void = () => {}
    const sendBuilt = vi.fn(() => new Promise<void>(done => { resolve = done }))
    const createFinalNode = vi.fn(() => { nodes.set('final', { id: 'final', data: {} }); return 'final' })
    const deps = { findNode: (id: string) => nodes.get(id), getUserId: () => '7', getCanvasId: () => 'canvas', createFinalNode,
      updateNodeData: (id: string, patch: any) => Object.assign(nodes.get(id).data, patch), sendNodeUpdate: vi.fn(), ensureObserved: vi.fn(), sendBuilt, warn: vi.fn() }
    const generate = createCanvasSeedanceDraftFinalHandler(deps)
    const first = generate('draft'); const duplicate = generate('draft')
    expect(createFinalNode).toHaveBeenCalledOnce()
    expect(sendBuilt).toHaveBeenCalledOnce()
    expect(source).toEqual(before)
    const final = nodes.get('final')
    expect(final.data.seedanceFinalSource.task.taskId).toBe('task_gateway_draft')
    final.data.videoGenInfo.prompt = 'Edited prompt must not reach final retry'
    resolve(); await Promise.all([first, duplicate])
    const retry = createCanvasSeedanceFinalRetryHandler(deps)
    const retried = retry('final'); const doubleRetry = retry('final')
    expect(sendBuilt).toHaveBeenCalledTimes(2)
    expect(sendBuilt.mock.calls[1]).toEqual(['final', { mode: 'seedanceModel', catalogModel: 'seedance-2.5', body: {
      mode: 'seedanceModel', model: 'seedance-2.5', catalogModel: 'seedance-2.5', draft: false, draft_task_id: 'task_gateway_draft', resolution: '1080p', output_format: 'mov', watermark: false, return_last_frame: false,
    } }, 'canvas'])
    resolve(); await Promise.all([retried, doubleRetry])
  })

  it('preserves final retry metadata for a deliberate retry and clears it for an ordinary new generation', async () => {
    vi.mocked(AiLumaVideoApi.add).mockResolvedValue({ id: 42 } as any)
    const task = buildCanvasSeedanceDraftTask('draft', '41', draftRow)!
    const finalSource = { nodeId: 'node', task, body: {} }
    const { api, node } = generation({ seedanceFinalSource: finalSource })
    const body = buildSeedanceDraftFinalPayload({ model: task.model, draftTaskId: task.taskId })
    await api.sendBuilt('node', { mode: 'seedanceModel', body })
    expect(node.data.seedanceFinalSource).toBe(finalSource)
    await api.sendBuilt('node', { mode: 'seedanceModel', body: { mode: 'seedanceModel', model: task.model, user_prompt: 'New video' } })
    expect(node.data.seedanceFinalSource).toBeNull()
  })

  it('offers final generation on the original draft node and disables copied output', () => {
    vi.useFakeTimers(); vi.setSystemTime(now)
    const task = buildCanvasSeedanceDraftTask('node', '41', draftRow)!
    const props = { id: 'node', data: { content: video, videoGenRunId: '41', seedanceDraftTask: task }, selected: true, editable: true, currentUserId: '7' }
    const original = shallowMount(VideoNode, { props, global: { renderStubDefaultSlot: true, stubs: { SvgIcon: true } } }); wrappers.push(original)
    expect(original.get('[data-seedance-final]').attributes('disabled')).toBeUndefined()
    original.get('[data-seedance-final]').trigger('click')
    expect(original.emitted('seedance-final')).toHaveLength(1)
    const copy = shallowMount(VideoNode, { props: { ...props, id: 'copy' }, global: { renderStubDefaultSlot: true, stubs: { SvgIcon: true } } }); wrappers.push(copy)
    expect(copy.get('[data-seedance-final]').attributes('disabled')).toBeDefined()
  })
})
