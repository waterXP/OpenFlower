import {
  BadRequestException, Body, Controller, Get, HttpException, Post, Req, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { Repository } from 'typeorm';
import { SessionOnlyAuthGuard } from '@/common/auth/jwtAuth.guard';
import { downloadPublicMedia } from '@/common/utils/publicHttpTarget';
import { matchesMediaHeader, readLocalMedia } from '@/common/utils/localReferenceMedia';
import { parseAudioData } from '../audio/audioProvider.client';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { UploadService } from '../upload/upload.service';
import { lumaVideoEntity } from './entity/lumaVideo.entity';
import { isSeedance2Model } from './common/seedanceModel';
import { MAX_SPEECH_MS, MAX_SPEECH_CLIPS, checkSpeechTools, cutFrame, renderSpeech, speechWorkspace, stageAudio, stageVideo } from './common/speechVideo';

interface SpeechClip { id: number; durationMs: number }
const timingVersion = 3;

function validateClip(clip: SpeechClip) {
  if (!Number.isSafeInteger(clip?.id) || clip.id < 1 || !Number.isInteger(clip.durationMs)
    || clip.durationMs < 2000 || clip.durationMs > 30000) throw new BadRequestException('视频片段编号或时长无效');
  return { id: clip.id, durationMs: clip.durationMs };
}

@UseGuards(SessionOnlyAuthGuard)
@Controller('luma_video/speech')
export class SpeechVideoController {
  private readonly active = new Set<number>();
  private readonly rendering = new Map<number, string>();
  private readonly failures = new Map<string, { owner: number; reason: string }>();

  constructor(
    @InjectRepository(lumaVideoEntity) private readonly videos: Repository<lumaVideoEntity>,
    private readonly config: GlobalConfigService,
    private readonly upload: UploadService,
  ) {}

  @Get('ready')
  async ready() {
    if (await this.upload.requireImageStorage() === 'chevereto')
      throw new BadRequestException('当前图片存储不支持保存口播视频，请配置视频存储。');
    await checkSpeechTools();
    return { ready: true, maxDurationMs: MAX_SPEECH_MS, maxClips: MAX_SPEECH_CLIPS };
  }

  private async work<T>(owner: number, operation: (dir: string) => Promise<T>) {
    if (this.active.has(owner) || this.active.size >= 2)
      throw new ServiceUnavailableException('视频正在处理中，请稍后继续。已生成的片段无需重做。');
    this.active.add(owner);
    try {
      return await speechWorkspace(operation);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('暂时无法读取或合成口播片段，请核对素材后继续。已生成的片段无需重做。');
    } finally {
      this.active.delete(owner);
    }
  }

  private async ownedClip(userId: number, id: number) {
    const row = await this.videos.findOne({ where: { id, userId, status: 'completed', isDelete: 0 } });
    if (!row || !isSeedance2Model(row.model) || !row.video_url)
      throw new BadRequestException('视频片段未完成、不可用或无权访问');
    return row;
  }

  private async load(row: lumaVideoEntity) {
    const { localhostLink, localProxyLink } = await this.config.getConfigs(['localhostLink', 'localProxyLink']);
    const local = await readLocalMedia(row.video_url, [localhostLink, localProxyLink], 'video');
    const bytes = local?.bytes || await downloadPublicMedia(row.video_url, 200 * 1024 * 1024, 30000);
    if (!matchesMediaHeader(bytes, 'video/mp4') && !matchesMediaHeader(bytes, 'video/quicktime'))
      throw new BadRequestException('无法识别视频片段格式');
    return bytes;
  }

  @Post('frame')
  async frame(@Body() body: SpeechClip, @Req() req: Request) {
    const { id, durationMs } = validateClip(body);
    const owner = Number(req.user.id);
    const row = await this.ownedClip(owner, id);
    return this.work(owner, async dir => {
      const info = await stageVideo(dir, 0, await this.load(row), durationMs);
      return { image: await cutFrame(dir, info.hasAudio ? info.seconds : Math.min(durationMs / 1000, info.seconds)) };
    });
  }

  private async saved(owner: number, key: string) {
    const existing = await this.videos.findOne({ where: { userId: owner, luma_video_id: key, isDelete: 0, status: 'completed' } });
    if (existing?.video_url) return {
      url: existing.video_url, timing: existing.video_info?.speechTiming, joined: existing.video_info?.speechJoins, timingVersion,
    };
  }

  @Post('status')
  async status(@Body() body: { job: string }, @Req() req: Request) {
    const owner = Number(req.user.id);
    const job = body?.job;
    if (typeof job !== 'string' || !/^speech-[0-9a-f]{64}$/.test(job)) throw new BadRequestException('合成编号无效');
    if (this.rendering.get(owner) === job) return { pending: true, job };
    const failure = this.failures.get(job);
    if (failure?.owner === owner) throw new ServiceUnavailableException(failure.reason);
    const result = await this.saved(owner, job);
    if (result) return result;
    throw new ServiceUnavailableException('未找到合成结果。请继续合成，已有视频片段无需重新生成。');
  }

  @Post('compose')
  async compose(@Body() body: { clips: SpeechClip[]; audioData: string; preview?: boolean; deferred?: boolean }, @Req() req: Request) {
    const owner = Number(req.user.id);
    const preview = body?.preview === true;
    if (!Array.isArray(body?.clips) || (preview ? body.clips.length !== 1 : !body.clips.length || body.clips.length > MAX_SPEECH_CLIPS))
      throw new BadRequestException(preview ? '首段预览只需一个视频片段' : `每次合成需要 1 到 ${MAX_SPEECH_CLIPS} 个视频片段`);
    const clips = body.clips.map(validateClip);
    if (new Set(clips.map(clip => clip.id)).size !== clips.length) throw new BadRequestException('视频片段不能重复');
    const durations = clips.map(clip => clip.durationMs);
    const total = durations.reduce((sum, ms) => sum + ms, 0);
    if (total > MAX_SPEECH_MS) throw new BadRequestException('口播视频合计不能超过 15 分钟');
    const rows = await Promise.all(clips.map(clip => this.ownedClip(owner, clip.id)));
    const { buffer: recording, format: audioFormat } = parseAudioData(body.audioData, ['mp3', 'wav'], 42);
    const format = audioFormat === 'wav' ? 'wav' : 'mp3';
    if (!matchesMediaHeader(recording, format === 'wav' ? 'audio/wav' : 'audio/mpeg'))
      throw new BadRequestException('原声文件格式无效');
    const key = 'speech-' + createHash('sha256').update(JSON.stringify([timingVersion, owner, preview, clips])).update(recording).digest('hex');
    const pending = { pending: true, job: key, url: undefined, timing: undefined, joined: undefined, timingVersion };
    if (this.rendering.get(owner) === key) return pending;
    const render = async (dir: string) => {
      const existing = await this.saved(owner, key);
      if (existing) return existing;
      const original = await stageAudio(dir, recording, format, total);
      const staged: Awaited<ReturnType<typeof stageVideo>>[] = [];
      for (const [i, row] of rows.entries()) {
        staged.push(await stageVideo(dir, i, await this.load(row), durations[i]));
      }
      const { output, timing, joined } = await renderSpeech(dir, durations, format, staged, original);
      const { width, height } = staged[0];
      const { url } = await this.upload.uploadRenderedVideo(owner, 'speech-' + randomUUID() + '.mp4', output);
      if (!url) throw new ServiceUnavailableException('未能保存口播成片，请稍后继续合成');
      await this.videos.save({
        userId: owner, luma_video_id: key, status: 'completed', isDelete: 0, model: rows[0].model,
        aspect_ratio: rows[0].aspect_ratio, user_prompt: `原声口播 · ${total / 1000} 秒${preview ? '首段预览' : '合成视频'}`,
        video_url: url, cover_url: rows[0].cover_url,
        video_info: { state: 'completed', duration: total / 1000, video: { url, width, height }, speechTiming: timing, speechJoins: joined },
      });
      return { url, timing, joined, timingVersion };
    };
    this.failures.delete(key);
    if (body.deferred !== true || preview) return this.work(owner, render);
    // Keep long encodes independent of the proxy's request timeout. Repeated
    // requests for the same owner and source reattach to the same job.
    if (this.active.has(owner) || this.active.size >= 2)
      throw new ServiceUnavailableException('视频正在处理中，请稍后继续合成。');
    this.rendering.set(owner, key);
    void this.work(owner, render)
      .catch(error => {
        const reason = error instanceof BadRequestException ? error.message : '合成中断，请继续合成。已有片段无需重新生成。';
        this.failures.set(key, { owner, reason });
        if (this.failures.size > 64) this.failures.delete(this.failures.keys().next().value);
      })
      .finally(() => this.rendering.delete(owner));
    return pending;
  }
}
