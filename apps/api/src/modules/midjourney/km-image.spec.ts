import axios from 'axios';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WishUtils from '@/common/utils/wishUtils';
import { extractErrorInfo } from '@/common/utils/safeLogger';
import type { KmConnection } from '../auth/km-models';
import { sendKmImage } from './km-image';

describe('AI-PaaS Seedream image requests', () => {
  const origin = 'http://localhost:12002';
  const proxy = 'http://127.0.0.1:12002/proxy';
  const config = { getConfigs: async () => ({ localhostLink: origin, localProxyLink: proxy }) };
  const local = origin + '/service_file/a.JPG';
  const jpeg = Buffer.from('ffd8ffdb', 'hex');
  const embedded = 'data:image/jpeg;base64,' + jpeg.toString('base64');
  const connection: KmConnection = {
    enabled: true, baseUrl: 'https://fixture.invalid', apiKey: 'fixture', ownerUserId: 1, credentialId: 0,
    km: { scene: 'image', model: 'dola-seedream-5-0-pro-260628', upstream: 'doubao-seedream-5-0-pro-260628' },
  };
  let directory: string;
  let post: jest.SpyInstance;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'openflower-seedream-'));
    writeFileSync(join(directory, 'a.JPG'), jpeg);
    jest.spyOn(WishUtils, 'getLocalStoragePath').mockReturnValue(directory);
    post = jest.spyOn(axios, 'post').mockResolvedValue({ data: { data: [{ url: 'result' }] } });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it('embeds local files in order without changing stored or public references', async () => {
    const signed = 'https://images.example/service_file/a.JPG?signature=abc%2B123';
    const remote = 'data:image/png;base64,iVBORw0KGgo=';
    const second = proxy + '/service_file/b.png?version=2';
    writeFileSync(join(directory, 'b.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
    const image = [local, signed, second, embedded];
    await sendKmImage(connection, { prompt: 'edit', image }, {}, config);
    expect(post.mock.calls[0][1].image).toEqual([embedded, signed, remote, embedded]);
    expect(image).toEqual([local, signed, second, embedded]);
  });

  it('sends a single local reference as a string', async () => {
    await sendKmImage(connection, { image: [local] }, {}, config);
    expect(post.mock.calls[0][1].image).toBe(embedded);
  });

  it.each([origin + '/service_file/missing.jpg', 'http://127.0.0.1:9999/service_file/a.JPG'])(
    'rejects unreadable or untrusted local images before posting %s', async url => {
      await expect(sendKmImage(connection, { image: [url] }, {}, config)).rejects.toThrow(/参考图/);
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('retains the transport error code for logging without including the request or retrying', async () => {
    post.mockRejectedValueOnce(Object.assign(new Error('private details'), { code: 'ECONNRESET' }));
    const failure = await sendKmImage(connection, { prompt: 'test' }, {}, config).catch(error => error);
    expect(extractErrorInfo(failure)).toMatchObject({ code: 'ECONNRESET', message: 'AI-PaaS 图片请求失败 (网络异常)' });
    expect(JSON.stringify(failure)).not.toContain('private details');
    expect(post).toHaveBeenCalledTimes(1);
  });
});
