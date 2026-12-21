import { mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as requests from '@/common/utils/baseRequest';
import WishUtils from '@/common/utils/wishUtils';
import { kmMediaContext } from '../../auth/km-models';
import type { SeedanceVideoRequest } from './seedanceRequest';
import Utils from './utils';

describe('KM Seedance local reference images', () => {
  const origin = 'http://localhost:12002';
  const image = origin + '/service_file/cabin.png';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  const embedded = 'data:image/png;base64,' + png.toString('base64');
  const config = {
    seedanceUrl: 'https://gateway.invalid', seedanceToken: 'fixture', localhostLink: origin, localProxyLink: 'http://127.0.0.1:12002/proxy',
  };
  const globalConfig = {
    getConfigs: async (keys: string[]) => keys.length === 1 ? config[keys[0]] : Object.fromEntries(keys.map(key => [key, config[key]])),
  } as any;
  let directory: string;
  let post: jest.SpyInstance;

  const submit = (data: Partial<SeedanceVideoRequest>, model = 'doubao-seedance-2-0-260128') =>
    kmMediaContext.run({ km: { upstream: model } } as any, () =>
      Utils.seedanceCreateVideo(globalConfig, { model, prompt: '咖啡馆', ...data }));

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'openflower-seedance-'));
    writeFileSync(join(directory, 'cabin.png'), png);
    jest.spyOn(WishUtils, 'getLocalStoragePath').mockReturnValue(directory);
    post = jest.spyOn(requests, 'baseRequest').mockResolvedValue({ id: 'fixture' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it.each(['doubao-seedance-2-0-260128', 'doubao-seedance-2-0-fast-260128', 'doubao-seedance-2-5-260628'])(
    'embeds only the local reference in the outgoing %s request', async model => {
      const signed = 'https://images.example/service_file/cabin.png?signature=abc%2B123';
      const images = [image, signed, 'asset://abc', embedded];
      await submit({ images }, model);
      expect(post).toHaveBeenCalledTimes(1);
      expect(post.mock.calls[0][0].data.content).toEqual([
        { type: 'text', text: '咖啡馆' },
        ...[embedded, signed, 'asset://abc', embedded].map(url => ({ type: 'image_url', role: 'reference_image', image_url: { url } })),
      ]);
      expect(images[0]).toBe(image);
    },
  );

  it('preserves first and last frame order and handles encoded filenames', async () => {
    writeFileSync(join(directory, '尾帧.jpg'), Buffer.from('ffd8ffdb', 'hex'));
    await submit({ head_image: image, tail_image: origin + '/service_file/' + encodeURIComponent('尾帧.jpg') });
    expect(post.mock.calls[0][0].data.content.slice(1)).toEqual([
      { type: 'image_url', role: 'first_frame', image_url: { url: embedded } },
      { type: 'image_url', role: 'last_frame', image_url: { url: 'data:image/jpeg;base64,/9j/2w==' } },
    ]);
  });

  it('embeds native content from the configured proxy without modifying saved content', async () => {
    const url = config.localProxyLink + '/service_file/cabin.png?v=3';
    const item = { type: 'image_url', role: 'reference_image', image_url: { url } } as const;
    await submit({ content: [{ type: 'text', text: '咖啡馆' }, item] });
    expect(post.mock.calls[0][0].data.content[1]).toEqual({ ...item, image_url: { url: embedded } });
    expect(item.image_url.url).toBe(url);
  });

  it('leaves other Seedance channels unchanged', async () => {
    await Utils.seedanceCreateVideo(globalConfig, { model: 'doubao-seedance-2-0-260128', prompt: '咖啡馆', images: [image] });
    expect(post.mock.calls[0][0].data.content[1].image_url.url).toBe(image);
  });

  it.each(['missing.png', '..%2Fcabin.png', '..%5Ccabin.png', 'link.png', 'invalid.png', 'large.png', 'file.svg'])(
    'rejects invalid local reference %s before submission', async filename => {
      const path = join(directory, filename);
      if (filename === 'link.png') symlinkSync(join(directory, 'cabin.png'), path);
      if (filename === 'invalid.png') writeFileSync(path, 'not an image');
      if (filename === 'large.png') {
        writeFileSync(path, png);
        truncateSync(path, 30 * 1024 * 1024);
      }
      await expect(submit({ images: [origin + '/service_file/' + filename] })).rejects.toThrow(/参考图/);
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('does not resolve arbitrary private URLs as files', async () => {
    await expect(submit({ images: ['http://127.0.0.1:9999/service_file/cabin.png'] })).rejects.toThrow(/参考图/);
    expect(post).not.toHaveBeenCalled();
  });
});
