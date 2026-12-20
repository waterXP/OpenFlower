import { kmContext } from '../auth/km-models';
import { AdminAuthGuard } from '@/common/auth/adminAuth.guard';
import { Body, Controller, Delete, Get, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { MediaTaskProgressService } from '../canvas/mediaTaskProgress.service';
import { IsNull } from 'typeorm';
import { JwtAuthGuard, SessionOnlyAuthGuard } from '@/common/auth/jwtAuth.guard';
import { Request, Response } from 'express';

import { lumaVideoService } from './service/lumaVideo.service';
import { UploadService } from '../upload/upload.service';
import { lumaVideoAddDto, type lumaVideoDelDto, type lumaVideoFindDto } from './dto/lumaVideo.dto';

import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import Utils from './common/utils';
import { ModelsellJobRunner, MODELSELL_JOB_OWNER_FIELD } from '../modelsell/modelsell-job-runner';
import { mergeSeedanceVideoInfo, seedanceTaskMetadata } from './common/seedanceDraft';

@ApiTags('luma_video')
@Controller('luma_video')
export class lumaVideoController {
  constructor(
    private readonly lumaVideoService: lumaVideoService,
    private readonly globalConfigService: GlobalConfigService,
    private readonly uploadService: UploadService,
    private readonly modelsellJobRunner: ModelsellJobRunner,
    private readonly progress: MediaTaskProgressService,
  ) { }

  private async runFallbackQueryWithCredential<T>(dbInfo: any, callback: () => Promise<T>): Promise<T> {
    const storedOwnerUserId = Number(dbInfo?.modelsellOwnerUserId || 0);
    if (storedOwnerUserId && kmContext.getStore()) {
      return this.modelsellJobRunner.runKmVideo(dbInfo.id, storedOwnerUserId, callback);
    }
    if (storedOwnerUserId) {
      return this.modelsellJobRunner.run({ [MODELSELL_JOB_OWNER_FIELD]: storedOwnerUserId }, callback);
    }

    // Tasks created before the owner column existed can still recover the creator's enabled credential.
    const legacyOwnerUserId = Number(dbInfo?.userId || 0);
    if (legacyOwnerUserId) return this.modelsellJobRunner.runForOwner(legacyOwnerUserId, callback, false);
    return callback();
  }

  @Delete('del')
  @ApiOperation({ summary: '删除视频' })
  @ApiParam({ name: 'id' })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async del(@Body() params: lumaVideoDelDto, @Req() req: Request) {
    return await this.lumaVideoService.del(params, req);
  }

  @Delete('del/:id')
  @ApiOperation({ summary: '通过路径参数删除视频' })
  @ApiParam({ name: 'id' })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async delById(@Param('id') id: number, @Req() req: Request) {
    return await this.lumaVideoService.del({ id }, req);
  }

  @Get('list')
  @ApiOperation({ summary: '查询视频列表' })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async list(@Query() query: lumaVideoFindDto, @Req() req: Request) {
    return this.lumaVideoService.list(query, query.page, query.pageSize, req);
  }

  // 后端查询视频列表
  @Get('listAdmin')
  @ApiOperation({ summary: '查询视频列表' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  async listAdmin(@Query() query: lumaVideoFindDto, @Req() req: Request) {
    return this.lumaVideoService.listAdmin(query, query.page, query.pageSize, req);
  }

  @Get('stream/:id')
  @UseGuards(SessionOnlyAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'SSE单任务进度推送' })
  async stream(@Param('id') id: string, @Res() res: Response, @Req() req: Request) {
    const entity = this.lumaVideoService.getEntity();
    const taskId = Number(id);
    const load = () => entity.findOne({ where: { id: taskId, isDelete: 0 } });
    return this.progress.stream(req, res, taskId, load, async (dbInfo, requireOwner) => {
      const updatedAt = new Date(dbInfo.updatedAt).getTime();
      const now = Date.now();
      // 5分钟无更新，判定 Worker 挂掉，进入兜底接管模式
      const isFallbackMode = now - updatedAt > 300000;

      let taskInfo: any = dbInfo.video_info || {};
      let state = dbInfo.status || 'processing';
      let failReason = dbInfo.failed_reason || '';
      let upstreamUrl = dbInfo.video_url || null; // 先取数据库里存的
      let progress = taskInfo?.progress;

      // 【兜底接管模式】：主动发一次第三方请求，替代挂掉的 Worker
      if (isFallbackMode && dbInfo.userId === req.user.id && state !== 'completed' && state !== 'failed') {
        // Logger.warn(`[SSE Stream] Worker 超过5分钟未更新状态，进入兜底轮询模式, id=${id}`);
        try {
          const loumaPlatform = (await this.globalConfigService.getConfigs(['lumaPlatform'])) as lumaVideo.lumaPlatform;
          await requireOwner();
          taskInfo = await this.runFallbackQueryWithCredential(dbInfo, async () => {
            switch (dbInfo.mode) {
              case 'sora2Model': return Utils.sora2GetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id);
              case 'veoModel': return Utils.veoGetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id);
              case 'grokModel': return Utils.grokGetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id);
              case 'seedanceModel': return Utils.seedanceGetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id, dbInfo.model);
              case 'wanModel': return Utils.wanGetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id, dbInfo.model);
              case 'viduModule': return Utils.viduGetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id);
              case 'minimaxModel': return Utils.minimaxGetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id);
              case 'lumaBigModel': return Utils.bigModelGetVideo(this.globalConfigService, dbInfo.luma_video_id);
              case 'lumaRunwayModel': return Utils.runwayModelGetVideo(this.globalConfigService, dbInfo.luma_video_id);
              case 'lumaPikaModel': return Utils.pikaGetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id);
              case 'keling': {
                const actionType = dbInfo.image_url ? 'image2video' : 'text2video';
                return Utils.kelingGetVideoTaskInfo(this.globalConfigService, dbInfo.luma_video_id, actionType, dbInfo.model);
              }
              default: {
                const params: lumaVideo.lumaOtherQuery = { id: dbInfo.luma_video_id, server_id: dbInfo.server_id || dbInfo.luma_video_id, loumaPlatform };
                return Utils.getLumaTaskInfoOther(this.globalConfigService, params);
              }
            }
          });

          if (dbInfo.mode === 'seedanceModel') taskInfo = mergeSeedanceVideoInfo(dbInfo.video_info, taskInfo);
          state = taskInfo?.state || 'processing';
          progress = taskInfo?.progress;
          upstreamUrl = taskInfo?.video?.url || null;
          failReason = state === 'failed'
              ? (taskInfo as any)?.fail_reason || (taskInfo as any)?.message || (taskInfo as any)?.error || (taskInfo as any)?.error_message || '哎呀，AI 画师开小差了~\n由于当前使用模型的小伙伴太多，上游服务出现拥堵，您的作品未能成功生成。我们已自动为您全额退还了本次消耗的算力，请您稍后重新尝试。'
              : dbInfo.failed_reason || '';

          // 将兜底查到的最新状态存回数据库，刷新 updatedAt
          await requireOwner();
          const ownerScope = { id: taskId, userId: req.user.id, isDelete: 0, deletedAt: IsNull() };
          const updated = await entity.update(
            ownerScope,
            {
              video_info: taskInfo,
              status: state === 'failed' ? 'failed' : state,
              failed_reason: state === 'failed' ? failReason : dbInfo.failed_reason,
            },
          );

          // 若兜底发现完成但还没上传，执行兜底上传
          if (updated.affected && state === 'completed' && upstreamUrl && !dbInfo.video_url) {
            try {
              await requireOwner();
              const ossUrl = await this.uploadService.uploadFile(upstreamUrl);
              let coverUrl: string | null = null;
              try {
                const sep = ossUrl.includes('?') ? '&' : '?';
                const snapshotUrl = `${ossUrl}${sep}x-oss-process=video/snapshot,t_1000,f_jpg,w_480,m_fast`;
                const filename = `cover_${Date.now()}.jpg`;
                await requireOwner();
                coverUrl = (await this.uploadService.uploadFileFromUrl({ filename, url: snapshotUrl, dir: 'video-cover' })) as any;
              } catch { }
              await requireOwner();
              const stored = await entity.update(ownerScope, { video_url: ossUrl, cover_url: coverUrl || null, video_info: taskInfo, status: 'completed' });
              if (stored.affected) return { state: 'completed', videoUrl: ossUrl, coverUrl: coverUrl || null, lastFrameUrl: taskInfo?.last_frame_url || null, ...seedanceTaskMetadata({ ...dbInfo, video_info: taskInfo }) };
            } catch (e) { }
          }
        } catch (e) {
          // 兜底查阅失败，忽略，继续循环
        }
      } // 兜底模式结束

      // 优先使用数据库中的已存储视频地址
      const storedUrl = dbInfo?.video_url || upstreamUrl || null;
      const storedCover = dbInfo?.cover_url || null;
      const metadata = { lastFrameUrl: taskInfo?.last_frame_url || null, ...seedanceTaskMetadata({ ...dbInfo, video_info: taskInfo }) };

      if (state === 'failed') {
        return storedUrl ? { state: 'completed', videoUrl: storedUrl, ...metadata } : { state: 'failed', message: failReason || 'failed', ...metadata };
      }
      if (state === 'completed' && storedUrl) return { state: 'completed', videoUrl: storedUrl, coverUrl: storedCover, ...metadata };
      return { state: 'processing', progress, ...metadata };
    }, 15000);
  }
}
