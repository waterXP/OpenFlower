import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useImageGen } from '../src/views/canvas/composables/useImageGen'
import { isUndoProtectedNode } from '../src/views/canvas/composables/useCanvasUndoCommands'
import { useVideoGen } from '../src/views/canvas/composables/useVideoGen'

const api = vi.hoisted(() => ({
  draw: vi.fn(), progress: vi.fn(), sse: vi.fn(), inpaint: vi.fn(), videoAdd: vi.fn(), videoList: vi.fn(),
  auth: { token: 'token-a' },
}))
vi.mock('@/api/mjDraw', () => ({ fetchDrawTaskAPI: api.draw, fetchTaskProgressAPI: api.progress }))
vi.mock('@/api/sse/fetchsse', () => ({ fetchSSE: api.sse }))
vi.mock('@/store/modules/auth', () => ({ useAuthStore: () => api.auth }))
vi.mock('@/api/imgActions', () => ({ default: { modifyPic: api.inpaint } }))
vi.mock('@/api/aiVideo', () => ({ default: { add: api.videoAdd, list: api.videoList } }))

function deferred<T = any>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

vi.mock('@/api/sse/mediaTaskStream', () => ({
  get MediaTaskStream() { return FakeMediaTaskStream },
}))

class FakeMediaTaskStream {
  static instances: FakeMediaTaskStream[] = []
  onmessage?: (event: { data: string }) => void
  onerror?: () => void
  listeners = new Map<string, (event: { data: string }) => void>()
  close = vi.fn()
  constructor(readonly url: string) { FakeMediaTaskStream.instances.push(this) }
  addEventListener(name: string, callback: (event: { data: string }) => void) { this.listeners.set(name, callback) }
  message(data: object) { this.onmessage?.({ data: JSON.stringify(data) }) }
  end(data: object) { this.listeners.get('end')?.({ data: JSON.stringify(data) }) }
}

function fixture(identity = true) {
  const state = { userId: 'user-a' }
  const currentCanvasId = { value: 'canvas-a' }
  const node: any = { id: 'node', type: 'image', data: { content: 'https://example.com/original.png' } }
  const deps = {
    currentCanvasId,
    ...(identity ? { getUserId: () => state.userId } : {}),
    findNode: vi.fn(() => node),
    updateNodeData: vi.fn((_id: string, data: any) => { Object.assign(node.data, data) }),
    setEdgesRunningFor: vi.fn(), safeSendCanvasCollabEvent: vi.fn(),
    propagateImage: vi.fn(), refreshBalance: vi.fn(), onVideoGenerated: vi.fn(), cleanUrl: (url: any) => String(url || ''),
  }
  const image = useImageGen(deps)
  const video = useVideoGen(deps)
  function switchUser() { state.userId = 'user-b'; api.auth.token = 'token-b' }
  function clearEffects() {
    deps.updateNodeData.mockClear(); deps.setEdgesRunningFor.mockClear(); deps.safeSendCanvasCollabEvent.mockClear()
    deps.propagateImage.mockClear(); deps.refreshBalance.mockClear(); deps.onVideoGenerated.mockClear()
  }
  function expectNoEffects() {
    expect(deps.updateNodeData).not.toHaveBeenCalled(); expect(deps.setEdgesRunningFor).not.toHaveBeenCalled()
    expect(deps.safeSendCanvasCollabEvent).not.toHaveBeenCalled(); expect(deps.propagateImage).not.toHaveBeenCalled()
    expect(deps.refreshBalance).not.toHaveBeenCalled(); expect(deps.onVideoGenerated).not.toHaveBeenCalled()
  }
  return { image, video, deps, node, state, currentCanvasId, switchUser, clearEffects, expectNoEffects }
}

