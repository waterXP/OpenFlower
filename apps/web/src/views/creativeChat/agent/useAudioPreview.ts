import { computed, ref, watch, type Ref } from 'vue'
import { useDocumentVisibility, useElementVisibility } from '@vueuse/core'
import { useAuthStore } from '@/store'
import { audioResultUrl, privateAudioExpiry, renewAudioLink } from './assetReferences'
import type { AgentAsset } from './types'

export function useAudioPreview(asset: () => AgentAsset, panel: Ref<HTMLElement | undefined>) {
  const auth = useAuthStore()
  const visible = useElementVisibility(panel, { initialValue: typeof IntersectionObserver === 'undefined' })
  const visibility = useDocumentVisibility()
  const playing = ref(false)
  const failed = ref(false)
  const src = ref<string>()
  const source = computed(() => asset().kind === 'audio' ? audioResultUrl(asset().url) : '')
  const privateTrack = computed(() => Number.isFinite(privateAudioExpiry(source.value)))
  let renewed = false

  const identity = [source, () => asset().audioGenerationId, () => auth.token]
  watch(identity, () => {
    playing.value = false
    failed.value = false
    renewed = false
    src.value = privateAudioExpiry(source.value) > Date.now() + 5000 ? source.value : undefined
  }, { immediate: true })

  // Hidden history (including collapsed narration sections) should not keep refreshing links.
  watch([...identity, src, visible, visibility, playing, failed],
    async (_, __, onCleanup) => {
      if (!privateTrack.value || !visible.value || visibility.value !== 'visible' || playing.value || failed.value) return
      const delay = src.value ? privateAudioExpiry(src.value) - Date.now() - 5000 : 0
      if (delay > 0) {
        if (delay <= 0x7fffffff) {
          const timer = setTimeout(() => { src.value = undefined }, delay)
          onCleanup(() => clearTimeout(timer))
        }
        return
      }
      const controller = new AbortController()
      onCleanup(() => controller.abort())
      try {
        if (!auth.token) throw new Error('请先登录后播放音频')
        const link = await renewAudioLink(asset(), auth.token, controller.signal)
        if (controller.signal.aborted) return
        renewed = true
        src.value = link
      } catch {
        if (!controller.signal.aborted) failed.value = true
      }
    }, { immediate: true })

  function onError() {
    if (!privateTrack.value || !src.value) return
    // A revoked signature can fail before its timestamp. Limit automatic recovery to one try.
    playing.value = false
    failed.value = renewed
    src.value = undefined
  }
  function retry() {
    src.value = undefined
    failed.value = false
  }
  return { panel, src, playing, failed, onError, retry }
}
