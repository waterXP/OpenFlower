import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { edgeDetail, fitFrames, sharedCrops, thumbHeight, thumbWidth, transitionFrames } from './speechJoin';
import { speechTiming, timingFilter } from './speechTiming';

const execute = promisify(execFile);
const input = (format: string) => ['-protocol_whitelist', 'file', '-f', format];
const base = ['-nostdin', '-v', 'error', '-threads', '2'];
export const MAX_SPEECH_MS = 15 * 60 * 1000;
export const MAX_SPEECH_CLIPS = 60;
const maxOutput = 400 * 1024 * 1024;
const fps = 30;

export async function checkSpeechTools() {
  try {
    const { stdout } = await execute('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 5000 });
    if (!/\blibx264\b/.test(stdout) || !/\baac\b/.test(stdout)) throw new Error();
    await execute('ffprobe', ['-version'], { timeout: 5000 });
  } catch {
    throw new ServiceUnavailableException('服务器需要安装支持 H.264 和 AAC 的 FFmpeg 及 ffprobe 才能自动拼接。');
  }
}

export async function speechWorkspace<T>(operation: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'openflower-speech-'));
  try {
    return await operation(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function inspect(dir: string, file: string) {
  const { stdout } = await execute('ffprobe', ['-v', 'error', ...input('mov'),
    '-show_entries', 'stream=codec_type,width,height,duration,start_time,nb_frames:format=duration', '-of', 'json', file],
  { cwd: dir, timeout: 10000, maxBuffer: 65536 });
  const info = JSON.parse(stdout);
  const stream = info.streams.find(item => item.codec_type === 'video');
  const seconds = Number(stream?.duration ?? info.format.duration);
  if (!stream || !Number.isFinite(seconds) || seconds <= 0) throw new BadRequestException('无法识别口播素材的时长');
  return {
    seconds, width: Number(stream.width), height: Number(stream.height), frames: Number(stream.nb_frames),
    hasAudio: info.streams.some(item => item.codec_type === 'audio'), start: Number(stream.start_time) || 0,
  };
}

export async function stageVideo(dir: string, index: number, bytes: Buffer, durationMs: number) {
  const file = index + '.mp4';
  await writeFile(join(dir, file), bytes);
  const info = await inspect(dir, file);
  const { seconds, width, height } = info;
  if (!(width > 0 && height > 0 && width * height <= 4096 * 2160) || seconds > 32 || seconds + 0.25 < durationMs / 1000)
    throw new BadRequestException('视频片段的画幅或时长不符合合成要求，请检查片段。');
  return info;
}

export async function cutFrame(dir: string, seconds: number) {
  // The timed take uses the full model video, including its final frame.
  await execute('ffmpeg', [...base, ...input('mov'), '-ss', String(Math.max(0, seconds - 0.25)),
    '-i', '0.mp4', '-map', '0:v:0', '-frames:v', '1', '-vf', 'reverse,scale=min(1920\\,iw):-2', '-q:v', '1', 'frame.jpg'],
  { cwd: dir, timeout: 15000 });
  return 'data:image/jpeg;base64,' + (await readFile(join(dir, 'frame.jpg'))).toString('base64');
}

export async function stageAudio(dir: string, audio: Buffer, format: 'mp3' | 'wav', totalMs: number) {
  await writeFile(join(dir, 'source'), audio);
  // MP3 bitrate-based duration estimates can drift by seconds. Count decoded samples instead.
  const { stdout } = await execute('ffmpeg', [...base, ...input(format), '-i', 'source', '-map', '0:a:0',
    '-t', String(MAX_SPEECH_MS / 1000 + 1), '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'],
  { cwd: dir, encoding: 'buffer', timeout: 45000, maxBuffer: (MAX_SPEECH_MS + 2000) * 16 });
  if (stdout.length > MAX_SPEECH_MS * 16) throw new BadRequestException('原声录音不能超过 15 分钟');
  if (Math.abs(stdout.length / 16 - totalMs) > 180)
    throw new BadRequestException('分段总时长与原音频时长不一致，已停止拼接。');
  return new Int16Array(stdout.buffer, stdout.byteOffset, stdout.length / 2);
}

type ClipInfo = Awaited<ReturnType<typeof stageVideo>>;

async function matchClip(dir: string, index: number, info: ClipInfo, original: Int16Array) {
  if (!info.hasAudio) return;
  // The model's guide track is only a timing reference. Account for stream
  // start offsets and pad any trailing silence to the video duration.
  const { stdout } = await execute('ffmpeg', [...base, '-copyts', ...input('mov'), '-i', index + '.mp4',
    '-map', '0:a:0', '-af', `asetpts=PTS-(${info.start})/TB,aresample=8000:async=1:first_pts=0`,
    '-ac', '1', '-t', String(info.seconds), '-f', 's16le', 'pipe:1'],
  { cwd: dir, encoding: 'buffer', timeout: 15000, maxBuffer: 600000 });
  const guide = new Int16Array(Math.round(info.seconds * 8000));
  guide.set(new Int16Array(stdout.buffer, stdout.byteOffset, stdout.length / 2).subarray(0, guide.length));
  return speechTiming(guide, original);
}

// Use a little motion from the end of the first take only when the speaker
// has finished and the framing matches. Never bring speech or a cut forward.
async function idleOpening(dir: string, info: ClipInfo, leadMs: number, idleMs: number) {
  const length = Math.min(800, idleMs - 120, leadMs);
  if (leadMs < 500 || length < 400 || leadMs > length * 4) return;
  const start = String(info.seconds - length / 1000);
  const pixels = 64 * 36;
  const { stdout } = await execute('ffmpeg', [...base, ...input('mov'), '-ss', start, '-i', '0.mp4',
    ...input('mov'), '-i', '0.mp4', '-filter_complex',
    '[1:v:0]trim=end_frame=1,setpts=PTS-STARTPTS[head];[0:v:0]fps=8,setpts=PTS-STARTPTS[tail];' +
    '[head][tail]concat=n=2:v=1:a=0,scale=64:36,format=gray', '-an', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'],
  { cwd: dir, encoding: 'buffer', timeout: 10000, maxBuffer: pixels * 12 });
  if (stdout.length < pixels * 4) return;
  for (let i = pixels; i < stdout.length; i += pixels) {
    let difference = 0;
    for (let j = 0; j < pixels; j++) difference += Math.abs(stdout[i + j] - stdout[j]);
    if (difference / pixels > 5) return;
  }
  return { start, length, frames: Math.round(leadMs * fps / 1000) };
}

const motion = `minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1:scd=none`;

// Read just the two endpoints. Seeking avoids decoding every frame twice.
async function endpoints(dir: string, index: number, seconds: number) {
  const file = index + '.mp4';
  const thumb = `scale=${thumbWidth}:${thumbHeight},format=gray`;
  const { stdout } = await execute('ffmpeg', [...base, ...input('mov'), '-i', file,
    ...input('mov'), '-ss', String(Math.max(0, seconds - 0.25)), '-t', '0.25', '-i', file,
    '-filter_complex', '[0:v:0]trim=end_frame=1,setpts=PTS-STARTPTS,split[a][b];' +
      `[a]${thumb}[h];[1:v:0]${thumb},reverse,trim=end_frame=1,setpts=PTS-STARTPTS[t];` +
      `[b]format=gray,pad=max(iw\\,${thumbWidth}):max(ih\\,${thumbHeight}),` +
      `crop=${thumbWidth}:${thumbHeight}:(iw-ow)/2:(ih-oh)/4[p];[h][t][p]vstack=inputs=3`,
    '-frames:v', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
  { cwd: dir, encoding: 'buffer', timeout: 15000 });
  const pixels = thumbWidth * thumbHeight;
  if (stdout.length !== pixels * 3) return;
  return { head: stdout.subarray(0, pixels), tail: stdout.subarray(pixels, 2 * pixels), detail: edgeDetail(stdout.subarray(2 * pixels)) };
}

// Interpolate the outgoing edit frame towards the actual next opening frame.
// Replace only quiet frames before the cut. Keep the next take on its own clock.
function joinTakes(filters: string[], lengths: number[], transitions: number[], start: number, end: number) {
  const parts: string[] = [];
  lengths.forEach((frames, i) => {
    if (i < start || i >= end) return;
    const count = transitions[i] || 0;
    const names = [`[main${i}]`];
    if (i > start && transitions[i - 1]) names.push(`[start${i}]`);
    if (count) names.push(`[end${i}]`);
    if (names.length === 1) {
      parts.push(`[v${i}]`);
      return;
    }
    filters.push(`[v${i}]split=${names.length}${names.join('')}`);
    const keep = frames - count;
    filters.push(`[main${i}]trim=end_frame=${keep},setpts=PTS-STARTPTS[body${i}]`);
    parts.push(`[body${i}]`);
    if (!count) return;
    // A duplicated look-ahead frame lets minterpolate drain at EOF.
    filters.push(
      `[end${i}]trim=start_frame=${keep - 1}:end_frame=${keep},setpts=PTS-STARTPTS[tail${i}]`,
      `[start${i + 1}]trim=end_frame=1,setpts=PTS-STARTPTS,tpad=stop=2:stop_mode=clone[head${i}]`,
      `[tail${i}][head${i}]concat=n=2:v=1:a=0,settb=AVTB,setpts='N*${count + 1}/(${fps}*TB)',` +
      `${motion},trim=start_frame=1:end_frame=${count + 1},setpts=PTS-STARTPTS[bridge${i}]`,
    );
    parts.push(`[bridge${i}]`);
  });
  filters.push(parts.join('') + `concat=n=${parts.length}:v=1:a=0,settb=1/${fps},setpts=N[out]`);
}

export async function renderSpeech(dir: string, durations: number[], format: string, clips: ClipInfo[], original: Int16Array) {
  const size = clips[0];
  const width = size.width - size.width % 2;
  const height = size.height - size.height % 2;
  let endMs = 0, endFrame = 0;
  const timing: ('retimed' | 'matched' | 'unverified')[] = [];
  const lengths: number[] = [];
  const matches: Awaited<ReturnType<typeof matchClip>>[] = [];
  const transitions: number[] = [];
  const sameSize = clips.every(c => c.width === width && c.height === height);
  const hd = Math.min(width, height) >= 64 && width * height <= 1920 * 1080;
  const canBlend = hd && await execute('ffmpeg', ['-hide_banner', '-filters'], { timeout: 5000 })
    .then(({ stdout }) => /\bminterpolate\b/.test(stdout)).catch(() => false);
  let startMs = 0;
  for (const [index, ms] of durations.entries()) {
    const audio = original.subarray(startMs * 8, (startMs + ms) * 8);
    matches.push(await matchClip(dir, index, clips[index], audio));
    if (index < durations.length - 1) transitions.push(canBlend ? transitionFrames(audio, fps) : 0);
    startMs += ms;
  }
  const detail: number[] = [];
  const joins: ReturnType<typeof fitFrames>[] = [];
  let previous: Buffer | undefined;
  if (sameSize && clips.length > 1) {
    for (const [index, clip] of clips.entries()) {
      const seconds = matches[index]?.points.length ? clip.seconds : Math.min(clip.seconds, durations[index] / 1000);
      const ends = await endpoints(dir, index, seconds).catch(() => undefined);
      if (index) joins.push(previous && ends && fitFrames(previous, ends.head));
      previous = ends?.tail;
      detail.push(ends?.detail || 0);
    }
  }
  // A scene change should not disable alignment for the other cuts.
  const crops: ReturnType<typeof sharedCrops> = [];
  for (let start = 0; start < joins.length;) {
    let end = start;
    while (joins[end]) end++;
    if (end > start) {
      const group = sharedCrops(joins.slice(start, end), width, height);
      group?.forEach((crop, i) => { crops[start + i] = crop; });
    }
    start = end + 1;
  }
  transitions.forEach((_, i) => {
    if (!joins[i] || !crops[i] || !matches[i] || !matches[i + 1]) transitions[i] = 0;
  });
  // Keep the decoder count and filter graph bounded for 30–60 clip jobs.
  const batched = clips.length > 6;
  const batchSize = batched ? 4 : clips.length;
  const manifest: string[] = [];
  const frameFilter = (index: number) => {
    const crop = crops[index];
    const align = crop ? `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y},` : '';
    const soft = detail[index] && detail[index] < detail[0] * 0.9;
    const sharpen = crop && soft ? ',unsharp=11:11:0.85:5:5:0'
      : crop && crop.width < width ? ',unsharp=7:7:0.55:5:5:0' : '';
    const aspect = crop ? '' : ':force_original_aspect_ratio=decrease';
    return `${align}scale=${width}:${height}:flags=lanczos${aspect},` +
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p${sharpen}`;
  };
  const audioOptions = (audioIndex: number) => ['-map', audioIndex + ':a:0', '-c:a', 'aac', '-b:a', '192k',
    '-af', 'asetpts=PTS-STARTPTS,apad', '-t', String(endMs / 1000)];
  for (let batchStart = 0; batchStart < clips.length; batchStart += batchSize) {
    const batchEnd = Math.min(batchStart + batchSize, clips.length);
    const inputs = durations.slice(batchStart, batchEnd)
      .flatMap((_, i) => [...input('mov'), '-threads', '2', '-i', (batchStart + i) + '.mp4']);
    let audioIndex = batchEnd - batchStart;
    const filters: string[] = [];
    for (let index = batchStart; index < batchEnd; index++) {
      const match = matches[index];
      const points = match?.points;
      timing.push(!points ? 'unverified' : points.length ? 'retimed' : 'matched');
      const leadMs = points?.[0]?.to || 0;
      const opening = index === 0 && canBlend && leadMs
        ? await idleOpening(dir, size, leadMs, match.idleMs).catch(() => undefined) : undefined;
      if (opening) {
        // Seek independently so FFmpeg never has to queue the entire take in memory.
        inputs.push(...input('mov'), '-ss', opening.start, '-threads', '2', '-i', '0.mp4');
        // Reserve the end of the lead-in for the move back to the first
        // speaking pose, instead of cutting abruptly from idle to frame zero.
        const idle = Math.floor(opening.length * 24 / 1000);
        const blend = Math.min(15, Math.floor(opening.frames / 5));
        const clock = `if(lt(N,${idle}),N*${opening.frames - blend}/${idle - 1},${opening.frames}+N-${idle})`;
        filters.push(`[${audioIndex}:v:0]setpts=PTS-STARTPTS,fps=24,tpad=stop_mode=clone:stop=3,trim=end_frame=${idle}[idle]`,
          '[0:v:0]trim=end_frame=4,setpts=PTS-STARTPTS,fps=24[head]',
          `[idle][head]concat=n=2:v=1:a=0,settb=AVTB,setpts='${clock}/(${fps}*TB)',${motion},` +
          `tpad=stop_mode=clone:stop_duration=0.25,trim=end_frame=${opening.frames},setpts=PTS-STARTPTS[opening]`);
        audioIndex++;
      }
      const retime = points?.length ? timingFilter(points, opening ? leadMs : 0) + ',' : '';
      endMs += durations[index];
      // Round cumulative boundaries, so sub-frame errors cannot accumulate across cuts.
      const frames = Math.round(endMs * fps / 1000) - endFrame;
      endFrame += frames;
      lengths.push(frames);
      const body = `[${index - batchStart}:v:0]setpts=PTS-STARTPTS,${retime}fps=${fps}:start_time=0`;
      if (opening) filters.push(body + '[speech]');
      const picture = opening ? '[opening][speech]concat=n=2:v=1:a=0' : body;
      filters.push(`${picture},${frameFilter(index)},tpad=stop_mode=clone:stop_duration=0.3,` +
        `trim=end_frame=${frames},setpts=PTS-STARTPTS[v${index}]`);
    }
    // At a batch boundary only the incoming head is needed for the bridge.
    // The following batch will start from that same frame on its own clock.
    if (transitions[batchEnd - 1]) {
      inputs.push(...input('mov'), '-threads', '1', '-i', batchEnd + '.mp4');
      filters.push(`[${audioIndex}:v:0]trim=end_frame=1,${frameFilter(batchEnd)}[start${batchEnd}]`);
    }
    joinTakes(filters, lengths, transitions, batchStart, batchEnd);
    const file = batched ? `part-${batchStart}.mp4` : 'result.mp4';
    const videoOptions = batched
      ? ['-preset', 'veryfast', '-crf', '17', '-maxrate', '3000k', '-bufsize', '6000k']
      : ['-preset', 'fast', '-crf', '15'];
    await execute('ffmpeg', [...base, ...inputs, ...(batched ? [] : [...input(format), '-i', 'source']),
      '-filter_complex_threads', '2', '-filter_complex', filters.join(';'), '-map', '[out]',
      '-map_metadata', '-1', '-c:v', 'libx264', '-threads', '3', ...videoOptions,
      ...(batched ? ['-an', '-video_track_timescale', '30000'] : audioOptions(audioIndex)),
      '-fs', String(maxOutput), '-movflags', '+faststart', file],
    { cwd: dir, timeout: 600000, killSignal: 'SIGKILL' });
    if (batched) {
      const count = lengths.slice(batchStart, batchEnd).reduce((a, b) => a + b, 0);
      if ((await inspect(dir, file)).frames !== count) throw new BadRequestException('口播分批合成帧数不一致，已停止合成。');
      manifest.push(`file ${file}\nduration ${(count / fps).toFixed(9)}`);
    }
  }
  if (batched) {
    // Remux the already encoded batches with the full recording once. Avoid
    // AAC priming gaps, repeated video compression and rounding at each seam.
    await writeFile(join(dir, 'parts.txt'), manifest.join('\n') + '\n');
    await execute('ffmpeg', [...base, ...input('concat'), '-safe', '1', '-i', 'parts.txt',
      ...input(format), '-i', 'source', '-map', '0:v:0', '-map_metadata', '-1', '-c:v', 'copy',
      ...audioOptions(1), '-fs', String(maxOutput), '-movflags', '+faststart', 'result.mp4'],
    { cwd: dir, timeout: 180000, killSignal: 'SIGKILL' });
  }
  const output = join(dir, 'result.mp4');
  const result = await inspect(dir, 'result.mp4');
  if ((await stat(output)).size >= maxOutput || result.frames !== endFrame || Math.abs(result.seconds - endMs / 1000) > 0.05)
    throw new BadRequestException('合成视频过大或时长校验失败，请降低分辨率后重试。');
  return { output, timing, joined: transitions.map(Boolean) };
}
