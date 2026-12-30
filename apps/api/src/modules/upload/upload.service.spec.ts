import { promises as files } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WishUtils from '@/common/utils/wishUtils';
import { promises as dns } from 'dns';
import axios from 'axios';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import * as ALIOSS from 'ali-oss';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { UploadService } from './upload.service';

jest.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: jest.fn() }));

describe('deployment-managed OSS', () => {
  const original = process.env;
  let config: GlobalConfigService;
  let repository: { find: jest.Mock; save: jest.Mock; findOne: jest.Mock };

  beforeEach(() => {
    process.env = {
      ...original,
      OPENFLOWER_OSS_ENABLED: 'true',
      OPENFLOWER_OSS_INTERNAL: 'false',
      OPENFLOWER_OSS_ORIGIN: '',
      OPENFLOWER_OSS_REGION: 'oss-cn-hangzhou',
      OPENFLOWER_OSS_BUCKET: 'test-media',
      OPENFLOWER_OSS_ACCESS_KEY_ID: 'fixture-id',
      OPENFLOWER_OSS_ACCESS_KEY_SECRET: 'fixture-secret',
      OPENFLOWER_CDN_ORIGIN: 'https://cdn.example.com',
    };
    repository = {
      find: jest.fn().mockResolvedValue([
        { configKey: 'storageStatus', configVal: '0' },
        { configKey: 'storageType', configVal: 'local' },
        { configKey: 'aliOssAcceleratedDomain', configVal: 'https://old.example.com' },
      ]),
      findOne: jest.fn(), save: jest.fn(),
    };
    config = new GlobalConfigService(repository as any, {} as any, { find: async () => [] } as any, {} as any, { current: jest.fn() } as any);
    jest.spyOn(config, 'initBaiduSensitive').mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
  });

  it('uploads directly to OSS and exposes only the CDN origin in public config', async () => {
    await config.initGetAllConfig();
    const service = new UploadService(config);
    const session = await service.getDirectUploadSession({ filename: 'photo.png', contentType: 'image/png', size: 100 });
    expect(session.uploadUrl).toBe('https://test-media.oss-cn-hangzhou.aliyuncs.com');
    expect(session.publicUrl).toBe('https://cdn.example.com/' + session.fields.key);
    expect(session.fields['x-oss-signature-version']).toBe('OSS4-HMAC-SHA256');
    expect(session.fields['x-oss-signature']).toMatch(/^[a-f0-9]{64}$/);
    const policy = JSON.parse(Buffer.from(session.fields.policy, 'base64').toString());
    expect(policy.conditions).toEqual(expect.arrayContaining([['eq', '$key', session.fields.key], ['content-length-range', 100, 100]]));
    const front = await config.queryFrontConfig({}, {} as any);
    expect(front).toMatchObject({ aliOssAcceleratedDomain: 'https://cdn.example.com' });
    expect(JSON.stringify([front, repository.save.mock.calls])).not.toContain('fixture-');
    expect(JSON.stringify(session)).not.toContain('fixture-secret');
    expect(await config.getConfigs(['aliOssAccessKeySecret'])).toBeUndefined();
  });

  it('keeps bucket ACLs on server uploads and can run without a CDN', async () => {
    delete process.env.OPENFLOWER_CDN_ORIGIN;
    await config.initGetAllConfig();
    const put = jest.spyOn(ALIOSS.prototype, 'put').mockResolvedValue({ url: 'https://test-media.oss-cn-hangzhou.aliyuncs.com/aigc/photo.png' });
    const result = await new UploadService(config).uploadBufferByConfiguredStorage({ filename: 'photo.png', buffer: Buffer.from('test') });
    expect(result).toEqual({ storageType: 'ali', url: 'https://test-media.oss-cn-hangzhou.aliyuncs.com/aigc/photo.png' });
    expect(put).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(put.mock.calls)).not.toContain('public-read');
  });

  it('uses the OSS custom domain for both upload paths, keeping the CDN for reads', async () => {
    process.env.OPENFLOWER_OSS_ORIGIN = 'https://upload.example.com/';
    await config.initGetAllConfig();
    const service = new UploadService(config);
    const session = await service.getDirectUploadSession({ filename: 'photo.png', contentType: 'image/png', size: 100 });
    expect(session.uploadUrl).toBe('https://upload.example.com');
    expect(session.publicUrl).toBe('https://cdn.example.com/' + session.fields.key);
    const put = jest.spyOn(ALIOSS.prototype, 'put').mockResolvedValue({ url: 'https://upload.example.com/aigc/photo.png' });
    const result = await service.uploadBufferByConfiguredStorage({ filename: 'photo.png', buffer: Buffer.from('test') });
    expect((put.mock.contexts[0] as any).options).toMatchObject({ cname: true, endpoint: { hostname: 'upload.example.com' } });
    expect(result.url).toBe('https://cdn.example.com/aigc/photo.png');
  });

  it('uses internal HTTPS for server uploads while browsers use the upload domain and CDN', async () => {
    process.env.OPENFLOWER_OSS_INTERNAL = 'true';
    process.env.OPENFLOWER_OSS_ORIGIN = 'https://upload.example.com';
    await config.initGetAllConfig();
    const service = new UploadService(config);
    const session = await service.getDirectUploadSession({ filename: 'photo.png', size: 100 });
    expect(session.uploadUrl).toBe('https://upload.example.com');
    expect(session.publicUrl).toBe('https://cdn.example.com/' + session.fields.key);
    const put = jest.spyOn(ALIOSS.prototype, 'put').mockResolvedValue({
      url: 'https://test-media.oss-cn-hangzhou-internal.aliyuncs.com/aigc/photo.png',
    });
    const result = await service.uploadBufferByConfiguredStorage({ filename: 'photo.png', buffer: Buffer.from('test') });
    expect((put.mock.contexts[0] as any).options).toMatchObject({
      authorizationV4: true, cname: false, endpoint: { hostname: 'oss-cn-hangzhou-internal.aliyuncs.com', protocol: 'https:' },
    });
    expect(result.url).toBe('https://cdn.example.com/aigc/photo.png');
  });

  it('keeps internal OSS URLs out of imported media links even without a CDN', async () => {
    process.env.OPENFLOWER_OSS_INTERNAL = 'true';
    delete process.env.OPENFLOWER_CDN_ORIGIN;
    await config.initGetAllConfig();
    const service = new UploadService(config);
    jest.spyOn(service, 'getBufferFromUrl').mockResolvedValue(Buffer.from('test'));
    const put = jest.spyOn(ALIOSS.prototype, 'put').mockResolvedValue({
      url: 'https://test-media.oss-cn-hangzhou-internal.aliyuncs.com/aigc/photo%201.png',
    });
    const url = await service.uploadFileByAliOssFromUrl({ filename: 'photo 1.png', url: 'https://example.com/image', dir: 'aigc' });
    expect(url).toBe('https://test-media.oss-cn-hangzhou.aliyuncs.com/aigc/photo%201.png');
    expect((put.mock.contexts[0] as any).options.endpoint.hostname).toBe('oss-cn-hangzhou-internal.aliyuncs.com');
  });

  it('retains database settings when the override is disabled', async () => {
    process.env.OPENFLOWER_OSS_ENABLED = 'false';
    await config.initGetAllConfig();
    expect(await config.getConfigs(['storageType', 'storageStatus', 'aliOssAcceleratedDomain'])).toEqual({
      storageType: 'local', storageStatus: '0', aliOssAcceleratedDomain: 'https://old.example.com',
    });
  });
});

