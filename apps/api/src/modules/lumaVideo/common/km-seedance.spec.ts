import { mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as requests from '@/common/utils/baseRequest';
import WishUtils from '@/common/utils/wishUtils';
import { kmMediaContext } from '../../auth/km-models';
import type { SeedanceVideoRequest } from './seedanceRequest';
import Utils from './utils';

describe('KM Seedance local reference media', () => {
  const origin = 'http://localhost:12002';
  const image = origin + '/service_file/cabin.png';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  const embedded = 'data:image/png;base64,' + png.toString('base64');
  const mp3 = Buffer.from('49443304000000000000fffb9000', 'hex');
  const audio = origin + '/service_file/clip.mp3';
  const embeddedAudio = 'data:audio/mpeg;base64,' + mp3.toString('base64');
  const video = origin + '/service_file/scene.mp4';
  const mp4 = Buffer.from('000000186674797069736f6d0000020069736f6d6d703431000000086d646174', 'hex');
  const embeddedVideo = 'data:video/mp4;base64,' + mp4.toString('base64');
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
    writeFileSync(join(directory, 'clip.mp3'), mp3);
    writeFileSync(join(directory, 'scene.mp4'), mp4);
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

  it('accepts canvas references from the alternate loopback name on the same port', async () => {
    const alias = (url: string) => url.replace('localhost', '127.0.0.1');
    await submit({ images: [alias(image)], reference_video_urls: [alias(video)], reference_audio_urls: [alias(audio)] }, 'doubao-seedance-2-5-260628');
    const blocks = post.mock.calls[0][0].data.content;
    expect(blocks).toEqual(expect.arrayContaining([
      expect.objectContaining({ image_url: { url: embedded } }),
      expect.objectContaining({ video_url: { url: embeddedVideo } }),
      expect.objectContaining({ audio_url: { url: embeddedAudio } }),
    ]));
  });

  it('preserves first and last frame order and handles encoded filenames', async () => {
    writeFileSync(join(directory, '尾帧.jpg'), Buffer.from('ffd8ffdb', 'hex'));
    await submit({ head_image: image, tail_image: origin + '/service_file/' + encodeURIComponent('尾帧.jpg') });
    expect(post.mock.calls[0][0].data.content.slice(1)).toEqual([
      { type: 'image_url', role: 'first_frame', image_url: { url: embedded } },
      { type: 'image_url', role: 'last_frame', image_url: { url: 'data:image/jpeg;base64,/9j/2w==' } },
    ]);
  });

  it.each(['doubao-seedance-2-0-260128', 'doubao-seedance-2-0-fast-260128', 'doubao-seedance-2-5-260628'])(
    'embeds local audio bytes so the remote %s model can read the reference', async model => {
      const referenceAudioUrls = [audio];
      await submit({ images: [image], reference_audio_urls: referenceAudioUrls }, model);
      expect(post).toHaveBeenCalledTimes(1);
      expect(post.mock.calls[0][0].data.content).toEqual([
        { type: 'text', text: '咖啡馆' },
        { type: 'image_url', role: 'reference_image', image_url: { url: embedded } },
        { type: 'audio_url', role: 'reference_audio', audio_url: { url: embeddedAudio } },
      ]);
      expect(referenceAudioUrls).toEqual([audio]);
    },
  );

  it.each(['doubao-seedance-2-0-260128', 'doubao-seedance-2-0-fast-260128', 'doubao-seedance-2-5-260628'])(
    'sends a standalone local video as a complete data URL for %s', async model => {
      const reference_video_urls = [video];
      await submit({ reference_video_urls }, model);
      expect(post).toHaveBeenCalledTimes(1);
      expect(post.mock.calls[0][0].data.content[1]).toEqual({
        type: 'video_url', role: 'reference_video', video_url: { url: embeddedVideo },
      });
      expect(reference_video_urls).toEqual([video]);
    },
  );

  it('keeps mixed media ordered and leaves public, asset and saved URLs unchanged', async () => {
    const mov = Buffer.from('0000001466747970717420200000000071742020000000086d646174', 'hex');
    writeFileSync(join(directory, '剪辑.mov'), mov);
    const local = config.localProxyLink + '/service_file/' + encodeURIComponent('剪辑.mov') + '?v=3';
    const signed = 'https://cdn.example/service_file/scene.mp4?signature=abc%2B123';
    const content = [video, signed, local, 'asset://abc'].map(url =>
      ({ type: 'video_url', role: 'reference_video', video_url: { url } } as const));
    await submit({ content: [
      { type: 'image_url', role: 'reference_image', image_url: { url: image } }, ...content,
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: audio } },
    ] }, 'doubao-seedance-2-5-260628');
    expect(post.mock.calls[0][0].data.content).toEqual([
      { type: 'image_url', role: 'reference_image', image_url: { url: embedded } },
      { ...content[0], video_url: { url: embeddedVideo } }, content[1],
      { ...content[2], video_url: { url: 'data:video/quicktime;base64,' + mov.toString('base64') } }, content[3],
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: embeddedAudio } },
    ]);
    expect(content.map(item => item.video_url.url)).toEqual([video, signed, local, 'asset://abc']);
  });

  it.each(['missing.mp4', 'link.mp4', 'broken.mp4', '..%2Fscene.mp4', '..%5Cscene.mp4', 'fake.mp4', 'clip.mp3', 'large.mp4'])(
    'rejects unsafe, invalid or oversized local video %s before submission', async filename => {
      const path = join(directory, filename);
      if (filename === 'link.mp4') symlinkSync(join(directory, 'scene.mp4'), path);
      if (filename === 'broken.mp4') writeFileSync(path, png);
      if (filename === 'fake.mp4') writeFileSync(path, Buffer.from('0000001466747970617669660000000061766966', 'hex'));
      if (filename === 'large.mp4') {
        writeFileSync(path, mp4);
        truncateSync(path, 48 * 1024 * 1024);
      }
      await expect(submit({ reference_video_urls: [origin + '/service_file/' + filename] })).rejects.toThrow(/参考视频|64 MB/);
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('counts embedded images and audio against the remaining video budget', async () => {
    const large = join(directory, 'large.mp4');
    writeFileSync(large, mp4);
    truncateSync(large, 48 * 1024 * 1024 - 4096);
    truncateSync(join(directory, 'clip.mp3'), 8192);
    await expect(submit({ content: [
      { type: 'image_url', role: 'reference_image', image_url: { url: image } },
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: audio } },
      { type: 'video_url', role: 'reference_video', video_url: { url: origin + '/service_file/large.mp4' } },
    ] })).rejects.toThrow('64 MB');
    expect(post).not.toHaveBeenCalled();
  });

  it('rejects unconfigured private video addresses without fetching them', async () => {
    await expect(submit({ reference_video_urls: ['http://127.0.0.1:9999/service_file/scene.mp4'] })).rejects.toThrow(/参考视频/);
    expect(post).not.toHaveBeenCalled();
  });

  it('embeds WAV audio in native content and preserves public audio URLs', async () => {
    const wav = Buffer.from('524946462400000057415645666d7420', 'hex');
    writeFileSync(join(directory, '声音.wav'), wav);
    const local = config.localProxyLink + '/service_file/' + encodeURIComponent('声音.wav');
    const signed = 'https://audio.example/clip.mp3?signature=abc%2B123';
    const content = [
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: local } },
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: signed } },
    ] as const;
    await submit({ content: [...content] }, 'doubao-seedance-2-5-260628');
    expect(post.mock.calls[0][0].data.content).toEqual([
      { ...content[0], audio_url: { url: 'data:audio/wav;base64,' + wav.toString('base64') } }, content[1],
    ]);
    expect(content[0].audio_url.url).toBe(local);
  });

  it.each(['missing.mp3', '..%2Fclip.mp3', '..%5Cclip.mp3', 'link.mp3', 'invalid.mp3', 'large.mp3', 'clip.aac'])(
    'rejects unreadable or invalid local reference audio %s before submission', async filename => {
      const path = join(directory, filename);
      if (filename === 'link.mp3') symlinkSync(join(directory, 'clip.mp3'), path);
      if (filename === 'invalid.mp3') writeFileSync(path, 'not an audio file');
      if (filename === 'large.mp3') {
        writeFileSync(path, mp3);
        truncateSync(path, 15 * 1024 * 1024 + 1);
      }
      await expect(submit({ images: [image], reference_audio_urls: [origin + '/service_file/' + filename] })).rejects.toThrow(/参考音频/);
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('rejects unconfigured private audio addresses without fetching them', async () => {
    await expect(submit({ images: [image], reference_audio_urls: ['http://127.0.0.1:9999/service_file/clip.mp3'] })).rejects.toThrow(/参考音频/);
    expect(post).not.toHaveBeenCalled();
  });

  it('embeds native content from the configured proxy without modifying saved content', async () => {
    const url = config.localProxyLink + '/service_file/cabin.png?v=3';
    const item = { type: 'image_url', role: 'reference_image', image_url: { url } } as const;
    await submit({ content: [{ type: 'text', text: '咖啡馆' }, item] });
    expect(post.mock.calls[0][0].data.content[1]).toEqual({ ...item, image_url: { url: embedded } });
    expect(item.image_url.url).toBe(url);
  });

  it('leaves other Seedance channels unchanged', async () => {
    await Utils.seedanceCreateVideo(globalConfig, { model: 'doubao-seedance-2-0-260128', prompt: '咖啡馆', images: [image], reference_video_urls: [video] });
    expect(post.mock.calls[0][0].data.content[1].image_url.url).toBe(image);
    expect(post.mock.calls[0][0].data.content[2].video_url.url).toBe(video);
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
