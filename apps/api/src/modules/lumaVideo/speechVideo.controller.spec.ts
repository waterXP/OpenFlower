import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as media from '@/common/utils/publicHttpTarget';
import { SpeechVideoController } from './speechVideo.controller';

const user = { user: { id: 42 } } as any;
const clips = [1, 2, 3, 4].map(id => ({ id, durationMs: 22650 }));
function setup() {
  const rows = clips.map(({ id }) => ({
    id, userId: 42, status: 'completed', video_url: 'https://media.example/' + id + '.mp4',
    model: 'seedance-2.5', mode: 'seedanceModel', aspect_ratio: '16:9', isDelete: 0,
  }));
  const repo = {
    findOne: jest.fn(async ({ where }) => rows.find(row => Object.entries(where).every(([k, v]) => row[k] === v))),
    save: jest.fn(async row => { rows.push(row); return row; }),
  };
  const uploadBufferByConfiguredStorage = jest.fn(async (_opts: any) => ({ url: 'https://media.example/final.mp4' }));
  const upload = {
    requireImageStorage: async () => 'local', uploadBufferByConfiguredStorage,
    uploadRenderedVideo: async (ownerId: number, filename: string, path: string) =>
      uploadBufferByConfiguredStorage({ ownerId, filename, buffer: readFileSync(path) }),
  };
  return { ctrl: new SpeechVideoController(repo as any, { getConfigs: async () => ({}) } as any, upload as any), repo, upload, rows };
}

it('requires owned completed Seedance tasks, never accepting an arbitrary media URL', async () => {
  const { ctrl, rows } = setup();
  await expect(ctrl.frame({ id: 'http://example.com', durationMs: 5000 } as any, user)).rejects.toThrow();
  rows[0].userId = 7;
  await expect(ctrl.frame(clips[0], user)).rejects.toThrow(/片段/);
  rows[0].userId = 42;
  rows[0].status = 'processing';
  await expect(ctrl.frame(clips[0], user)).rejects.toThrow(/片段/);
  await expect(ctrl.compose({ clips: [clips[0], clips[0]], audioData: '' }, user)).rejects.toThrow(/片段/);
  await expect(ctrl.compose({ clips: [...clips, ...clips], audioData: '' }, user)).rejects.toThrow(/片段/);
});

it('limits total duration and clip count before loading any video', async () => {
  const { ctrl, repo } = setup()
  const clips = Array.from({ length: 30 }, (_, id) => ({ id: id + 1, durationMs: 30000 }))
  await expect(ctrl.compose({ clips: [...clips, { id: 31, durationMs: 2000 }], audioData: '' }, user)).rejects.toThrow(/15 分钟/)
  await expect(ctrl.compose({ clips: Array(61).fill(clips[0]), audioData: '' }, user)).rejects.toThrow(/60/)
  expect(repo.findOne).not.toHaveBeenCalled()
})

