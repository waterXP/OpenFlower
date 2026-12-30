// Store only a small amplitude envelope alongside the upload, never the audio bytes.
export function waveformPeaks(samples: Float32Array, count = 56): number[] {
  const peaks = Array.from({ length: count }, (_, index) => {
    const end = Math.floor((index + 1) * samples.length / count)
    let max = 0
    for (let i = Math.floor(index * samples.length / count); i < end; i++) {
      max = Math.max(max, Math.abs(samples[i]))
    }
    return max
  })
  const scale = Math.max(...peaks) || 1
  return peaks.map(peak => Math.round(100 * peak / scale))
}

export async function readAudioWaveform(file: File, duration?: number): Promise<number[]> {
  if (!duration || duration > 300 || file.size > 12 * 1024 * 1024 || typeof OfflineAudioContext === 'undefined') return []
  try {
    const decoder = new OfflineAudioContext(1, 1, 8000)
    const audio = await decoder.decodeAudioData(await file.arrayBuffer())
    return waveformPeaks(audio.getChannelData(0))
  } catch {
    // Browsers can play more formats than Web Audio can decode.
    return []
  }
}
