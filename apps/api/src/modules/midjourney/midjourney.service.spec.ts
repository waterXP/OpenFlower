import { promises as dns } from 'dns';
import axios from 'axios';
import { MidjourneyService } from './midjourney.service';
import { kmConnection, kmMediaContext } from '../auth/km-models';
import { UploadService } from '../upload/upload.service';

jest.mock('axios');

beforeEach(() => jest.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.215.14', family: 4 }] as never));
afterEach(() => jest.restoreAllMocks());

function makeService(uploadService: any = { requireImageStorage: jest.fn().mockResolvedValue('local') }) {
  const midjourneyEntity = {
    findOne: jest.fn(),
    findAndCount: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    save: jest.fn(async (value) => ({ id: 1, ...value })),
    update: jest.fn(),
  };
  const globalConfigService = {
    getConfigs: jest.fn(async (keys: string[]) => {
      const values = {
        imgNanoBananaUrl: 'https://api.aiznt.com',
        imgNanoBananaToken: 'sk-test',
        imgQwenImageUrl: 'https://model-info.forwe.store',
        imgQwenImageToken: 'fixture',
        imgGptImage2Url: 'https://gpt.example.com',
        imgGptImage2Token: 'gpt-test',
        imgFluxUrl: 'https://api.aiznt.com',
        imgFluxToken: 'sk-test',
        imgSeedreamUrl: 'https://api.modelsell.com',
        imgSeedreamToken: 'Bearer seedream-test',
        aliOssAcceleratedDomain: '',
      };
      return values[keys[0]];
    }),
  };
  const service: any = new (MidjourneyService as any)(
    midjourneyEntity,
    {},
    {},
    globalConfigService,
    uploadService,
    { checkBadWords: jest.fn() },
    {},
    {},
  );
  return { service, globalConfigService, midjourneyEntity };
}

describe('MidjourneyService configured image storage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('stores URL image results with the currently configured R2 provider', async () => {
    const uploadService = {
      getUploadType: jest.fn().mockResolvedValue('r2'),
      uploadBufferByConfiguredStorage: jest.fn().mockResolvedValue({
        storageType: 'r2',
        url: 'https://assets.example.com/aigc/result.png',
      }),
    };
    const { service, midjourneyEntity } = makeService(uploadService);
    (axios.get as jest.Mock).mockResolvedValue({ data: Buffer.from('not-a-real-image') });

    await service.updateDrawData(
      { id: 25 },
      {
        id: 'message-25',
        imageUrl: 'https://cdn.example.com/result.png',
        progress: '100%',
        mode: 'gemini-3.1-flash-image-preview',
      },
    );

    expect(axios.get).toHaveBeenCalledWith('https://cdn.example.com/result.png', expect.objectContaining({
      proxy: false, maxRedirects: 0, maxContentLength: 25 * 1024 * 1024, timeout: 120000,
    }));
    expect(uploadService.uploadBufferByConfiguredStorage).toHaveBeenCalledWith(
      expect.objectContaining({ buffer: Buffer.from('not-a-real-image'), dir: 'aigc', contentType: 'image/png' }),
    );
    const fileInfo = JSON.parse(midjourneyEntity.update.mock.calls[0][1].fileInfo);
    expect(fileInfo.cosType).toBe('r2');
    expect(fileInfo.cosUrl).toBe('https://assets.example.com/aigc/result.png');
  });

  test.each(['gpt-image-2', 'dola-seedream-5-5-261028'])('stores %s base64 image results with the currently configured R2 provider', async (mode) => {
    const uploadService = {
      getUploadType: jest.fn().mockResolvedValue('r2'),
      uploadBufferByConfiguredStorage: jest.fn().mockResolvedValue({
        storageType: 'r2',
        url: 'https://assets.example.com/aigc/base64.png',
      }),
    };
    const { service, midjourneyEntity } = makeService(uploadService);
    midjourneyEntity.findOne.mockResolvedValue({ mode });
    service.bindJobId = jest.fn();
    service.updateDrawStatus = jest.fn();
    service.sendDrawCommand = jest.fn().mockResolvedValue({
      data: [{ b64_json: Buffer.from('89504e470d0a1a0a', 'hex').toString('base64') }],
    });

    await service.draw({ id: 26, action: 1, operation: 1 }, 'job-26', {} as any);

    expect(uploadService.uploadBufferByConfiguredStorage).toHaveBeenCalledWith(expect.objectContaining({
      dir: 'aigc', contentType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex'),
    }));
    const fileInfo = JSON.parse(midjourneyEntity.update.mock.calls[0][1].fileInfo);
    expect(fileInfo.cosType).toBe('r2');
    expect(fileInfo.cosUrl).toBe('https://assets.example.com/aigc/base64.png');
  });
});

