import { kmCatalog } from './km-models';
import { buildKmImage } from '../midjourney/km-image';

function caps(type: 'image' | 'video' | 'chat', id: string, overrides?: Record<string, any>) {
  const entry = { id, type, name: id, systemCode: 'model-info' };
  return kmCatalog(type, [entry], overrides ? [{ enabled: 1, visible: 1, model: id, capabilities: overrides } as any] : [])[0].capabilities;
}

const seedream = 'doubao-seedream-5-0-pro-260628';
const video = 'doubao-seedance-2-5-260628';

it.each([seedream, 'gpt-image-2', 'gpt-image-2.5-sunburst'])('matches KM reference limits for %s', async id => {
  const c = caps('image', id);
  expect(c.maxRefImages).toBe(10);
  expect(c.sizes).toContain('2K');
  expect(c.ratios).toContain('16:9');
  const image = Array(10).fill('https://example.invalid/test.png');
  expect((await buildKmImage(id, { image }, {})).body).toMatchObject({ image });
  await expect(buildKmImage(id, { image: [...image, image[0]] }, {})).rejects.toThrow('10');
});

it('exposes three Qwen references while preserving local restrictions', () => {
  const model = 'qwen-image-2.0';
  expect(caps('image', model)).toMatchObject({
    supportsRefImages: true, maxRefImages: 3, maxRefImageMB: 10,
    referenceImageTypes: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
  });
  expect(caps('image', model, { maxRefImages: 1 }).maxRefImages).toBe(1);
  expect(caps('image', model, { maxRefImages: 0 })).toMatchObject({ supportsRefImages: false, maxRefImages: 0 });
  expect(caps('image', 'qwen-image-2.0-pro').maxRefImages).toBe(0);
});

it.each([0, 1, 2, 3])('sends %i ordered Qwen images before a single instruction', async count => {
  const image = Array.from({ length: count }, (_, i) => 'https://example.invalid/' + i + '.png');
  const prompt = '按顺序组合';
  const request = await buildKmImage('qwen-image-2.0', { image, prompt }, { size: '1K', promptExpansion: false });
  expect(request).toMatchObject({
    path: '/api/v1/services/aigc/multimodal-generation/generation',
    body: { model: 'qwen-image-2.0', input: { messages: [{ role: 'user', content: [...image.map(image => ({ image })), { text: prompt }] }] },
      parameters: { size: '1024*1024', prompt_extend: false, ...(count ? { n: 1 } : {}) } },
  });
});

it('rejects excess or invalid references instead of silently generating from text', async () => {
  const model = 'qwen-image-2.0';
  await expect(buildKmImage(model, { image: Array(4).fill('https://example.invalid/a.png') }, {})).rejects.toThrow('3');
  await expect(buildKmImage(model, { image: ['blob:unfinished'] }, {})).rejects.toThrow('参考图');
  const tooLarge = 'data:image/png;base64,' + Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64');
  await expect(buildKmImage(model, { image: [tooLarge] }, {})).rejects.toThrow('10 MB');
  await expect(buildKmImage(model, { images: [{ image_url: 'https://example.invalid/a.png' }] }, {})).rejects.toThrow('参考图');
});

it('allows narrower local settings without inventing channel capabilities', () => {
  expect(caps('image', seedream, { maxRefImages: 0, supportsWatermark: false, supportsLayerDecomposition: true }))
    .toMatchObject({ maxRefImages: 0, supportsWatermark: false, supportsLayerDecomposition: false });
  expect(caps('image', 'qwen-image-2.0', { maxRefImages: 5 })).toMatchObject({ maxRefImages: 3, hideRatio: true, sizes: ['2K', '1K'] });
  expect(caps('image', 'gpt-image-2', { qualities: ['low', 'bad'], maxRefImages: 18 })).toMatchObject({ qualities: ['low'], maxRefImages: 10, outputFormats: [] });
  expect(caps('image', 'gpt-image-2.5-sunburst').outputFormats).toContain('webp');
  expect(caps('video', video, { maxRefImages: 2, maxRefAudios: 0, supportsDraft: true, resolutions: ['480p', '1080p'] }))
    .toMatchObject({ maxRefImages: 2, supportsAudio: false, supportsDraft: false, resolutions: ['1080p'] });
  expect(caps('video', video).maxRefImages).toBe(30);
});

it.each([
  ['doubao-seedance-2-0-fast-260128', 9, 1, 15, ['480p', '720p']],
  ['doubao-seedance-2-0-mini-260615', 9, 1, 15, ['480p', '720p']],
  ['doubao-seedance-2-5-flash-261115', 30, 10, 30, ['720p', '1080p']],
  ['doubao-seedance-2-0-260128', 9, 1, 15, ['480p', '720p', '1080p', '4k']],
  [video, 30, 10, 30, ['720p', '1080p']],
] as const)('routes %s to the editable video panel', (id, images, media, max, resolutions) => {
  const c = caps('video', id);
  expect(c).toMatchObject({ inputSchema: 'generic-video', runtimeModel: id, supportsDraft: false,
    maxRefImages: images, maxRefVideos: media, maxRefAudios: media, resolutions });
  expect(c.durations).toEqual(Array.from({ length: Number(max) - 3 }, (_, i) => i + 4));
});

it('distinguishes native vision from KM Media cross-model fallback', () => {
  for (const id of ['deepseek-flash-official', 'claude-opus-4-6', 'kimi-k3.1-pro'])
    expect(caps('chat', id).isMultimodal).toBe(true);
  for (const id of ['deepseek-v4-pro', 'deepseek-v4-pro-ga-260813'])
    expect(caps('chat', id)).toMatchObject({ isMultimodal: false, supportsTools: true, supportsReasoning: true });
  expect(kmCatalog('chat', [{ id: 'future-chat', type: 'chat', name: 'Future', systemCode: 'model-info' }], [])).toEqual([]);
});

