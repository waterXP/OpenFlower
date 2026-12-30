import { describe, expect, it } from 'vitest'
import { speechCuts, sentenceBreaks } from '../src/views/creativeChat/agent/speechCuts'

describe('single speaker editing', () => {
  it('uses real pauses, respecting the limit even near the very end', () => {
    const samples = new Float32Array(90600).fill(0.25)
    for (const ms of [21000, 46000, 67000]) samples.fill(0, ms - 300, ms + 300)
    const cuts = speechCuts(samples, 1000, 30000)
    expect(cuts).toHaveLength(4)
    for (const [i, ms] of [21000, 46000, 67000, 90600].entries()) expect(Math.abs(cuts[i] - ms)).toBeLessThan(300)
  })
  it('keeps the full original timeline for silence, tiny remainders and continuous speech', () => {
    for (const ms of [30001, 60000, 60050, 90231, 120010, 179999, 180000, 180001, 201000, 894000, 900000]) {
      const cuts = speechCuts(new Float32Array(ms).fill(0.15), 1000, 30000)
      expect(cuts).toHaveLength(Math.ceil(ms / 30000))
      expect(cuts.at(-1)).toBe(ms)
      cuts.forEach((end, i) => {
        expect(end - (cuts[i - 1] || 0)).toBeLessThanOrEqual(30000)
        expect(end - (cuts[i - 1] || 0)).toBeGreaterThanOrEqual(2000)
      })
    }
    expect(speechCuts(new Float32Array(900000), 1000, 15000)).toHaveLength(60)
    expect(() => speechCuts(new Float32Array(900001), 1000, 30000)).toThrow(/15 分钟/)
    expect(() => speechCuts(new Float32Array(900001), 1000, 15000)).toThrow(/15 分钟/)
  })
  it('uses sentence timestamps when available and estimates punctuation boundaries otherwise', () => {
    const breaks = sentenceBreaks(50000, '第一句话。第二句话。', [21800])
    expect(speechCuts(new Float32Array(50000).fill(0.2), 1000, 30000, breaks)[0]).toBe(21800)
    expect(sentenceBreaks(50000, '第一句话。第二句话。')).toEqual([25000])
  })
})
