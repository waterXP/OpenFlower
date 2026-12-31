import { execFileSync, spawnSync } from 'node:child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import axios from 'axios';
import { kmContext } from '../auth/km-models';
import { kmSpeechInput } from './km-audio';
import { AudioModelService } from './audioModel.service';
import { readPrivateAudio } from './privateMedia';
import { pcmToWav } from './audioProvider.client';

jest.mock('axios');
const post = axios.post as jest.Mock;
const tts = 'seed-tts-2.0', asr = 'muse-voice-transcribe-1.0';
const req = { user: { id: 7, km: true } } as any;
const wave = () => pcmToWav(Buffer.alloc(4800));
const audioData = (buffer = wave()) => 'data:audio/wav;base64,' + buffer.toString('base64');

function setup(rows: any[] = [], voices?: any) {
  const models = [
    { id: tts, type: 'speech', systemCode: 'model-info' }, { id: tts, type: 'audio', systemCode: 'model-info' },
    { id: asr, type: 'audio', systemCode: 'model-api' }, { id: 'seed-audio-1.0', type: 'audio', systemCode: 'model-info' },
  ];
  const modelKey = jest.fn().mockResolvedValue('fixture-secret');
  const scope = { jti: 'login', owner: 7, gateway: { modelKey, read: jest.fn(async () => ({ models })) } as any };
  let row: any;
  const generations: any = {
    save: jest.fn(async data => row = { ...data, id: 9 }),
    update: jest.fn(async (_, changes) => { Object.assign(row, changes); return { affected: 1 }; }),
    findOne: async () => row,
    existsBy: jest.fn().mockResolvedValue(false),
  };
  const config = { getConfigs: jest.fn() };
  const upload = { uploadBufferByConfiguredStorage: jest.fn(async () => ({ url: '/fixture.wav' })) };
  const balance = { validateBalanceForUser: jest.fn() };
  const settlement = { charge: jest.fn(), refundFailed: jest.fn() };
  const service = new AudioModelService({ find: async () => rows } as any, generations, config as any,
    upload as any, balance as any, voices, settlement as any);
  return { scope, modelKey, service, generations, config, upload, balance, settlement };
}

beforeEach(() => post.mockReset());

it('follows the shared audio order even with reversed grants and local sort values', async () => {
  const { service, scope } = setup([
    { model: tts, mode: 'tts', enabled: 1, visible: 1, sort: 10 },
    { model: asr, mode: 'asr', enabled: 1, visible: 1, sort: 1 },
  ]);
  (await scope.gateway.read()).models.reverse();
  await kmContext.run(scope, async () => {
    expect(await service.list()).toMatchObject([
      { model: tts, displayName: '豆包语音合成 2.0' },
      { model: 'seed-audio-1.0', displayName: '豆包参考音色 1.0', mode: 'voice_clone' },
      { model: asr, displayName: 'Muse 语音识别 1.0' },
    ]);
  });
});

it('intersects local availability and KM grants without exposing unrelated audio or local TTS keys', async () => {
  const { service, scope, modelKey } = setup([
    { model: 'seed-audio-1.0', mode: 'voice_clone', visible: 0, enabled: 1 },
    { model: tts, mode: 'tts', visible: 0, enabled: 1 },
    { model: 'local', mode: 'tts', visible: 1, enabled: 1, price: 2 },
  ]);
  await kmContext.run(scope, async () => {
    expect(await service.list()).toMatchObject([{ model: asr, mode: 'asr', billingSource: 'ai_paas' }]);
    expect(await service.list('tts')).toEqual([]);
    expect(await service.list(undefined, true)).toHaveLength(3);
    for (const model of [tts, asr, 'local', 'seed-audio-1.0']) {
      await expect(service.generate(req, { model, text: 'hello' })).rejects.toThrow('未授权');
    }
    await expect(service.generate(req, { model: 'seed-audio-1.0', mode: 'voice_clone', text: '你好', referenceAudioData: audioData() })).rejects.toThrow('未授权');
    expect(modelKey).not.toHaveBeenCalled();
  });
});

