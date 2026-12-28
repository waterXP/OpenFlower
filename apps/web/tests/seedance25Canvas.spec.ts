import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useCanvasVideoRefs } from '../src/views/canvas/composables/useCanvasVideoRefs'
import { useCanvasConnectEdges } from '../src/views/canvas/composables/useCanvasConnectEdges'
import { isSeedance25CanvasMode, normalizeSeedance25Options, mergeConnectedSeedance25References } from '../src/views/canvas/composables/utils/seedance25Canvas'
import { normalizeSeedanceReferenceAudioMetas } from '../src/views/canvas/composables/utils/seedanceReferenceAudio'

const scopes: ReturnType<typeof effectScope>[] = []
afterEach(() => { for (const scope of scopes.splice(0)) scope.stop() })

const mediaUrls = (kind: string, count: number) => Array.from({ length: count }, (_, i) => `https://example.com/${kind}-${i}`)

function createVideoState(mode = 'seedance-2.5') {
  const node: any = { id: 'target', type: 'video', data: { videoGenInfo: { mode, untouched: 'preserved' } } }
  const updateNodeData = vi.fn((_id: string, patch: any) => { Object.assign(node.data, patch) })
  const deps = {
    videoActiveNodeId: ref<string | null>('target'),
    findNode: () => node,
    updateNodeData,
    safeSendCanvasCollabEvent: vi.fn(),
    videoPrompt: ref(''), videoMode: ref(mode), videoAspect: ref('adaptive'), videoSeconds: ref(-1),
    videoSoraVersion: ref<'sora-2' | 'sora-2-pro'>('sora-2'), videoSoraHd: ref(false),
    videoResolution: ref<'480p' | '720p' | '1080p'>('720p'),
    videoWanShotType: ref<'single' | 'multi'>('single'), videoWanPromptExtend: ref(false),
    videoWanAudioUrl: ref(''), videoRefVideos: ref<string[]>([]), videoSeedanceAdvancedEnabled: ref(false),
    videoReferenceAudioUrls: ref<string[]>([]), videoReferenceAudioMetas: ref<any[]>([]),
    videoSeedanceOptions: ref(normalizeSeedance25Options()),
  }
  const scope = effectScope()
  scopes.push(scope)
  const api = scope.run(() => useCanvasVideoRefs(deps))!
  return { api, deps, node }
}

function createConnections(initialInfo: Record<string, any> = {}) {
  const target: any = { id: 'target', type: 'video', data: { videoGenInfo: { mode: 'seedance-2.5', ...initialInfo } } }
  const nodes = new Map<string, any>([['target', target]])
  const edges = ref<any[]>([])
  const deps = {
    graph: { addEdges: vi.fn((next: any[]) => { edges.value.push(...next) }) },
    findNode: (id: string) => nodes.get(id),
    updateNodeData: vi.fn((id: string, patch: any) => { Object.assign(nodes.get(id).data, patch) }),
    safeSendCanvasCollabEvent: vi.fn(), applyMergedPromptToTarget: vi.fn(),
    mergeBaseImageRefs: (refs: string[]) => refs,
    edges, syncConnectedDataToNode: vi.fn(), connectJustSucceeded: ref(false),
    connectingFrom: ref<any>({ source: 'pending' }), clearConnectHover: vi.fn(), recordEdgeAdd: vi.fn(),
  }
  const api = useCanvasConnectEdges(deps)
  function connect(type: 'image' | 'video' | 'music', url: string, id = `${type}-${nodes.size}`) {
    nodes.set(id, { id, type, data: { content: url } })
    api.onConnect({ source: id, target: 'target', sourceHandle: null, targetHandle: null })
  }
  return { api, deps, target, nodes, connect }
}

