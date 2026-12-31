import { encodeMonoWave } from '@/views/audio/transcriptionWave'
import { modelSettings, safeMediaUrl, videoAudioLimit } from '../generation'
import { promptMentions, speechPromptText, usesReferenceVoice } from './referenceMentions'
import { agentJson } from './api'
import { audioDataUrl, MAX_SPEECH_BYTES, recordingFile, resolveReferenceAudio } from './assetReferences'
import { MAX_SPEECH_MS, sentenceBreaks, speechCuts } from './speechCuts'
import { contentDigest, makeOutput, type PreparedTool } from './tools'
import { type AgentAsset, type AgentModel, type AgentRun, type AgentSession, type AgentStep, type SpeechImageRole } from './types'

const api = '/luma_video/speech/'
const sampleRate = 24000
const samplesPerMs = sampleRate / 1000
export const speechSeconds = (ends: number[]) => Math.round(ends[ends.length - 1] / 100) / 10
const videoSteps = (run: AgentRun) => run.steps.filter(step => step.tool === 'create_video')
export const speechRetry = (run: AgentRun) => run.state === 'failed' && !run.steps.length &&
  !!run.error?.includes('请按停顿分段') && !!run.error?.includes('未提交视频任务')

export const canRejoinSpeech = (run: AgentRun) => run.state === 'completed' && !!run.speech?.output &&
  (run.speech.outputTimingVersion || 0) < 3 && run.speech.ends.length > 1 &&
  videoSteps(run).length === run.speech.ends.length && run.steps.every(step => step.state === 'completed') &&
  videoSteps(run).every(step => !!step.task?.id)

export function validImageRoles(roles: (SpeechImageRole | undefined)[], count: number) {
  return roles.length === count && Array.from(roles).every(role => role && ['speaker', 'background', 'reference'].includes(role)) &&
    roles.filter(role => role === 'speaker').length === 1 && roles.filter(role => role === 'background').length <= 1
}

// Only accept explicit, complete mappings. Never infer the speaker from upload order.
export function spokenImageRoles(context: string, count: number): SpeechImageRole[] | undefined {
  if (count === 1) return ['speaker']
  const text = speechPromptText(context.normalize('NFKC')).replace(/\s/g, '')
  if (/(?:不|别)(?:是|用|要用|选|做|做成|当|作为)?(?:图|第|讲者|背景|人物|角色)|换成|改成|或者/.test(text)) return
  const roles: SpeechImageRole[] = []
  for (let i = 0; i < count; i++) {
    const number = `[${i + 1}${'一二三四五六七八'[i]}]`
    const picture = `(?:图${number}|第?${number}张(?:图片|图)?)`
    const has = (label: string) => new RegExp(
      `${picture}(?:里|中|上)?的?(?:就是|是|用作|作为|当作|做|当|为)?(?:${label})|(?:${label})(?:就是|是|选用|用|选|为)${picture}`,
    ).test(text)
    const speaker = has('讲者|演讲者|演讲人物|演讲人|人物|角色|主播|主持人|口播人')
    const scene = has('背景|场景|环境')
    if (speaker === scene) return
    roles.push(speaker ? 'speaker' : 'background')
  }
  if (validImageRoles(roles, count)) return roles
}

const imageLimit = (model: AgentModel) => model.capabilities.maxRefImages ?? model.config?.capabilities?.maxRefImages ?? 9

