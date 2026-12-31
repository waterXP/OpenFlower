import { referenceWave } from '@/views/audio/transcriptionWave'
import { audioDataUrl, MAX_SPEECH_BYTES, recordingFile, resolveReferenceAudio } from './assetReferences'
import { promptMentions, scriptMarker, usesReferenceVoice, voiceInstructions } from './referenceMentions'
import { planSpeech, readSpeechSource, speechModel, spokenImageRoles, validImageRoles } from './speechVideo'
import { contentDigest } from './tools'
import { REFERENCE_VOICE_MODEL, type AgentAsset, type AgentModel, type AgentRun, type AgentStep, type SpeechImageRole } from './types'

export function shouldPlanVoiceOver(run: AgentRun) {
  if (!usesReferenceVoice(run)) return false
  const instructions = voiceInstructions(run.prompt)
  return !/怎么|如何|可以吗|能不能|[?？]$/.test(instructions)
}

// The approved first piece is part of the narration. Preserve every sentence,
// including repeated paragraphs, when splitting longer scripts for synthesis.
export function narrationParts(script: string) {
  const parts: string[] = []
  let rest = script.trim()
  while (rest) {
    const max = parts.length ? 320 : 64
    let end = rest.length
    if (end > max) {
      const head = rest.slice(0, Math.min(max, rest.length - 10))
      const stops = [...head.matchAll(/[。！？；!?\n]|\.(?=\s)/g)].map(match => match.index + 1)
      end = stops.filter(pos => pos >= head.length / 2).at(-1)
        || Math.max(head.lastIndexOf('，'), head.lastIndexOf(','), head.lastIndexOf(' ')) + 1
      if (end < head.length / 2) end = head.length
      if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--
    }
    const part = rest.slice(0, end).trim()
    if (part) parts.push(part)
    rest = rest.slice(end).trimStart()
  }
  return parts
}

export function writingVoiceScript(run: AgentRun) {
  return !!run.voiceOver && run.steps[0]?.tool === 'create_text'
}

function requestsDraft(prompt: string) {
  const text = prompt.replace(/\s/g, '')
  if (/(?:不用|不要|无需|别)(?:你|自动|帮我)?(?:写|撰写|生成|创作)|(?:稿子|文案|内容|稿件)由我/.test(text)) return false
  return /(?:由你|你来|你自己|你负责|自动|自行)(?:来|帮我)?(?:写|撰写|生成|创作|拟|发挥)/.test(text)
    || /(?:写|拟|创作|生成)[^，。！？]{0,30}(?:文案|口播稿|演讲稿|讲稿|台词|口播内容|稿子)/.test(text)
    || /(?:关于|围绕|主题是|主题为|主题[：:]|介绍|讲讲)[^，。！？]+/.test(text)
}

function requestedScript(run: AgentRun, texts: AgentAsset[]) {
  if (texts.length > 1) throw new Error('请用 @文本 指明一份要朗读的文案。')
  const marker = scriptMarker.exec(run.prompt)
  const body = marker && run.prompt.slice(marker.index + marker[0].length).trim()
  const inline = body || /(?:朗读|念出|读出|说)\s*[“「"]([^”」"]+)[”」"]/.exec(run.prompt)?.[1]
  const text = (texts[0]?.text || inline || '').trim()
  // Explicit scripts take precedence even when their content mentions writing.
  const placeholder = body && /^(?:由你|你来|自动|自行)(?:写|生成|创作|发挥)[。！!]*$/.test(body)
  if (!texts.length && (!text || placeholder) && requestsDraft(run.prompt)) return
  if (!text) throw new Error('请告诉我口播主题，让我来写稿，或用 @文本1 提供文案，也可以在末尾写「文案：…」。')
  if (text.length > 8000) throw new Error('文案超过 8000 字，请缩短后再试。口播成片最长 15 分钟。')
  return text
}

export function planVoiceOver(run: AgentRun, models: AgentModel[], roles?: SpeechImageRole[]) {
  const voice = models.find(m => m.tool === 'synthesize_speech' && m.model === REFERENCE_VOICE_MODEL && !m.disabledReason)
  if (!voice) throw new Error('当前账号没有可用的参考音色模型，请检查 KM 授权或提供完整口播录音。')
  if (run.pinnedModel?.startsWith('synthesize_speech:') && run.pinnedModel !== voice.key)
    throw new Error('所选配音模型不支持参考音色，请选择豆包参考音色或自动选择。')
  const mentions = promptMentions(run.prompt, run.references)
  const selected = (kind: 'audio' | 'text') => {
    const all = run.references.filter(a => a.kind === kind)
    const used = all.filter(a => mentions.some(m => m.assetId === a.id))
    return used.length ? used : all
  }
  const samples = selected('audio')
  if (samples.length !== 1) throw new Error('请用 @音频 指明一段已获授权的音色样本。')
  const script = requestedScript(run, selected('text'))
  const images = run.references.filter(a => a.kind === 'image')
  const instructions = voiceInstructions(run.prompt)
  const wantsVideo = !/只(?:要|做|生成)?配音|不(?:做|要|生成)视频/.test(instructions)
    && (/视频|对口型|口型同步|出镜/.test(instructions) || (images.length > 0 && /口播|演讲/.test(instructions)))
  const video = wantsVideo ? speechModel(models, run) : undefined
  if (wantsVideo && !video) throw new Error('没有可用于口播的视频模型，请选择支持参考音频的视频模型。')
  if (video && !images.length) throw new Error('请添加一张讲者人物图，再制作口播视频。')
  const assigned = roles || spokenImageRoles(instructions, images.length) || []
  if (video && !validImageRoles(assigned, images.length)) {
    run.imageQuestion = images.map(({ id, name, url }) => ({ id, name, url }))
    run.messages = ['请先指定讲者和背景，确认图片用途后再为文案配音。']
    run.state = 'review'
    return
  }
  run.imageQuestion = undefined
  run.voiceOver = { sampleId: samples[0].id, previewOnly: false, videoModel: video?.model, roles: assigned }
  planVoiceContent(run, script, run.prompt, !!roles)
}