describe('MidjourneyService addDrawQueue', () => {
  test.each([
    [{}, '图片存储'],
    [{ storageStatus: '0', storageType: 'local', localStatus: '1' }, '图片存储'],
    [{ storageType: 'local', storageStatus: '1' }, '本地存储'],
  ] as const)('rejects unusable storage %j before creating a billable image job', async (config, reason) => {
    const upload = new UploadService({
      getConfigs: async (keys: string[]) => keys.length === 1 ? config[keys[0]] : config,
    } as any);
    const { service, midjourneyEntity } = makeService(upload);
    await expect(service.addDrawQueue({ prompt: 'a cottage', mode: 'dola-seedream-5-0-pro-260628' })).rejects.toThrow(reason);
    expect(midjourneyEntity.save).not.toHaveBeenCalled();
  });

  test('uses the default channel for a new non-Midjourney image request without a type', async () => {
    const { service, midjourneyEntity } = makeService();

    await service.addDrawQueue({
      userId: 3,
      mode: 'gpt-image-2',
      version: 'gpt-image-2',
      model: 'GPT_IMAGE_2',
      prompt: 'draw a mosaic',
      chinese_prompt: '绘制马赛克',
      randomDrawId: 'draw-1',
    });

    expect(midjourneyEntity.findOne).not.toHaveBeenCalled();
    expect(midjourneyEntity.save).toHaveBeenCalledWith(expect.objectContaining({ channelType: 'fast' }));
  });
});