export function speechRequest(session: AgentSession, run: AgentRun) {
  const previous = session.runs[session.runs.findIndex(item => item.id === run.id) - 1]
  const prompt = run.prompt
  if (/(?:不|别|无需|不要)(?:使用|用|保留|按|沿用)?原声|仅用音色|只用音色|只(?:需要|需|要)?转(?:录|写|文字)/.test(prompt)) return
  if (usesReferenceVoice(run)) return
  const raw = /按(?:原)?音频原样|(?:保留|沿用|使用|用|按)原声|原声口播|自动分段/.test(prompt)
  const talking = /口播|对口型|口型同步|演讲视频/
  // A corrected draft is a fresh request. Don't append the rejected instructions
  // or silently bring back a recording the user removed.
  const follow = raw && previous?.state !== 'failed' && previous?.state !== 'cancelled'
    && /口播|视频|对口型/.test(previous?.prompt || '')
  if (!talking.test(prompt) && !(raw && /视频/.test(prompt)) && !follow) return
  const selected = (kind: 'audio' | 'image') => {
    const current = run.references.filter(asset => asset.kind === kind)
    return current.length || !follow ? current : previous.references.filter(asset => asset.kind === kind)
  }
  const recordings = selected('audio')
  if (!recordings.length) return
  const context = follow ? previous.prompt + '\n' + prompt : prompt
  const mentioned = promptMentions(prompt, run.references)
    .map(({ assetId }) => recordings.find(recording => recording.id === assetId))
    .filter((recording): recording is AgentAsset => !!recording)
  const voices = mentioned.length ? mentioned : recordings
  const positive = context.replace(/(?:不要|不用|无需|不加|禁止)(?:加|添加|使用)?(?:配乐|背景音乐?|伴奏|BGM)/gi, '')
  if (recordings.length > 1 && /配乐|背景音|伴奏|音色|BGM|混音|叠加|只用第/i.test(positive)) return
  return { audio: voices[0], voices, images: selected('image'), context, talking: talking.test(context),
    execute: !/怎么|如何|可以吗|能不能|[?？]|先转录|只分析|先分析|只写/.test(prompt) }
}

export function speechModel(models: AgentModel[], run: AgentRun) {
  const pinned = models.find(m => m.key === run.pinnedModel)
  const allowed = pinned?.tool === 'create_video' ? [pinned] : models
  return allowed.filter(m => m.tool === 'create_video' && !m.disabledReason && m.config && videoAudioLimit(m.config))
    .sort((a, b) => videoAudioLimit(b.config!) - videoAudioLimit(a.config!) || Number(!!b.preferred) - Number(!!a.preferred))[0]
}

export function speechRecordings(run: AgentRun, assets: AgentAsset[]) {
  const ids = run.speech!.audioIds ?? [run.speech!.audioId]
  return ids.map(id => {
    const asset = assets.find(a => a.id === id && a.kind === 'audio')
    if (!asset) throw new Error('未找到全部原录音，请检查口播素材。')
    return asset
  })
}

async function waveUrl(samples: Float32Array<ArrayBuffer>) {
  const wave = encodeMonoWave({ length: samples.length, sampleRate, numberOfChannels: 1, getChannelData: () => samples })
  return audioDataUrl(new Blob([wave], { type: 'audio/wav' }), 'speech.wav', MAX_SPEECH_BYTES)
}

export async function readSpeechSource(assets: AgentAsset[], token: string, signal: AbortSignal) {
  // Decode in selection order, with one clock for the entire performance.
  // Round only the final boundary. Rounding each recording adds tiny gaps.
  const channels: Float32Array[] = []
  const digests: string[] = []
  const boundaries: number[] = []
  let length = 0
  let single: AgentAsset | undefined
  for (const asset of assets) {
    signal.throwIfAborted()
    const audio = await resolveReferenceAudio(asset, signal, token, MAX_SPEECH_BYTES)
    const bytes = await recordingFile(audio).arrayBuffer()
    digests.push(await contentDigest(new Uint8Array(bytes)))
    let decoded: AudioBuffer
    try {
      decoded = await new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes)
    } catch {
      throw new Error(`无法解码「${asset.name}」，请使用 MP3 或 WAV 文件。`)
    }
    signal.throwIfAborted()
    if (!decoded.length) throw new Error(`「${asset.name}」没有可用的录音内容。`)
    if (length) boundaries.push(Math.round(length / samplesPerMs))
    length += decoded.length
    if (length > MAX_SPEECH_MS * samplesPerMs) throw new Error('口播录音合计不能超过 15 分钟，请缩短录音后重试。')
    const mono = new Float32Array(decoded.length)
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const channel = decoded.getChannelData(c)
      for (let i = 0; i < decoded.length; i++) mono[i] += channel[i] / decoded.numberOfChannels
    }
    channels.push(mono)
    if (assets.length === 1) single = audio
  }
  const samples = new Float32Array(Math.ceil(length / samplesPerMs) * samplesPerMs)
  let offset = 0
  for (const channel of channels) {
    samples.set(channel, offset)
    offset += channel.length
  }
  // The generated WAV stays in memory. Only source IDs and ordered digests
  // belong in the persisted plan. Keep legacy single-file digests stable.
  const audio: AgentAsset = single || {
    id: assets[0].id, name: '口播合并.wav', kind: 'audio', audioDuration: samples.length / sampleRate,
  }
  const digest = single ? digests[0] : await contentDigest(new TextEncoder().encode(JSON.stringify(digests)))
  return { audio, samples, digest, boundaries }
}
type Source = Awaited<ReturnType<typeof readSpeechSource>>