it('forwards only supported image options to the KM gateway', async () => {
  const result = await buildKmImage(seedream, { image: ['x'], watermark: true, background: 'transparent' }, {});
  expect(result.body).toMatchObject({ image: 'x', watermark: true });
  expect(result.body).not.toHaveProperty('background');
  expect((await buildKmImage('qwen-image-2.0', {}, { negativePrompt: 'text', size: '1K', promptExpansion: false, watermark: true })).body)
    .toMatchObject({ parameters: { size: '1024*1024', negative_prompt: 'text', prompt_extend: false, watermark: true } });
});

it('sends DeepSeek thinking controls and handles Claude tools without calling a provider', async () => {
  const { runNativeChat } = await import('../chatgpt/native');
  const axios = (await import('axios')).default;
  const target = await import('../../common/utils/publicHttpTarget');
  const normalize = jest.spyOn(target, 'normalizePublicHttpTarget').mockImplementation(async url => url);
  const post = jest.spyOn(axios, 'post');
  const params = { km: true, apiKey: 'test', proxyUrl: 'https://fixture.invalid', messages: [{ role: 'user', content: 'test' }] };
  try {
    post.mockResolvedValueOnce({ data: { choices: [{ message: { content: 'ok' } }] } });
    await runNativeChat({ ...params, model: 'deepseek-v4-pro', thinkingEnabled: true, reasoningEffort: 'medium' });
    expect(post.mock.calls[0][1]).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'high' });
    post.mockResolvedValueOnce({ data: { content: [{ type: 'tool_use', id: 'calc1', name: 'calc', input: { expression: '1+2' } }] } });
    post.mockResolvedValueOnce({ data: { content: [{ type: 'text', text: '3' }] } });
    const result = await runNativeChat({ ...params, model: 'claude-opus-4-6', thinkingEnabled: true, enableTools: true });
    expect(post.mock.calls[1][1]).toMatchObject({ thinking: { type: 'adaptive' }, tools: expect.any(Array) });
    expect((post.mock.calls[2][1] as any).messages.at(-1).content).toEqual([{ type: 'tool_result', tool_use_id: 'calc1', content: '3' }]);
    expect(result.text).toBe('3');
  } finally { post.mockRestore(); normalize.mockRestore(); }
});

it('inlines only trusted local image uploads and preserves external URLs in order', async () => {
  const axios = (await import('axios')).default;
  const { sendKmImage } = await import('../midjourney/km-image');
  const { default: WishUtils } = await import('../../common/utils/wishUtils');
  const fs = await import('node:fs/promises');
  const directory = await fs.mkdtemp((await import('node:os')).tmpdir() + '/km-image-');
  const storage = jest.spyOn(WishUtils, 'getLocalStoragePath').mockReturnValue(directory);
  const post = jest.spyOn(axios, 'post').mockResolvedValue({ data: { data: [{ url: 'ok' }] } });
  const origin = 'http://127.0.0.1:12001';
  const config = { getConfigs: async () => ({ localhostLink: origin }) } as any;
  const url = 'https://example.invalid/test.png';
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  try {
    await fs.writeFile(directory + '/ok.png', Buffer.from(png, 'base64'));
    for (const upstream of [seedream, 'gpt-image-2', 'gpt-image-2.5-sunburst']) {
      const connection = { km: { upstream }, apiKey: 'test', baseUrl: 'https://example.invalid' } as any;
      await sendKmImage(connection, { image: [url, origin + '/service_file/ok.png'] }, {}, config);
      expect(post.mock.calls.at(-1)[1]).toMatchObject({ image: [url, 'data:image/png;base64,' + png] });
      await expect(sendKmImage(connection, { image: [origin + '/private/ok.png'] }, {}, config)).rejects.toThrow('无法访问');
    }
    const qwen = { km: { upstream: 'qwen-image-2.0' }, apiKey: 'test', baseUrl: 'https://example.invalid' } as any;
    post.mockResolvedValueOnce({ data: { output: { choices: [{ message: { content: [{ image: 'ok' }] } }] } } });
    await sendKmImage(qwen, { image: [url, origin + '/service_file/ok.png'], prompt: '海报' }, {}, config);
    expect(post.mock.calls.at(-1)[1]).toMatchObject({
      input: { messages: [{ content: [{ image: url }, { image: 'data:image/png;base64,' + png }, { text: '海报' }] }] },
    });
    expect(post.mock.calls.at(-1)[1]).not.toHaveProperty('parameters.size');
    expect(post).toHaveBeenCalledTimes(4);
  } finally {
    storage.mockRestore();
    post.mockRestore();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

it('round-trips an admin preset without restoring disabled uploads or draft mode', async () => {
  const { kmPresets } = await import('../modelDisplayConfig/km');
  const { ModelDisplayConfigService } = await import('../modelDisplayConfig/modelDisplayConfig.service');
  const repo = { findOne: jest.fn(), save: jest.fn(x => x) };
  const service = new ModelDisplayConfigService(repo as any);
  const preset = kmPresets('video').find(p => p.upstream === video);
  const saved = await service.create({ scene: 'video', model: preset.model, displayName: '2.5',
    capabilities: { ...preset.capabilities, maxRefImages: 0, maxRefVideos: 50, supportsDraft: true, runtimeModel: 'other' } });
  expect(saved.capabilities).toMatchObject({ maxRefImages: 0, supportsRefImages: false, maxRefVideos: 10,
    runtimeModel: video, supportsDraft: false });
  expect(kmCatalog('video', [], [saved])).toEqual([]);
});
