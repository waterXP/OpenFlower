import axios from 'axios';
import { kmCatalog, kmConnection, kmContext, KmScope, kmMediaContext, orderedKmModels } from './km-models';
import { kmPresets } from '../modelDisplayConfig/km';
import { ModelDisplayConfigService } from '../modelDisplayConfig/modelDisplayConfig.service';
import { ModelsService } from '../models/models.service';
import { ModelsellExecutionContext } from '../modelsell/modelsell-context';
import { ModelsellJobRunner } from '../modelsell/modelsell-job-runner';
import { sendKmImage } from '../midjourney/km-image';

jest.mock('../chatgpt/km-chat-transport', () => ({
  ...jest.requireActual('../chatgpt/km-chat-transport'),
  warmKmChatGateways: jest.fn(),
}));

const entry = (id: string, type = 'chat') => ({ id, type, name: id, systemCode: 'model-api' });
const scope = (...models: ReturnType<typeof entry>[]): KmScope => ({
  owner: 2, jti: 'jti', gateway: { read: async () => ({ models }), modelKey: jest.fn(async () => 'fixture-private') } as any,
});

it.each([
  ['chat', 'deepseek-flash-official', 'DeepSeek Flash'],
  ['chat', 'deepseek-v4-pro-ga-260813', 'DeepSeek V4 Pro GA'],
  ['chat', 'deepseek-v4-pro', 'DeepSeek V4 Pro'],
  ['chat', 'claude-opus-4-6', 'Claude Opus 4.6'],
  ['chat', 'kimi-k3.1-pro', 'Kimi K3.1 Pro'],
  ['image', 'doubao-seedream-5-0-pro-260628', 'Seedream 5.0 Pro'],
  ['image', 'gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst'],
  ['image', 'gpt-image-2', 'GPT Image 2'],
  ['image', 'qwen-image-2.0', '千问 Image 2.0'],
  ['image', 'doubao-seedream-5-0-flash-260915', 'Seedream 5.0 Flash'],
  ['image', 'gpt-image-2.5-flare', 'GPT Image 2.5 Flare'],
  ['image', 'gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst'],
  ['image', 'gpt-image-2.6-flare', 'GPT Image 2.6 Flare'],
  ['image', 'qwen-image-2.0-pro', '千问 Image 2.0 Pro'],
  ['image', 'gemini-3.1-flash-image-preview', 'Gemini 3.1 Flash'],
  ['image', 'gemini-3-pro-image-preview', 'Nano Banana Pro'],
  ['image', 'gemini-nano-banana-2.1', 'Nano Banana 2.1'],
  ['video', 'doubao-seedance-2-0-260128', 'Seedance 2.0'],
  ['video', 'doubao-seedance-2-0-fast-260128', 'Seedance 2.0 Fast'],
  ['video', 'doubao-seedance-2-5-260628', 'Seedance 2.5'],
  ['video', 'doubao-seedance-2-0-mini-260615', 'Seedance 2.0 Mini'],
  ['video', 'doubao-seedance-2-5-flash-261115', 'Seedance 2.5 Flash'],
  ['audio', 'seed-tts-2.0', '豆包语音合成 2.0'],
  ['audio', 'seed-audio-1.0', '豆包参考音色 1.0'],
  ['audio', 'muse-voice-transcribe-1.0', 'Muse 语音识别 1.0'],
] as const)('labels %s model %s consistently without changing its ID', (scene, id, displayName) => {
  const grant = { ...entry(id, scene), name: id + ' (upstream)' };
  const [profile] = orderedKmModels([grant]);
  expect(profile).toMatchObject({ id, name: displayName });
  if (scene === 'audio') return;
  const [item] = kmCatalog(scene, [grant], []);
  expect(item).toMatchObject({ displayName, model: profile.localModel });
  expect(kmPresets(scene).find(p => p.upstream === id)).toMatchObject({ displayName, model: item.model });
  if (scene === 'video') expect(item.capabilities.runtimeModel).toBe(id);
});