export async function completeRecording(source: Source) {
  return source.audio.dataUrl ? source.audio : { ...source.audio, dataUrl: await waveUrl(source.samples) }
}

const clock = (ms: number) => {
  const tenths = Math.round(ms / 100)
  return Math.floor(tenths / 600) + ':' + String(Math.floor(tenths / 10) % 60).padStart(2, '0') + '.' + tenths % 10
}

function timing(ends: number[], index: number, durations: string[]) {
  const start = ends[index - 1] || 0, end = ends[index]
  const duration = durations.map(Number).filter(n => n * 1000 >= end - start).sort((a, b) => a - b)[0]
    ?? Math.max(4, Math.ceil((end - start) / 1000))
  return { duration, title: `第 ${index + 1} 段 · ${clock(start)} – ${clock(end)}` }
}

export function planSpeech(run: AgentRun, request: { images: AgentAsset[]; voices: AgentAsset[]; context: string },
  source: Source, model: AgentModel, models: AgentModel[], roles: SpeechImageRole[]) {
  const maxMs = videoAudioLimit(model.config!) * 1000
  const { images, context } = request
  const options = modelSettings(model.config)
  const total = Math.round(source.samples.length * 1000 / sampleRate)
  const ends = speechCuts(source.samples, sampleRate, maxMs, source.boundaries)
  if (total < 2000) throw new Error(run.voiceOver ? '合成的配音不足 2 秒，请加长朗读文案。' : '口播录音不能短于 2 秒，请更换录音。')
  const ratio = [...context.matchAll(/\b(16|9|1|3|4|21)\s*[:：]\s*(16|9|1|3|4)\b/g)].map(m => m[1] + ':' + m[2]).at(-1)
    || (/竖屏|竖版/.test(context) ? '9:16' : '16:9')
  const resolution = context.match(/\b(480|720|1080)p/i)?.[0]?.toLowerCase() || options.resolutions[0]
  if (options.ratios.length && !options.ratios.includes(ratio)) throw new Error('所选视频模型不支持该比例，请调整画面比例。')
  if (resolution && options.resolutions.length && !options.resolutions.includes(resolution)) throw new Error('所选视频模型不支持该分辨率。')
  if (!validImageRoles(roles, images.length)) throw new Error('请确认一张讲者图和至多一张背景图。')
  if (images.length + Number(ends.length > 1) > imageLimit(model))
    throw new Error(ends.length > 1 ? '多段口播需为上一段尾帧预留一张参考图，请减少素材或更换模型。' : '参考图过多，请减少素材或更换模型。')
  const labels = roles.map((role, i) => role === 'speaker' ? `以图${i + 1}为唯一讲者身份参考。`
    : role === 'background' ? `仅使用图${i + 1}的背景，忽略其中的人物。` : `图${i + 1}仅作风格参考。`).join('')
  if (images.length > 1) run.messages.push(labels)
  const videos: AgentStep[] = ends.map((_, i) => {
    const { duration, title } = timing(ends, i, options.durations)
    return {
      tool: 'create_video', id: 'speech-' + i, model: model.model, state: 'planned', outputs: [], inputSteps: [],
      title,
      prompt: `单人口播连续镜头，第 ${i + 1} 段，共 ${ends.length} 段。${labels}以原始人物图为准，保持五官、发丝和衣着细节清晰。保持人物、服装、光线和背景一致，固定机位，正视镜头，自然眨眼和小幅手势，全程出镜，不切镜头，不加字幕、配乐或转场。音频1是本段完整口播，只播放一次，严格按原速、停顿和发音同步口型，开口前闭嘴自然呼吸，保持动作连贯，听到首个音节才开口，讲完闭口保持自然姿态。\n画面要求：${speechPromptText(context).slice(0, 1600)}`,
      assetIds: [...images.map(image => image.id), source.audio.id],
      parameters: { ratio, ...(resolution ? { resolution } : {}), duration },
    }
  })
  const count = videos.length
  const audioBytes = source.audio.dataUrl ? source.audio.dataUrl.length * 3 / 4 : 44 + source.samples.length * 2
  const transcriber = count > 1 && !/不(?:要|用)?转(?:录|写)/.test(context)
    ? models.find(m => m.tool === 'transcribe_audio' && !m.disabledReason &&
        (!run.pinnedModel?.startsWith('transcribe_audio:') || m.key === run.pinnedModel) &&
        (m.capabilities.convertToMonoWav ? 44 + source.samples.length * 2 : audioBytes) <= (m.capabilities.maxUploadMB || 20) * 1024 * 1024 &&
        (!m.capabilities.convertToMonoWav || total <= (m.capabilities.maxDuration || 480) * 1000) &&
        (!m.capabilities.maxDuration || m.capabilities.maxDuration * 1000 >= total))
    : undefined
  const audioIds = request.voices.map(asset => asset.id)
  run.speech = { audioId: source.audio.id, audioIds, digest: source.digest, ends, maxMs }
  if (audioIds.length > 1 && !run.voiceOver) run.messages.push(`按以下顺序连续播放 ${audioIds.length} 段原声，保留各段停顿。\n${request.voices.map(asset => asset.name).join(' → ')}`)
  if (transcriber) run.steps.push({
    tool: 'transcribe_audio', id: 'speech-asr', title: '识别句子并微调切点', model: transcriber.model,
    assetIds: [source.audio.id], prompt: '转录口播录音，辅助判断句子边界', parameters: {}, state: 'planned', inputSteps: [], outputs: [],
  })
  run.steps.push(...videos)
  const plan = count === 1 ? '一次生成即可。'
    : `已按停顿规划为 ${count} 段。${transcriber ? '确认后会先识别语句，微调切点。' : ''}每段沿用原人物图，后续片段用上一段尾帧作为起始画面参考。`
  run.messages.push(`${run.voiceOver ? '配音' : '录音'}约 ${speechSeconds(ends)} 秒，${plan}合成时会比对发音和停顿，调整画面节奏，保留完整${run.voiceOver ? '配音' : '原声'}。`)
}