describe('MidjourneyService sendDrawCommand reference images', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (axios.post as jest.Mock).mockResolvedValue({
      data: {
        data: [{ url: 'https://cdn.aiznt.com/image/result.jpg' }],
      },
    });
    (axios.head as jest.Mock).mockResolvedValue({ status: 200 });
  });

  test('sends nano-banana extracted prompt URLs through the OSS accelerate domain', async () => {
    const { service } = makeService();

    await service.sendDrawCommand({
      mode: 'nano-banana',
      version: 'nano-banana',
      prompt: 'replace the person',
      scale: '16:9',
      size: '4K',
      image: ['https://cdn.aiznt.com/canvas/c_1/ref.png'],
    }, { type: 'nano-banana' });

    const body = (axios.post as jest.Mock).mock.calls[0][1];
    expect(body.image).toEqual([
      'https://run-aiznt-bj.oss-accelerate.aliyuncs.com/canvas/c_1/ref.png',
    ]);
  });

  test('persists Seedream 5.5 options and uses them when executing the queued request', async () => {
    const { service, midjourneyEntity } = makeService();
    await service.addDrawQueue({
      userId: 3, mode: 'dola-seedream-5-5-261028', version: 'dola-seedream-5-5-261028',
      catalogModel: 'dola-seedream-5-5-261028', model: 'dola-seedream-5-5-261028',
      prompt: 'a boot', size: '1.5K', scale: '1:1', outputFormat: 'png', background: 'transparent',
      image: ['https://example.com/reference.png', 'data:image/png;base64,aGVsbG8='],
    });
    const stored = midjourneyEntity.save.mock.calls[0][0];
    expect(JSON.parse(stored.extend)).toMatchObject({ background: 'transparent', outputFormat: 'png' });
    await service.sendDrawCommand(stored, { type: 'fast' });
    expect(axios.post).toHaveBeenCalledWith('https://api.modelsell.com/v1/images/generations', {
      model: 'dola-seedream-5-5-261028', prompt: 'a boot', size: '1536x1536',
      image: ['https://example.com/reference.png', 'data:image/png;base64,aGVsbG8='],
      background: 'transparent', output_format: 'png', response_format: 'url', watermark: false,
    }, expect.any(Object));
  });

  test('preflights non-nano generated image references and falls back to CDN when accelerate is unreachable', async () => {
    (axios.head as jest.Mock).mockRejectedValueOnce(new Error('not found'));
    const { service } = makeService();

    await service.sendDrawCommand({
      mode: 'flux',
      version: 'flux-kontext-pro',
      prompt: 'replace the person',
      scale: '16:9',
      size: '1024x1024',
      image: ['https://cdn.aiznt.com/canvas/c_1/ref.png'],
    }, { type: 'flux' });

    expect(axios.head).toHaveBeenCalledWith(
      'https://run-aiznt-bj.oss-accelerate.aliyuncs.com/canvas/c_1/ref.png',
      expect.objectContaining({ timeout: 1000 }),
    );
    const body = (axios.post as jest.Mock).mock.calls[0][1];
    expect(body.image).toEqual(['https://cdn.aiznt.com/canvas/c_1/ref.png']);
  });

  test.each([
    ['gemini-nano-banana-2.1', 'resolution', '2K'],
    ['dola-seedream-5-0-flash-260915', 'size', '2816x1584'],
    ['dola-seedream-5-0-pro-260628', 'size', '2816x1584'],
  ])('persists and forwards selected resolution, ratio, references and format for %s', async (modelName, sizeField, expectedSize) => {
    const { service } = makeService();
    const saved = await service.addDrawQueue({
      mode: modelName, version: modelName, model: modelName, prompt: 'edit the product',
      size: '1K', scale: '1:1', resolution: '2K', aspectRatio: '16:9', outputFormat: 'png',
      image: ['https://example.com/ref.png'],
    });
    await service.sendDrawCommand(saved, { type: 'fast' });
    const body = (axios.post as jest.Mock).mock.calls[0][1];
    expect(body).toMatchObject({ model: modelName, [sizeField]: expectedSize, image: ['https://example.com/ref.png'], output_format: 'png' });
  });

  test('keeps all three references when a KM Qwen edit goes through the queue', async () => {
    const { service } = makeService();
    const model = 'qwen-image-2.0';
    const image = ['https://example.com/1.png', 'https://example.com/2.png', 'https://example.com/3.png'];
    const gateway = {
      read: async () => ({ models: [{ type: 'image', id: model, systemCode: 'model-info' }] }),
      modelKey: async () => 'fixture',
    };
    const connection = await kmConnection({ gateway: gateway as any, owner: 3, jti: 'test' }, 3, 'image', model);
    const saved = await service.addDrawQueue({
      userId: 3, model, mode: model, version: model, catalogModel: model, prompt: '合成海报', image,
      resolution: '1K', negativePrompt: '噪点', promptExpansion: false, watermark: true,
    });
    const result = 'https://example.com/result.png';
    (axios.post as jest.Mock).mockResolvedValueOnce({ data: { output: { choices: [{ message: { content: [{ image: result }] } }] } } });
    const response = await kmMediaContext.run({ ...connection, binding: 'test' }, () => service.sendDrawCommand(saved, { type: 'fast' }));
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post).toHaveBeenCalledWith('https://model-info.forwe.store/api/v1/services/aigc/multimodal-generation/generation', {
      model, input: { messages: [{ role: 'user', content: [...image.map(image => ({ image })), { text: '合成海报' }] }] },
      parameters: { size: '1024*1024', negative_prompt: '噪点', prompt_extend: false, watermark: true, n: 1 },
    }, expect.any(Object));
    expect(response).toMatchObject({ data: [{ url: result }] });
  });

  test('submits a queued Seedream Pro image with the selected KM gateway model and parameters', async () => {
    const { service } = makeService();
    const model = 'dola-seedream-5-0-pro-260628';
    const upstream = 'doubao-seedream-5-0-pro-260628';
    const gateway = {
      read: async () => ({ models: [{ type: 'image', id: upstream, systemCode: 'model-info' }] }),
      modelKey: async () => 'fixture',
    };
    const connection = await kmConnection({ gateway: gateway as any, owner: 3, jti: 'test' }, 3, 'image', model);
    const saved = await service.addDrawQueue({
      userId: 3, model, mode: model, version: model, catalogModel: model, prompt: 'a cottage', image: [], outputFormat: 'png',
    });
    (axios.post as jest.Mock).mockResolvedValueOnce({ data: { data: [{ url: 'https://example.com/result.png' }] } });
    await kmMediaContext.run({ ...connection, binding: 'test' }, () => service.sendDrawCommand(saved, { type: 'fast' }));
    expect(axios.post).toHaveBeenCalledWith('https://model-info.forwe.store/v1/images/generations', {
      model: upstream, prompt: 'a cottage', size: '2K', output_format: 'png', response_format: 'url', watermark: false,
    }, expect.any(Object));
  });

  test('persists advanced Seedream controls and preserves auto layer size', async () => {
    const { service } = makeService();
    const modelName = 'dola-seedream-5-0-pro-260628';
    const saved = await service.addDrawQueue({
      mode: modelName, version: modelName, model: modelName, catalogModel: modelName,
      prompt: 'separate the title', image: ['https://example.com/ref.png'], layerDecomposition: true,
      resolution: 'auto', aspectRatio: '16:9', background: 'opaque', optimizePromptMode: 'fast', watermark: false,
    });
    await service.sendDrawCommand(saved, { type: 'fast' });
    expect((axios.post as jest.Mock).mock.calls[0][1]).toMatchObject({
      layer_decomposition: true, size: 'auto', background: 'opaque', optimize_prompt_options: { mode: 'fast' }, watermark: false,
    });
  });

  test('forwards Base64 Seedream image references through the queue without HTTP preflight', async () => {
    const { service } = makeService();
    const modelName = 'dola-seedream-5-0-flash-260915';
    const reference = 'data:image/png;base64,aGVsbG8=';
    const saved = await service.addDrawQueue({ mode: modelName, version: modelName, model: modelName, prompt: 'separate the title', image: [reference], layerDecomposition: true });
    await service.sendDrawCommand(saved, { type: 'fast' });
    expect((axios.post as jest.Mock).mock.calls[0][1]).toMatchObject({ layer_decomposition: true, size: 'auto', image: [reference] });
    expect(axios.head).not.toHaveBeenCalled();
  });
});

