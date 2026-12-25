import { assertPlatformToolAllowed } from '../auth/km-billing';
import { approvedCredentialTarget } from '@/common/utils/approvedCredentialTarget';
import { HttpException, HttpStatus, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import axios from 'axios';
import { createHash } from 'crypto';
import { Request } from 'express';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { UploadService } from '../upload/upload.service';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { ModelsellCredentialService } from '../modelsell/modelsell-credential.service';
import { AudioSettlementService } from './audioSettlement.service';
import { createPublicOnlyAgents, normalizePublicHttpTarget } from '@/common/utils/publicHttpTarget';
import { AudioGenerationEntity } from './audioGeneration.entity';
import { AUDIO_MUSIC_TOOLS, audioMusicTaskIds, buildAudioMusicRequest, normalizeAudioMusicTask, unwrapAudioMusicResponse } from './audioMusic.contract';

interface MusicCredential { baseUrl: string; apiKey: string; scope: string; userKey: boolean; }

@Injectable()
export class AudioMusicService implements OnModuleInit, OnModuleDestroy {
  private readonly polling = new Map<number, Promise<AudioGenerationEntity>>();
  private recovering = false;
  private timer: ReturnType<typeof setInterval>;

  constructor(
    @InjectRepository(AudioGenerationEntity) private readonly repo: Repository<AudioGenerationEntity>,
    private readonly config: GlobalConfigService,
    private readonly upload: UploadService,
    private readonly balance: UserBalanceService,
    private readonly credentials: ModelsellCredentialService,
    private readonly settlement: AudioSettlementService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.recoverPending().catch(() => {}); }, 10000);
    this.timer.unref?.();
    void this.recoverPending().catch(() => {});
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  catalog() { return AUDIO_MUSIC_TOOLS.map(tool => ({ ...tool, label: tool.displayName, route: 'href' in tool ? tool.href : undefined })); }

  private async credential(req: Request): Promise<MusicCredential> {
    const own = (req as any).modelsellCredential;
    const settings = own ? null : await this.config.getConfigs(['sunoProxyUrl', 'sunoProxyKey']);
    const baseUrl = String(own?.baseUrl || settings?.sunoProxyUrl || '').replace(/\/$/, '');
    const apiKey = String(own?.apiKey || settings?.sunoProxyKey || '').trim();
    if (!apiKey || !/^https?:\/\//.test(baseUrl)) throw new HttpException('请配置自有 API Key 或管理员音乐通道', HttpStatus.BAD_REQUEST);
    const fingerprint = createHash('sha256').update(`${baseUrl}\n${apiKey}`).digest('hex').slice(0, 16);
    return { baseUrl: approvedCredentialTarget(baseUrl, own ? 'modelsell' : 'suno'), apiKey, scope: own ? `modelsell:${own.credentialId}:${fingerprint}` : `platform:${fingerprint}`, userKey: !!own };
  }

  async submit(req: Request, body: any) {
    assertPlatformToolAllowed(req);
    const request = buildAudioMusicRequest(body);
    const tool = AUDIO_MUSIC_TOOLS.find(item => item.operation === request.operation);
    if (!tool?.enabled) throw new HttpException(tool && 'disabledReason' in tool ? tool.disabledReason : '当前音乐工具暂未开放', HttpStatus.BAD_REQUEST);
    const credential = await this.credential(req);
    const userId = Number(req.user.id);
    const settings = await this.config.getConfigs(['sunoPrice', 'suno_integral_type']);
    const configuredPrice = Number(settings?.sunoPrice || 0);
    if (!Number.isFinite(configuredPrice) || configuredPrice < 0) throw new HttpException('音乐积分价格配置无效', HttpStatus.BAD_REQUEST);
    const price = Math.ceil(configuredPrice);
    const integralType = settings?.suno_integral_type || 'mjDraw';
    if (!credential.userKey) await this.balance.validateBalanceForUser(userId, integralType, price);
    const metadata: Record<string, any> = { operation: request.operation, credentialScope: credential.scope, price, integralType, charged: false, refundPending: false, ...request.payload };
    const record = await this.repo.save({ userId, mode: 'music', model: request.model, text: request.text, format: request.operation === 'lyrics' ? 'txt' : 'mp3', status: 1, requestMetadata: metadata, resultMetadata: { operation: request.operation, outputs: [] } } as any);
    metadata.billingRelatedId = `audio_music_${record.id}`;
    try {
      await this.repo.update(record.id, { requestMetadata: metadata } as any);
      if (price > 0 && !credential.userKey) {
        await this.settlement.charge(record.id);
        metadata.charged = true;
      }
      const response = await axios.post(`${credential.baseUrl}${request.path}`, request.payload, { headers: { Authorization: `Bearer ${credential.apiKey}`, 'Content-Type': 'application/json' }, timeout: 30000, maxRedirects: 0 });
      const taskIds = audioMusicTaskIds(unwrapAudioMusicResponse(response.data));
      await this.repo.update(record.id, { upstreamId: taskIds[0], resultMetadata: { operation: request.operation, taskIds, outputs: [] } } as any);
      return this.repo.findOne({ where: { id: record.id, userId } });
    } catch (error: any) {
      await this.fail(record.id, userId, metadata, this.message(error));
      throw new HttpException(this.message(error), this.status(error));
    }
  }

  async task(req: Request, id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpException('音乐任务参数错误', HttpStatus.BAD_REQUEST);
    const row = await this.repo.findOne({ where: { id, userId: Number(req.user.id), mode: 'music' } });
    if (!row || !['lyrics', 'stem'].includes((row as any).requestMetadata?.operation)) throw new HttpException('音乐任务不存在或无权访问', HttpStatus.NOT_FOUND);
    if (row.status !== 1) return row;
    const credential = await this.credential(req);
    if ((row as any).requestMetadata?.credentialScope !== credential.scope) throw new HttpException('此任务由另一份 API Key 创建，请切回原通道后刷新', HttpStatus.CONFLICT);
    return this.poll(row, credential);
  }

  private poll(row: AudioGenerationEntity, credential: MusicCredential) {
    const existing = this.polling.get(row.id);
    if (existing) return existing;
    const promise = this.refresh(row, credential).finally(() => this.polling.delete(row.id));
    this.polling.set(row.id, promise);
    return promise;
  }

  private async refresh(row: AudioGenerationEntity, credential: MusicCredential) {
    const metadata = (row as any).requestMetadata || {};
    const result = (row as any).resultMetadata || {};
    const taskIds = Array.isArray(result.taskIds) ? result.taskIds : row.upstreamId ? [row.upstreamId] : [];
    if (!taskIds.length) {
      await this.repo.update({ id: row.id, status: 1 }, { updatedAt: new Date() });
      return row;
    }
    const tasks = [];
    for (const taskId of taskIds) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(taskId))) throw new HttpException('无效的上游任务 ID', HttpStatus.BAD_GATEWAY);
      const response = await axios.get(`${credential.baseUrl}/suno/fetch/${encodeURIComponent(taskId)}`, { headers: { Authorization: `Bearer ${credential.apiKey}` }, timeout: 20000, maxRedirects: 0 });
      tasks.push(normalizeAudioMusicTask(unwrapAudioMusicResponse(response.data)));
    }
    const failed = tasks.find(task => task.state === 'failure');
    if (failed) { await this.fail(row.id, row.userId, metadata, failed.reason); return this.repo.findOne({ where: { id: row.id, userId: row.userId } }); }
    if (tasks.some(task => task.state !== 'success')) {
      await this.repo.update({ id: row.id, status: 1 }, { updatedAt: new Date() });
      return row;
    }
    try {
      const outputs = tasks.flatMap(task => task.outputs);
      if (!outputs.length || (metadata.operation === 'lyrics' && !outputs.some(output => output.text)) || (metadata.operation === 'stem' && !outputs.some(output => output.audioUrl))) throw new Error('Suno 已完成但未返回所需结果');
      for (let index = 0; index < outputs.length; index++) {
        const output = outputs[index];
        if (!output.audioUrl) continue;
        await normalizePublicHttpTarget(output.audioUrl);
        const downloaded = await axios.get(output.audioUrl, { ...createPublicOnlyAgents(), proxy: false, responseType: 'arraybuffer', timeout: 60000, maxContentLength: 80 * 1024 * 1024, maxRedirects: 0 });
        const buffer = Buffer.from(downloaded.data);
        if (!buffer.length) throw new Error('Suno 返回的音频为空');
        const isWav = buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE';
        const stored = await this.upload.uploadBufferByConfiguredStorage({ ownerId: Number(row.userId), filename: `suno-tool-${row.id}-${index}.${isWav ? 'wav' : 'mp3'}`, buffer, dir: 'audio', contentType: isWav ? 'audio/wav' : 'audio/mpeg' });
        output.audioUrl = stored.url;
      }
      await this.repo.update({ id: row.id, userId: row.userId, status: 1 }, { status: 2, audioUrl: outputs.find(output => output.audioUrl)?.audioUrl || null, text: metadata.operation === 'lyrics' ? outputs.map(output => output.text).filter(Boolean).join('\n\n') : row.text, resultMetadata: { ...result, outputs }, errorMessage: null } as any);
      return this.repo.findOne({ where: { id: row.id, userId: row.userId } });
    } catch (error: any) {
      await this.fail(row.id, row.userId, metadata, this.message(error));
      return this.repo.findOne({ where: { id: row.id, userId: row.userId } });
    }
  }

  private async fail(id: number, userId: number, metadata: any, message: string) {
    const update = await this.repo.update({ id, userId, status: 1 }, { status: 3, errorMessage: String(message || '音乐工具失败').slice(0, 1000), requestMetadata: { ...metadata, refundPending: !!metadata.charged } } as any);
    if (update.affected && metadata.charged) {
      try { await this.settlement.refundFailed(id); } catch { /* The persisted refund intent is retried by AudioSettlementService. */ }
    }
  }

  private async recoverPending() {
    if (this.recovering) return;
    this.recovering = true;
    try {
      const rows = await this.repo.find({ where: { mode: 'music', status: 1 }, order: { updatedAt: 'ASC' }, take: 50 });
      for (let index = 0; index < rows.length; index += 5) {
        await Promise.all(rows.slice(index, index + 5).map(async row => {
          try {
            const modelsellCredential = await this.credentials.resolveEnabled(row.userId);
            await this.task({ user: { id: row.userId }, modelsellCredential } as any, row.id);
          } catch {
            // Rotate failed polls too, so stale keys/tasks cannot block the next pending batch.
            await this.repo.update({ id: row.id, status: 1 }, { updatedAt: new Date() }).catch(() => {});
          }
        }));
      }
    } finally { this.recovering = false; }
  }

  private message(error: any) { return String(error?.response?.data?.error?.message || error?.response?.data?.message || error?.response?.data?.msg || error?.message || '音乐工具调用失败').slice(0, 1000); }
  private status(error: any) { const status = Number(error?.response?.status || error?.status); return status >= 400 && status <= 599 ? status : HttpStatus.BAD_GATEWAY; }
}