export function refineSpeech(run: AgentRun, model: AgentModel, source: Source) {
  const speech = run.speech!
  const videos = videoSteps(run)
  const transcript = run.steps.find(step => step.tool === 'transcribe_audio')?.outputs[0]
  if (!transcript || videos.some(step => step.state !== 'planned')) return
  const hints = sentenceBreaks(speech.ends.at(-1)!, transcript.text, transcript.sentenceEndsMs)
  if (!hints.length) return
  const cuts = speechCuts(source.samples, sampleRate, speech.maxMs, [...source.boundaries, ...hints])
  if (cuts.length !== videos.length) throw new Error('录音时长和原方案不一致，请重新规划。')
  speech.ends = cuts
  const durations = modelSettings(model.config).durations
  videos.forEach((step, index) => {
    const { duration, title } = timing(cuts, index, durations)
    step.title = title
    step.parameters.duration = duration
  })
}

export async function checkSpeechReady(token: string, signal: AbortSignal, ends: number[]) {
  const result = await agentJson(api + 'ready', token, undefined, signal)
  if (!result?.ready) throw new Error('自动拼接服务暂不可用，尚未提交视频任务。')
  if (ends.length > (result.maxClips ?? 6) || ends.at(-1)! > (result.maxDurationMs ?? 180000))
    throw new Error('当前合成服务尚不支持这段长口播，已暂停视频生成。')
}

function clip(run: AgentRun, index: number) {
  const ends = run.speech!.ends
  const id = Number(videoSteps(run)[index]?.task?.id)
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('缺少已生成片段的任务编号')
  return { id, durationMs: ends[index] - (ends[index - 1] || 0) }
}

