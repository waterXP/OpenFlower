import axios from 'axios';
import { Readable } from 'stream';
import { WebSocketServer } from 'ws';
import { AUDIO_MODEL_CATALOG, getAudioModelDescriptor } from './audioModelCatalog';
import { AudioProviderClient, buildAudioTtsRequest, parseAudioData, parseAudioProviderResponse, pcmToWav, readAudioSse, mimoVoiceSample } from './audioProvider.client';

jest.mock('axios');
const credential = { baseUrl: 'https://modelsell.example', apiKey: 'sk-test', scope: 'test' };

describe('audio provider native wire contracts', () => {
  beforeEach(() => jest.clearAllMocks());
  it.each(AUDIO_MODEL_CATALOG.filter(model => model.mode === 'tts' && !['dashscope_tts_realtime'].includes(model.protocol)))('builds exact model ID for $model', model => {
    expect(buildAudioTtsRequest(model, { text: 'hello', voice: 'user-custom-voice', format: model.capabilities.defaultFormat }).data.model).toBe(model.model);
  });
  it.each([[0.5, -50], [0.9, -10], [1, 0], [1.1, 10], [2, 100]])('converts Seed TTS 2.0 speed %s to speech_rate %s', (speed, rate) => {
    const model = { model: 'seed-tts-2.0', capabilities: { protocol: 'openai_speech' } };
    const request = buildAudioTtsRequest(model, { text: '试音', voice: 'test', format: 'mp3', speed });
    expect(request).toEqual({
      path: '/v1/audio/speech',
      data: { model: model.model, input: '试音', voice: 'test', response_format: 'mp3', req_params: { audio_params: { speech_rate: rate } } },
    });
  });
  it('keeps the standard speed and instructions for other OpenAI-compatible speech models', () => {
    const model = { model: 'other-tts', capabilities: { protocol: 'openai_speech' } };
    expect(buildAudioTtsRequest(model, { text: '试音', voice: 'test', speed: 1.5, instruction: '温柔' }).data).toEqual({
      model: model.model, input: '试音', voice: 'test', response_format: 'wav', speed: 1.5, instructions: '温柔',
    });
  });
  it('preserves native Qwen instructions and explicit false', () => {
    expect(buildAudioTtsRequest(getAudioModelDescriptor('qwen3-tts-instruct-flash', 'tts'), { text: '你好', voice: 'Cherry', language: 'Chinese', instruction: '平稳', optimizeInstructions: false }).data).toEqual({ model: 'qwen3-tts-instruct-flash', input: { text: '你好', voice: 'Cherry', language_type: 'Chinese', instructions: '平稳', optimize_instructions: false } });
  });
  it('preserves synthesizer options, seed zero and watermark false', () => {
    const body = buildAudioTtsRequest(getAudioModelDescriptor('cosyvoice-v3-flash'), { text: '<speak>你好</speak>', voice: 'longanyang', format: 'mp3', sampleRate: 24000, speed: 1, volume: 0, pitch: 1, ssml: true, wordTimestamps: true, seed: 0, watermark: false, hotFix: { replace: { A: 'B' } }, language: 'zh' }).data;
    expect(body.input).toEqual(expect.objectContaining({ enable_ssml: true, word_timestamp_enabled: true, seed: 0, enable_aigc_tag: false, volume: 0, language_hints: ['zh'], hot_fix: { replace: { A: 'B' } } }));
  });
  it('preserves MiniMax nested fields and excludes duplicate aggregated stream tail', () => {
    const body = buildAudioTtsRequest(getAudioModelDescriptor('MiniMax/speech-2.8-turbo', 'tts'), { text: '你好', voice: 'female-shaonv', format: 'mp3', stream: true, pitch: 0, subtitles: false, watermark: false, emotion: 'happy' }).data;
    expect(body.input).toEqual(expect.objectContaining({ voice_setting: { voice_id: 'female-shaonv', pitch: 0, emotion: 'happy' }, subtitle_enable: false, aigc_watermark: false, stream_options: { exclude_aggregated_audio: true }, output_format: 'hex' }));
  });
  it('applies streamMode SSE to MiniMax without re-appending an aggregated tail', () => {
    const body = buildAudioTtsRequest(getAudioModelDescriptor('MiniMax/speech-2.8-hd', 'tts'), { text: 'hello', voice: 'female-shaonv', streamMode: 'sse' }).data;
    expect(body.input.stream_options.exclude_aggregated_audio).toBe(true); expect(body.input.output_format).toBe('hex');
  });
  it('declares default PCM sample rate instead of depending on a different supplier default', () => {
    expect(buildAudioTtsRequest(getAudioModelDescriptor('MiniMax/speech-2.8-hd', 'tts'), { text: 'hello', format: 'pcm' }).data.input.audio_setting.sample_rate).toBe(24000);
    expect(buildAudioTtsRequest(getAudioModelDescriptor('cosyvoice-v1'), { text: 'hello', format: 'pcm' }).data.input.sample_rate).toBe(24000);
  });
  it('passes native synthesizer bitrate with the provider field name', () => {
    expect(buildAudioTtsRequest(getAudioModelDescriptor('cosyvoice-v3-flash'), { text: 'hello', format: 'opus', sampleRate: 12000, bitRate: 6 }).data.input).toEqual(expect.objectContaining({ sample_rate: 12000, bit_rate: 6 }));
  });
  it('decodes MiniMax hex, preserves subtitle/usage and rejects business errors', () => {
    const result = parseAudioProviderResponse({ request_id: 'r1', output: { data: { audio: '0102ff', subtitle_file: 'https://cdn.example/sub.json' }, base_resp: { status_code: 0 } }, usage: { characters: 8 } }, 'dashscope_minimax', 'mp3');
    expect(result.audio).toEqual(Buffer.from([1, 2, 255]));
    expect(result.metadata.data).toEqual({ subtitle_file: 'https://cdn.example/sub.json' });
    expect(result.usage).toEqual({ characters: 8 });
    expect(() => parseAudioProviderResponse({ output: { base_resp: { status_code: 2013, status_msg: 'voice mismatch' } } }, 'dashscope_minimax')).toThrow('voice mismatch');
  });
  it('builds MiMo clone/design rather than manufacturing persistent voice IDs', () => {
    const referenceAudio = parseAudioData(`data:audio/mpeg;base64,${Buffer.from('sample').toString('base64')}`);
    const clone = buildAudioTtsRequest(getAudioModelDescriptor('mimo-v2.5-tts-voiceclone'), { previewText: '你好', referenceAudio, format: 'wav' }).data;
    expect(clone).toEqual({ model: 'mimo-v2.5-tts-voiceclone', messages: [{ role: 'assistant', content: '你好' }], audio: { format: 'wav', voice: referenceAudio.dataUri }, stream: false });
    const design = buildAudioTtsRequest(getAudioModelDescriptor('mimo-v2.5-tts-voicedesign'), { description: '沉稳男声', optimizeTextPreview: true, format: 'wav' }).data;
    expect(design.messages).toEqual([{ role: 'user', content: '沉稳男声' }]); expect(design.audio).toEqual({ format: 'wav', optimize_text_preview: true });
  });
  it('canonicalizes MiMo WAV MIME aliases without dropping the required sample prefix', () => {
    const sample = parseAudioData(`data:audio/x-wav;base64,${Buffer.from('wav-sample').toString('base64')}`);
    const voice = buildAudioTtsRequest(getAudioModelDescriptor('mimo-v2.5-tts-voiceclone'), { text: '你好', referenceAudio: sample }).data.audio.voice;
    expect(voice).toBe(`data:audio/wav;base64,${sample.base64}`); expect(Buffer.from(voice.split(',')[1], 'base64')).toEqual(sample.buffer);
  });
  it('limits MiMo samples by encoded size rather than allowing 10MB of binary to expand past the limit', () => {
    const sample: any = { format: 'wav', base64: 'A'.repeat(10 * 1024 * 1024) };
    expect(mimoVoiceSample(sample)).toHaveLength(sample.base64.length + 'data:audio/wav;base64,'.length);
    expect(() => mimoVoiceSample({ ...sample, base64: `${sample.base64}AAAA` })).toThrow('Base64 编码不能超过 10MB');
  });
  it('reads split SSE UTF8, fragments, sentence metadata and cumulative usage once', async () => {
    const first = `data: ${JSON.stringify({ choices: [{ delta: { content: '你好', audio: { data: Buffer.from([1, 2]).toString('base64') } } }], usage: { characters: 2 } })}\r\n\r\n`;
    const second = `data: ${JSON.stringify({ output: { audio: { data: Buffer.from([3, 4]).toString('base64') }, sentence: { words: [{ text: '你', begin_time: 0 }] } }, usage: { characters: 4 } })}\r\n\r\ndata: [DONE]\r\n\r\n`;
    const buffer = Buffer.from(first + second), boundary = buffer.indexOf(Buffer.from('你')) + 1;
    const result = await readAudioSse(Readable.from([buffer.subarray(0, boundary), buffer.subarray(boundary, boundary + 1), buffer.subarray(boundary + 1)]), 'dashscope_synthesizer', 'pcm');
    expect(result.audio).toEqual(Buffer.from([1, 2, 3, 4])); expect(result.text).toBe('你好'); expect(result.usage).toEqual({ characters: 4 }); expect(result.metadata.sentences).toHaveLength(1);
  });
  it('writes playable PCM header without changing sample bytes', () => {
    const pcm = Buffer.from([0, 0, 2, 0]); const wav = pcmToWav(pcm, 16000);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF'); expect(wav.readUInt32LE(24)).toBe(16000); expect(wav.subarray(44)).toEqual(pcm);
  });
  it('creates Qwen VC with exact target, sample Data URI and transcript', async () => {
    (axios.post as jest.Mock).mockResolvedValue({ data: { request_id: 'voice-request', output: { voice: 'vc-real', target_model: 'qwen3-tts-vc-2026-01-22', fallback_mode: 'none' }, usage: { count: 1 } } });
    const referenceAudio = parseAudioData(`data:audio/wav;base64,${Buffer.from('sample').toString('base64')}`);
    const result = await new AudioProviderClient().createVoice(getAudioModelDescriptor('qwen-voice-enrollment'), { targetModel: 'qwen3-tts-vc-2026-01-22', name: 'reader', referenceAudio, referenceText: '你好', language: 'zh' }, credential);
    expect(axios.post).toHaveBeenCalledWith('https://modelsell.example/api/v1/services/audio/tts/customization', { model: 'qwen-voice-enrollment', input: { action: 'create', target_model: 'qwen3-tts-vc-2026-01-22', preferred_name: 'reader', audio: { data: referenceAudio.dataUri }, text: '你好', language: 'zh' } }, expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer sk-test' }) }));
    expect(result.voiceId).toBe('vc-real'); expect(result.metadata.fallback_mode).toBe('none');
  });
  it('creates Cosy voice with required string boolean and exact target', async () => {
    (axios.post as jest.Mock).mockResolvedValue({ data: { output: { voice_id: 'cosy-real' } } });
    await new AudioProviderClient().createVoice(getAudioModelDescriptor('voice-enrollment', 'voice_clone'), { targetModel: 'cosyvoice-v3-flash', prefix: 'studio', referenceAudioUrl: 'https://cdn.example/sample.wav', volumeNormalization: false }, credential);
    expect(axios.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ input: expect.objectContaining({ enable_volume_normalization: 'false', target_model: 'cosyvoice-v3-flash' }) }), expect.any(Object));
  });
  it('forces SSE when requesting native word timestamps and preserves zero seed', async () => {
    const event = { output: { audio: { data: Buffer.from('bytes').toString('base64') } }, usage: { characters: 2 } };
    (axios.post as jest.Mock).mockResolvedValue({ data: Readable.from([`data: ${JSON.stringify(event)}\n\n`]) });
    await new AudioProviderClient().synthesize(getAudioModelDescriptor('cosyvoice-v3-flash'), { text: 'hello', voice: 'longanyang', wordTimestamps: true, seed: 0, format: 'mp3' }, credential);
    expect(axios.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ input: expect.objectContaining({ word_timestamp_enabled: true, seed: 0 }) }), expect.objectContaining({ responseType: 'stream', headers: expect.objectContaining({ 'X-DashScope-SSE': 'enable' }) }));
  });
});

