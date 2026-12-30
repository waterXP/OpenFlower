import { reactive } from 'vue'
import { createAudioGeneration, fetchAudioGeneration } from '@/api/audio'

export interface VoiceDraft {
  model: string
  voice: string
  label: string
  speed?: number
  text: string
}

function audioUrl(value: unknown) {
  if (typeof value !== 'string') return ''
  const url = value.trim()
  return /^(?:https?:\/\/|\/(?!\/))/i.test(url) ? url : ''
}

export function useCanvasVoice(options: {
  current: (id: string, scope: string) => boolean
  commit: (id: string, patch: Record<string, unknown>) => void
  save: (audio: Blob, filename: string) => Promise<string>
  error: (message: string) => void
}) {
  const pending = reactive(new Set<string>())

  async function generate(id: string, draft: VoiceDraft, payload: Record<string, unknown>, scope = '') {
    const current = () => options.current(id, scope)
    if (pending.has(id) || !current()) return
    pending.add(id)
    try {
      let { data } = await createAudioGeneration(payload)
      // Some providers complete asynchronously. Poll the record, never resubmit a paid request.
      for (let i = 0; data?.status === 1 && i < 60; i++) {
        if (!current()) return
        await new Promise(resolve => setTimeout(resolve, 3000))
        if (!current()) return
        data = (await fetchAudioGeneration(data.id)).data
      }
      if (!current()) return
      if (data?.status === 1) return options.error('配音仍在生成，请稍后在音频工作室查看')
      let url = audioUrl(data?.audioUrl)
      if (data?.status !== 2 || !url) {
        return options.error(data?.errorMessage || '未获取到配音，请在音频工作室查看生成记录')
      }
      const format = data.format || 'wav'
      // Studio links expire after 15 minutes. Share the file like an ordinary canvas
      // upload, without recording the personal signed URL in the collaboration document.
      let size: number | undefined
      if (new URL(url, location.href).pathname.startsWith('/api/audio/media/')) {
        try {
          const response = await fetch(url)
          if (!response.ok) throw new Error()
          const audio = await response.blob()
          if (!audio.size || !/^(audio\/|application\/octet-stream)/i.test(audio.type)) throw new Error()
          if (!current()) return
          size = audio.size
          url = audioUrl(await options.save(audio, 'voice-' + data.id + '.' + format))
          if (!url || new URL(url, location.href).pathname.startsWith('/api/audio/media/')) throw new Error()
        } catch {
          if (current()) options.error('配音已生成，保存到画布失败。可从音频工作室下载，无需重新生成')
          return
        }
      }
      if (!current()) return
      options.commit(id, {
        content: url,
        musicGenInfo: {
          musicUrl: url, musicUrls: [url], size, name: draft.label.split(' · ')[0] + '.' + format,
          mimeType: format === 'mp3' ? 'audio/mpeg' : 'audio/' + format,
          spoken: { ...draft, text: draft.text.trim() }, generationId: data.id, time: Date.now(),
        },
      })
    } catch (error) {
      if (current()) options.error(error instanceof Error ? error.message : '配音生成失败，请稍后重试')
    } finally {
      pending.delete(id)
    }
  }
  return { generate, pending }
}
