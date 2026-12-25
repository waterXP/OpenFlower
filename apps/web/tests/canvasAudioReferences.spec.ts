import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useCanvasVideoRefs } from '@/views/canvas/composables/useCanvasVideoRefs'
import { readAudioDurationFromUrl } from '@/views/canvas/composables/useCanvasAssets'

vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/api/imgActions', () => ({ default: {} }))
vi.mock('@/api/videoEnhance', () => ({ default: {} }))
vi.mock('@/utils/request/feedback', () => ({ showErrorOnce: vi.fn() }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))

const scopes: ReturnType<typeof effectScope>[] = []
afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const url = 'http://localhost:12002/service_file/clip.mp3'
const metadata = { url, duration: 10.03102, size: 161376, mimeType: 'audio/mpeg', name: 'clip.mp3' }

function setup(connected = [metadata], initial = [{ url, name: 'clip.mp3' }]) {
  const connectedMetas = ref<any[]>(connected)
  const node: any = { data: { videoGenInfo: { mode: 'seedance-2.0', referenceAudioUrls: [url], referenceAudioMetas: initial } } }
  const deps = {
    videoActiveNodeId: ref<string | null>('video'), findNode: () => node,
    updateNodeData: vi.fn((_id: string, patch: any) => Object.assign(node.data, patch)),
    safeSendCanvasCollabEvent: vi.fn(), getConnectedAudioMetas: () => connectedMetas.value,
    videoPrompt: ref('dance'), videoMode: ref('seedance-2.0'), videoAspect: ref('3:4'), videoSeconds: ref(4),
    videoSoraVersion: ref<'sora-2' | 'sora-2-pro'>('sora-2'), videoSoraHd: ref(false),
    videoResolution: ref<'720p'>('720p'), videoWanShotType: ref<'single'>('single'), videoWanPromptExtend: ref(false),
    videoWanAudioUrl: ref(url), videoRefVideos: ref<string[]>([]), videoSeedanceAdvancedEnabled: ref(true),
    videoInputType: ref<'reference' | 'head-tail'>('reference'),
    videoReferenceAudioUrls: ref([url]), videoReferenceAudioMetas: ref<any[]>(initial),
  }
  const scope = effectScope()
  scopes.push(scope)
  const api = scope.run(() => useCanvasVideoRefs(deps))!
  return { api, deps, node, connectedMetas }
}

it('fills missing reference duration and size from the connected audio node without reselecting the video', async () => {
  const { deps, node } = setup()
  await nextTick()
  expect(deps.videoReferenceAudioMetas.value).toEqual([metadata])
  expect(node.data.videoGenInfo.referenceAudioMetas).toEqual([metadata])
})

it('refreshes an open video panel when its connected audio finishes loading metadata', async () => {
  const { deps, connectedMetas } = setup([{ url, name: 'clip.mp3' }] as any)
  await nextTick()
  connectedMetas.value = [metadata]
  await nextTick()
  expect(deps.videoReferenceAudioMetas.value).toEqual([metadata])
})

it('preserves a valid probed duration when the source node has no duration', async () => {
  const { deps } = setup([{ url, duration: undefined } as any], [metadata])
  await nextTick()
  expect(deps.videoReferenceAudioMetas.value[0].duration).toBe(metadata.duration)
})

it('removes a disconnected Seedance 2.0 audio reference from an open panel', async () => {
  const { deps, connectedMetas } = setup()
  await nextTick()
  connectedMetas.value = []
  await nextTick()
  expect(deps.videoReferenceAudioMetas.value).toEqual([])
  expect(deps.videoReferenceAudioUrls.value).toEqual([])
})

it('keeps connected audio out of Seedance 2.5 head-tail mode', async () => {
  const { deps } = setup()
  deps.videoMode.value = 'seedance-2.5'
  deps.videoInputType.value = 'head-tail'
  deps.videoReferenceAudioUrls.value = []
  deps.videoReferenceAudioMetas.value = []
  await nextTick()
  expect(deps.videoReferenceAudioMetas.value).toEqual([])
})

class AudioProbe {
  static latest: AudioProbe
  duration = Number.NaN
  preload = ''
  src = ''
  onloadedmetadata: (() => void) | null = null
  ondurationchange: (() => void) | null = null
  onerror: (() => void) | null = null
  pause = vi.fn()
  removeAttribute = vi.fn()
  load = vi.fn()
  constructor() { AudioProbe.latest = this }
}

it('uses the page loopback hostname to probe uploaded audio, matching its working player', async () => {
  vi.stubGlobal('location', new URL('http://127.0.0.1:12002'))
  vi.stubGlobal('Audio', AudioProbe)
  const pending = readAudioDurationFromUrl(url)
  const audio = AudioProbe.latest
  audio.duration = 10.03102
  audio.onloadedmetadata?.()
  expect(await pending).toBe(10.03102)
  expect(audio.src).toBe('http://127.0.0.1:12002/service_file/clip.mp3')
})

it('waits for a finite duration if MP3 metadata initially reports Infinity', async () => {
  vi.stubGlobal('Audio', AudioProbe)
  const pending = readAudioDurationFromUrl('https://example.test/clip.mp3')
  let settled = false
  void pending.then(() => { settled = true })
  const audio = AudioProbe.latest
  audio.duration = Infinity
  audio.onloadedmetadata?.()
  await Promise.resolve()
  await Promise.resolve()
  expect(settled).toBe(false)
  audio.duration = 10
  audio.ondurationchange?.()
  expect(await pending).toBe(10)
})
