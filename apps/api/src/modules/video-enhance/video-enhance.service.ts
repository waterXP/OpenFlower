import { assertPlatformToolAllowed } from '../auth/km-billing';
import { CanvasService } from '@/modules/canvas/canvas.service';
import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { downloadPublicMedia } from '@/common/utils/publicHttpTarget';
import { resolveMediaPayer } from '@/modules/team/mediaPayer';
import { EnhancedVideoOwner } from './enhancedVideoOwner.entity';
import { Readable } from 'stream';
import { Request } from 'express';
import * as VideoenhanClient from '@alicloud/videoenhan20200320';
import * as ViapiClient from '@alicloud/viapi20230117';
import * as OpenapiClient from '@alicloud/openapi-client';
import * as TeaUtil from '@alicloud/tea-util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserBalanceService } from '@/modules/userBalance/userBalance.service';
import { GlobalConfigService } from '@/modules/globalConfig/globalConfig.service';
import { UploadService } from '@/modules/upload/upload.service';
import { CanvasEntity } from '@/modules/canvas/canvas.entity';
import { TeamService } from '@/modules/team/team.service';
import { UserConcurrencyService } from '@/modules/concurrency/userConcurrency.service';

type CachedResult = { videoUrl: string; coverUrl?: string };

@Injectable()
export class VideoEnhanceService {
  private videoEnhanceClient: any;
  private viapiClient: any;
  private resultCache = new Map<string, CachedResult>();

  constructor(
    private readonly userBalanceService: UserBalanceService,
    private readonly globalConfigService: GlobalConfigService,
    private readonly uploadService: UploadService,
    @InjectRepository(CanvasEntity)
    private readonly canvasRepo: Repository<CanvasEntity>,
    private readonly teamService: TeamService,
    private readonly userConcurrencyService: UserConcurrencyService,
    private readonly canvasAccess?: CanvasService,
  ) {
    this.initAlibabaClients();
  }

  private async initAlibabaClients() {
    try {
      const configs = await this.globalConfigService.getConfigs(['aliOssAccessKeyId', 'aliOssAccessKeySecret']);
      const accessKeyId = configs['aliOssAccessKeyId'];
      const accessKeySecret = configs['aliOssAccessKeySecret'];
      if (!accessKeyId || !accessKeySecret) {
        Logger.error('Missing Alibaba Cloud credentials', 'VideoEnhanceService');
        return;
      }
      const config = new (OpenapiClient as any).Config({
        accessKeyId,
        accessKeySecret,
      });
      config.endpoint = 'videoenhan.cn-shanghai.aliyuncs.com';
      this.videoEnhanceClient = new (VideoenhanClient as any).default(config as any);
      const viapiConfig = new (OpenapiClient as any).Config({
        accessKeyId,
        accessKeySecret,
      });
      viapiConfig.endpoint = 'viapi.cn-shanghai.aliyuncs.com';
      this.viapiClient = new (ViapiClient as any).default(viapiConfig as any);
    } catch (error) {
      Logger.error(`Failed to init Alibaba clients: ${String(error?.message || error)}`, 'VideoEnhanceService');
    }
  }

  private normalizeResolution(resolution?: string) {
    const res = String(resolution || '720P').toUpperCase();
    return res === '1080P' ? '1080P' : '720P';
  }

  async superResolve(req: Request, params: { video_url: string; resolution?: string; canvasId?: string }) {
    assertPlatformToolAllowed(req);
    await this.userConcurrencyService.assertCanStartTask(req.user.id);
    const videoUrl = String(params?.video_url || '').trim();
    if (!videoUrl) throw new HttpException('video_url is required', HttpStatus.BAD_REQUEST);

    const resolution = this.normalizeResolution(params?.resolution);
    const { payer, canvasName } = await resolveMediaPayer(Number(req.user.id), String(params?.canvasId || ''), this.canvasRepo, this.teamService, this.canvasAccess);
    const allVideoIntegralType = await this.globalConfigService.getConfigs(['all_video_integral_type']);
    const priceKey = resolution === '1080P' ? 'videoHdPrice_1080P' : 'videoHdPrice_720P';
    const price = (await this.globalConfigService.getConfigs([priceKey])) || 1;

    await this.userBalanceService.validateBalanceForUser(payer, allVideoIntegralType, price);

    if (!this.videoEnhanceClient) {
      await this.initAlibabaClients();
      if (!this.videoEnhanceClient) throw new HttpException('Alibaba client init failed', HttpStatus.BAD_REQUEST);
    }

    let requestId = '';
    try {
      const superResolveVideoAdvanceRequest = new (VideoenhanClient as any).SuperResolveVideoAdvanceRequest({});
      const videoStream = Readable.from([await downloadPublicMedia(videoUrl, 80 * 1024 * 1024, 60000)]);
      superResolveVideoAdvanceRequest.videoUrlObject = videoStream;
      superResolveVideoAdvanceRequest.bitRate = resolution === '1080P' ? 8 : 5;
      const runtime = new (TeaUtil as any).RuntimeOptions({
        readTimeout: 300000,
        connectTimeout: 10000,
      });
      const response = await this.videoEnhanceClient.superResolveVideoAdvance(superResolveVideoAdvanceRequest, runtime);
      const data = response?.body?.data || {};
      requestId = String(data?.jobId || data?.JobId || data?.taskId || data?.TaskId || response?.body?.requestId || response?.requestId || '');
    } catch (error: any) {
      const errMsg = error?.data?.Message || error?.message || '视频高清任务创建失败';
      Logger.error(`VideoEnhance superResolve error: ${String(errMsg)}`, error?.stack, 'VideoEnhanceService');
      throw new HttpException(errMsg, HttpStatus.BAD_REQUEST);
    }

    if (!requestId) throw new HttpException('视频高清任务创建失败', HttpStatus.BAD_REQUEST);

    await this.canvasRepo.manager.getRepository(EnhancedVideoOwner).insert({ jobId: requestId, userId: Number(req.user.id) });
    await this.userBalanceService.deductFromBalance(payer, allVideoIntegralType, price, price, {
      operatorId: req.user.id,
      details: { canvasId: params.canvasId || undefined, canvasName, model: `VIDEO_HD_${resolution}` },
    });

    Logger.log(`VideoEnhance superResolve success user=${String(req.user?.id)} jobId=${requestId}`, 'VideoEnhanceService');
    return { job_id: requestId, request_id: requestId };
  }