const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() }
const imageResult = (options: any) => options.onMessage(JSON.stringify({ type: 'result', data: { imageUrl: 'https://example.com/result.png' } }))
const videoResult = { state: 'completed', videoUrl: 'https://example.com/result.mp4' }

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  api.auth.token = 'token-a'
  api.draw.mockImplementation(async () => ({ data: { id: 42 } }))
  api.sse.mockImplementation(() => new Promise(() => {}))
  api.videoAdd.mockImplementation(async () => ({ id: 'video-42' }))
  api.videoList.mockImplementation(async () => ({ rows: [] }))
  FakeMediaTaskStream.instances = []
})
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('image task owner and canvas identity', () => {
  it('releases a rejected expansion locally and for collaborators without losing its preview', async () => {
    const f = fixture()
    const pending = deferred()
    api.draw.mockReturnValueOnce(pending.promise)
    const src = f.node.data.content
    f.node.data.expandInfo = { sourceId: 'original' }
    const sending = f.image.send('node', 'extend', 'nano-banana-pro', '', '2K', [src], 'canvas-a')
    expect(isUndoProtectedNode(f.node)).toBe(true)
    const message = '当前组织无法使用该模型，请重新选择'
    pending.reject({ code: 403, message })
    await sending
    expect(isUndoProtectedNode(f.node)).toBe(false)
    const failed = { isLoading: false, _pendingResume: false, error: { code: 403, message } }
    expect(f.node.data).toMatchObject({ ...failed, content: src })
    expect(f.deps.safeSendCanvasCollabEvent.mock.calls.at(-1)?.[1]).toMatchObject({
      durable: true, generation: { runId: f.node.data.currentGenerationRunId }, patch: { data: failed },
    })
    expect(f.deps.setEdgesRunningFor).toHaveBeenLastCalledWith('node', false)
  })

  it('allows deleting a saved rejected image without unlocking an active or resumable task', () => {
    const data = { isLoading: false, _pendingResume: true, imgTaskId: '', imgDbId: 0, error: { message: '模型不可用' } }
    const protectedImage = (extra = {}) => isUndoProtectedNode({ type: 'image', data: { ...data, ...extra } })
    expect(protectedImage()).toBe(false)
    for (const extra of [{ isLoading: true }, { uploading: true }, { status: 'running' }, { error: null }, { imgDbId: 32 }, { imgTaskId: 'task' }]) {
      expect(protectedImage(extra)).toBe(true)
    }
  })

  it.each(['missing id', 'stop', 'failed progress', 'error', 'result'])('clears pending recovery on image task end (%s)', async end => {
    const f = fixture()
    if (end === 'missing id') api.draw.mockResolvedValueOnce({ data: {} })
    void f.image.send('node', 'extend', 'nano-banana-pro', '', '2K', [f.node.data.content])
    await flush()
    if (end === 'stop') f.image.stop('node')
    else if (end === 'failed progress') api.sse.mock.calls[0][1].onMessage(JSON.stringify({ type: 'progress', data: { status: 'FAILURE' } }))
    else if (end === 'error') api.sse.mock.calls[0][1].onMessage(JSON.stringify({ type: 'error', data: { message: 'failed' } }))
    else if (end === 'result') imageResult(api.sse.mock.calls[0][1])
    expect(f.node.data._pendingResume).toBe(false)
    expect(f.deps.safeSendCanvasCollabEvent.mock.calls.at(-1)?.[1].patch.data._pendingResume).toBe(false)
  })

  it.each(['user', 'canvas'])('ignores a submit response after switching %s before starting an authenticated stream', async (kind) => {
    const f = fixture()
    const pending = deferred()
    api.draw.mockReturnValueOnce(pending.promise)
    const sending = f.image.send('node', 'test', 'gpt-image-1', '1:1', '1K', [], 'canvas-a')
    if (kind === 'user') f.switchUser(); else f.currentCanvasId.value = 'canvas-b'
    f.clearEffects()
    pending.resolve({ data: { id: 42 } })
    await sending
    expect(api.sse).not.toHaveBeenCalled()
    f.expectNoEffects()
  })

  it('ignores a rejected submit after an account switch', async () => {
    const f = fixture()
    const pending = deferred()
    api.draw.mockReturnValueOnce(pending.promise)
    const sending = f.image.send('node', 'test', 'gpt-image-1', '1:1', '1K', [])
    f.switchUser(); f.clearEffects()
    pending.reject(new Error('failed'))
    await sending
    f.expectNoEffects()
  })

  it.each(['task', 'db'])('persists a completed %s image stream exactly once with the originating run ID', (kind) => {
    const f = fixture()
    if (kind === 'task') void f.image.resumeByTask('node', 'task-42')
    else void f.image.resumeByDbId('node', 42)
    const stream = api.sse.mock.calls[0][1]
    imageResult(stream)
    imageResult(stream)

    expect(f.deps.safeSendCanvasCollabEvent).toHaveBeenCalledTimes(1)
    expect(f.deps.safeSendCanvasCollabEvent).toHaveBeenCalledWith('node_update', expect.objectContaining({
      id: 'node',
      durable: true,
      generation: { kind: 'image', nodeId: 'node', runId: kind === 'task' ? 'task:task-42' : 'db:42' },
      patch: { data: expect.objectContaining({ content: 'https://example.com/result.png', isLoading: false, progress: 100 }) },
    }))
  })

  it.each(['task', 'db'])('blocks stale %s stream messages and queued retries from using a new account', async (kind) => {
    const f = fixture()
    if (kind === 'task') void f.image.resumeByTask('node', 'task-42')
    else void f.image.resumeByDbId('node', 42)
    const options = api.sse.mock.calls[0][1]
    expect(options.headers.Authorization).toBe('Bearer token-a')
    options.onError(new Error('connection lost'))
    f.switchUser(); f.clearEffects()
    imageResult(options)
    options.onMessage(JSON.stringify({ type: 'progress', data: { progress: 50 } }))
    options.onError(new Error('connection lost again'))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(api.sse).toHaveBeenCalledTimes(1)
    expect(api.progress).not.toHaveBeenCalled()
    f.expectNoEffects()
  })

  it.each(['task', 'db'])('does not rebind a known %s task to a new account on resume, and resumes when its owner returns', async (kind) => {
    const f = fixture()
    const resume = () => kind === 'task' ? f.image.resumeByTask('node', 'task-42') : f.image.resumeByDbId('node', 42)
    void resume()
    f.switchUser(); f.clearEffects()
    void resume()
    expect(api.sse).toHaveBeenCalledTimes(1)
    f.expectNoEffects()
    f.state.userId = 'user-a'; api.auth.token = 'token-a'
    void resume()
    expect(api.sse).toHaveBeenCalledTimes(2)
    imageResult(api.sse.mock.calls[1][1])
    expect(f.node.data.content).toBe('https://example.com/result.png')
  })

  it('does not follow up a normally closed DB stream with a new account', async () => {
    const f = fixture()
    const stream = deferred()
    api.sse.mockReturnValueOnce(stream.promise)
    void f.image.resumeByDbId('node', 42)
    stream.resolve(undefined)
    await flush()
    f.switchUser(); f.clearEffects()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(api.sse).toHaveBeenCalledTimes(1)
    f.expectNoEffects()
  })

  it('preserves manual behavior when getUserId was not provided', () => {
    const f = fixture(false)
    void f.image.resumeByTask('node', 'task-42')
    f.switchUser()
    imageResult(api.sse.mock.calls[0][1])
    expect(f.node.data.content).toBe('https://example.com/result.png')
    expect(f.deps.propagateImage).toHaveBeenCalledWith('node')
  })

  it.each([true, false])('keeps task propagation=%s across account changes and resumes, then resets for a manual generation', async (propagateImage) => {
    const f = fixture()
    void f.image.send('node', 'test', 'gpt-image-1', '1:1', '1K', [], 'canvas-a', { propagateImage })
    await flush()
    f.switchUser()
    void f.image.resumeByDbId('node', 42)
    expect(api.sse).toHaveBeenCalledTimes(1)
    f.state.userId = 'user-a'
    void f.image.resumeByDbId('node', 42)
    imageResult(api.sse.mock.calls[1][1])
    expect(f.deps.propagateImage).toHaveBeenCalledTimes(propagateImage ? 1 : 0)
    api.draw.mockResolvedValueOnce({ data: { id: 43 } })
    void f.image.send('node', 'manual', 'gpt-image-1', '1:1', '1K', [])
    await flush()
    imageResult(api.sse.mock.calls[2][1])
    expect(f.deps.propagateImage).toHaveBeenCalledTimes(propagateImage ? 2 : 1)
  })

  it('does not apply inpaint results after switching accounts or superseding a task', async () => {
    const f = fixture()
    const pending = deferred()
    api.inpaint.mockReturnValueOnce(pending.promise)
    const painting = f.image.sendInpaint('node', 'https://example.com/source.png', { x: 0, y: 0, width: 20, height: 20 }, 'test', 'gpt-image-1', 100, 100)
    f.switchUser(); f.clearEffects()
    pending.resolve({ imageURL: 'https://example.com/inpaint.png' })
    await painting
    f.expectNoEffects()
    expect(f.node.data.content).toBe('https://example.com/original.png')
  })

  it('ignores a previous inpaint task when another generation starts on the same node', async () => {
    const f = fixture()
    const pending = deferred()
    api.inpaint.mockReturnValueOnce(pending.promise)
    const painting = f.image.sendInpaint('node', 'https://example.com/source.png', { x: 0, y: 0, width: 20, height: 20 }, 'test', 'gpt-image-1', 100, 100)
    void f.image.send('node', 'new', 'gpt-image-1', '1:1', '1K', [])
    await flush(); f.clearEffects()
    pending.resolve({ imageURL: 'https://example.com/inpaint.png' })
    await painting
    f.expectNoEffects()
    imageResult(api.sse.mock.calls[0][1])
    expect(f.node.data.content).toBe('https://example.com/result.png')
  })

  it('allows inpaint to suppress only propagation', async () => {
    const f = fixture()
    api.inpaint.mockResolvedValueOnce({ imageURL: 'https://example.com/inpaint.png' })
    await f.image.sendInpaint('node', 'https://example.com/source.png', { x: 0, y: 0, width: 20, height: 20 }, 'test', 'gpt-image-1', 100, 100, 'canvas-a', { propagateImage: false })
    expect(f.node.data.content).toBe('https://example.com/inpaint.png')
    expect(f.deps.propagateImage).not.toHaveBeenCalled()
    expect(f.deps.setEdgesRunningFor).toHaveBeenLastCalledWith('node', false)
  })
})