export function planVoiceContent(run: AgentRun, script: string | undefined, instructions: string, review: boolean) {
  if (!script) {
    const writer = run.pinnedModel?.startsWith('create_text:') ? run.pinnedModel.slice('create_text:'.length) : run.model
    run.steps = [{
      id: 'voice-script', tool: 'create_text', title: '撰写口播稿', model: writer,
      prompt: [
        '请根据以下需求撰写单人演讲的口播稿，遵循指定的主题、受众、语气和时长。未指定时长时写一段约一分钟的口播。',
        '只输出可直接朗读的完整正文，最多 8000 字。不要标题、前言、分镜、动作说明、Markdown 或素材标签。',
        '录音仅供后续参考音色，图片仅供制作画面，请勿描述或转录素材。无需生成音视频。',
        instructions,
      ].join('\n'),
      assetIds: [], inputSteps: [], parameters: {}, state: 'planned', outputs: [],
    }]
    run.state = run.review || review ? 'review' : 'running'
    run.messages = ['先根据你的要求撰写口播稿。你可以在配音前查看和修改全文。']
    return
  }
  planNarration(run, script)
}

function planNarration(run: AgentRun, script: string) {
  const plan = run.voiceOver!
  const sample = run.references.find(asset => asset.id === plan.sampleId)
  const system = run.brief?.voice
  if (!system && !sample) throw new Error('请重新选择朗读音色。')
  const parts = narrationParts(script)
  plan.previewOnly = parts.length > 1
  run.steps = parts.map((prompt, i): AgentStep => ({
    id: 'voice-' + i, tool: 'synthesize_speech', title: parts.length === 1 ? '生成配音' : i ? `配音 · 第 ${i + 1} 段` : '配音 · 首段试听',
    model: system?.model || REFERENCE_VOICE_MODEL, prompt, assetIds: sample ? [sample.id] : [], inputSteps: [],
    parameters: system ? { voice: system.id } : {}, state: 'planned', outputs: [],
  }))
  run.messages = [`用「${system?.name || sample?.name}」的音色朗读${script.length}字文案。\n${parts.length > 1
    ? `共 ${parts.length} 段，先合成第 1 段试听，确认后复用首段。`
    : '全文只需合成一次。'}${plan.videoModel ? '配音完成后再确认视频方案。' : ''}${plan.draft ? '请核对下方口播稿。' : '\n\n' + parts[0]}`]
  run.state = 'review'
}

export async function prepareVoiceSample(run: AgentRun, token: string, signal: AbortSignal) {
  const plan = run.voiceOver!
  const ref = run.references.find(a => a.kind === 'audio' && a.id === plan.sampleId)
  if (!ref) throw new Error('音色样本已失效，请重新选择。')
  const source = await resolveReferenceAudio(ref, signal, token, MAX_SPEECH_BYTES)
  const bytes = await recordingFile(source).arrayBuffer()
  const digest = await contentDigest(new Uint8Array(bytes))
  if (plan.sampleDigest && plan.sampleDigest !== digest) throw new Error('音色参考已改变，请重新确认样本。')
  plan.sampleDigest = digest
  return { ...ref, dataUrl: await audioDataUrl(await referenceWave(bytes, signal), 'reference.wav') }
}

export async function finishVoiceOver(run: AgentRun, models: AgentModel[], token: string, signal: AbortSignal) {
  const plan = run.voiceOver!
  if (writingVoiceScript(run)) {
    const draft = run.steps[0].outputs[0]
    const text = draft?.kind === 'text' && draft.text?.trim()
    if (!text || text.length > 8000) {
      run.state = 'failed'
      throw new Error(text ? '生成的口播稿超过 8000 字，请缩短后再试。' : '未收到口播稿，请重新编辑后再试。')
    }
    plan.draft = draft
    planNarration(run, text)
    return
  }
  if (plan.previewOnly) {
    plan.previewOnly = false
    run.messages = [`请试听第一段。确认后再合成剩余 ${run.steps.length - 1} 段，首段不会重复计费。`]
    run.state = 'review'
    return
  }
  const voices = run.steps.map(step => {
    const audio = step.outputs[0]
    if (step.state !== 'completed' || audio?.kind !== 'audio') throw new Error('配音尚未完成，无法制作视频。')
    return audio
  })
  if (!plan.videoModel) {
    run.messages = ['配音已完成，可以试听或添加到新的创作。']
    run.state = 'completed'
    return
  }
  const video = models.find(m => m.tool === 'create_video' && m.model === plan.videoModel && !m.disabledReason)
  if (!video?.config) throw new Error('口播视频模型已不可用，已生成的配音已保留。')
  const images = run.references.filter(a => a.kind === 'image')
  const source = await readSpeechSource(voices, token, signal)
  signal.throwIfAborted()
  // Build separately so a failed video preflight never discards paid narration.
  const proposal: AgentRun = { ...run, steps: [], messages: ['配音已完成，请试听并核对台词，再确认视频方案。'] }
  planSpeech(proposal, { voices, images, context: plan.visualPrompt ?? voiceInstructions(run.prompt) }, source, video, models, plan.roles)
  plan.narration = voices
  run.speech = proposal.speech
  run.steps = proposal.steps
  run.messages = proposal.messages
  run.state = 'review'
}