describe('MidjourneyService multi-image and layer results', () => {
  beforeEach(() => jest.clearAllMocks());

  test('permanently stores every URL/base64 image with layer metadata, PNG bytes and upstream usage', async () => {
    const baseBuffer = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    const pngBuffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    let uploadIndex = 0;
    const uploadService = {
      getUploadType: jest.fn().mockResolvedValue('r2'),
      uploadBufferByConfiguredStorage: jest.fn(async ({ contentType }) => ({ storageType: 'r2', url: `https://assets.example.com/${uploadIndex++}.${contentType === 'image/jpeg' ? 'jpeg' : 'png'}` })),
    };
    const { service, midjourneyEntity } = makeService(uploadService);
    midjourneyEntity.findOne.mockResolvedValue({ mode: 'dola-seedream-5-0-pro-260628', extend: JSON.stringify({ layerDecomposition: true }) });
    service.bindJobId = jest.fn();
    service.updateDrawStatus = jest.fn();
    service.drawFailed = jest.fn();
    const boundingBox = { absolute: [384, 120, 1653, 382], normalized: [188, 59, 807, 186] };
    const usage = { input_images: 1, generated_images: 3, output_tokens: 131290, total_tokens: 131290 };
    service.sendDrawCommand = jest.fn().mockResolvedValue({
      data: [
        { url: 'https://temporary.example.com/base.jpeg', z_index: 0, size: '2048x2048', output_format: 'jpeg' },
        { url: 'https://temporary.example.com/title.png', z_index: 1, size: '2406x498', output_format: 'png', bounding_box: boundingBox, name: '标题', description: '透明标题图层' },
        { b64_json: pngBuffer.toString('base64'), z_index: 2, size: '1x1', output_format: 'png', name: '主体' },
      ], usage,
    });
    (axios.get as jest.Mock).mockResolvedValueOnce({ data: baseBuffer }).mockResolvedValueOnce({ data: pngBuffer });

    await service.draw({ id: 27, action: 1, operation: 1 }, 'job-layers', {} as any);

    expect(service.drawFailed).not.toHaveBeenCalled();
    expect(uploadService.uploadBufferByConfiguredStorage).toHaveBeenCalledTimes(3);
    expect(uploadService.uploadBufferByConfiguredStorage.mock.calls[1][0]).toMatchObject({ buffer: pngBuffer, contentType: 'image/png' });
    expect(uploadService.uploadBufferByConfiguredStorage.mock.calls[2][0]).toMatchObject({ buffer: pngBuffer, contentType: 'image/png' });
    expect(axios.get).toHaveBeenCalledTimes(2);
    const patch = midjourneyEntity.update.mock.calls[0][1];
    const fileInfo = JSON.parse(patch.fileInfo);
    expect(fileInfo.images).toHaveLength(3);
    expect(fileInfo.layers).toHaveLength(3);
    expect(fileInfo.usage).toEqual(usage);
    expect(fileInfo.images[1]).toMatchObject({ url: 'https://assets.example.com/1.png', z_index: 1, size: '2406x498', output_format: 'png', bounding_box: boundingBox, name: '标题', description: '透明标题图层' });
    const storedResponse = JSON.parse(patch.messageInfo);
    expect(storedResponse.data).toHaveLength(3);
    expect(storedResponse.data[2]).not.toHaveProperty('b64_json');
    expect(storedResponse.layers[1].url).toBe('https://assets.example.com/1.png');
    expect(storedResponse.imageUrl).toBe('https://assets.example.com/0.jpeg');
    midjourneyEntity.findOne.mockResolvedValue({ id: 27, status: 3, fileInfo: patch.fileInfo });
    const record = await service.getRecordById(27);
    expect(record.layers[1].bounding_box).toEqual(boundingBox);
    expect(record.images).toHaveLength(3);
    expect(record.usage).toEqual(usage);
    const storedRecord = { id: 27, mode: 'dola-seedream-5-0-pro-260628', isSaveImg: true, fileInfo: patch.fileInfo, extend: patch.extend, messageInfo: patch.messageInfo };
    midjourneyEntity.findAndCount.mockImplementation(async () => [[{ ...storedRecord }], 1]);
    const list = await service.getDrawList({ user: { id: 7 } }, {});
    expect(list.rows[0].layers[1].bounding_box).toEqual(boundingBox);
    expect(list.rows[0].images).toHaveLength(3);
    expect(list.rows[0].usage).toEqual(usage);
    const gallery = await service.getList({ page: 1, size: 20 });
    expect(gallery.rows[0]).toMatchObject({ id: 27 });
    for (const field of ['layers', 'images', 'messageInfo', 'extend', 'usage']) {
      expect(gallery.rows[0]).not.toHaveProperty(field);
    }
    expect(midjourneyEntity.findAndCount).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { rec: 1, status: 3, isDelete: 0 },
    }));
  });

  test('fails the entire task when an upstream layer has an error rather than silently discarding it', async () => {
    const { service } = makeService();
    service.midjourneyEntity.findOne.mockResolvedValue({ mode: 'dola-seedream-5-0-flash-260915', randomDrawId: 'draw-layer' });
    service.bindJobId = jest.fn();
    service.updateDrawStatus = jest.fn();
    service.updateDrawData = jest.fn();
    service.drawFailed = jest.fn();
    service.sendDrawCommand = jest.fn().mockResolvedValue({ data: [{ url: 'https://example.com/base.png', z_index: 0 }, { error: { message: 'layer rejected by provider' } }] });

    await service.draw({ id: 28, userId: 7, action: 1, operation: 1 }, 'job-layer-error', {} as any);
    expect(service.updateDrawData).not.toHaveBeenCalled();
    expect(service.drawFailed).toHaveBeenCalledTimes(1);
    expect(service.drawFailed).toHaveBeenCalledWith(expect.objectContaining({ id: 28 }), 'layer rejected by provider');
  });
});