describe('video task owner and canvas identity', () => {
  it.each(['send', 'sendBuilt'])('keeps only one pending video submission per node across %s and the other entry point', async method => {
    const f = fixture()
    const pending = deferred()
    api.videoAdd.mockReturnValue(pending.promise)
    const send = () => f.video.send('node', 'test', 'veo3.1', '16:9', 8, [])
    const sendBuilt = () => f.video.sendBuilt('node', { mode: 'veo3.1', body: { prompt: 'test' } })
    const first = method === 'send' ? send() : sendBuilt()
    const second = method === 'send' ? sendBuilt() : send()
    pending.resolve({ id: 'video-42' })
    await Promise.all([first, second])
    expect(api.videoAdd).toHaveBeenCalledTimes(1)
    expect(FakeMediaTaskStream.instances).toHaveLength(1)
  })

  it.each(['send', 'sendBuilt'])('ignores %s submission replies after account switches', async (method) => {
    const f = fixture()
    const pending = deferred()
    api.videoAdd.mockReturnValueOnce(pending.promise)
    const sending = method === 'send' ? f.video.send('node', 'test', 'veo3.1', '16:9', 8, []) : f.video.sendBuilt('node', { mode: 'veo3.1', body: { prompt: 'test' } })
    f.switchUser(); f.clearEffects()
    pending.resolve({ id: 'video-42' })
    await sending
    expect(FakeMediaTaskStream.instances).toHaveLength(0)
    expect(api.videoList).not.toHaveBeenCalled()
    f.expectNoEffects()
  })

  it('ignores stream progress, completion, end, and fallback after an account switch', async () => {
    const f = fixture()
    f.video.resume('node', 'video-42')
    const stream = FakeMediaTaskStream.instances[0]
    f.switchUser(); f.clearEffects()
    stream.message({ state: 'processing', progress: 50 })
    stream.message(videoResult)
    stream.end(videoResult)
    stream.onerror?.()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(api.videoList).not.toHaveBeenCalled()
    f.expectNoEffects()
  })

  it('does not rebind a known task to another account, but permits its original owner to resume', () => {
    const f = fixture()
    f.video.resume('node', 'video-42')
    f.switchUser(); f.clearEffects()
    f.video.resume('node', 'video-42')
    expect(FakeMediaTaskStream.instances).toHaveLength(1)
    f.expectNoEffects()
    f.state.userId = 'user-a'
    f.video.resume('node', 'video-42')
    expect(FakeMediaTaskStream.instances).toHaveLength(2)
    FakeMediaTaskStream.instances[1].end(videoResult)
    expect(f.node.data.content).toBe('https://example.com/result.mp4')
  })

  it.each(['user', 'canvas'])('does not apply a pending poll result after switching %s', async (kind) => {
    const f = fixture()
    const pending = deferred()
    api.videoList.mockReturnValueOnce(pending.promise)
    f.video.resume('node', 'video-42')
    FakeMediaTaskStream.instances[0].onerror?.()
    expect(api.videoList).toHaveBeenCalledTimes(1)
    if (kind === 'user') f.switchUser(); else f.currentCanvasId.value = 'canvas-b'
    f.clearEffects()
    pending.resolve({ rows: [{ id: 'video-42', status: 'completed', video_url: 'https://example.com/result.mp4' }] })
    await flush()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(api.videoList).toHaveBeenCalledTimes(1)
    f.expectNoEffects()
  })

  it('does not issue a scheduled poll with a new account', async () => {
    const f = fixture()
    f.video.resume('node', 'video-42')
    FakeMediaTaskStream.instances[0].onerror?.()
    await flush()
    f.switchUser(); f.clearEffects()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(api.videoList).toHaveBeenCalledTimes(1)
    f.expectNoEffects()
  })

  it('preserves manual behavior without getUserId', () => {
    const f = fixture(false)
    f.video.resume('node', 'video-42')
    f.switchUser()
    FakeMediaTaskStream.instances[0].message(videoResult)
    expect(f.node.data.content).toBe('https://example.com/result.mp4')
    expect(f.deps.onVideoGenerated).toHaveBeenCalledWith('node', 'https://example.com/result.mp4')
  })
})