it('only passes speed when the selected model explicitly configures it', () => {
  const caps = { voices: ['test-voice'], defaultVoice: 'test-voice', defaultFormat: 'wav' };
  const input = { text: '试音', speed: 1.8 };
  expect(kmSpeechInput(input, caps)).toEqual({ text: '试音', voice: 'test-voice', format: 'wav' });
  const adjustable = { ...caps, options: { speed: { default: 1.1 } } };
  expect(kmSpeechInput(input, adjustable).speed).toBe(1.8);
  expect(kmSpeechInput({ text: '试音' }, adjustable).speed).toBe(1.1);
  expect(kmSpeechInput(input, { ...caps, controls: ['speed'] }).speed).toBe(1.8);
  expect(kmSpeechInput(input, { ...caps, controls: ['speed'], options: { speed: false } })).not.toHaveProperty('speed');
});

it('discards stale speed on Seed 1.0 before validation, recording and synthesis', async () => {
  const { service, scope } = setup();
  const model = 'seed-tts-1.0';
  await kmContext.run(scope, async () => {
    const [current] = await service.list('tts');
    jest.spyOn(service, 'list').mockResolvedValue([{ ...current, model }]);
    jest.spyOn(service, 'resolveProviderCredential').mockResolvedValue({
      baseUrl: 'https://fixture.invalid', apiKey: 'fixture', scope: 'km:7', km: true,
    });
    post.mockResolvedValue({ data: wave() });
    const result = await service.generate(req, { model, text: '试音', speed: 5 });
    expect(post.mock.calls[0][1]).not.toHaveProperty('speed');
    expect(post.mock.calls[0][1]).not.toHaveProperty('req_params');
    expect(result.requestMetadata).not.toHaveProperty('speed');
  });
});

it('uses the authenticated KM speech channel and saves a seekable WAV without local billing', async () => {
  const { service, scope, upload, balance, config, settlement } = setup([
    { model: tts, mode: 'tts', visible: 1, enabled: 1, price: 7, capabilities: { protocol: 'mimo_chat_tts' } },
  ]);
  const audio = wave();
  audio.writeUInt32LE(0xffffffff, 4);
  audio.writeUInt32LE(0xffffffff, 40);
  post.mockResolvedValue({ data: audio });
  const result = await kmContext.run(scope, () => service.generate(req, { model: tts, text: '  你好  ', speed: 1.2,
    apiKey: 'malicious', baseUrl: 'https://other.invalid', stream: true, instruction: 'unsupported' }));
  expect(post).toHaveBeenCalledWith('https://model-info.forwe.store/v1/audio/speech',
    { model: tts, input: '你好', voice: 'zh_female_vv_uranus_bigtts', response_format: 'wav', req_params: { audio_params: { speech_rate: 20 } } },
    expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer fixture-secret' }), maxRedirects: 0 }));
  expect(upload.uploadBufferByConfiguredStorage).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 7, buffer: wave() }));
  expect(result).toMatchObject({ status: 2, audioUrl: '/fixture.wav', requestMetadata: { voiceLabel: 'Vivi · 女声', speed: 1.2, price: 0, billingSource: 'ai_paas' } });
  expect(JSON.stringify(result)).not.toMatch(/malicious|fixture-secret|credentialScope/);
  expect(balance.validateBalanceForUser).not.toHaveBeenCalled();
  expect(config.getConfigs).not.toHaveBeenCalled();
  expect(settlement.charge).not.toHaveBeenCalled();
});

it.each([{ text: '转写文本' }, { transcript: '转写文本', audioDurationMs: 3000 }])('posts only the WAV and model, accepts transcription %j', async data => {
  const { service, scope, balance } = setup();
  post.mockResolvedValue({ data });
  const result = await kmContext.run(scope, () => service.transcribe(req, { model: asr, audioData: audioData(), task: 'translate', prompt: 'ignore' }));
  expect(post.mock.calls[0][0]).toBe('https://model-api.forwe.store/v1/audio/transcriptions');
  const form = post.mock.calls[0][1].getBuffer();
  expect(form.includes(asr)).toBe(true);
  expect(form.includes(wave())).toBe(true);
  expect(form.includes('ignore')).toBe(false);
  expect(result).toMatchObject({ text: '转写文本', status: 2, requestMetadata: { inputAudio: { format: 'wav', bytes: wave().length } } });
  expect(JSON.stringify(result)).not.toContain('base64');
  expect(balance.validateBalanceForUser).not.toHaveBeenCalled();
});