const hasMediaTools = ['ffmpeg', 'ffprobe'].every(bin => spawnSync(bin, ['-version']).status === 0);
(hasMediaTools ? it : it.skip)('trims 4 videos to 90.6s, uses the original track, extracts the cut frame and reuses a completed merge', async () => {
  const { ctrl, repo, upload } = setup();
  const dir = mkdtempSync(join(tmpdir(), 'speech-test-'));
  const download = jest.spyOn(media, 'downloadPublicMedia');
  try {
    await ctrl.ready();
    const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { cwd: dir });
    ff('-f', 'lavfi', '-i', 'color=red:s=160x90:r=24:d=23', '-an', '-c:v', 'libx264', 'v.mp4');
    ff('-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '90.6', 'a.wav');
    const audioData = 'data:audio/wav;base64,' + readFileSync(join(dir, 'a.wav')).toString('base64');
    download.mockResolvedValue(readFileSync(join(dir, 'v.mp4')));
    expect((await ctrl.frame(clips[0], user)).image).toMatch(/^data:image\/jpeg;base64,/);
    const result = await ctrl.compose({ clips, audioData }, user);
    expect(result.url).toBe('https://media.example/final.mp4');
    expect(result.timing).toEqual(clips.map(() => 'unverified'));
    expect(result.joined).toEqual([false, false, false]);
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ userId: 42, status: 'completed', video_url: result.url }));
    writeFileSync(join(dir, 'final.mp4'), upload.uploadBufferByConfiguredStorage.mock.calls[0][0].buffer);
    const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', 'final.mp4'], { cwd: dir }).toString());
    expect(info.streams.map(s => s.codec_name)).toEqual(['h264', 'aac']);
    for (const stream of info.streams) expect(Math.abs(Number(stream.duration) - 90.6)).toBeLessThan(0.04);
    await ctrl.compose({ clips, audioData }, user);
    expect(upload.uploadBufferByConfiguredStorage).toHaveBeenCalledTimes(1);
    await expect(ctrl.compose({ clips: clips.slice(0, 2), audioData }, user)).rejects.toThrow(/时长/);
    await expect(ctrl.compose({ clips: clips.slice(0, 1), audioData }, user)).rejects.toThrow(/时长/);
    ff('-i', 'a.wav', '-t', '22.65', 'first.wav');
    const first = 'data:audio/wav;base64,' + readFileSync(join(dir, 'first.wav')).toString('base64');
    await ctrl.compose({ clips: clips.slice(0, 1), preview: true, audioData: first }, user);
    expect(repo.save).toHaveBeenLastCalledWith(expect.objectContaining({ user_prompt: expect.stringContaining('首段预览') }));
    writeFileSync(join(dir, 'preview.mp4'), upload.uploadBufferByConfiguredStorage.mock.calls[1][0].buffer);
    const preview = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', 'preview.mp4'], { cwd: dir }).toString());
    expect(preview.streams).toHaveLength(2);
    for (const stream of preview.streams) expect(Math.abs(Number(stream.duration) - 22.65)).toBeLessThan(0.04);
  } finally {
    download.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

(hasMediaTools ? it : it.skip)('retimes visible speech to the original recording, preserving audio, clip length and cached timing', async () => {
  const { ctrl, upload } = setup();
  const dir = mkdtempSync(join(tmpdir(), 'speech-align-'));
  const download = jest.spyOn(media, 'downloadPublicMedia');
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { cwd: dir });
  try {
    const sound = (delay: number) => `sine=f=360:r=24000:d=0.6,adelay=${delay}:all=1,apad=whole_dur=3`;
    ff('-f', 'lavfi', '-i', "color=black:s=160x90:r=30:d=3,drawbox=color=white:t=fill:enable='between(t,0.4,1)'",
      '-f', 'lavfi', '-i', sound(400), '-c:v', 'libx264', '-c:a', 'aac', 'model.mp4');
    ff('-f', 'lavfi', '-i', sound(1500), 'original.wav');
    download.mockResolvedValue(readFileSync(join(dir, 'model.mp4')));
    const body = {
      preview: true, clips: [{ id: 1, durationMs: 3000 }],
      audioData: 'data:audio/wav;base64,' + readFileSync(join(dir, 'original.wav')).toString('base64'),
    };
    const preview = await ctrl.compose(body, user);
    expect(preview.timing).toEqual(['retimed']);
    expect(await ctrl.compose(body, user)).toEqual(preview);
    expect(upload.uploadBufferByConfiguredStorage).toHaveBeenCalledTimes(1);
    writeFileSync(join(dir, 'preview.mp4'), upload.uploadBufferByConfiguredStorage.mock.calls[0][0].buffer);
    const brightness = (t: string) => ff('-ss', t, '-i', 'preview.mp4', '-frames:v', '1',
      '-vf', 'scale=1:1,format=gray', '-f', 'rawvideo', '-')[0];
    expect(brightness('0.7')).toBeLessThan(20);
    expect(brightness('1.8')).toBeGreaterThan(230);
    expect(brightness('2.9')).toBeLessThan(20);
    const samples = ff('-i', 'preview.mp4', '-vn', '-ar', '8000', '-f', 's16le', '-');
    expect(Math.abs(samples.length / 16000 - 3)).toBeLessThan(0.05);
    expect(samples.subarray(0, 16000).every(x => x === 0)).toBe(true);
    expect(samples.subarray(26000, 31000).some(x => x !== 0)).toBe(true);
    const final = await ctrl.compose({ ...body, preview: false }, user);
    expect(final.timing).toEqual(['retimed']);
    expect(upload.uploadBufferByConfiguredStorage).toHaveBeenCalledTimes(2);
  } finally {
    download.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

(hasMediaTools ? it : it.skip)('fills a long opening from matching idle footage and corrects opposite timing shifts independently across a cut', async () => {
  const { ctrl, upload } = setup();
  const dir = mkdtempSync(join(tmpdir(), 'speech-cuts-'));
  const download = jest.spyOn(media, 'downloadPublicMedia');
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { cwd: dir, maxBuffer: 3 * 1024 * 1024 });
  try {
    for (const [i, start] of [0.4, 1.2].entries()) {
      const video = "color=black:s=160x90:r=24:d=3,drawbox=color=white:t=fill:enable='between(t," +
        start + ',' + (start + 0.6) + ")',drawbox=x=8:y=8:w=16:h=16:color=gray:t=fill:enable='between(t,2.35,2.65)'";
      ff('-f', 'lavfi', '-i', video, '-f', 'lavfi', '-i',
        `sine=f=360:r=24000:d=0.6,adelay=${start * 1000}:all=1,apad=whole_dur=3`,
        '-c:v', 'libx264', '-c:a', 'aac', i + '.mp4');
      download.mockResolvedValueOnce(readFileSync(join(dir, i + '.mp4')));
    }
    ff('-f', 'lavfi', '-i', 'sine=f=360:r=24000:d=0.6,adelay=1500:all=1,apad=whole_dur=2,aloop=loop=1:size=48000,apad=whole_dur=6', 'a.wav');
    const result = await ctrl.compose({
      clips: [1, 2].map(id => ({ id, durationMs: 3000 })),
      audioData: 'data:audio/wav;base64,' + readFileSync(join(dir, 'a.wav')).toString('base64'),
    }, user);
    expect(result.timing).toEqual(['retimed', 'retimed']);
    writeFileSync(join(dir, 'result.mp4'), upload.uploadBufferByConfiguredStorage.mock.calls[0][0].buffer);
    const frames = ff('-i', 'result.mp4', '-vf', 'format=gray', '-f', 'rawvideo', '-');
    const area = 160 * 90;
    const pixel = (t: number, x: number) => frames[Math.round(t * 30) * area + 16 * 160 + x];
    expect(frames.length).toBe(180 * area);
    expect(pixel(0.5, 16)).toBeGreaterThan(85);
    for (const t of [0.5, 1.2, 2.4, 3.2, 4.5]) expect(pixel(t, 80)).toBeLessThan(20);
    for (const t of [1.8, 3.8]) expect(pixel(t, 80)).toBeGreaterThan(230);
    // A silent ending in a different shot must stay at the end.
    ff('-i', '0.mp4', '-vf', "drawbox=color=white:t=fill:enable='gte(t,2.3)'", '-c:a', 'copy', 'cut.mp4');
    download.mockResolvedValueOnce(readFileSync(join(dir, 'cut.mp4')));
    ff('-i', 'a.wav', '-t', '3', 'short.wav');
    await ctrl.compose({ clips: [{ id: 1, durationMs: 3000 }],
      audioData: 'data:audio/wav;base64,' + readFileSync(join(dir, 'short.wav')).toString('base64') }, user);
    writeFileSync(join(dir, 'single.mp4'), upload.uploadBufferByConfiguredStorage.mock.calls[1][0].buffer);
    const single = ff('-i', 'single.mp4', '-vf', 'scale=1:1,format=gray', '-f', 'rawvideo', '-');
    expect(single[15]).toBeLessThan(20);
    expect(single[54]).toBeGreaterThan(230);
    expect(single[88]).toBeGreaterThan(230);
  } finally {
    download.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

(hasMediaTools ? it : it.skip)('keeps every frame on time after interpolating a 2.42 s opening from a 24 fps take', async () => {
  const { ctrl, upload } = setup();
  const dir = mkdtempSync(join(tmpdir(), 'speech-intro-'));
  const download = jest.spyOn(media, 'downloadPublicMedia');
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { cwd: dir });
  try {
    const sound = (ms: number) => `sine=f=360:r=24000:d=0.6,adelay=${ms}:all=1,apad=whole_dur=5`;
    ff('-f', 'lavfi', '-i', "color=black:s=160x90:r=24:d=5.04,drawbox=color=white:t=fill:enable='between(t,0.94,1.54)'",
      '-f', 'lavfi', '-i', sound(940), '-c:v', 'libx264', '-c:a', 'aac', 'model.mp4');
    ff('-f', 'lavfi', '-i', sound(3360), 'original.wav');
    download.mockResolvedValue(readFileSync(join(dir, 'model.mp4')));
    await ctrl.compose({ preview: true, clips: [{ id: 1, durationMs: 5000 }],
      audioData: 'data:audio/wav;base64,' + readFileSync(join(dir, 'original.wav')).toString('base64') }, user);
    writeFileSync(join(dir, 'result.mp4'), upload.uploadBufferByConfiguredStorage.mock.calls[0][0].buffer);
    // A player may hold a frame through a timestamp hole even with the correct total duration.
    const pts = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'packet=pts_time', '-of', 'csv=p=0', 'result.mp4'], { cwd: dir })
      .toString().trim().split('\n').map(Number).sort((a, b) => a - b);
    expect(pts.map(t => Math.round(t * 30))).toEqual(Array.from({ length: 150 }, (_, i) => i));
    const frames = ff('-i', 'result.mp4', '-vf', 'scale=1:1,format=gray', '-f', 'rawvideo', '-');
    expect(Math.abs(frames.findIndex(x => x > 200) - 3.36 * 30)).toBeLessThan(2);
  } finally {
    download.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

(hasMediaTools ? it : it.skip)('uses the outgoing and incoming frames for a silent bridge, preserving both clip clocks', async () => {
  const { ctrl, upload } = setup();
  const dir = mkdtempSync(join(tmpdir(), 'speech-bridge-'));
  const download = jest.spyOn(media, 'downloadPublicMedia');
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { cwd: dir });
  try {
    const sound = 'sine=f=420:r=24000:d=1.4,adelay=300:all=1,apad=whole_dur=2';
    for (const x of [71, 75]) {
      ff('-f', 'lavfi', '-i', `color=gray:s=160x90:r=24:d=2,drawbox=x=${x}:y=10:w=16:h=70:color=black:t=fill`,
        '-f', 'lavfi', '-i', sound, '-c:v', 'libx264', '-c:a', 'aac', x + '.mp4');
      download.mockResolvedValueOnce(readFileSync(join(dir, x + '.mp4')));
    }
    ff('-f', 'lavfi', '-i', sound + ',aloop=loop=1:size=48000', 'original.wav');
    const result = await ctrl.compose({ clips: [1, 2].map(id => ({ id, durationMs: 2000 })),
      audioData: 'data:audio/wav;base64,' + readFileSync(join(dir, 'original.wav')).toString('base64') }, user);
    expect(result).toMatchObject({ joined: [true] });
    writeFileSync(join(dir, 'result.mp4'), upload.uploadBufferByConfiguredStorage.mock.calls[0][0].buffer);
    const frames = ff('-i', 'result.mp4', '-vf', 'crop=100:30:30:30,format=gray', '-f', 'rawvideo', '-');
    expect(frames.length).toBe(120 * 3000);
    const edge = (i: number) => frames.subarray(i * 3000, i * 3000 + 100).findIndex(v => v < 65);
    expect(Math.abs(edge(59) - edge(60))).toBeLessThanOrEqual(1);
    expect(Math.abs(edge(20) - edge(90))).toBeLessThanOrEqual(1);
  } finally {
    download.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

(hasMediaTools ? it : it.skip)('uses the actual final frame of a take with an audio guide at native HD size', async () => {
  const { ctrl } = setup();
  const dir = mkdtempSync(join(tmpdir(), 'speech-frame-'));
  const download = jest.spyOn(media, 'downloadPublicMedia');
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { cwd: dir });
  try {
    ff('-f', 'lavfi', '-i', "color=black:s=1280x720:r=24:d=3,drawbox=color=white:t=fill:enable='eq(n,71)'",
      '-f', 'lavfi', '-i', 'sine=d=3', '-c:v', 'libx264', '-c:a', 'aac', 'raw.mp4');
    download.mockResolvedValue(readFileSync(join(dir, 'raw.mp4')));
    const { image } = await ctrl.frame({ id: 1, durationMs: 2300 }, user);
    writeFileSync(join(dir, 'tail.jpg'), Buffer.from(image.split(',')[1], 'base64'));
    const luma = ff('-i', 'tail.jpg', '-vf', 'format=gray', '-f', 'rawvideo', '-');
    expect(luma.length).toBe(1280 * 720);
    expect(luma[0]).toBeGreaterThan(230);
  } finally {
    download.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

(hasMediaTools ? it : it.skip)('joins across render batches without repeating a billed clip and keeps the same clock', async () => {
  const { ctrl, rows, upload } = setup();
  for (let id = 5; id <= 7; id++) rows.push({ ...rows[0], id });
  const dir = mkdtempSync(join(tmpdir(), 'speech-batch-'));
  const download = jest.spyOn(media, 'downloadPublicMedia');
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { cwd: dir });
  try {
    const sound = 'sine=f=420:r=24000:d=1.4,adelay=300:all=1,apad=whole_dur=2.04';
    ff('-f', 'lavfi', '-i', 'color=gray:s=128x72:r=24:d=2.04', '-f', 'lavfi', '-i', sound,
      '-c:v', 'libx264', '-c:a', 'aac', 'take.mp4');
    ff('-f', 'lavfi', '-i', sound + ',aloop=loop=6:size=48960', 'source.wav');
    download.mockResolvedValue(readFileSync(join(dir, 'take.mp4')));
    const body = { clips: rows.map(({ id }) => ({ id, durationMs: 2040 })), deferred: true,
      audioData: 'data:audio/wav;base64,' + readFileSync(join(dir, 'source.wav')).toString('base64') };
    const first = await ctrl.compose(body, user);
    expect(first).toMatchObject({ pending: true });
    const job = (first as { job: string }).job;
    expect(await ctrl.compose(body, user)).toEqual(first);
    await expect(ctrl.status({ job }, { user: { id: 777 } } as any)).rejects.toThrow();
    let result = await ctrl.status({ job }, user);
    while ('pending' in result) {
      await new Promise(resolve => setTimeout(resolve, 100));
      result = await ctrl.status({ job }, user);
    }
    expect(result.joined).toEqual(Array(6).fill(true));
    expect(download).toHaveBeenCalledTimes(7);
    expect(upload.uploadBufferByConfiguredStorage).toHaveBeenCalledTimes(1);
    writeFileSync(join(dir, 'result.mp4'), upload.uploadBufferByConfiguredStorage.mock.calls[0][0].buffer);
    const pts = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'packet=pts_time', '-of', 'csv=p=0', 'result.mp4'], { cwd: dir })
      .toString().trim().split('\n').map(Number).sort((a, b) => a - b);
    expect(pts.map(t => Math.round(t * 30))).toEqual(Array.from({ length: Math.round(14.28 * 30) }, (_, i) => i));
  } finally {
    download.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