export async function sliceSpeech(run: AgentRun, step: AgentStep, source: Source) {
  const index = videoSteps(run).indexOf(step)
  const ends = run.speech!.ends
  const start = ends[index - 1] || 0, end = ends[index]
  const channel = source.samples.subarray(start * samplesPerMs, end * samplesPerMs)
  const dataUrl = await waveUrl(channel)
  return { ...source.audio, dataUrl, audioDuration: (end - start) / 1000 }
}

export class SpeechFrameError extends Error {}

export async function attachSpeechFrame(run: AgentRun, step: AgentStep, model: AgentModel,
  prepared: PreparedTool, token: string, signal: AbortSignal) {
  const index = videoSteps(run).indexOf(step)
  const body = prepared.body
  if (!index) return
  if (!Array.isArray(body?.images) || !body.images.length || body.images.length >= imageLimit(model))
    throw new Error('缺少人物图或没有可用的尾帧参考位，已停止生成。')
  try {
    const { image } = await agentJson(api + 'frame', token, clip(run, index - 1), signal)
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(image)) throw new Error()
    body.images.push(image)
    const prompt = step.prompt + `\n图${body.images.length}是上一段尾帧，本段首帧严格承接该画面。对齐人物大小、头顶留白、眼线、表情、手势和光线，沿用相同机位和背景，禁止推拉或重新构图。尾帧仅用于衔接，不沿用模糊和压缩痕迹。`
    body.user_prompt = body.cnPrompt = body.enPrompt = prepared.prompt = prompt
  } catch {
    signal.throwIfAborted()
    throw new SpeechFrameError(`无法读取第 ${index} 段尾帧，已暂停。第 ${index + 1} 段尚未提交，继续时会重新读取尾帧。`)
  }
}

function waitForRender(signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve() }, 3000)
    function stop() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', stop, { once: true })
  })
}

export async function composeSpeech(run: AgentRun, source: Source, token: string, signal: AbortSignal) {
  const videos = videoSteps(run)
  const preview = run.speech!.previewOnly
  const clips = preview ? [clip(run, 0)] : videos.map((_, i) => clip(run, i))
  const audioData = (preview ? await sliceSpeech(run, videos[0], source) : await completeRecording(source)).dataUrl
  const deferred = clips.length > 6 || clips.reduce((sum, c) => sum + c.durationMs, 0) > 120000
  let response = await agentJson(api + 'compose', token, { clips, audioData, preview, ...(deferred ? { deferred } : {}) },
    AbortSignal.any([signal, AbortSignal.timeout(300000)]))
  while (response?.pending && response.job) {
    await waitForRender(signal)
    response = await agentJson(api + 'status', token, { job: response.job },
      AbortSignal.any([signal, AbortSignal.timeout(30000)]))
  }
  const url = safeMediaUrl(response.url)
  if (!url) throw new Error('未收到合成视频，请继续重试拼接。')
  const title = preview ? '首段预览 · ' + speechSeconds([clips[0].durationMs]) : '口播成片 · ' + speechSeconds(run.speech!.ends)
  const timing = Array.isArray(response.timing) ? response.timing : []
  const unchecked = clips.map((_, i) => ['matched', 'retimed'].includes(timing[i]) ? 0 : i + 1).filter(Boolean)
  let note = unchecked.length
    ? `第 ${unchecked.join('、')} 段未能可靠匹配发音，保留了原画面节奏，请检查口型。`
    : timing.includes('retimed') ? '已按原声的发音和停顿校准画面节奏，请检查口型。' : '画面配音与原声节奏接近，已保留画面原速。'
  if (clips.length > 1 && Array.isArray(response.joined)) {
    const joined = response.joined.filter(Boolean).length
    if (joined) note += `已在 ${joined} 处停顿用首尾帧平滑衔接。`
    if (joined < clips.length - 1) note += `有 ${clips.length - 1 - joined} 处未能安全补帧，已保留直接切换。`
  }
  return { asset: makeOutput('video', title + ' 秒', videos[0].model, { url }), note, timingVersion: response.timingVersion }
}