it('replaces ID placeholders and keeps intentional administrator names across settings and menus', () => {
  const video = entry('doubao-seedance-2-0-260128', 'video');
  for (const displayName of [video.id, 'seedance-2.0', ' ', '团队视频']) {
    const rows = [{ scene: 'video', model: 'seedance-2.0', displayName, enabled: 1, visible: 1 }] as any;
    const expected = displayName === '团队视频' ? displayName : 'Seedance 2.0';
    expect(kmCatalog('video', [video], rows)[0].displayName).toBe(expected);
    expect(orderedKmModels([video], rows)[0].name).toBe(expected);
  }
});

it('isolates simultaneous defaults without local keys and respects disabled rows', async () => {
  const display = new ModelDisplayConfigService({ find: async () => [{ model: 'deepseek-flash-official', enabled: 0, visible: 1 }] } as any);
  const service = new ModelsService({} as any, {} as any, {} as any, display);
  await Promise.all(['claude-opus-4-6', 'kimi-k3.1-pro'].map(id => kmContext.run(scope(entry('deepseek-flash-official'), entry(id)), async () => {
    expect((await service.getBaseConfig()).modelInfo.model).toBe(id);
    expect((await service.modelsList()).modelMaps['1']).toMatchObject([{ model: id, requiresCustomCredential: false, billingSource: 'ai_paas' }]);
  })));
  await kmContext.run(scope(), async () => {
    await expect(service.getBaseConfig()).rejects.toThrow('没有可用');
    expect((await service.modelsList()).modelMaps['1']).toEqual([]);
  });
  expect(kmContext.getStore()).toBeUndefined();
});

it('rejects unauthorized models and other owners before fetching keys', async () => {
  const session = scope(entry('a'));
  await expect(kmConnection(session, 1, 'chat', 'a')).rejects.toThrow('其他画布');
  await expect(kmConnection(session, 2, 'chat', 'b')).rejects.toThrow('未授权');
  await expect(kmConnection(session, 2, 'chat', 'a')).rejects.toThrow('未授权');
  expect(session.gateway.modelKey).not.toHaveBeenCalled();
});

it('orders chat and image grants by the registry even when the upstream and admin order differ', () => {
  const chat = ['deepseek-flash-official', 'deepseek-v4-pro-ga-260813', 'deepseek-v4-pro', 'claude-opus-4-6', 'kimi-k3.1-pro'];
  const images = ['doubao-seedream-5-0-pro-260628', 'gpt-image-2.5-sunburst', 'gpt-image-2', 'qwen-image-2.0', 'gemini-3-pro-image-preview'];
  expect(kmCatalog('chat', chat.map(id => entry(id)).reverse(), [
    { model: 'kimi-k3.1-pro', enabled: 1, visible: 1, sort: -1 } as any,
  ]).map(row => row.model)).toEqual(chat);
  expect(kmCatalog('image', images.map(id => entry(id, 'image')).reverse(), []).map(row => row.model))
    .toEqual(['dola-seedream-5-0-pro-260628', 'gpt-image-2.5-sunburst', 'gpt-image-2', 'qwen-image-2.0', 'nano-banana-pro']);
});

it('falls back to the first authorized and visible video, including restrictions on upstream IDs and aliases', () => {
  const grants = ['doubao-seedance-2-0-mini-260615', 'doubao-seedance-2-5-260628', 'doubao-seedance-2-0-260128']
    .map(id => entry(id, 'video'));
  const rows = kmCatalog('video', grants, [
    { model: 'seedance-2.0', enabled: 1, visible: 1, sort: 0 },
    { model: 'doubao-seedance-2-0-260128', enabled: 0, visible: 1 },
    { model: 'seedance-2.0-mini', enabled: 1, visible: 1, sort: -1 },
  ] as any);
  expect(rows.map(row => row.model)).toEqual(['seedance-2.5', 'seedance-2.0-mini']);
  expect(rows[0].sort).toBeLessThan(rows[1].sort);
});