describe('UploadService Cloudflare R2 storage', () => {
  const configs = {
    storageStatus: '1',
    storageType: 'r2',
    r2Status: '1',
    r2AccountId: '0'.repeat(32),
    r2AccessKeyId: 'access-key-id',
    r2SecretAccessKey: 'secret-access-key',
    r2Bucket: 'openflower-assets',
    r2PublicDomain: 'https://assets.example.com/',
  };

  let service: UploadService;
  let sendSpy: jest.SpyInstance;

  beforeEach(() => {
    const globalConfigService = {
      getConfigs: jest.fn(async (keys: string[]) => {
        if (keys.length === 1) return configs[keys[0]];
        return keys.reduce((result, key) => {
          result[key] = configs[key];
          return result;
        }, {});
      }),
    };
    service = new UploadService(globalConfigService as any);
    sendSpy = jest.spyOn(S3Client.prototype, 'send').mockResolvedValue({} as never);
    jest.spyOn(S3Client.prototype, 'destroy').mockImplementation(() => undefined);
    (getSignedUrl as jest.Mock).mockResolvedValue('https://account-id.r2.cloudflarestorage.com/signed-put');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('uploads a file buffer and returns its configured public URL', async () => {
    const result = await service.uploadFile({
      originalname: 'example image.png',
      filename: 'example image.png',
      buffer: Buffer.from('image'),
      mimetype: 'image/png',
      dir: 'canvas',
    });

    expect(result).toMatch(/^https:\/\/assets\.example\.com\/canvas\/example%20image[a-z0-9]+\.png$/);
    expect(sendSpy).toHaveBeenCalledTimes(1);
    const command = sendSpy.mock.calls[0][0] as PutObjectCommand;
    expect(command.input).toMatchObject({
      Bucket: 'openflower-assets',
      ContentType: 'image/png',
    });
    expect(command.input.Key).toMatch(/^canvas\/example image[a-z0-9]+\.png$/);
    expect(command.input).not.toHaveProperty('ACL');
  });

  test('downloads a URL and stores the response in R2', async () => {
    jest.spyOn(dns, 'lookup').mockResolvedValue([{ address: '8.8.8.8', family: 4 }] as never);
    jest.spyOn(axios, 'get').mockResolvedValue({
      data: Buffer.from('video'),
      headers: { 'content-type': 'video/mp4' },
    } as any);

    const result = await service.uploadFile('https://upstream.example.com/output.mp4', 'video');

    expect(result).toMatch(/^https:\/\/assets\.example\.com\/video\/.+\.mp4$/);
    const command = sendSpy.mock.calls[0][0] as PutObjectCommand;
    expect(command.input).toMatchObject({
      Bucket: 'openflower-assets',
      ContentType: 'video/mp4',
      Body: Buffer.from('video'),
    });
  });

  test('routes a buffer through the currently configured storage provider', async () => {
    const result = await service.uploadBufferByConfiguredStorage({
      filename: 'generated.png',
      buffer: Buffer.from('image'),
      dir: 'aigc',
      contentType: 'image/png',
    });

    expect(result).toEqual({
      storageType: 'r2',
      url: 'https://assets.example.com/aigc/generated.png',
    });
    const command = sendSpy.mock.calls[0][0] as PutObjectCommand;
    expect(command.input).toMatchObject({
      Bucket: 'openflower-assets',
      Key: 'aigc/generated.png',
      ContentType: 'image/png',
    });
  });

  test('falls back to the bounded multipart path when an older client omits size', async () => {
    await expect(service.getDirectUploadSession({ filename: 'photo.png' })).resolves.toEqual({ mode: 'proxy', storageType: 'r2' });
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  test('creates a short-lived direct upload session without exposing R2 credentials', async () => {
    const session = await service.getDirectUploadSession({
      filename: 'example image.png',
      contentType: 'image/png',
      size: 1024,
      dir: '../canvas/project 1',
      expireSeconds: 300,
    });

    expect(session).toMatchObject({
      mode: 'direct',
      storageType: 'r2',
      method: 'PUT',
      uploadUrl: 'https://account-id.r2.cloudflarestorage.com/signed-put',
      headers: { 'Content-Type': 'image/png' },
      expiresIn: 300,
    });
    expect(session.publicUrl).toMatch(/^https:\/\/assets\.example\.com\/canvas\/project1\/.+\.png$/);
    const [, command, options] = (getSignedUrl as jest.Mock).mock.calls[0];
    expect(command.input).toMatchObject({ ContentLength: 1024, ContentType: 'image/png' });
    expect(options.signableHeaders).toEqual(new Set(['content-type', 'content-length']));
    expect(JSON.stringify(session)).not.toContain('access-key-id');
    expect(JSON.stringify(session)).not.toContain('secret-access-key');
  });
});

it('copies a rendered video to local storage and keeps the temporary file independent', async () => {
  const dir = await files.mkdtemp(join(tmpdir(), 'speech-local-'));
  const path = join(dir, 'source.mp4');
  const storage = jest.spyOn(WishUtils, 'getLocalStoragePath').mockReturnValue(dir);
  try {
    await files.writeFile(path, 'video');
    const service = new UploadService({ getConfigs: async () => 'https://media.example' } as any);
    jest.spyOn(service, 'requireImageStorage').mockResolvedValue('local');
    const result = await service.uploadRenderedVideo(42, 'speech-output.mp4', path);
    expect(result.url).toBe('https://media.example/service_file/speech-output.mp4');
    expect(await files.readFile(join(dir, 'speech-output.mp4'), 'utf8')).toBe('video');
    expect(await files.readFile(path, 'utf8')).toBe('video');
  } finally {
    storage.mockRestore();
    await files.rm(dir, { recursive: true, force: true });
  }
});