describe('native audio WebSocket integration', () => {
  let server: any, baseUrl: string;
  beforeEach(async () => {
    server = new WebSocketServer({ port: 0 });
    await new Promise<void>(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  afterEach(async () => { for (const client of server.clients) client.terminate(); await new Promise<void>(resolve => server.close(() => resolve())); });

  it('routes Qwen realtime and waits for session.finished including final audio and usage', async () => {
    const events: any[] = []; let handshake: any;
    server.on('connection', (socket: any, req: any) => {
      handshake = req;
      socket.on('message', (raw: any) => {
        const event = JSON.parse(raw.toString()); events.push(event);
        if (event.type === 'session.update') socket.send(JSON.stringify({ type: 'session.updated' }));
        if (event.type === 'input_text_buffer.commit') {
          socket.send(JSON.stringify({ type: 'response.audio.delta', delta: Buffer.from([1, 2]).toString('base64') }));
          socket.send(JSON.stringify({ type: 'response.done', response: { id: 'r1', status: 'completed', usage: { characters: 12 } } }));
        }
        if (event.type === 'session.finish') { socket.send(JSON.stringify({ type: 'response.audio.delta', delta: Buffer.from([3, 4]).toString('base64') })); socket.send(JSON.stringify({ type: 'session.finished' })); }
      });
    });
    const result = await new AudioProviderClient().synthesize(getAudioModelDescriptor('qwen3-tts-instruct-flash-realtime'), { text: 'hello', voice: 'Cherry', format: 'pcm', sampleRate: 16000, instruction: 'Warm', optimizeInstructions: false }, { ...credential, baseUrl });
    expect(handshake.url).toBe('/api-ws/v1/realtime?model=qwen3-tts-instruct-flash-realtime'); expect(handshake.headers.authorization).toBe('Bearer sk-test');
    expect(events[0].session).toEqual(expect.objectContaining({ voice: 'Cherry', mode: 'commit', response_format: 'pcm', sample_rate: 16000, instructions: 'Warm', optimize_instructions: false }));
    expect(new Set(events.map(event => event.event_id)).size).toBe(events.length); expect(result.audio).toEqual(Buffer.from([1, 2, 3, 4])); expect(result.usage).toEqual({ characters: 12 });
  });
  it('runs Cosy inference lifecycle and retains binary tail before task-finished', async () => {
    const events: any[] = [];
    server.on('connection', (socket: any) => socket.on('message', (raw: any) => {
      const event = JSON.parse(raw.toString()); events.push(event);
      if (event.header.action === 'run-task') socket.send(JSON.stringify({ header: { event: 'task-started' } }));
      if (event.header.action === 'continue-task') socket.send(Buffer.from([1, 2]));
      if (event.header.action === 'finish-task') { socket.send(Buffer.from([3, 4])); socket.send(JSON.stringify({ header: { event: 'task-finished' }, payload: { usage: { characters: 5 } } })); }
    }));
    const result = await new AudioProviderClient().synthesize(getAudioModelDescriptor('cosyvoice-v1'), { text: 'hello', voice: 'longxiaochun', format: 'mp3' }, { ...credential, baseUrl });
    expect(events.map(event => event.header.action)).toEqual(['run-task', 'continue-task', 'finish-task']); expect(events[0].payload.model).toBe('cosyvoice-v1'); expect(events[1].payload.input.text).toBe('hello'); expect(result.audio).toEqual(Buffer.from([1, 2, 3, 4])); expect(result.usage).toEqual({ characters: 5 });
  });
  it('rejects native task-failed rather than recording an incomplete success', async () => {
    server.on('connection', (socket: any) => socket.on('message', () => socket.send(JSON.stringify({ header: { event: 'task-failed', error_message: 'unknown voice' } }))));
    await expect(new AudioProviderClient().synthesize(getAudioModelDescriptor('cosyvoice-v1'), { text: 'hello' }, { ...credential, baseUrl })).rejects.toThrow('unknown voice');
  });
  it('passes native WebSocket bitrate and records the requested sample rate', async () => {
    const events: any[] = [];
    server.on('connection', (socket: any) => socket.on('message', (raw: any) => {
      const event = JSON.parse(raw.toString()); events.push(event);
      if (event.header.action === 'run-task') socket.send(JSON.stringify({ header: { event: 'task-started' } }));
      if (event.header.action === 'finish-task') { socket.send(Buffer.from('opus')); socket.send(JSON.stringify({ header: { event: 'task-finished' } })); }
    }));
    const result = await new AudioProviderClient().synthesize(getAudioModelDescriptor('cosyvoice-v3-flash'), { text: 'hello', voice: 'existing-voice', format: 'opus', sampleRate: 16000, bitRate: 510, streamMode: 'websocket' }, { ...credential, baseUrl });
    expect(events[0].payload.parameters).toEqual(expect.objectContaining({ format: 'opus', sample_rate: 16000, bit_rate: 510 })); expect(result.metadata.sampleRate).toBe(16000);
  });
});
