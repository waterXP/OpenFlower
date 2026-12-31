import axios from 'axios';
import * as FormData from 'form-data';
import * as WebSocket from 'ws';
import { randomUUID } from 'crypto';
import { StringDecoder } from 'string_decoder';
import { HttpException, HttpStatus } from '@nestjs/common';
import { createPublicOnlyAgents, normalizePublicHttpTarget } from '@/common/utils/publicHttpTarget';

export interface AudioProviderCredential { baseUrl: string; apiKey: string; legacyMiMo?: boolean; km?: boolean; scope: string }
export interface AudioProviderResult {
  audio?: Buffer; audioUrl?: string; format?: string; text?: string; upstreamId?: string;
  usage?: Record<string, any>; metadata?: Record<string, any>; pending?: boolean;
}
export interface ParsedAudio { buffer: Buffer; base64: string; dataUri: string; mimeType: string; format: string }

const MIME_FORMATS: Record<string, string> = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/wave': 'wav', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
  'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/flac': 'flac', 'audio/x-flac': 'flac',
  'audio/webm': 'webm', 'audio/pcm': 'pcm', 'audio/l16': 'pcm16',
};
export function audioContentType(format: string) {
  return ({ mp3: 'audio/mpeg', wav: 'audio/wav', pcm: 'audio/pcm', pcm16: 'audio/pcm', opus: 'audio/ogg', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac' } as any)[format] || 'application/octet-stream';
}
export function parseAudioData(input: any, formats: string[] = [], maxMB = 35): ParsedAudio {
  const match = String(input || '').match(/^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/i);
  const format = match && MIME_FORMATS[match[1].toLowerCase()];
  if (!match || !format || (formats.length && !formats.includes(format))) throw new HttpException(`仅支持 ${formats.length ? formats.join('、').toUpperCase() : '有效'} 格式的音频文件`, HttpStatus.BAD_REQUEST);
  const base64 = match[2];
  if (base64.length > Math.ceil(maxMB * 1024 * 1024 * 4 / 3) + 4) throw new HttpException(`音频文件为空、编码无效或超过 ${maxMB}MB`, HttpStatus.BAD_REQUEST);
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length || buffer.toString('base64').replace(/=+$/, '') !== base64.replace(/=+$/, '') || buffer.length > maxMB * 1024 * 1024) throw new HttpException(`音频文件为空、编码无效或超过 ${maxMB}MB`, HttpStatus.BAD_REQUEST);
  return { buffer, base64, dataUri: input, mimeType: match[1], format };
}
export function mimoVoiceSample(reference: ParsedAudio): string {
  if (!reference || !['mp3', 'wav'].includes(reference.format)) throw new HttpException('MiMo 音色克隆需要 MP3 或 WAV 参考音频', HttpStatus.BAD_REQUEST);
  // MiMo requires the MIME prefix; a bare Base64 string is rejected as "Param Incorrect".
  if (reference.base64.length > 10 * 1024 * 1024) throw new HttpException('MiMo 参考音频的 Base64 编码不能超过 10MB（原文件约 7.5MB）', HttpStatus.BAD_REQUEST);
  return `data:${audioContentType(reference.format)};base64,${reference.base64}`;
}
export async function publicAudioUrl(input: any): Promise<string> {
  const raw = String(input || '').trim();
  if (raw.length > 4000) throw new HttpException('音频链接过长', HttpStatus.BAD_REQUEST);
  await normalizePublicHttpTarget(raw);
  return raw;
}
export function pcmToWav(buffer: Buffer, sampleRate = 24000, channels = 1) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(buffer.length + 36, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(buffer.length, 40);
  return Buffer.concat([header, buffer]);
}
const defined = (value: any) => value !== undefined && value !== null && value !== '';
export function normalizeAudioBody(body: any) {
  const normalized = { ...body };
  if (body.streamMode === 'sse') normalized.stream = true;
  if (body.streamMode === 'none') normalized.stream = false;
  for (const [source, target] of Object.entries({ ssml: 'enableSsml', wordTimestamps: 'wordTimestampEnabled', subtitles: 'subtitleEnable', noiseReduction: 'needNoiseReduction', volumeNormalization: 'needVolumeNormalization', preprocess: 'enablePreprocess', voicePrompt: 'description', refText: 'referenceText', audioUrl: 'referenceAudioUrl' })) {
    if (defined(body[source]) && !defined(body[target])) normalized[target] = body[source];
  }
  if (defined(body.volumeNormalization) && !defined(body.enableVolumeNormalization)) normalized.enableVolumeNormalization = body.volumeNormalization;
  return normalized;
}
export function pickAudioOptions(body: any, map: Record<string, string>) {
  const result: any = {};
  for (const [source, target] of Object.entries(map)) if (defined(body[source])) result[target] = body[source];
  return result;
}
export function providerUrl(credential: AudioProviderCredential, path: string) {
  return `${credential.baseUrl.replace(/\/$/, '').replace(/\/v1$/, '')}${path}`;
}
export function providerHeaders(credential: AudioProviderCredential) {
  return credential.legacyMiMo ? { 'api-key': credential.apiKey, 'Content-Type': 'application/json' } : { Authorization: `Bearer ${credential.apiKey}`, 'Content-Type': 'application/json' };
}

export function buildAudioTtsRequest(model: any, body: any) {
  body = normalizeAudioBody(body);
  const caps = model.capabilities || {};
  const protocol = caps.protocol;
  const text = String(body.text || body.previewText || '');
  const voice = body.voice || caps.defaultVoice || caps.voices?.[0];
  const format = body.format || caps.defaultFormat || caps.outputFormats?.[0] || 'wav';
  if (protocol === 'mimo_chat_tts') {
    const instruction = body.description || body.instruction;
    const messages: any[] = [ ...(instruction ? [{ role: 'user', content: String(instruction) }] : []), ...(text ? [{ role: 'assistant', content: text }] : []) ];
    const stream = body.stream === true || body.stream === 'sse' || body.streamMode === 'sse';
    const audio: any = { format: stream ? 'pcm16' : format };
    if (model.model.endsWith('-voiceclone')) audio.voice = mimoVoiceSample(body.referenceAudio);
    else if (!model.model.endsWith('-voicedesign')) audio.voice = voice || 'mimo_default';
    if (model.model.endsWith('-voicedesign') && defined(body.optimizeTextPreview)) audio.optimize_text_preview = body.optimizeTextPreview;
    return { path: '/v1/chat/completions', data: { model: model.model, messages, audio, stream } };
  }
  if (protocol === 'dashscope_qwen_http') {
    const input: any = { text, voice, ...pickAudioOptions(body, { language: 'language_type' }) };
    if (caps.supportsInstruction || model.model.includes('instruct')) Object.assign(input, pickAudioOptions(body, { instruction: 'instructions', optimizeInstructions: 'optimize_instructions' }));
    return { path: '/api/v1/services/aigc/multimodal-generation/generation', data: { model: model.model, input } };
  }
  if (protocol === 'dashscope_minimax') {
    const input: any = { text, voice_setting: { voice_id: voice, ...pickAudioOptions(body, { speed: 'speed', volume: 'vol', pitch: 'pitch', emotion: 'emotion' }) }, audio_setting: { format, ...(caps.defaultSampleRate ? { sample_rate: caps.defaultSampleRate } : {}), ...pickAudioOptions(body, { sampleRate: 'sample_rate', bitRate: 'bitrate', channel: 'channel' }) }, output_format: body.stream ? 'hex' : body.outputEncoding || 'hex' };
    Object.assign(input, pickAudioOptions(body, { language: 'language_boost', pronunciationDict: 'pronunciation_dict', timbreWeights: 'timbre_weights', voiceModify: 'voice_modify', latexRead: 'latex_read', textNormalization: 'text_normalization', subtitleEnable: 'subtitle_enable', watermark: 'aigc_watermark' }));
    if (body.stream) input.stream_options = { exclude_aggregated_audio: true };
    return { path: '/api/v1/services/aigc/multimodal-generation/generation', data: { model: model.model, input } };
  }
  if (protocol === 'dashscope_synthesizer' || protocol === 'dashscope_inference_ws') {
    const input: any = { text, voice, format, ...(caps.defaultSampleRate ? { sample_rate: caps.defaultSampleRate } : {}), ...pickAudioOptions(body, { sampleRate: 'sample_rate', bitRate: 'bit_rate', volume: 'volume', speed: 'rate', pitch: 'pitch', instruction: 'instruction', enableSsml: 'enable_ssml', wordTimestampEnabled: 'word_timestamp_enabled', seed: 'seed', hotFix: 'hot_fix', watermark: 'enable_aigc_tag' }) };
    if (body.language && body.language !== 'Auto' && body.language !== 'auto') input.language_hints = [body.language];
    return { path: '/api/v1/services/audio/tts/SpeechSynthesizer', data: { model: model.model, input } };
  }
  if (protocol === 'openai_speech') {
    if (model.model === 'seed-audio-1.0' && model.mode === 'voice_clone') {
      if (!body.referenceAudio?.base64) throw new HttpException('请提供音色参考', HttpStatus.BAD_REQUEST);
      const prompt = `@音频1 用自然的语气说：“${text}”全程只有清晰的人声，没有背景音乐和音效。`;
      return { path: '/v1/audio/speech', data: {
        model: model.model, input: prompt, text_prompt: prompt, response_format: 'wav',
        references: [{ audio_data: body.referenceAudio.base64 }], audio_config: { format: 'wav', sample_rate: 24000 },
      } };
    }
    const options = pickAudioOptions(body, { instruction: 'instructions' });
    if (defined(body.speed)) {
      if (model.model === 'seed-tts-2.0') {
        // Seed expects the percentage change from normal speed (0.5× → -50, 1× → 0, 2× → 100).
        options.req_params = { audio_params: { speech_rate: Math.round(Number(body.speed) * 100) - 100 } };
      } else {
        options.speed = body.speed;
      }
    }
    return { path: '/v1/audio/speech', data: { model: model.model, input: text, voice, response_format: format, ...options } };
  }
  throw new HttpException('该模型没有对应的音频合成协议', HttpStatus.BAD_REQUEST);
}

function parseJson(data: any) { try { return typeof data === 'string' || Buffer.isBuffer(data) ? JSON.parse(data.toString()) : data; } catch { return null; } }
export function parseAudioProviderResponse(data: any, protocol: string, requestedFormat = 'wav'): AudioProviderResult {
  if (Buffer.isBuffer(data)) return { audio: data, format: requestedFormat };
  const result = parseJson(data);
  if (!result || result.error || result.code || result.output?.base_resp?.status_code) throw new Error(result?.error?.message || result?.message || result?.output?.base_resp?.status_msg || '音频供应商返回无效结果');
  const message = result.choices?.[0]?.message;
  const output = result.output || {};
  const audio = message?.audio || output.audio || output.preview_audio || {};
  const response: AudioProviderResult = { format: requestedFormat, upstreamId: String(audio.id || result.id || result.request_id || output.task_id || ''), usage: result.usage || null, metadata: {}, text: typeof message?.content === 'string' ? message.content : result.text || '' };
  if (audio.data) response.audio = Buffer.from(String(audio.data), 'base64');
  else if (audio.url) response.audioUrl = String(audio.url);
  const mini = output.data?.audio;
  if (mini) {
    if (/^https?:\/\//.test(mini)) response.audioUrl = mini;
    else { if (!/^(?:[a-f\d]{2})+$/i.test(mini)) throw new Error('MiniMax 返回无效的 HEX 音频'); response.audio = Buffer.from(mini, 'hex'); }
  }
  response.metadata = { ...output, ...(result.final_text_preview ? { finalTextPreview: result.final_text_preview } : {}), ...(message?.audio?.final_text_preview ? { finalTextPreview: message.audio.final_text_preview } : {}) };
  if (!response.text && response.metadata.finalTextPreview) response.text = response.metadata.finalTextPreview;
  // Audio bytes and signed URLs have dedicated fields and must not duplicate into JSON history.
  for (const key of ['audio', 'preview_audio', 'data']) if (response.metadata[key]) response.metadata[key] = stripAudioBytes(response.metadata[key]);
  return response;
}
export function stripAudioBytes(input: any): any {
  if (Array.isArray(input)) return input.map(stripAudioBytes);
  if (!input || typeof input !== 'object') return input;
  const result: any = {};
  for (const [key, value] of Object.entries(input)) {
    if ((key === 'data' || key === 'audio') && typeof value === 'string' && !/^https?:\/\//.test(value)) continue;
    result[key] = stripAudioBytes(value);
  }
  return result;
}

export async function readAudioSse(stream: any, protocol: string, format: string): Promise<AudioProviderResult> {
  const chunks: Buffer[] = [];
  const sentences: any[] = [];
  const decoder = new StringDecoder('utf8');
  let pending = '', text = '', latest: any = {}, usage: any = null, totalBytes = 0;
  const append = (chunk: Buffer) => { totalBytes += chunk.length; if (totalBytes > 80 * 1024 * 1024) throw new Error('音频结果超过大小限制'); chunks.push(chunk); };
  const event = (data: string) => {
    if (!data || data === '[DONE]') return;
    const value = parseJson(data); if (!value) return;
    if (value.error || value.code || value.output?.base_resp?.status_code) throw new Error(value.error?.message || value.message || value.output?.base_resp?.status_msg || '音频流处理失败');
    latest = value;
    if (value.usage) usage = value.usage;
    const delta = value.choices?.[0]?.delta;
    text += typeof delta?.content === 'string' ? delta.content : '';
    const base64 = delta?.audio?.data || value.output?.audio?.data;
    if (base64) append(Buffer.from(String(base64), 'base64'));
    const hex = value.output?.data?.audio;
    if (hex) { if (!/^(?:[a-f\d]{2})+$/i.test(hex)) throw new Error('MiniMax 返回无效的 HEX 音频'); append(Buffer.from(hex, 'hex')); }
    if (value.output?.sentence) sentences.push(value.output.sentence);
  };
  for await (const chunk of stream) {
    pending = `${pending}${decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))}`.replace(/\r\n/g, '\n');
    if (pending.length > 40 * 1024 * 1024) throw new Error('音频流单个事件超过大小限制');
    let boundary: number;
    while ((boundary = pending.indexOf('\n\n')) >= 0) {
      const block = pending.slice(0, boundary); pending = pending.slice(boundary + 2);
      event(block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n'));
    }
  }
  pending += decoder.end();
  if (pending.trim()) event(pending.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n'));
  const result = parseAudioProviderResponse(latest, protocol, format);
  return { ...result, ...(chunks.length ? { audio: Buffer.concat(chunks), audioUrl: undefined } : {}), text: text || result.text, usage: usage || result.usage, metadata: { ...(result.metadata || {}), ...(sentences.length ? { sentences } : {}) } };
}

export class AudioProviderClient {
  async synthesize(model: any, body: any, credential: AudioProviderCredential): Promise<AudioProviderResult> {
    body = normalizeAudioBody(body);
    const protocol = model.capabilities?.protocol || (model.model.startsWith('mimo-') ? 'mimo_chat_tts' : '');
    model = { ...model, capabilities: { ...model.capabilities, protocol } };
    if (protocol === 'dashscope_tts_realtime') return this.ttsRealtime(model, body, credential);
    if (protocol === 'dashscope_inference_ws' || (protocol === 'dashscope_synthesizer' && (body.streamMode === 'websocket' || body.stream === 'websocket'))) return this.inference(model, body, credential);
    const wire = buildAudioTtsRequest(model, body);
    const isSse = body.stream === true || body.stream === 'sse' || body.streamMode === 'sse' || (protocol === 'dashscope_synthesizer' && body.wordTimestampEnabled === true);
    const headers: any = providerHeaders(credential);
    if (isSse && protocol.startsWith('dashscope_')) headers['X-DashScope-SSE'] = 'enable';
    const response = await axios.post(providerUrl(credential, wire.path), wire.data, { headers, timeout: 180000, maxRedirects: 0, ...(credential.km ? { maxContentLength: 80 * 1024 * 1024 } : {}), responseType: isSse ? 'stream' : protocol === 'openai_speech' ? 'arraybuffer' : 'json' });
    const format = body.format || model.capabilities.defaultFormat || 'wav';
    const result = isSse ? await readAudioSse(response.data, protocol, format) : parseAudioProviderResponse(protocol === 'openai_speech' ? Buffer.from(response.data) : response.data, protocol, format);
    if (wire.data.input?.sample_rate || wire.data.input?.audio_setting?.sample_rate) result.metadata = { ...result.metadata, sampleRate: result.metadata?.sampleRate || result.metadata?.sample_rate || result.metadata?.audio?.sample_rate || wire.data.input.sample_rate || wire.data.input.audio_setting.sample_rate };
    if (isSse && protocol === 'dashscope_qwen_http' && result.audio) { result.audio = pcmToWav(result.audio, 24000); result.format = 'wav'; }
    if (isSse && protocol === 'mimo_chat_tts') { result.format = 'pcm16'; result.metadata = { ...(result.metadata || {}), sampleRate: 24000, channels: 1, bitDepth: 16 }; }
    return result;
  }

  async transcribe(model: any, body: any, credential: AudioProviderCredential): Promise<AudioProviderResult> {
    const protocol = model.capabilities?.protocol || 'mimo_chat_asr';
    if (protocol === 'mimo_chat_asr') {
      const audio = body.audio as ParsedAudio;
      const response = await axios.post(providerUrl(credential, '/v1/chat/completions'), { model: model.model, messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: audio.dataUri, format: audio.format } }] }], asr_options: { language: body.language || 'auto' }, stream: !!body.stream }, { headers: providerHeaders(credential), timeout: 180000, maxRedirects: 0, ...(body.stream ? { responseType: 'stream' as const } : {}) });
      return body.stream ? readAudioSse(response.data, protocol, '') : parseAudioProviderResponse(response.data, protocol, audio.format);
    }
    if (protocol === 'openai_transcription') {
      const form = new FormData(); form.append('model', model.model); form.append('file', body.audio.buffer, { filename: `input.${body.audio.format}`, contentType: body.audio.mimeType });
      for (const [source, target] of Object.entries({ language: 'language', responseFormat: 'response_format', prompt: 'prompt', temperature: 'temperature' })) if (defined(body[source])) form.append(target, String(body[source]));
      for (const granularity of body.timestamps || []) form.append('timestamp_granularities[]', granularity);
      const path = body.task === 'translate' ? '/v1/audio/translations' : '/v1/audio/transcriptions';
      const response = await axios.post(providerUrl(credential, path), form, { headers: { Authorization: `Bearer ${credential.apiKey}`, ...form.getHeaders() }, timeout: 180000, maxRedirects: 0 });
      if (credential.km) {
        const data = response.data;
        const text = typeof data === 'string' ? data : data?.text ?? data?.transcript;
        if (data?.error || typeof text !== 'string' || !text.trim() || /^\s*</.test(text)) throw new Error('未识别到有效语音，请检查音频或稍后再试');
        const duration = data?.duration ?? (data?.audioDurationMs && data.audioDurationMs / 1000);
        return { text: text.trim(), format: body.audio.format, usage: data?.usage,
          metadata: { duration, language: data?.language, segments: data?.segments } };
      }
      return { text: typeof response.data === 'string' ? response.data : response.data.text, usage: response.data.usage, metadata: stripAudioBytes(response.data), format: body.audio.format };
    }
    if (protocol === 'dashscope_asr_async') {
      const response = await axios.post(providerUrl(credential, '/api/v1/services/audio/asr/transcription'), { model: model.model, input: { file_urls: [body.audioUrl] }, parameters: pickAudioOptions(body, { language: 'language_hints', vocabularyId: 'vocabulary_id', diarization: 'diarization_enabled', channelId: 'channel_id' }) }, { headers: { ...providerHeaders(credential), 'X-DashScope-Async': 'enable' }, timeout: 30000, maxRedirects: 0 });
      const output = response.data?.output;
      if (!output?.task_id) throw new Error(response.data?.message || '供应商未返回识别任务 ID');
      return { pending: true, upstreamId: output.task_id, metadata: stripAudioBytes(output), usage: response.data?.usage };
    }
    throw new HttpException('该模型没有对应的语音识别协议', HttpStatus.BAD_REQUEST);
  }

  async getTranscriptionTask(taskId: string, credential: AudioProviderCredential) {
    const response = await axios.get(providerUrl(credential, `/api/v1/tasks/${encodeURIComponent(taskId)}`), { headers: providerHeaders(credential), timeout: 30000, maxRedirects: 0 });
    const output = response.data?.output;
    if (response.data?.code || ['FAILED', 'CANCELED'].includes(output?.task_status)) { const error: any = new Error(response.data?.message || output?.message || '语音识别任务失败'); error.terminal = true; throw error; }
    if (output?.task_status !== 'SUCCEEDED') return { pending: true, metadata: output, usage: response.data?.usage };
    const transcripts: any[] = [];
    for (const result of output.results || []) {
      if (result.transcription_url) {
        const url = await publicAudioUrl(result.transcription_url);
        const item = await axios.get(url, { ...createPublicOnlyAgents(), timeout: 30000, maxRedirects: 0, maxContentLength: 20 * 1024 * 1024 });
        transcripts.push(item.data);
      }
    }
    return { text: transcripts.flatMap(item => item.transcripts || []).map(item => item.text || '').join('\n'), metadata: { ...output, transcripts }, usage: response.data?.usage };
  }

  async createVoice(model: any, body: any, credential: AudioProviderCredential): Promise<AudioProviderResult & { voiceId?: string }> {
    body = normalizeAudioBody(body);
    const protocol = model.capabilities?.protocol;
    if (protocol === 'mimo_chat_tts') return this.synthesize(model, { ...body, text: body.previewText || body.text, instruction: body.description || body.instruction }, credential);
    let input: any, path = '/api/v1/services/audio/tts/customization';
    if (protocol === 'dashscope_minimax') {
      path = '/api/v1/services/aigc/multimodal-generation/generation';
      input = { action: 'voice_clone', voice_id: body.preferredName || body.name, audio_url: body.referenceAudioUrl, text: body.previewText || body.text, ...pickAudioOptions(body, { needNoiseReduction: 'need_noise_reduction', needVolumeNormalization: 'need_volume_normalization', clonePrompt: 'clone_prompt', language: 'language_boost', watermark: 'aigc_watermark' }) };
    } else if (model.model === 'voice-enrollment') {
      input = { action: 'create_voice', target_model: body.targetModel, prefix: body.prefix, ...pickAudioOptions(body, { referenceAudioUrl: 'url', enablePreprocess: 'enable_preprocess', maxPromptAudioLength: 'max_prompt_audio_length', description: 'voice_prompt', previewText: 'preview_text' }) };
      if (body.language && !['auto', 'Auto'].includes(body.language)) input.language_hints = [body.language];
      if (defined(body.enableVolumeNormalization)) input.enable_volume_normalization = String(body.enableVolumeNormalization);
    } else if (model.model === 'qwen-voice-enrollment') {
      input = { action: 'create', target_model: body.targetModel, preferred_name: body.preferredName || body.name, audio: { data: body.referenceAudio?.dataUri || body.referenceAudioUrl }, ...pickAudioOptions(body, { referenceText: 'text', language: 'language' }) };
    } else if (model.model === 'qwen-voice-design') {
      input = { action: 'create', target_model: body.targetModel, preferred_name: body.preferredName || body.name, voice_prompt: body.description, preview_text: body.previewText };
    } else throw new HttpException('该模型没有对应的音色定制协议', HttpStatus.BAD_REQUEST);
    const parameters = pickAudioOptions(body, { sampleRate: 'sample_rate', format: 'response_format' });
    const response = await axios.post(providerUrl(credential, path), { model: model.model, input, ...(Object.keys(parameters).length ? { parameters } : {}) }, { headers: providerHeaders(credential), timeout: 180000, maxRedirects: 0 });
    const result = parseAudioProviderResponse(response.data, protocol, body.format || 'wav');
    const output = response.data?.output || {};
    result.audioUrl = result.audioUrl || (typeof output.demo_audio === 'string' ? output.demo_audio : output.demo_audio?.url);
    return { ...result, voiceId: output.voice_id || output.voice || (protocol === 'dashscope_minimax' ? input.voice_id : undefined) };
  }

  async manageVoice(modelName: string, action: string, voiceId: string, credential: AudioProviderCredential, body: any = {}) {
    const input = modelName === 'voice-enrollment' ? { action: `${action}_voice`, voice_id: voiceId, ...pickAudioOptions(body, { referenceAudioUrl: 'url' }) } : { action, voice: voiceId };
    const response = await axios.post(providerUrl(credential, '/api/v1/services/audio/tts/customization'), { model: modelName, input }, { headers: providerHeaders(credential), timeout: 30000, maxRedirects: 0 });
    if (response.data?.code || response.data?.error) throw new Error(response.data?.message || response.data?.error?.message || '音色管理失败');
    return response.data;
  }

  async listVoices(model: any, body: any, credential: AudioProviderCredential) {
    const input: any = { action: model.model === 'voice-enrollment' ? 'list_voice' : 'list', page_index: Math.max(0, Number(body.pageIndex) || 0), page_size: Math.min(100, Math.max(1, Number(body.pageSize) || 20)) };
    if (model.model === 'voice-enrollment' && body.prefix) input.prefix = body.prefix;
    const response = await axios.post(providerUrl(credential, '/api/v1/services/audio/tts/customization'), { model: model.model, input }, { headers: providerHeaders(credential), timeout: 30000, maxRedirects: 0 });
    if (response.data?.code || response.data?.error) throw new Error(response.data?.message || response.data?.error?.message || '音色列表查询失败');
    return response.data;
  }

  private websocket(model: any, credential: AudioProviderCredential, path: string, drive: (event: any, send: (event: any) => void, finish: (result: AudioProviderResult) => void, binary: Buffer[]) => void): Promise<AudioProviderResult> {
    return new Promise((resolve, reject) => {
      const url = new URL(providerUrl(credential, `${path}?model=${encodeURIComponent(model.model)}`)); url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(url.toString(), { headers: { Authorization: `Bearer ${credential.apiKey}` }, handshakeTimeout: 15000, maxPayload: 40 * 1024 * 1024 });
      const binary: Buffer[] = []; let totalBytes = 0, settled = false;
      const end = (error?: Error, result?: AudioProviderResult) => { if (settled) return; settled = true; clearTimeout(timer); try { ws.close(); } catch {} error ? reject(error) : resolve(result); };
      const timer = setTimeout(() => end(new Error('实时音频任务超时')), 180000);
      const send = (value: any) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value)); };
      ws.on('open', () => { try { drive({ type: '__open__' }, send, value => end(undefined, value), binary); } catch (error) { end(error); } });
      ws.on('message', (data: any, isBinary: boolean) => {
        try {
          if (isBinary) { const chunk = Buffer.from(data); totalBytes += chunk.length; if (totalBytes > 80 * 1024 * 1024) return end(new Error('实时音频结果超过大小限制')); binary.push(chunk); return; }
          const event = parseJson(data); if (!event) return;
          if (event.type === 'error' || event.header?.event === 'task-failed') return end(new Error(event.error?.message || event.header?.error_message || event.message || '实时音频供应商错误'));
          drive(event, send, value => end(undefined, value), binary);
        } catch (error) { end(error); }
      });
      ws.on('error', (error: any) => end(error));
      ws.on('close', () => { if (!settled) end(new Error('实时音频连接在任务完成前断开')); });
    });
  }

  private inference(model: any, body: any, credential: AudioProviderCredential) {
    const wire = buildAudioTtsRequest(model, body).data;
    const { text, ...parameters } = wire.input;
    const taskId = randomUUID(); let metadata: any = { sampleRate: parameters.sample_rate }, usage: any = null;
    const make = (action: string, payload: any) => ({ header: { action, task_id: taskId, streaming: 'duplex' }, payload });
    return this.websocket(model, credential, '/api-ws/v1/inference', (event, send, finish, binary) => {
      if (event.type === '__open__') send(make('run-task', { task_group: 'audio', task: 'tts', function: 'SpeechSynthesizer', model: model.model, input: {}, parameters: { text_type: body.enableSsml ? 'SSML' : 'PlainText', ...parameters } }));
      if (event.header?.event === 'task-started') { send(make('continue-task', { input: { text } })); send(make('finish-task', { input: {} })); }
      if (event.payload?.output) metadata = { ...metadata, ...stripAudioBytes(event.payload.output) };
      if (event.payload?.usage) usage = event.payload.usage;
      if (event.header?.event === 'task-finished') finish({ audio: Buffer.concat(binary), format: parameters.format || 'mp3', upstreamId: taskId, usage, metadata: { ...metadata, sampleRate: metadata.sample_rate || metadata.sampleRate } });
    });
  }

  private ttsRealtime(model: any, body: any, credential: AudioProviderCredential) {
    const caps = model.capabilities || {};
    const format = body.format || caps.defaultFormat || 'pcm';
    const session: any = { voice: body.voice || caps.defaultVoice || caps.voices?.[0], mode: 'commit', response_format: format, sample_rate: caps.defaultSampleRate || 24000, ...pickAudioOptions(body, { language: 'language_type', sampleRate: 'sample_rate', speed: 'speech_rate', volume: 'volume', pitch: 'pitch_rate', bitRate: 'bit_rate' }) };
    if (caps.supportsInstruction) Object.assign(session, pickAudioOptions(body, { instruction: 'instructions', optimizeInstructions: 'optimize_instructions' }));
    const chunks: Buffer[] = []; let usage: any = null, upstreamId = '', totalBytes = 0; const seen = new Set<string>();
    const make = (type: string, fields: any = {}) => ({ event_id: randomUUID(), type, ...fields });
    return this.websocket(model, credential, '/api-ws/v1/realtime', (event, send, finish) => {
      if (event.type === '__open__') send(make('session.update', { session }));
      if (event.type === 'session.updated') { send(make('input_text_buffer.append', { text: body.text })); send(make('input_text_buffer.commit')); }
      if (event.type === 'response.audio.delta') { const chunk = Buffer.from(String(event.delta || ''), 'base64'); totalBytes += chunk.length; if (totalBytes > 80 * 1024 * 1024) throw new Error('实时音频结果超过大小限制'); chunks.push(chunk); }
      if (event.type === 'response.done') {
        if (event.response?.status === 'failed') throw new Error(event.response?.status_details?.error?.message || '实时语音合成失败');
        upstreamId = event.response?.id || upstreamId;
        const next = event.response?.usage;
        if (next && !seen.has(upstreamId)) {
          seen.add(upstreamId);
          if (model.model.startsWith('qwen3-')) usage = next; // cumulative characters: use final snapshot
          else { usage = usage || {}; for (const [key, value] of Object.entries(next)) usage[key] = typeof value === 'number' ? Number(usage[key] || 0) + value : value; }
        }
        send(make('session.finish'));
      }
      if (event.type === 'session.finished') finish({ audio: Buffer.concat(chunks), format, upstreamId, usage, metadata: { sampleRate: body.sampleRate || caps.defaultSampleRate || 24000, channels: 1, bitDepth: 16 } });
    });
  }

  async chat(model: any, body: any, credential: AudioProviderCredential): Promise<AudioProviderResult> {
    if (model.capabilities?.protocol === 'dashscope_omni_realtime') {
      let text = '', upstreamId = '', usage: any, totalBytes = 0; const chunks: Buffer[] = [];
      const make = (type: string, fields: any = {}) => ({ event_id: randomUUID(), type, ...fields });
      return this.websocket(model, credential, '/api-ws/v1/realtime', (event, send, finish) => {
        if (event.type === '__open__') send(make('session.update', { session: { modalities: ['text', 'audio'], voice: body.voice || 'Cherry', instructions: body.prompt || '', input_audio_format: 'pcm16', output_audio_format: 'pcm16', turn_detection: null } }));
        if (event.type === 'session.updated') {
          if (body.audio) { send(make('input_audio_buffer.append', { audio: body.audio.base64 })); send(make('input_audio_buffer.commit')); }
          else send(make('conversation.item.create', { item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: body.prompt }] } }));
          send(make('response.create', { response: { modalities: ['text', 'audio'] } }));
        }
        if (event.type === 'response.audio.delta') { const chunk = Buffer.from(event.delta, 'base64'); totalBytes += chunk.length; if (totalBytes > 80 * 1024 * 1024) throw new Error('实时音频结果超过大小限制'); chunks.push(chunk); }
        if (['response.audio_transcript.delta', 'response.text.delta'].includes(event.type)) text += event.delta || '';
        if (event.type === 'response.done') {
          if (event.response?.status === 'failed') throw new Error(event.response?.status_details?.error?.message || '音频对话失败');
          upstreamId = event.response?.id || ''; usage = event.response?.usage;
          finish({ audio: chunks.length ? pcmToWav(Buffer.concat(chunks), 24000) : undefined, format: 'wav', text, upstreamId, usage, metadata: { outputSampleRate: 24000 } });
        }
      });
    }
    const content: any[] = [];
    if (body.prompt) content.push({ type: 'text', text: body.prompt });
    if (body.audio) content.push({ type: 'input_audio', input_audio: { data: body.audio.dataUri, format: body.audio.format } });
    const response = await axios.post(providerUrl(credential, '/v1/chat/completions'), { model: model.model, messages: [{ role: 'user', content }], modalities: ['text', 'audio'], audio: { voice: body.voice || 'Cherry', format: body.format || 'wav' }, stream: false }, { headers: providerHeaders(credential), timeout: 180000, maxRedirects: 0 });
    return parseAudioProviderResponse(response.data, model.capabilities?.protocol, body.format || 'wav');
  }
}
