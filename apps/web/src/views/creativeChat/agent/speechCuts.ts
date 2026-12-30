export const MAX_SPEECH_MS = 15 * 60 * 1000
export const MAX_SPEECH_CLIPS = 60

// Use ASR boundaries in milliseconds when supplied. Text-only recognition gives hints,
// not timestamps: the measured audio still determines where each cut is made.
export function sentenceBreaks(total: number, text = '', timestamps?: number[]) {
  const times = timestamps?.filter(t => Number.isFinite(t) && t > 0 && t < total - 500)
  if (times?.length) return times
  const sentences = text.split(/[。！？?!；;\n]+|\.(?:\s|$)/).map(s => s.trim().length).filter(Boolean)
  const length = sentences.reduce((sum, n) => sum + n, 0)
  let offset = 0
  return sentences.slice(0, -1).map(n => Math.round(total * (offset += n) / length))
}

export function speechCuts(samples: Float32Array, sampleRate: number, maxMs: number, hints: number[] = []) {
  const total = Math.round(1000 * samples.length / sampleRate)
  const count = Math.ceil(total / maxMs)
  if (!total || !Number.isFinite(maxMs) || maxMs < 4000) throw new Error('无法确定原声分段时长')
  if (total > MAX_SPEECH_MS) throw new Error('口播录音合计不能超过 15 分钟，请缩短录音后重试。')
  if (count > MAX_SPEECH_CLIPS) throw new Error(`口播最多生成 ${MAX_SPEECH_CLIPS} 段，请切换至支持更长单段的视频模型。`)
  if (count === 1) return [total]

  // 20 ms RMS windows with a recording-relative silence threshold.
  const block = Math.round(sampleRate / 50)
  const levels: number[] = []
  for (let i = 0; i < samples.length; i += block) {
    let power = 0
    const end = Math.min(i + block, samples.length)
    for (let j = i; j < end; j++) power += samples[j] ** 2
    levels.push(Math.sqrt(power / (end - i)))
  }
  const sorted = [...levels].sort((a, b) => a - b)
  const reference = Math.max(0.0001, sorted[Math.floor(sorted.length * 0.9)])
  const quiet = Math.min(reference * 0.45, Math.max(reference * 0.1, sorted[Math.floor(sorted.length * 0.1)] * 1.5))
  const ends: number[] = []
  for (let remaining = count - 1; remaining; remaining--) {
    const start = ends.at(-1) || 0
    const ideal = Math.round(start + (total - start) / (remaining + 1))
    // Reserve enough time and capacity for every remaining clip, including the last one.
    const min = Math.max(start + 2000, total - remaining * maxMs)
    const max = Math.min(start + maxMs, total - remaining * 2000)
    let best = ideal, cost = Infinity
    function consider(ms: number) {
      if (ms < min || ms > max) return
      const index = Math.round(ms / 20)
      let energy = 0, silence = 0
      for (let n = 0; n < 15; n++) {
        const peak = Math.max(levels[index - n - 1], levels[index + n])
        if (n < 3) energy += peak / 3
        if (peak <= quiet && silence === n) silence++
      }
      const sentence = hints.reduce((distance, time) => Math.min(distance, Math.abs(time - ms)), 1600)
      const score = Math.abs(ms - ideal) / 2500 + Math.min(2, energy / reference) -
        (silence >= 4 ? 3 + silence / 8 : 0) + sentence / 900
      if (score < cost) { cost = score; best = ms }
    }
    consider(ideal)
    for (let t = Math.ceil(min / 20) * 20; t <= max; t += 20) consider(t)
    ends.push(best)
  }
  return [...ends, total]
}