describe('Seedance 2.5 canvas options', () => {
  it('keeps up to nine Mini reference images and separates first and last frame inputs', () => {
    const refs = createConnections({ mode: 'seedance-2.0-mini', videoInputType: 'reference' })
    const urls = mediaUrls('image', 10)
    for (const url of urls) refs.connect('image', url)
    expect(refs.target.data.videoGenInfo.referenceImages).toEqual(urls.slice(0, 9))
    const frames = createConnections({ mode: 'seedance-2.0-mini', videoInputType: 'head-tail' })
    frames.connect('image', urls[0])
    frames.connect('image', urls[1])
    expect(frames.target.data.videoGenInfo).toMatchObject({ headImage: urls[0], tailImage: urls[1], referenceImages: [] })
  })

  it.each(['seedance-2.0-mini', 'seedance-2.5-flash'])('retains connected media for %s', (mode) => {
    const { connect, target } = createConnections({ mode, videoInputType: 'reference', seedanceAdvancedEnabled: true })
    connect('music', 'https://example.com/ref.wav')
    connect('video', 'https://example.com/ref.mp4')
    expect(target.data.videoGenInfo).toMatchObject({
      audioUrl: 'https://example.com/ref.wav', referenceVideos: ['https://example.com/ref.mp4'],
    })
  })

  it.each(['seedance-2.5', 'doubao-seedance-2-5-260628', 'doubao-seedance-2-5-260628-max', ' SEEDANCE-2.5 '])('recognizes %s without changing other Seedance versions', (model) => {
    expect(isSeedance25CanvasMode(model)).toBe(true)
    expect(isSeedance25CanvasMode('seedance-2.0')).toBe(false)
    expect(isSeedance25CanvasMode('seedance-2.50')).toBe(false)
  })

  it('restores supported options and treats malformed saved values as defaults', () => {
    expect(normalizeSeedance25Options({ taskType: 'extend', outputFormat: 'mov', returnLastFrame: true, webSearch: true, watermark: false })).toEqual({
      taskType: 'extend', outputFormat: 'mov', returnLastFrame: true, webSearch: true, watermark: false, draft: false,
    })
    expect(normalizeSeedance25Options({ taskType: 'unexpected', outputFormat: 'avi', webSearch: 'false' } as any)).toEqual(normalizeSeedance25Options())
  })

  it('keeps ten unique audio references for 2.5 without widening the legacy default', () => {
    const metas = mediaUrls('audio', 11).map(url => ({ url, duration: 2, mimeType: 'audio/mpeg' }))
    const dirty = [{ ...metas[0], url: ` \`${metas[0].url}\` ` }, metas[0], ...metas.slice(1)]
    expect(normalizeSeedanceReferenceAudioMetas(dirty, 10)).toEqual(metas.slice(0, 10))
    expect(normalizeSeedanceReferenceAudioMetas(dirty)).toHaveLength(3)
  })
})

describe('Seedance 2.5 canvas persistence and dragging', () => {
  it('persists draft mode with its required 480p resolution', () => {
    const { api, deps, node } = createVideoState()
    deps.videoResolution.value = '1080p'
    deps.videoSeedanceOptions.value = normalizeSeedance25Options({ draft: true })
    api.updateVideoGenInfo()
    expect(node.data.videoGenInfo).toMatchObject({ resolution: '480p', seedanceOptions: { draft: true } })
    expect(normalizeSeedance25Options(node.data.videoGenInfo.seedanceOptions).draft).toBe(true)
  })

  it('persists thirty images, ten videos, ten audio metadata entries and advanced options', () => {
    const { api, deps, node } = createVideoState()
    api.isRestoring.value = true
    api.videoRefImages.value = mediaUrls('image', 30)
    deps.videoRefVideos.value = mediaUrls('video', 10)
    deps.videoReferenceAudioUrls.value = mediaUrls('audio', 10)
    deps.videoReferenceAudioMetas.value = deps.videoReferenceAudioUrls.value.map(url => ({ url, duration: 2 }))
    deps.videoSeedanceOptions.value = normalizeSeedance25Options({ taskType: 'edit', outputFormat: 'mov', returnLastFrame: true, webSearch: true })
    expect(deps.updateNodeData).not.toHaveBeenCalled()
    api.isRestoring.value = false
    api.updateVideoGenInfo()
    expect(node.data.videoGenInfo).toMatchObject({
      untouched: 'preserved', prompt: '', seconds: -1, aspect: 'adaptive',
      referenceImages: api.videoRefImages.value, referenceVideos: deps.videoRefVideos.value,
      referenceAudioUrls: deps.videoReferenceAudioUrls.value, referenceAudioMetas: deps.videoReferenceAudioMetas.value,
      seedanceOptions: deps.videoSeedanceOptions.value,
    })
    expect(deps.safeSendCanvasCollabEvent).toHaveBeenCalledOnce()
  })

  it('reorders the thirtieth reference without applying the legacy five-image limit', () => {
    const { api, node } = createVideoState()
    const urls = mediaUrls('image', 30)
    api.videoRefImages.value = urls
    api.onVideoThumbDragStart('refs', 29, urls[29])
    api.onVideoDropToRefs(0)
    expect(api.videoRefImages.value).toEqual([urls[29], ...urls.slice(0, 29)])
    expect(node.data.videoGenInfo.referenceImages).toEqual(api.videoRefImages.value)
    expect(api.videoDragSource.value).toBeNull()
  })

  it('moves a frame back into a 29-image reference list without losing it', () => {
    const { api } = createVideoState()
    api.videoRefImages.value = mediaUrls('image', 29)
    api.videoHeadImage.value = 'https://example.com/head.png'
    api.onVideoThumbDragStart('head', null, api.videoHeadImage.value)
    api.onVideoDropToRefs()
    expect(api.videoRefImages.value).toHaveLength(30)
    expect(api.videoRefImages.value[29]).toBe('https://example.com/head.png')
    expect(api.videoHeadImage.value).toBeNull()
  })

  it('persists changed task options locally without broadcasting unchanged state', () => {
    const { api, deps, node } = createVideoState()
    api.updateVideoGenInfo()
    deps.updateNodeData.mockClear()
    deps.safeSendCanvasCollabEvent.mockClear()
    api.updateVideoGenInfo()
    expect(deps.updateNodeData).not.toHaveBeenCalled()
    deps.videoSeedanceOptions.value = normalizeSeedance25Options({ outputFormat: 'mov' })
    expect(node.data.videoGenInfo.seedanceOptions.outputFormat).toBe('mov')
    expect(deps.safeSendCanvasCollabEvent).not.toHaveBeenCalled()
  })

  it('keeps legacy Sora reference drag limits', () => {
    const { api } = createVideoState('sora2')
    api.videoRefImages.value = ['existing-image']
    api.onVideoThumbDragStart('head', null, 'new-image')
    api.onVideoDropToRefs(0)
    expect(api.videoRefImages.value).toEqual(['new-image'])
  })
})