it('rejects unsupported input and mismatched owners before requesting credentials', async () => {
  const { scope, service, modelKey } = setup();
  await kmContext.run(scope, async () => {
    for (const fields of [{ text: '' }, { voice: 'unknown' }, { format: 'flac' }, { speed: 5 }]) {
      await expect(service.generate(req, { model: tts, text: 'hi', ...fields })).rejects.toThrow();
    }
    for (const data of [{ audioUrl: 'https://other.invalid' }, { audioData: audioData(Buffer.from('bad')) },
      { audioData: audioData(pcmToWav(Buffer.alloc(12), 44100, 2)) }, { audio: { buffer: wave() } }]) {
      await expect(service.transcribe(req, { model: asr, ...data })).rejects.toThrow();
    }
    await expect(service.generate({ user: { id: 8 } } as any, { model: tts, text: 'hi' })).rejects.toThrow('其他');
  });
  expect(modelKey).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

it('does not retry, charge or refund local credits when the gateway times out', async () => {
  const { scope, service, settlement } = setup();
  post.mockRejectedValue({ code: 'ECONNABORTED' });
  await expect(kmContext.run(scope, () => service.transcribe(req, { model: asr, audioData: audioData() }))).rejects.toThrow('超时');
  expect(post).toHaveBeenCalledTimes(1);
  expect(settlement.charge).not.toHaveBeenCalled();
  expect(settlement.refundFailed).not.toHaveBeenCalled();
});

it('rejects missing KM keys without falling back to platform billing', async () => {
  const { scope, service, modelKey, config, generations } = setup();
  modelKey.mockRejectedValue(new Error('缺少 KM Key'));
  await expect(kmContext.run(scope, () => service.generate(req, { model: tts, text: 'hi' }))).rejects.toThrow('缺少 KM Key');
  expect(config.getConfigs).not.toHaveBeenCalled();
  expect(generations.save).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

it.each(['wav', 'mp3'])('does not save a JSON error body as %s audio', async format => {
  const { scope, service, upload } = setup();
  post.mockResolvedValue({ data: Buffer.from('{"error":"invalid response"}') });
  await expect(kmContext.run(scope, () => service.generate(req, { model: tts, text: 'hi', format }))).rejects.toThrow('未返回有效');
  expect(upload.uploadBufferByConfiguredStorage).not.toHaveBeenCalled();
});

it('keeps local voice and chat tools out of the KM catalog and rejects direct submissions', async () => {
  const { service, scope, config, balance } = setup([{ model: 'local', mode: 'voice_clone', visible: 1, enabled: 1 }]);
  await kmContext.run(scope, async () => {
    expect((await service.list()).map(row => row.mode)).toEqual(expect.arrayContaining(['tts', 'asr']));
    expect(await service.list()).toHaveLength(3);
    expect(await service.list('voice_clone')).toMatchObject([{ model: 'seed-audio-1.0', billingSource: 'ai_paas' }]);
    await expect(service.chat(req, {})).rejects.toMatchObject({ status: 403 });
    await expect(service.createVoice(req, { mode: 'voice_design' })).rejects.toMatchObject({ status: 403 });
    await expect(service.generate(req, { mode: 'voice_clone' })).rejects.toMatchObject({ status: 403 });
    expect(config.getConfigs).not.toHaveBeenCalled();
    expect(balance.validateBalanceForUser).not.toHaveBeenCalled();
  });
});

it('uses the granted Seed Audio reference and script without exposing the sample or accepting overrides', async () => {
  const { service, scope, balance } = setup();
  post.mockResolvedValue({ data: wave() });
  const result = await kmContext.run(scope, () => service.generate(req, {
    model: 'seed-audio-1.0', mode: 'voice_clone', text: '新文案', referenceAudioData: audioData(),
    referenceAudioName: '  课程开场.mp3  ', references: [{ audio_url: 'https://other.invalid' }], voice: 'unsupported', speed: 2, text_prompt: '错误文案',
  }));
  const [url, body] = post.mock.calls[0];
  expect(url).toBe('https://model-info.forwe.store/v1/audio/speech');
  expect(body).toEqual({ model: 'seed-audio-1.0', response_format: 'wav',
    input: expect.stringMatching(/@音频1.*新文案/), text_prompt: body.input,
    references: [{ audio_data: wave().toString('base64') }], audio_config: { format: 'wav', sample_rate: 24000 } });
  expect(result).toMatchObject({ status: 2, text: '新文案', mode: 'voice_clone', requestMetadata: { voiceLabel: '课程开场.mp3', billingSource: 'ai_paas' } });
  expect(JSON.stringify(result)).not.toMatch(/other.invalid|错误文案|UklGR|fixture-secret/);
  expect(balance.validateBalanceForUser).not.toHaveBeenCalled();
});

it('rejects invalid or oversized voice references before requesting a KM credential', async () => {
  const { scope, service, modelKey } = setup();
  const base = { model: 'seed-audio-1.0', mode: 'voice_clone', text: '新文案' };
  await kmContext.run(scope, async () => {
    for (const extra of [{}, { referenceAudioData: audioData(Buffer.from('broken')) },
      { referenceAudioData: audioData(pcmToWav(Buffer.alloc(31 * 48000), 24000)) },
      { referenceAudioData: audioData(), text: ' ' }, { referenceAudioData: audioData(), text: '字'.repeat(401) }]) {
      await expect(service.generate(req, { ...base, ...extra })).rejects.toThrow();
    }
    expect(modelKey).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
});

it('accepts the listed Seed TTS voices but not arbitrary supplier IDs', async () => {
  const { service, scope } = setup();
  const [model] = await kmContext.run(scope, () => service.list('tts'));
  const caps = model.capabilities;
  expect(caps.voices.length).toBeGreaterThanOrEqual(20);
  expect(caps.voices).toEqual(Object.keys(caps.voiceLabels));
  expect(caps.voices).toContain('zh_male_shenyeboke_uranus_bigtts');
  for (const voice of caps.voices) {
    expect(kmSpeechInput({ voice, text: '试音' }, caps).voice).toBe(voice);
    expect(caps.voiceCategories[voice]).toBeTruthy();
  }
  expect(() => kmSpeechInput({ voice: 'unknown', text: '试音' }, caps)).toThrow();
});

it('stores a private KM sample without synthesis, resolves it only for its owner and deletes the bytes', async () => {
  const previous = process.env.OPENFLOWER_PRIVATE_MEDIA_DIR;
  const dir = await fs.mkdtemp(join(tmpdir(), 'km-voice-test-'));
  process.env.OPENFLOWER_PRIVATE_MEDIA_DIR = dir;
  let row: any;
  const matches = (where: any) => row && Object.entries(where).every(([k,v]) => row[k] === v);
  const voices = {
    save: jest.fn(async data => row = { ...data, id: 41 }),
    find: jest.fn(async ({ where }) => matches(where) ? [row] : []),
    findOne: jest.fn(async ({ where }) => matches(where) ? row : null),
    delete: jest.fn(async where => { if (!matches(where)) throw new Error('scope'); row = null; return { affected: 1 }; }),
  };
  const { service, scope, modelKey } = setup([], voices);
  const body = { name: '  我的旁白 ', referenceAudioData: audioData() };
  const synth = { model: 'seed-audio-1.0', mode: 'voice_clone', text: '你好', voicePresetId: 41 };
  try {
    await kmContext.run(scope, async () => {
      await expect(service.saveReferenceVoice(req, { ...body, name: ' ' })).rejects.toThrow();
      await expect(service.saveReferenceVoice(req, { ...body, referenceAudioData: 'bad' })).rejects.toThrow();
      const preset = await service.saveReferenceVoice(req, body);
      expect(preset).toMatchObject({ name: '我的旁白', localPreset: true, targetModel: synth.model, sampleUrl: expect.stringMatching(/^private-audio:7_/) });
      expect(row).toMatchObject({ userId: 7, creationVerified: true, credentialScope: 'km:7' });
      expect(await service.voices(req)).toEqual([preset]);
      expect(await fs.readdir(dir)).toHaveLength(1);
      expect(modelKey).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
      const other = { user: { id: 8, km: true } } as any;
      await kmContext.run({ ...scope, owner: 8 }, async () => {
        expect(await service.voices(other)).toEqual([]);
        await expect(service.generate(other, synth)).rejects.toThrow();
        await expect(service.deleteVoice(other, 41)).rejects.toThrow();
      });
      await expect(service.generate(req, { ...synth, referenceAudioData: audioData() })).rejects.toThrow();
      expect(post).not.toHaveBeenCalled();
      post.mockResolvedValue({ data: wave() });
      const result = await service.generate(req, { ...synth, referenceAudioName: '伪造名称' });
      expect(result.requestMetadata.voiceLabel).toBe('我的旁白');
      expect(post.mock.calls[0][1].references).toEqual([{ audio_data: wave().toString('base64') }]);
      expect(JSON.stringify(result)).not.toMatch(/UklGR|private-audio/);
      await service.deleteVoice(req, 41);
      expect(await fs.readdir(dir)).toEqual([]);
      await expect(service.generate(req, synth)).rejects.toThrow();
      expect(post).toHaveBeenCalledTimes(1);
    });
  } finally {
    if (previous === undefined) delete process.env.OPENFLOWER_PRIVATE_MEDIA_DIR;
    else process.env.OPENFLOWER_PRIVATE_MEDIA_DIR = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('keeps full uploaded recordings in private history without inference or charging', async () => {
  const previous = process.env.OPENFLOWER_PRIVATE_MEDIA_DIR;
  const dir = await fs.mkdtemp(join(tmpdir(), 'km-original-'));
  process.env.OPENFLOWER_PRIVATE_MEDIA_DIR = dir;
  const voices = { existsBy: jest.fn().mockResolvedValue(false) };
  const { service, scope, generations, modelKey, settlement } = setup([], voices);
  const bytes = pcmToWav(Buffer.alloc(48000 * 91));
  const file = { buffer: bytes, size: bytes.length, originalname: 'source.wav' } as Express.Multer.File;
  const input = { name: '完整演讲.wav', source: 'upload' };
  try {
    await kmContext.run(scope, async () => {
      await expect(service.saveRecording(req, { ...file, buffer: Buffer.from('not audio') }, input)).rejects.toThrow();
      await expect(service.saveRecording({ user: { id: 8 } } as any, file, input)).rejects.toThrow();
      expect(generations.save).not.toHaveBeenCalled();
      const audio = await service.saveRecording(req, file, input);
      expect(audio).toMatchObject({ id: 9, mode: 'recording', model: 'upload', status: 2, text: input.name, format: 'wav' });
      expect((await readPrivateAudio(audio.audioUrl, 7)).equals(bytes)).toBe(true);
      await expect(readPrivateAudio(audio.audioUrl, 8)).rejects.toThrow();
      expect(modelKey).not.toHaveBeenCalled();
      expect(settlement.charge).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
      generations.findAndCount = jest.fn().mockResolvedValue([[audio], 1]);
      const history = await service.generations(req);
      expect(generations.findAndCount.mock.calls[0][0].where.mode.value).toContain('recording');
      expect(history.rows[0]).toMatchObject({ audioUrl: audio.audioUrl, text: input.name });
      generations.delete = jest.fn().mockResolvedValue({ affected: 1 });
      await service.deleteGeneration(req, 9);
      expect(await fs.readdir(dir)).toEqual([]);

      const frame = Buffer.alloc(417);
      frame.set([0xff, 0xfb, 0x90, 0x64]);
      const mp3 = { ...file, buffer: frame, size: frame.length, originalname: 'source.mp3' };
      const track = await service.saveRecording(req, mp3, { ...input, name: '演讲.mp3' });
      expect(track.format).toBe('mp3');
      expect(await readPrivateAudio(track.audioUrl, 7)).toEqual(frame);
      await service.deleteGeneration(req, 9);

      generations.save.mockRejectedValueOnce(new Error('history write failed'));
      await expect(service.saveRecording(req, file, input)).rejects.toThrow('history write failed');
      expect(await fs.readdir(dir)).toEqual([]);
    });
  } finally {
    if (previous === undefined) delete process.env.OPENFLOWER_PRIVATE_MEDIA_DIR;
    else process.env.OPENFLOWER_PRIVATE_MEDIA_DIR = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('keeps a shared legacy file as long as its recording or its voice still exists', async () => {
  const sampleUrl = 'private-audio:7_unreadable.wav';
  const voices = { findOne: async () => ({ id: 42, sampleUrl }), delete: jest.fn(), existsBy: jest.fn().mockResolvedValue(true) };
  const { service, scope, generations } = setup([], voices);
  generations.existsBy.mockResolvedValue(true);
  generations.findOne = async () => ({ id: 9, mode: 'recording', audioUrl: sampleUrl, status: 2 });
  generations.delete = jest.fn().mockResolvedValue({ affected: 1 });
  await kmContext.run(scope, async () => {
    await service.deleteVoice(req, 42);
    expect(generations.existsBy).toHaveBeenCalledWith({ userId: 7, mode: 'recording', audioUrl: sampleUrl });
    await service.deleteGeneration(req, 9);
    expect(voices.existsBy).toHaveBeenCalledWith({ userId: 7, sampleUrl });
  });
});

const mediaTest = ['ffmpeg', 'ffprobe'].every(bin => spawnSync(bin, ['-version']).status === 0) ? it : it.skip;

function measureSpeech(input: Buffer) {
  const result = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-i', 'pipe:0',
    '-af', 'ebur128=dualmono=1:framelog=verbose:peak=true', '-f', 'null', '-'], { input });
  expect(result.status).toBe(0);
  const stats = result.stderr.toString();
  return {
    integrated: Number(/I:\s+(-?[\d.]+) LUFS/.exec(stats)?.[1]),
    peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(stats)?.[1]),
  };
}

mediaTest.each([
  { mode: 'voice_clone', format: 'wav', channels: 2, amplitude: 0.065 },
  { mode: 'tts', format: 'wav', channels: 1, amplitude: 0.42 },
  { mode: 'tts', format: 'mp3', channels: 1, amplitude: 0.08 },
])('matches the speech reference loudness for $mode $format without altering timing or re-submitting', async ({ mode, format, channels, amplitude }) => {
  const { service, scope, upload } = setup();
  const rate = 24000;
  const frames = rate * 2;
  const pcm = Buffer.alloc(frames * channels * 2);
  for (let i = 0; i < frames; i++) {
    const value = i === rate ? 0.95 : amplitude * Math.sin(2 * Math.PI * 440 * i / rate);
    for (let c = 0; c < channels; c++) pcm.writeInt16LE(Math.round(32767 * value), (i * channels + c) * 2);
  }
  const wav = pcmToWav(pcm, rate, channels);
  const source = format === 'wav' ? wav : execFileSync('ffmpeg', [
    '-nostdin', '-v', 'error', '-i', 'pipe:0', '-f', 'mp3', 'pipe:1',
  ], { input: wav });
  post.mockResolvedValue({ data: source });
  const options = mode === 'voice_clone' ? { model: 'seed-audio-1.0', referenceAudioData: audioData() } : { model: tts };
  await kmContext.run(scope, () => service.generate(req, { ...options, mode, format, text: '参考响度测试' }));
  expect(post).toHaveBeenCalledTimes(1);
  const saved = (upload.uploadBufferByConfiguredStorage as jest.Mock).mock.calls[0][0];
  expect(saved.filename).toBe('audio-9.' + format);
  const level = measureSpeech(saved.buffer);
  expect(Math.abs(level.integrated - (-16))).toBeLessThan(1);
  expect(level.peak).toBeLessThanOrEqual(-1);
  if (format === 'wav') {
    const data = saved.buffer.subarray(saved.buffer.indexOf('data') + 8);
    expect(saved.buffer.readUInt32LE(24)).toBe(rate);
    expect(saved.buffer.readUInt16LE(22)).toBe(channels);
    expect(data).toHaveLength(pcm.length);
    // The isolated loudest transient must stay at exactly one second, even with limiter lookahead.
    let peakFrame = 0;
    for (let i = 1; i < frames; i++) {
      if (Math.abs(data.readInt16LE(i * channels * 2)) > Math.abs(data.readInt16LE(peakFrame * channels * 2))) peakFrame = i;
    }
    expect(peakFrame).toBe(rate);
  } else {
    expect(['ID3', 0xff]).toContain(saved.buffer[0] === 0xff ? 0xff : saved.buffer.toString('ascii', 0, 3));
  }
});

it('preserves a paid result if local speech processing is unavailable', async () => {
  const { service, scope, upload } = setup();
  const samples = Buffer.alloc(48000);
  for (let i = 0; i < 24000; i++) samples.writeInt16LE(Math.round(4000 * Math.sin(2 * Math.PI * 440 * i / 24000)), i * 2);
  const source = pcmToWav(samples);
  post.mockResolvedValue({ data: source });
  const unavailable = jest.spyOn(fs, 'mkdtemp').mockRejectedValueOnce(new Error('Temporary storage unavailable'));
  try {
    const result = await kmContext.run(scope, () => service.generate(req, { model: tts, text: '保留源文件' }));
    expect(result.status).toBe(2);
    const saved = (upload.uploadBufferByConfiguredStorage as jest.Mock).mock.calls[0][0];
    expect(saved.buffer.equals(source)).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    unavailable.mockRestore();
  }
});