it.each([
  ['doubao-seedance-2-0-mini-260615', 'seedance-2.0-mini', 'Seedance 2.0 Mini'],
  ['doubao-seedance-2-5-flash-261115', 'seedance-2.5-flash', 'Seedance 2.5 Flash'],
])('keeps %s distinct from the standard models and requires an explicit grant', async (id, model, displayName) => {
  const video = { ...entry(id, 'video'), systemCode: 'model-info' };
  const standard = entry('doubao-seedance-2-0-260128', 'video');
  expect(kmCatalog('video', [video, standard], []).map(row => row.model)).toEqual(['seedance-2.0', model]);
  expect(kmCatalog('video', [video], [])[0]).toMatchObject({ model, displayName });
  expect(kmCatalog('video', [video], [{ model, enabled: 1, visible: 0 } as any])).toEqual([]);
  await expect(kmConnection(scope(standard), 2, 'video', model)).rejects.toThrow('未授权');
  await expect(kmConnection(scope(standard, video), 2, 'video', model)).resolves.toMatchObject({
    baseUrl: 'https://model-info.forwe.store', km: { upstream: id, model },
  });
});

it.each(['doubao-seedance-2-0-260128', 'doubao-seedance-2-0-mini-260615', 'doubao-seedance-2-5-flash-261115'])(
  'pins %s credentials across polling and rejects mismatched or expired bindings', async id => {
  const old = process.env.MODELSELL_CREDENTIAL_ENCRYPTION_KEY;
  process.env.MODELSELL_CREDENTIAL_ENCRYPTION_KEY = 'test';
  try {
    const rows = new Map();
    const context = new ModelsellExecutionContext();
    const runner = new ModelsellJobRunner({} as any, context, { getClient: () => rows } as any);
    const video = entry(id, 'video');
    const model = kmCatalog('video', [video], [])[0];
    expect(model.capabilities.runtimeModel).toBe(video.id);
    const job: any = await kmContext.run(scope(video), () => runner.withKmModel(2, 'video', model.model, async () => {
      expect(context.shouldSkipPlatformBilling(2)).toBe(true);
      return runner.decorate({ kmBinding: 'spoof' });
    }));
    expect(job.kmBinding).not.toBe('spoof');
    expect(JSON.stringify([job, ...rows.values()])).not.toContain('fixture-private');
    await runner.bindVideo(3, job.kmBinding);
    await runner.runKmVideo(3, 2, async () => expect(kmMediaContext.getStore().km.upstream).toBe(video.id));
    await expect(runner.runKmVideo(3, 1, jest.fn())).rejects.toThrow('不匹配');
    rows.clear();
    await expect(runner.run(job, jest.fn())).rejects.toThrow('过期');
  } finally {
    if (old === undefined) delete process.env.MODELSELL_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.MODELSELL_CREDENTIAL_ENCRYPTION_KEY = old;
  }
});

it('routes image aliases and normalizes Qwen responses without posting to a live provider', async () => {
  const post = jest.spyOn(axios, 'post');
  try {
    const session = scope(entry('qwen-image-2.0', 'image'), entry('gemini-3-pro-image-preview', 'image'));
    post.mockResolvedValueOnce({ data: { output: { choices: [{ message: { content: [{ image: 'result' }] } }] } } });
    const qwen = await kmConnection(session, 2, 'image', 'qwen-image-2.0');
    expect(await sendKmImage(qwen, { prompt: 'test' }, {})).toMatchObject({ data: [{ url: 'result' }] });
    expect(post.mock.calls[0][1]).toMatchObject({ parameters: { size: '2048*2048' } });
    post.mockResolvedValueOnce({ data: { data: [{ url: 'result' }] } });
    const gemini = await kmConnection(session, 2, 'image', 'nano-banana-pro');
    await sendKmImage(gemini, { prompt: 'test' }, { size: '2K', scale: '16:9' });
    expect(post.mock.calls[1][1]).toMatchObject({ model: 'gemini-3-pro-image-preview', size: '2048x1152' });
  } finally { post.mockRestore(); }
});

