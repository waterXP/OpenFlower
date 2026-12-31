import { MAX_REFERENCES } from './assetReferences'
import { referenceMentions } from './referenceMentions'
import { planSpeech, readSpeechSource, speechModel } from './speechVideo'
import { REFERENCE_VOICE_MODEL, type AgentAsset, type AgentModel, type AgentRun, type SpeechBrief, type SpeechSubmission } from './types'
import { planVoiceContent } from './voiceOver'

export function systemSpeechModel(models: AgentModel[]) {
  return models.find(m => !m.disabledReason && m.tool === 'synthesize_speech' && m.model !== REFERENCE_VOICE_MODEL
    && Array.isArray(m.capabilities.voices) && m.capabilities.voices.length)
}

export function systemVoice(model: AgentModel, id?: string) {
  const caps = model.capabilities
  const value = id || caps.defaultVoice || caps.voices[0]
  if (!caps.voices.includes(value)) throw new Error('该音色已不可用，请重新选择。')
  return { model: model.model, id: value, name: caps.voiceLabels?.[value] || value }
}

function visualPrompt(brief: SpeechBrief) {
  return [brief.background && '背景为' + brief.background, brief.direction, brief.ratio].filter(Boolean).join('。')
}

export function briefPrompt({ brief, references }: SpeechSubmission) {
  const mentions = referenceMentions(references)
  const tag = (id: string) => mentions.find(m => m.asset.id === id)?.token
  const audios = mentions.filter(m => m.asset.kind === 'audio').map(m => m.token)
  const original = brief.mode === 'original'
  return [
    original ? '按原声制作口播视频' : '制作口播视频',
    original && audios.length ? '按顺序使用 ' + audios.join('、') : '',
    !original && brief.content === 'topic' && brief.text && '请帮我写稿，' + brief.text,
    !original && brief.content === 'topic' && brief.duration && '时长约 ' + brief.duration,
    brief.speakerId ? '讲者 ' + tag(brief.speakerId) : brief.character && '生成讲者形象，' + brief.character,
    !original && (audios.length ? '音色参考 ' + audios[0] : brief.voice && '朗读音色 ' + brief.voice.name),
    brief.backgroundId && '背景 ' + tag(brief.backgroundId),
    visualPrompt(brief),
    !original && brief.content === 'text' && brief.text && '按提供的讲稿朗读',
  ].filter(Boolean).join('。')
}

export function speechQuestion(brief: SpeechBrief, refs: AgentAsset[], models: AgentModel[]) {
  const hasAudio = refs.some(a => a.kind === 'audio')
  if (brief.mode === 'original' && !hasAudio)
    return { field: 'audio', title: '选择口播录音', hint: '你想用哪段录音？可以选择多段，我会按顺序保留原声。' }
  if (brief.mode === 'script' && !brief.text.trim())
    return brief.content === 'text'
      ? { field: 'text', title: '补充讲稿', hint: '请粘贴要朗读的讲稿，或从「我的创作」选择文字。' }
      : { field: 'text', title: '填写主题', hint: '这次想讲什么主题？说一句想法就好，例如「给零基础同学讲讲前端技术栈」。' }
  if (!brief.speakerId && !brief.character?.trim())
    return { field: 'speaker', title: '选择出镜角色', hint: '你希望谁出镜？可以选择人物图，或告诉我讲者的外貌和穿着，我来设计角色。' }
  if (brief.mode === 'script' && !hasAudio && !brief.voice && (brief.personalVoice || !systemSpeechModel(models)))
    return { field: 'voice', title: '选择朗读音色', hint: '你希望用什么声音朗读？请选择朗读音色，或提供一段已获授权的音色样本。' }
}

export const designingSpeaker = (run: AgentRun) => !!run.brief && run.steps[0]?.id === 'speech-speaker'

// A form submission always stops at a question or a proposal. Only the existing
// execution loop can submit a paid step, after the user confirms it.
export async function planBrief(run: AgentRun, models: AgentModel[], token: string, signal: AbortSignal) {
  const brief = run.brief!
  const refs = run.references
  const voices = refs.filter(a => a.kind === 'audio')
  const images = refs.filter(a => a.kind === 'image')
  run.state = 'review'
  run.messages = []
  const question = speechQuestion(brief, refs, models)
  if (question) {
    run.messages = [question.hint]
    return
  }
  if (refs.length + Number(!brief.speakerId) > MAX_REFERENCES) throw new Error('请为出镜角色预留一个素材位置。')
  const video = speechModel(models, run)
  if (!video) throw new Error('当前账号没有可用的口播视频模型。')
  if (brief.mode === 'script' && voices.length && !models.some(m => m.model === REFERENCE_VOICE_MODEL && !m.disabledReason))
    throw new Error('当前账号没有可用的参考音色模型，请改用系统音色。')
  if (!brief.speakerId) {
    const model = models.find(m => m.tool === 'create_image' && m.config && !m.disabledReason)
      || models.find(m => m.tool === 'create_image' && !m.disabledReason)
    if (!model) throw new Error('当前没有可用的图片模型，请直接选择人物图。')
    run.steps = [{
      id: 'speech-speaker', tool: 'create_image', model: model.model, title: '生成出镜角色',
      prompt: '制作单人口播用人物参考照。仅一人，正对镜头，半身构图，五官清晰，嘴部无遮挡，自然光，简洁背景，无字。' + brief.character,
      parameters: {}, inputSteps: [], assetIds: [], state: 'planned', outputs: [],
    }]
    run.messages = ['先生成一张出镜角色图。确认形象后再继续制作。']
    return
  }
  const roles = images.map(image => image.id === brief.speakerId ? 'speaker' as const : 'background' as const)
  if (!roles.includes('speaker') || images.some((a, i) => roles[i] === 'background' && a.id !== brief.backgroundId))
    throw new Error('人物图或背景图已变化，请重新选择。')
  const context = visualPrompt(brief)
  if (brief.mode === 'original') {
    const source = await readSpeechSource(voices, token, signal)
    signal.throwIfAborted()
    planSpeech(run, { images, voices, context }, source, video, models, roles)
    return
  }
  if (brief.text.length > 8000) throw new Error('讲稿最多 8000 字，请缩短后再试。')
  if (voices.length) {
    if (voices.length !== 1 || brief.voice) throw new Error('请只选择一个朗读音色。')
  } else {
    const system = systemSpeechModel(models)
    if (!system || (brief.voice && brief.voice.model !== system.model)) throw new Error('系统音色不可用，请重新选择。')
    brief.voice = systemVoice(system, brief.voice?.id)
  }
  run.voiceOver = { sampleId: voices[0]?.id, previewOnly: false, videoModel: video.model, roles, visualPrompt: context }
  const script = brief.content === 'text' ? brief.text.trim() : undefined
  if (script) run.voiceOver.draft = { id: 'script-' + run.id, name: '演讲稿', kind: 'text', text: script }
  planVoiceContent(run, script, [brief.text, brief.duration && '时长约 ' + brief.duration].filter(Boolean).join('\n'), true)
}

export function acceptSpeaker(run: AgentRun) {
  const image = run.steps[0].outputs.find(a => a.kind === 'image' && a.url)
  if (!image) throw new Error('暂未收到人物图，请核对生成记录。')
  run.references.unshift(image)
  run.brief!.speakerId = image.id
  run.steps = []
  run.prompt = briefPrompt({ brief: run.brief!, references: run.references })
}
