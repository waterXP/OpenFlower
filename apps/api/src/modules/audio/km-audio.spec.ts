import axios from 'axios';
import { kmContext } from '../auth/km-models';
import { kmSpeechInput } from './km-audio';
import { AudioModelService } from './audioModel.service';
import { pcmToWav } from './audioProvider.client';

jest.mock('axios');
const post = axios.post as jest.Mock;
const tts = 'seed-tts-2.0', asr = 'muse-voice-transcribe-1.0';
const req = { user: { id: 7, km: true } } as any;
const wave = () => pcmToWav(Buffer.alloc(4800));
const audioData = (buffer = wave()) => 'data:audio/wav;base64,' + buffer.toString('base64');

function setup(rows: any[] = []) {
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
  };
  const config = { getConfigs: jest.fn() };
  const upload = { uploadBufferByConfiguredStorage: jest.fn(async () => ({ url: '/fixture.wav' })) };
  const balance = { validateBalanceForUser: jest.fn() };
  const settlement = { charge: jest.fn(), refundFailed: jest.fn() };
  const service = new AudioModelService({ find: async () => rows } as any, generations, config as any,
    upload as any, balance as any, undefined, settlement as any);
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
      { model: asr, displayName: 'Muse 语音识别 1.0' },
    ]);
  });
});

it('intersects local availability and KM grants without exposing unrelated audio or local TTS keys', async () => {
  const { service, scope, modelKey } = setup([
    { model: tts, mode: 'tts', visible: 0, enabled: 1 },
    { model: 'local', mode: 'tts', visible: 1, enabled: 1, price: 2 },
  ]);
  await kmContext.run(scope, async () => {
    expect(await service.list()).toMatchObject([{ model: asr, mode: 'asr', billingSource: 'ai_paas' }]);
    expect(await service.list('tts')).toEqual([]);
    expect(await service.list(undefined, true)).toHaveLength(2);
    for (const model of [tts, asr, 'local', 'seed-audio-1.0']) {
      await expect(service.generate(req, { model, text: 'hello' })).rejects.toThrow('未授权');
    }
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
  expect(result).toMatchObject({ status: 2, audioUrl: '/fixture.wav', requestMetadata: { speed: 1.2, price: 0, billingSource: 'ai_paas' } });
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
    expect(await service.list()).toHaveLength(2);
    expect(await service.list('voice_clone')).toEqual([]);
    await expect(service.chat(req, {})).rejects.toMatchObject({ status: 403 });
    await expect(service.createVoice(req, { mode: 'voice_design' })).rejects.toMatchObject({ status: 403 });
    await expect(service.generate(req, { mode: 'voice_clone' })).rejects.toMatchObject({ status: 403 });
    expect(config.getConfigs).not.toHaveBeenCalled();
    expect(balance.validateBalanceForUser).not.toHaveBeenCalled();
  });
});