it('posts compatible chat and multipart edits using the authorized model', async () => {
  const { runNativeChat } = await import('../chatgpt/native');
  const post = jest.spyOn(axios, 'post');
  try {
    post.mockResolvedValueOnce({ data: { id: 'result', choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 } } });
    const result = await runNativeChat({ km: true, model: 'deepseek-flash-official', proxyUrl: 'https://fixture.invalid',
      apiKey: 'test', messages: [{ role: 'user', content: 'hello' }] });
    expect(result.text).toBe('ok');
    expect(post.mock.calls[0][0]).toBe('https://fixture.invalid/v1/chat/completions');
    post.mockResolvedValueOnce({ data: { data: [{ url: 'result' }] } });
    const model = 'gpt-image-2.6-flare';
    const connection = await kmConnection(scope(entry(model, 'image')), 2, 'image', model);
    await sendKmImage(connection, { prompt: 'edit', images: [{ image_url: 'data:image/png;base64,dGVzdA==' }] }, {});
    expect(post.mock.calls[1][0]).toBe(connection.baseUrl + '/v1/images/edits');
    expect(post.mock.calls[1][2].headers['content-type']).toContain('multipart/form-data');
  } finally { post.mockRestore(); }
});

it('uses distinct KM Media wire formats for the two Gemini families and strict GPT 2.6', async () => {
  const { buildKmImage } = await import('../midjourney/km-image');
  const source = { prompt: 'test' };
  const params = { scale: '16:9', size: '2K' };
  const nano = await buildKmImage('gemini-nano-banana-2.1', source, params);
  expect(nano.body).toEqual({ model: 'gemini-nano-banana-2.1', prompt: 'test', image_size: '2K', aspect_ratio: '16:9', response_format: 'url' });
  const strict = await buildKmImage('gpt-image-2.6-flare', source, {});
  expect(strict.body).toEqual({ model: 'gpt-image-2.6-flare', prompt: 'test', quality: 'medium', background: 'auto', size: '1024x1024', n: 1, output_format: 'png' });
  await expect(buildKmImage('gemini-nano-banana-2.1', { ...source, image: ['a', 'b'] }, params)).rejects.toThrow('最多支持 1 张');
});

it('prefers KM Media defaults and exposes only supported Seedance settings', () => {
  const images = [entry('qwen-image-2.0', 'image'), entry('doubao-seedream-5-0-pro-260628', 'image')];
  expect(kmCatalog('image', images, [])[0].model).toBe('dola-seedream-5-0-pro-260628');
  const caps = kmCatalog('video', [entry('doubao-seedance-2-5-260628', 'video')], [])[0].capabilities;
  expect(caps.supportsDraft).toBe(false);
  expect(caps.resolutions).toEqual(['720p', '1080p']);
});

it('reads the separate final usage event for KM streaming chat', async () => {
  const { runNativeChat } = await import('../chatgpt/native');
  const usage = { prompt_tokens: 80, completion_tokens: 10, total_tokens: 90 };
  const post = jest.spyOn(axios, 'post').mockResolvedValueOnce({ data: [
    'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
    'data: ' + JSON.stringify({ choices: [], usage }) + '\n\ndata: [DONE]\n\n',
  ] });
  try {
    const result = await runNativeChat({ km: true, model: 'deepseek-flash-official', apiKey: 'fixture',
      proxyUrl: 'https://fixture.invalid', messages: [{ role: 'user', content: 'test' }], onProgress: jest.fn() });
    expect(post.mock.calls[0][1]).toMatchObject({ stream: true, stream_options: { include_usage: true } });
    expect(result).toMatchObject({ text: 'ok', usage });
    expect(result.usage.estimated).toBeUndefined();
  } finally { post.mockRestore(); }
});

it('uses the Messages endpoint and KM headers for a Claude conversation', async () => {
  const { runNativeChat } = await import('../chatgpt/native');
  const target = await import('../../common/utils/publicHttpTarget');
  const normalize = jest.spyOn(target, 'normalizePublicHttpTarget').mockImplementation(async url => url);
  const post = jest.spyOn(axios, 'post').mockResolvedValueOnce({ data: { id: 'msg', content: [{ type: 'text', text: 'ok' }] } });
  try {
    const result = await runNativeChat({ km: true, model: 'claude-sonnet', apiKey: 'fixture',
      proxyUrl: 'https://fixture.invalid', messages: [{ role: 'user', content: 'test' }] });
    expect(post.mock.calls[0][0]).toBe('https://fixture.invalid/v1/messages');
    expect(post.mock.calls[0][2].headers).toMatchObject({ 'x-api-key': 'fixture', 'anthropic-version': '2023-06-01' });
    expect(result.text).toBe('ok');
  } finally { post.mockRestore(); normalize.mockRestore(); }
});
