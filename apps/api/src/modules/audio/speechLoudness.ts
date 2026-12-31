import { Logger } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const logger = new Logger('SpeechLoudness');
const targetLufs = -16;
const maxBytes = 80 * 1024 * 1024;

// Only process completed synthesis results. Never change reference samples or uploaded recordings.
export async function matchSpeechLoudness(audio: Buffer, format: 'wav' | 'mp3'): Promise<Buffer> {
  let dir: string | undefined;
  try {
    dir = await mkdtemp(join(tmpdir(), 'openflower-voice-'));
    const input = ['-protocol_whitelist', 'file', '-f', format, '-i', 'source'];
    const common = ['-nostdin', '-hide_banner', '-nostats', '-threads', '1', '-filter_threads', '1', ...input, '-map', '0:a:0'];
    const opts = { cwd: dir, timeout: 45000, maxBuffer: 128 * 1024, killSignal: 'SIGKILL' as const };
    await writeFile(join(dir, 'source'), audio, { mode: 0o600 });

    // Measure mono for playback on two speakers, on the same scale as stereo reference voices.
    const { stderr } = await execute('ffmpeg', [...common, '-af',
      'loudnorm=dual_mono=true:print_format=json', '-f', 'null', '-'], opts);
    const stats = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1));
    const loudness = Number(stats.input_i);
    const peak = Number(stats.input_tp);
    // Don't raise silence or extremely faint noise. Avoid transcoding already matched MP3s.
    if (!Number.isFinite(loudness) || !Number.isFinite(peak) || loudness < -50) return audio;
    const gain = Math.min(12, targetLufs - loudness);
    const ceiling = format === 'mp3' ? -2 : -1.5;
    if (Math.abs(gain) < 0.25 && peak <= ceiling) return audio;

    // Use a single gain per take, preserving the speaker's phrasing. Limit only transient
    // peaks at an oversampled rate, compensating the lookahead so lip sync stays intact.
    const filters = ['volume=' + gain.toFixed(2) + 'dB'];
    if (peak + gain > ceiling) {
      const { stdout } = await execute('ffprobe', ['-v', 'error', '-select_streams', 'a:0',
        '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', ...input], opts);
      const rate = Number(stdout.trim());
      if (!Number.isInteger(rate) || rate < 8000 || rate > 96000) return audio;
      filters.push('aresample=192000', `alimiter=limit=${10 ** (ceiling / 20)}:level=0:latency=1:release=30`, 'aresample=' + rate);
    }
    const output = 'matched.' + format;
    const codec = format === 'mp3' ? ['-c:a', 'libmp3lame', '-q:a', '1'] : ['-c:a', 'pcm_s16le', '-bitexact'];
    await execute('ffmpeg', [...common, '-v', 'error', '-xerror', '-af', filters.join(','), '-map_metadata', '-1',
      ...codec, '-fs', String(maxBytes), output], opts);
    const file = join(dir, output);
    const { size } = await stat(file);
    if (size <= 44 || size >= maxBytes) return audio;
    return await readFile(file);
  } catch {
    // The provider has already charged for this take. Keep the original on local failure.
    logger.warn('语音响度调整未完成，已保留原始配音。');
    return audio;
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => logger.warn('未能清理临时配音文件。'));
  }
}