it('returns on group task acceptance while keeping the image stream active', async () => {
  const { image, node } = fixture()
  await image.send('node', '商品主视觉', 'seedream', '1:1', '2K', [], 'canvas-a', { returnAfterSubmit: true })
  expect(node.data.imgDbId).toBe(42)
  expect(node.data.isLoading).toBe(true)
  imageResult(api.sse.mock.calls[0][1])
  expect(node.data.content).toBe('https://example.com/result.png')
  expect(node.data.isLoading).toBe(false)
})

it.each(['Network Error', 'timeout of 5000ms exceeded'])('releases an unconfirmed image submission without retrying on %s', async message => {
  const f = fixture()
  const content = f.node.data.content
  api.draw.mockRejectedValueOnce(new Error(message))
  await f.image.send('node', 'test', 'gpt-image-1', '1:1', '1K', [], 'canvas-a', { returnAfterSubmit: true })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(api.draw).toHaveBeenCalledOnce()
  expect(api.sse).not.toHaveBeenCalled()
  const ended = { isLoading: false, _pendingResume: false, error: { message: expect.stringContaining('未确认') } }
  expect(f.node.data).toMatchObject({ ...ended, content })
  expect(f.deps.safeSendCanvasCollabEvent.mock.calls.at(-1)?.[1]).toMatchObject({ durable: true, patch: { data: ended } })
  expect(f.deps.setEdgesRunningFor).toHaveBeenLastCalledWith('node', false)
  expect(isUndoProtectedNode(f.node)).toBe(false)
})
