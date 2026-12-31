import { onBeforeUnmount, ref } from 'vue'
import { VOICE_SAMPLE_SECONDS } from './transcriptionWave'

function microphoneError(error: unknown) {
  switch ((error as DOMException)?.name) {
    case 'NotAllowedError':
    case 'SecurityError': return '请在浏览器和系统设置中允许使用麦克风，然后重试。'
    case 'NotFoundError': return '未找到麦克风，请连接后重试。'
    case 'NotReadableError': return '无法打开麦克风，请检查设备是否被占用。'
    default: return '录音失败，请检查麦克风后重试，或上传录音。'
  }
}

export function useVoiceRecorder() {
  const state = ref<'idle' | 'requesting' | 'recording' | 'stopping'>('idle')
  const elapsed = ref(0)
  let end: ((discard: boolean) => void) | undefined
  const cancel = () => end?.(true)
  const stop = () => end?.(false)
  const onVisibility = () => { if (document.hidden) stop() }
  onBeforeUnmount(cancel)

  function start() {
    if (end) throw new Error('录音正在进行中。')
    if (window.isSecureContext === false) throw new Error('请通过 HTTPS 或本机地址打开页面后录音。')
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
      throw new Error('当前浏览器不支持现场录音，请换用其他浏览器或上传录音。')

    state.value = 'requesting'
    elapsed.value = 0
    return new Promise<File | undefined>((resolve, reject) => {
      const chunks: Blob[] = []
      let stream: MediaStream | undefined
      let recorder: MediaRecorder | undefined
      let tick: ReturnType<typeof setInterval>
      let limit: ReturnType<typeof setTimeout>
      let settled = false

      function release() {
        clearInterval(tick)
        clearTimeout(limit)
        stream?.getTracks().forEach(track => track.stop())
        stream = undefined
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('pagehide', cancel)
      }
      function finish(file?: File, error?: string) {
        if (settled) return
        settled = true
        release()
        state.value = 'idle'
        end = undefined
        if (error) reject(new Error(error))
        else resolve(file)
      }
      end = discard => {
        if (discard || !recorder) return finish()
        if (state.value !== 'recording') return
        state.value = 'stopping'
        // The last chunk arrives asynchronously, after stop() returns.
        try {
          if (recorder.state !== 'inactive') recorder.stop()
          release()
        } catch (error) { finish(undefined, microphoneError(error)) }
      }
      document.addEventListener('visibilitychange', onVisibility)
      window.addEventListener('pagehide', cancel)

      async function openMicrophone() {
        const input = await navigator.mediaDevices.getUserMedia({ audio: true })
        // A browser permission prompt can outlive the form or even the next take.
        if (settled) {
          input.getTracks().forEach(track => track.stop())
          return
        }
        stream = input
        const capture = new MediaRecorder(input)
        recorder = capture
        capture.ondataavailable = event => { if (!settled && event.data.size) chunks.push(event.data) }
        capture.onerror = () => finish(undefined, '录音中断，请检查麦克风后重录。')
        capture.onstop = () => {
          if (settled) return
          if (!chunks.length) return finish(undefined, '没有录到声音，请重新录制。')
          const time = new Date().toTimeString().slice(0, 8)
          finish(new File(chunks, '现场录音 ' + time, { type: capture.mimeType || chunks[0].type }))
        }
        capture.start()
        state.value = 'recording'
        const started = performance.now()
        tick = setInterval(() => {
          elapsed.value = Math.min(VOICE_SAMPLE_SECONDS, Math.floor((performance.now() - started) / 1000))
        }, 250)
        limit = setTimeout(stop, VOICE_SAMPLE_SECONDS * 1000)
      }
      openMicrophone().catch(error => finish(undefined, microphoneError(error)))
    })
  }
  return { state, elapsed, start, stop, cancel }
}
