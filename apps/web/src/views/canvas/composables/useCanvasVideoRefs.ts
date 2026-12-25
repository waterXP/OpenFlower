import { ref, type Ref, watch } from 'vue'
import { hasMeaningfulVideoGenInfoChange } from './utils/videoGenInfo'
import { isSeedance25CanvasMode, type Seedance25CanvasOptions } from './utils/seedance25Canvas'
import { resolveConnectedAudioMetas } from './utils/canvasAudioReferences'
import type { SeedanceReferenceAudioMeta } from './utils/seedanceReferenceAudio'

export function useCanvasVideoRefs(deps: {
  videoActiveNodeId: Ref<string | null>
  findNode: (id: string) => any
  updateNodeData: (id: string, data: any) => void
  safeSendCanvasCollabEvent: (type: string, payload: any) => void
  videoPrompt: Ref<string>
  videoMode: Ref<string>
  videoAspect: Ref<string>
  videoSeconds: Ref<number>
  videoSoraVersion: Ref<'sora-2' | 'sora-2-pro'>
  videoSoraHd: Ref<boolean>
  videoResolution: Ref<'480p' | '720p' | '1080p' | '480P' | '720P' | '1080P'>
  videoWanShotType: Ref<'single' | 'multi'>
  videoWanPromptExtend: Ref<boolean>
  videoWanAudioUrl: Ref<string>
  videoRefVideos: Ref<string[]>
  videoSeedanceAdvancedEnabled: Ref<boolean>
  videoReferenceAudioUrls: Ref<string[]>
  videoReferenceAudioMetas: Ref<any[]>
  videoSeedanceOptions?: Ref<Seedance25CanvasOptions>
  videoInputType?: Ref<'head-tail' | 'reference'>
  getConnectedAudioMetas?: (id: string) => SeedanceReferenceAudioMeta[]
  onReferenceAudiosChanged?: () => void
}) {
  const videoRefImages = ref<string[]>([])
  const videoRefDragIndex = ref<number | null>(null)

  const videoHeadImage = ref<string | null>(null)
  const videoTailImage = ref<string | null>(null)
  const videoDragSource = ref<'head' | 'tail' | 'refs' | null>(null)
  const videoDragIndex = ref<number | null>(null)
  const videoDragUrl = ref<string>('')
  const isRestoring = ref(false)

  function onVideoRefDragStart(i: number) { videoRefDragIndex.value = i }
  function onVideoRefDrop(i: number) {
    const from = videoRefDragIndex.value
    if (from === null || from === i) { videoRefDragIndex.value = null; return }
    const list = [...videoRefImages.value]
    const [item] = list.splice(from, 1)
    list.splice(i, 0, item)
    videoRefImages.value = list
    videoRefDragIndex.value = null
    const id = deps.videoActiveNodeId.value
    if (!id) return
    const prev: any = (deps.findNode(id as string)?.data as any)?.videoGenInfo || {}
    const newVideoGenInfo = { ...prev, referenceImages: list, time: Date.now() }
    deps.updateNodeData(id as string, { videoGenInfo: newVideoGenInfo } as any)
    try { deps.safeSendCanvasCollabEvent('node_update', { id: id as string, patch: { data: { videoGenInfo: newVideoGenInfo } } }) } catch { }
  }

  function onVideoThumbDragStart(type: 'head' | 'tail' | 'refs', i: number | null, url: string) { videoDragSource.value = type; videoDragIndex.value = i; videoDragUrl.value = url }
  function clearVideoDrag() { videoDragSource.value = null; videoDragIndex.value = null; videoDragUrl.value = '' }

  function updateVideoGenInfo(promptOverride?: string, persist = true) {
    const id = deps.videoActiveNodeId.value
    if (!id) return
    const prev: any = (deps.findNode(id as string)?.data as any)?.videoGenInfo || {}
    const p = typeof promptOverride === 'string' ? promptOverride : deps.videoPrompt.value
    const resolution = isSeedance25CanvasMode(deps.videoMode.value) && deps.videoSeedanceOptions?.value.draft ? '480p' : deps.videoResolution.value
    const newVideoGenInfo = { ...prev, prompt: p, headImage: videoHeadImage.value || null, tailImage: videoTailImage.value || null, referenceImages: videoRefImages.value || [], referenceVideos: deps.videoRefVideos.value || [], shotType: deps.videoWanShotType.value, promptExtend: deps.videoWanPromptExtend.value, audioUrl: deps.videoWanAudioUrl.value, referenceAudioUrls: deps.videoReferenceAudioUrls.value || [], referenceAudioMetas: deps.videoReferenceAudioMetas.value || [], seedanceAdvancedEnabled: !!deps.videoSeedanceAdvancedEnabled.value, seedanceOptions: deps.videoSeedanceOptions?.value ? { ...deps.videoSeedanceOptions.value } : prev.seedanceOptions, mode: deps.videoMode.value, aspect: deps.videoAspect.value, seconds: deps.videoSeconds.value, soraVersion: deps.videoSoraVersion.value, soraHd: deps.videoSoraHd.value, resolution, time: Date.now() }
    if (!hasMeaningfulVideoGenInfoChange(prev, newVideoGenInfo)) return
    deps.updateNodeData(id as string, { videoGenInfo: newVideoGenInfo } as any)
    if (persist) {
      try { deps.safeSendCanvasCollabEvent('node_update', { id: id as string, patch: { data: { videoGenInfo: newVideoGenInfo } } }) } catch { }
    }
  }

  function onVideoPromptBlur() {
    updateVideoGenInfo()
  }

  function onVideoDropToHead() {
    const url = videoDragUrl.value
    if (!url) return
    if (videoDragSource.value === 'refs' && videoDragIndex.value !== null) { const list = [...videoRefImages.value]; list.splice(videoDragIndex.value as number, 1); videoRefImages.value = list }
    if (videoDragSource.value === 'tail') { videoTailImage.value = null }
    videoHeadImage.value = url
    updateVideoGenInfo(); clearVideoDrag()
  }

  function onVideoDropToTail() {
    const url = videoDragUrl.value
    if (!url) return
    if (videoDragSource.value === 'refs' && videoDragIndex.value !== null) { const list = [...videoRefImages.value]; list.splice(videoDragIndex.value as number, 1); videoRefImages.value = list }
    if (videoDragSource.value === 'head') { videoHeadImage.value = null }
    videoTailImage.value = url
    videoRefImages.value = (videoRefImages.value || []).filter((u: string) => u !== url)
    updateVideoGenInfo(); clearVideoDrag()
  }

  function onVideoDropToRefs(i?: number) {
    const url = videoDragUrl.value
    if (!url) return
    if (videoDragSource.value === 'head') { videoHeadImage.value = null }
    if (videoDragSource.value === 'tail') { videoTailImage.value = null }
    if (videoDragSource.value === 'refs' && videoDragIndex.value !== null) {
      const list = [...videoRefImages.value]
      const [item] = list.splice(videoDragIndex.value as number, 1)
      const ins = typeof i === 'number' ? i : list.length
      list.splice(ins, 0, item)
      videoRefImages.value = list.slice(0, (
        isSeedance25CanvasMode(deps.videoMode.value) ? 30 : deps.videoMode.value === 'sora2' ? 1 : (
          deps.videoMode.value === 'viduq2' ? 7 : (
            (deps.videoMode.value === 'seedance-lite' || deps.videoMode.value === 'seedance-pro') ? 4 : 5)))
      )
    } else {
      const list = [...videoRefImages.value]
      const ins = typeof i === 'number' ? i : list.length
      if (!list.includes(url)) { list.splice(ins, 0, url) }
      videoRefImages.value = list.slice(0, (
        isSeedance25CanvasMode(deps.videoMode.value) ? 30 : deps.videoMode.value === 'sora2' ? 1 : (
          deps.videoMode.value === 'viduq2' ? 7 : (
            (deps.videoMode.value === 'seedance-lite' || deps.videoMode.value === 'seedance-pro') ? 4 : 5)))
      )
    }
    updateVideoGenInfo(); clearVideoDrag()
  }

  watch([deps.videoMode, deps.videoAspect, deps.videoSeconds, deps.videoSoraVersion, deps.videoSoraHd, deps.videoResolution, deps.videoWanShotType, deps.videoWanPromptExtend, deps.videoWanAudioUrl, deps.videoRefVideos, deps.videoSeedanceAdvancedEnabled, deps.videoReferenceAudioUrls, deps.videoReferenceAudioMetas, () => deps.videoSeedanceOptions?.value], () => {
    if (isRestoring.value) return
    updateVideoGenInfo(undefined, false)
  }, { flush: 'sync' })

  // An open panel must follow source metadata updates as well as new connections.
  watch(() => {
    const id = deps.videoActiveNodeId.value
    const mode = deps.videoMode.value
    const enabled = (isSeedance25CanvasMode(mode) && deps.videoInputType?.value !== 'head-tail')
      || (['seedance-2.0', 'seedance-2.0-fast'].includes(mode) && deps.videoSeedanceAdvancedEnabled.value)
    if (!id || !enabled || !deps.getConnectedAudioMetas) return ''
    return JSON.stringify({ id, mode, connected: deps.getConnectedAudioMetas(id) })
  }, (snapshot) => {
    if (!snapshot) return
    const { mode, connected } = JSON.parse(snapshot)
    const metas = resolveConnectedAudioMetas(connected, deps.videoReferenceAudioUrls.value, deps.videoReferenceAudioMetas.value, mode)
    const urls = metas.map(item => item.url)
    if (JSON.stringify(metas) === JSON.stringify(deps.videoReferenceAudioMetas.value)
      && JSON.stringify(urls) === JSON.stringify(deps.videoReferenceAudioUrls.value)) return
    const restoring = isRestoring.value
    isRestoring.value = true
    try {
      deps.videoReferenceAudioMetas.value = metas
      deps.videoReferenceAudioUrls.value = urls
      deps.videoWanAudioUrl.value = urls[0] || ''
    } finally { isRestoring.value = restoring }
    updateVideoGenInfo()
    deps.onReferenceAudiosChanged?.()
  }, { immediate: true, flush: 'post' })

  return {
    videoRefImages,
    videoRefDragIndex,
    videoHeadImage,
    videoTailImage,
    videoDragSource,
    videoDragIndex,
    videoDragUrl,
    onVideoRefDragStart,
    onVideoRefDrop,
    onVideoThumbDragStart,
    onVideoDropToHead,
    onVideoDropToTail,
    onVideoDropToRefs,
    updateVideoGenInfo,
    onVideoPromptBlur,
    isRestoring,
  }
}