  async getResult(userId: number, jobId: string) {
    const id = String(jobId || '').trim();
    if (!id) throw new HttpException('jobId is required', HttpStatus.BAD_REQUEST);
    if (!Number.isSafeInteger(userId) || userId <= 0 || id.length > 128 ||
      !(await this.canvasRepo.manager.getRepository(EnhancedVideoOwner).findOne({
        where: { jobId: id, userId }, select: { jobId: true },
      }))) throw new HttpException('任务不可用', HttpStatus.NOT_FOUND);
    if (!this.viapiClient) {
      await this.initAlibabaClients();
      if (!this.viapiClient) throw new HttpException('Alibaba client init failed', HttpStatus.BAD_REQUEST);
    }

    const cached = this.resultCache.get(id);
    if (cached) {
      return { state: 'SUCCEEDED', progress: 100, video_url: cached.videoUrl, cover_url: cached.coverUrl || null };
    }

    try {
      const req = new (ViapiClient as any).GetAsyncJobResultRequest({ jobId: id });
      const runtime = new (TeaUtil as any).RuntimeOptions({
        readTimeout: 10000,
        connectTimeout: 10000,
      });
      const response = await this.viapiClient.getAsyncJobResultWithOptions(req, runtime);
      const data = response?.body?.data || {};
      const status = String(data?.status || data?.Status || '').toUpperCase();
      const progressRaw = data?.progress ?? data?.Progress ?? null;
      let progress: number | null = null;
      if (typeof progressRaw === 'number') progress = progressRaw;
      if (typeof progressRaw === 'string') {
        const n = parseInt(progressRaw.replace('%', ''));
        progress = isNaN(n) ? null : n;
      }

      let resultObj: any = null;
      if (data?.result) {
        try {
          resultObj = typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
        } catch {
          resultObj = data.result;
        }
      }

      const rawVideoUrl = resultObj?.VideoUrl || resultObj?.videoUrl || resultObj?.url || resultObj?.URL || resultObj?.video_url || '';
      const rawCoverUrl = resultObj?.CoverUrl || resultObj?.coverUrl || resultObj?.cover_url || '';

      if (
        status === 'SUCCEEDED' ||
        status === 'SUCCESS' ||
        status === 'FINISHED' ||
        status === 'PROCESS_SUCCESS' ||
        status === 'PROCESS_FINISH' ||
        status === 'PROCESS_FINISHED'
      ) {
        let finalUrl = String(rawVideoUrl || '').trim();
        if (finalUrl) {
          try {
            finalUrl = await this.uploadService.uploadFile(finalUrl, 'aigc');
          } catch {}
          if (finalUrl) this.resultCache.set(id, { videoUrl: finalUrl, coverUrl: rawCoverUrl || undefined });
        }
        Logger.log(`VideoEnhance getResult success jobId=${id}`, 'VideoEnhanceService');
        return { state: 'SUCCEEDED', progress: 100, video_url: finalUrl || rawVideoUrl || '', cover_url: rawCoverUrl || null };
      }

      if (status === 'FAILED' || status === 'FAIL' || status === 'ERROR' || status === 'PROCESS_FAILED') {
        const reason = data?.errorMessage || data?.message || data?.errorCode || '视频高清失败';
        Logger.warn(`VideoEnhance getResult failed jobId=${id} reason=${String(reason)}`, 'VideoEnhanceService');
        return { state: 'FAILED', progress, message: reason };
      }

      return { state: status || 'RUNNING', progress };
    } catch (error: any) {
      const errMsg = error?.data?.Message || error?.message || '查询任务失败';
      Logger.error(`VideoEnhance getResult error jobId=${id}: ${String(errMsg)}`, error?.stack, 'VideoEnhanceService');
      throw new HttpException(errMsg, HttpStatus.BAD_REQUEST);
    }
  }
}