describe('GPT Image 2.6 queue persistence and output storage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (axios.post as jest.Mock).mockResolvedValue({ data: { data: [{ url: 'https://example.com/result.webp' }] } });
  });

  test.each(['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare'])('retains advanced edit parameters across save and execute for %s', async model => {
    const { service } = makeService();
    const options = {
      quality: 'max', complexity: 'low', background: 'transparent', outputFormat: 'webp',
      outputCompression: 0, moderation: 'low', n: 2, size: '1536x1024',
      images: [{ file_id: 'file-reference' }], markup: { image_url: 'https://example.com/markup.png' },
      safetyIdentifier: 'hashed-user', user: 'legacy-user', stream: false, partialImages: 0,
    };
    const saved = await service.addDrawQueue({ mode: model, version: model, model, prompt: 'edit product', ...options });
    expect({ ...JSON.parse(saved.extend), size: saved.size }).toMatchObject(options);
    await service.sendDrawCommand(saved, { type: 'fast' });
    expect(axios.post).toHaveBeenCalledWith('https://gpt.example.com/v1/images/edits', expect.objectContaining({
      model, prompt: 'edit product', quality: 'max', complexity: 'low', background: 'transparent',
      output_format: 'webp', output_compression: 0, moderation: 'low', n: 2, size: '1536x1024',
      images: options.images, markup: options.markup, safety_identifier: 'hashed-user',
    }), expect.anything());
    const body = (axios.post as jest.Mock).mock.calls[0][1];
    expect(body).not.toHaveProperty('response_format');
    expect(body).not.toHaveProperty('image');
  });

  test('treats fewer final outputs than n as failed so the existing related-transaction refund runs', async () => {
    const { service, midjourneyEntity } = makeService();
    midjourneyEntity.findOne.mockResolvedValue({ mode: 'gpt-image-2.6-flare', version: 'gpt-image-2.6-flare', extend: JSON.stringify({ n: 2 }) });
    service.bindJobId = jest.fn();
    service.updateDrawStatus = jest.fn();
    service.sendDrawCommand = jest.fn().mockResolvedValue({ data: [{ url: 'https://example.com/one.png' }] });
    service.updateDrawData = jest.fn();
    service.drawFailed = jest.fn();
    await service.draw({ id: 30, action: 1, operation: 1 }, 'job-30', {} as any);
    expect(service.updateDrawData).not.toHaveBeenCalled();
    expect(service.drawFailed).toHaveBeenCalledWith(expect.objectContaining({ id: 30 }), expect.stringContaining('结果数量与请求不符'));
  });

  test.each([
    ['gif', 'image/gif', Buffer.from('GIF89a0000')],
    ['svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><path d="M0 0"/></svg>')],
  ])('preserves %s bytes, extension, all outputs and usage in stored results', async (format, contentType, buffer) => {
    const uploadService = {
      getUploadType: jest.fn().mockResolvedValue('r2'),
      uploadBufferByConfiguredStorage: jest.fn(async ({ filename }) => ({ storageType: 'r2', url: `https://assets.test/${filename}` })),
    };
    const { service, midjourneyEntity } = makeService(uploadService);
    const usage = { input_tokens: 20, output_tokens: 100 };
    const svgUsage = { model: 'svg-author', input_tokens: 5, output_tokens: 10 };
    await service.updateDrawData({ id: 28 }, {
      id: 'gpt26-result', imageUrls: [{ b64_json: (buffer as Buffer).toString('base64') }, { b64_json: (buffer as Buffer).toString('base64') }],
      mode: 'gpt-image-2.6-flare', usage, svg_usage: svgUsage,
    });
    expect(uploadService.uploadBufferByConfiguredStorage).toHaveBeenCalledTimes(2);
    expect(uploadService.uploadBufferByConfiguredStorage).toHaveBeenCalledWith(expect.objectContaining({ buffer, contentType, filename: expect.stringMatching(new RegExp(`\\.${format}$`)) }));
    const patch = midjourneyEntity.update.mock.calls[0][1];
    const fileInfo = JSON.parse(patch.fileInfo);
    expect(fileInfo.images).toHaveLength(2);
    expect(fileInfo.images[0].output_format).toBe(format);
    expect(fileInfo.usage).toEqual(usage);
    expect(fileInfo.svg_usage).toEqual(svgUsage);
    expect(patch.messageInfo).not.toContain('b64_json');
    midjourneyEntity.findOne.mockResolvedValue({ ...patch });
    expect(await service.getRecordById(28)).toMatchObject({ usage, svg_usage: svgUsage });
  });
});
