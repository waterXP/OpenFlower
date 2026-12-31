import { REFERENCE_VOICE_MODEL, type AgentAsset, type AgentRun } from './types'

const labels = { image: '图', video: '视频', audio: '音频', text: '文本', model3d: '3D' } as const
export const tokenPattern = /[@＠](?:图|音频|视频|文本|3D)\d+/g

export function referenceMentions(assets: AgentAsset[]) {
  const counts = new Map<string, number>()
  return assets.map(asset => {
    const number = (counts.get(asset.kind) || 0) + 1
    counts.set(asset.kind, number)
    return { token: '@' + labels[asset.kind] + number, asset }
  })
}

export type ReferenceMention = ReturnType<typeof referenceMentions>[number]

export function promptMentions(text: string, assets: AgentAsset[]) {
  const ids = new Map(referenceMentions(assets).map(({ token, asset }) => [token, asset.id]))
  const tokens = new Set(Array.from(text.matchAll(tokenPattern), m => '@' + m[0].slice(1)))
  return Array.from(tokens, token => {
    const assetId = ids.get(token)
    if (!assetId) throw new Error(`${token} 没有对应的素材，请重新选择或删除该引用。`)
    return { token, assetId }
  })
}

// Renumber in one pass, so swapping two audio files never swaps their meaning.
export function remapMentions(text: string, before: ReferenceMention[], after: ReferenceMention[]) {
  const ids = new Map(before.map(item => [item.token, item.asset.id]))
  const current = new Map(after.map(item => [item.asset.id, item.token]))
  return text.replace(tokenPattern, token => {
    const id = ids.get('@' + token.slice(1))
    return id ? current.get(id) || '' : token
  })
}

// A speech request ultimately sends one audio slice per clip, even when the
// user's original recording was assembled from several different references.
export function speechPromptText(text: string) {
  return text.replace(tokenPattern, token => token.slice(1).startsWith('音频') ? '音频1' : token.slice(1))
}

// A script can itself mention a video, an aspect ratio or another voice.
export const scriptMarker = /(?:文案|演讲稿|口播稿|台词|稿件|朗读内容|朗读|正文)\s*[:：]\s*/
export function voiceInstructions(prompt: string) {
  return prompt.split(scriptMarker, 1)[0].replace(/(?:朗读|念出|读出|说)\s*[“「"][^”」"]+[”」"]/, '朗读')
}

export function usesReferenceVoice(run: AgentRun) {
  const text = voiceInstructions(run.prompt).replace(/\s/g, '')
  if (/(?:不用|不要|无需|不需要)(?:克隆|复刻|模仿|参考)|(?:只用|保留|沿用|按)原声|按音频原样/.test(text)) return false
  return run.pinnedModel === 'synthesize_speech:' + REFERENCE_VOICE_MODEL
    || /(?:克隆|复刻|模仿|提取|参考).{0,15}(?:声音|音色)|(?:声音|音色)(?:克隆|复刻)|(?:克隆|复刻)[@＠]?音频/.test(text)
    || /(?:音频\d*|录音|样本)(?:的|作为|用作|当作|为)?音色|音色(?:用|取自|参考|来自|使用|是)[@＠]?音频|(?:只|仅)用音色/.test(text)
    || /[@＠]音频\d+的声音/.test(text) && /朗读|配音|文案|[@＠]文本/.test(run.prompt)
}