describe('Seedance 2.5 canvas media connections', () => {
  it('keeps the thirty-image ceiling and previously saved reference order', () => {
    const { connect, target } = createConnections({ videoInputType: 'reference' })
    for (const url of mediaUrls('image', 30)) connect('image', url)
    target.data.videoGenInfo.referenceImages.reverse()
    const ordered = [...target.data.videoGenInfo.referenceImages]
    connect('image', 'image-over-limit')
    expect(target.data.videoGenInfo.referenceImages).toEqual(ordered)
    expect(target.data.videoGenInfo.linkedImages).toHaveLength(30)
  })

  it('keeps up to ten reference videos and audios, deduplicated, without dropping options', () => {
    const options = normalizeSeedance25Options({ taskType: 'extend', outputFormat: 'mov' })
    const { connect, target } = createConnections({ videoInputType: 'reference', seedanceOptions: options })
    for (const url of mediaUrls('video', 11)) connect('video', url)
    for (const url of mediaUrls('audio', 11)) connect('music', url)
    connect('video', 'https://example.com/video-0')
    connect('music', 'https://example.com/audio-0')
    expect(target.data.videoGenInfo.referenceVideos).toEqual(mediaUrls('video', 10))
    expect(target.data.videoGenInfo.referenceAudioUrls).toEqual(mediaUrls('audio', 10))
    expect(target.data.videoGenInfo.seedanceOptions).toEqual(options)
  })

  it('uses connected frames without adding a third image as a reference', () => {
    const { connect, target } = createConnections({ videoInputType: 'head-tail' })
    connect('image', 'head.png')
    connect('image', 'tail.png')
    connect('image', 'third.png')
    expect(target.data.videoGenInfo.headImage).toBe('head.png')
    expect(target.data.videoGenInfo.tailImage).toBe('tail.png')
    expect(target.data.videoGenInfo.referenceImages).toEqual([])
  })

  it('keeps video and audio connections out of a head-tail generation state', () => {
    const { connect, target } = createConnections({
      videoInputType: 'head-tail', headImage: 'head.png', tailImage: 'tail.png',
      referenceImages: [], referenceVideos: [], referenceAudioUrls: [],
    })
    connect('video', 'https://example.com/reference.mp4')
    connect('music', 'https://example.com/reference.mp3')
    expect(target.data.videoGenInfo.referenceImages).toEqual([])
    expect(target.data.videoGenInfo.referenceVideos).toEqual([])
    expect(target.data.videoGenInfo.referenceAudioUrls).toEqual([])
    expect(target.data.videoGenInfo.headImage).toBe('head.png')
    expect(target.data.videoGenInfo.tailImage).toBe('tail.png')
  })

  it('completes connection state cleanup for head-tail image connections', () => {
    const { connect, deps } = createConnections({ videoInputType: 'head-tail' })
    connect('image', 'head.png')
    expect(deps.connectJustSucceeded.value).toBe(true)
    expect(deps.connectingFrom.value).toBeNull()
    expect(deps.clearConnectHover).toHaveBeenCalledOnce()
  })
})


describe('Seedance 2.5 connected references', () => {
  it('removes disconnected references while preserving uploads and their order', () => {
    expect(mergeConnectedSeedance25References(['new-video'], ['uploaded-video', 'old-video'], ['old-video']))
      .toEqual(['uploaded-video', 'new-video'])
  })
  it('preserves saved ordering and appends newly connected references once', () => {
    expect(mergeConnectedSeedance25References(['a', 'b', 'c'], ['b', 'a'], ['a', 'b']))
      .toEqual(['b', 'a', 'c'])
  })
})
