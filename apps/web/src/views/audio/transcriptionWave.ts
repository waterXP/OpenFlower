// Muse takes mono 16-bit PCM. decodeAudioData resamples to the context's sample rate.
export async function transcriptionWave(file: File, maxDuration: number) {
  let decoded: AudioBuffer
  try {
    const context = new OfflineAudioContext(1, 1, 24000)
    decoded = await context.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error('浏览器无法解码该音频，请换用 WAV 或 MP3 文件')
  }
  if (decoded.duration > maxDuration) throw new Error(`音频不能超过 ${maxDuration} 秒，请截取后上传`)
  return new Blob([encodeMonoWave(decoded)], { type: 'audio/wav' })
}

export const VOICE_SAMPLE_SECONDS = 30

// Both speech surfaces send only the reference excerpt, never the whole recording.
export async function referenceWave(bytes: ArrayBuffer, signal: AbortSignal) {
  signal.throwIfAborted()
  const decoded = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(bytes).catch(() => {
    throw new Error('无法解码音色样本，请重新选择 MP3 或 WAV 录音。')
  })
  signal.throwIfAborted()
  if (!decoded.length) throw new Error('音色样本没有可用的音频内容。')
  const wave = encodeMonoWave({
    length: Math.min(decoded.length, VOICE_SAMPLE_SECONDS * 24000), sampleRate: 24000,
    numberOfChannels: decoded.numberOfChannels, getChannelData: c => decoded.getChannelData(c),
  })
  return new Blob([wave], { type: 'audio/wav' })
}

export function encodeMonoWave(audio: Pick<AudioBuffer, 'length' | 'sampleRate' | 'numberOfChannels' | 'getChannelData'>) {
  const bytes = audio.length * 2
  const buffer = new ArrayBuffer(44 + bytes)
  const view = new DataView(buffer)
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  tag(0, 'RIFF')
  view.setUint32(4, 36 + bytes, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, audio.sampleRate, true)
  view.setUint32(28, audio.sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, bytes, true)
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  for (let i = 0; i < audio.length; i++) {
    let sum = 0
    for (const channel of channels) sum += channel[i]
    const value = Math.max(-1, Math.min(1, sum / channels.length))
    view.setInt16(44 + i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
  }
  return buffer
}
