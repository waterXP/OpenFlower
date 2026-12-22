import { replicateService } from './../replicate/service/relicate.service';
import {
  InjectQueue,
  OnQueueActive,
  OnQueueCleaned,
  OnQueueCompleted,
  OnQueueDrained,
  OnQueueError,
  OnQueueFailed,
  OnQueuePaused,
  OnQueueProgress,
  OnQueueResumed,
  Process,
  Processor,
} from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { MidjourneyService } from '../midjourney/midjourney.service';
import { SunoService } from '@/modules/suno/suno.service';
import { lumaVideoService } from '../lumaVideo/service/lumaVideo.service';
import { ModelingService } from '../modeling/service/modeling.service';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { ModelsellJobRunner } from '../modelsell/modelsell-job-runner';

@Processor('MJDRAW')
export class QueueProcessor {
  constructor(private readonly midjourneyService: MidjourneyService, private readonly modelsellJobRunner: ModelsellJobRunner) { }
  private readonly logger = new Logger(QueueProcessor.name);

  // mjDraw处理任务
  @Process({
    name: 'mjDraw',
    concurrency: process.env.CONCURRENCY ? +process.env.CONCURRENCY : 3,
  })
  async handleJob(job: Job) {
    const res = await this.modelsellJobRunner.run(job.data, () => this.midjourneyService.draw(job.data, job.id, job));
    return res;
  }

  /* 将在队列中的任务变为活动状态时被调用 */
  @OnQueueActive()
  onQueueActive(job: Job) {
    // console.log('将在队列中的任务变为活动状态时被调用', job.id);
  }

  /* 它在队列中发生错误时触发 */
  @OnQueueError()
  onQueueError(error: Error) {
    console.log('队列发生错误', error);
  }

  /* 队列任务的一个回调用于通知当前进度 */
  @OnQueueProgress()
  onQueueProgress(job: Job, progress: number) {
    console.log('队列任务的一个回调用于通知当前进度', job.id, progress);
  }

  /* 队列任务完成的时候调用 */
  @OnQueueCompleted()
  onQueueCompleted(job: Job, result: any) {
    // console.log('队列任务完成的时候调用', job.id, result);
  }

  /* 任务失败时调用 - 作为兜底机制 */
  @OnQueueFailed()
  async onQueueFailed(job: Job, err: Error) {
    Logger.error(`Queue failed: ${err.message}: 绘图失败 ${job.id}`, 'QueueProcessor');

    // 兜底检查：只有当 draw() catch 未处理时才执行退费
    // 正常情况下 draw() catch 已处理并将状态改为 5，不会进入此分支
    try {
      const record = await this.midjourneyService.getRecordById(job.data.id);
      if (record && record.status !== 5 && record.status !== 3) {
        Logger.warn(`任务 ${job.data.id} 未被 draw() catch 处理，执行兜底退费`, 'QueueProcessor');
        await this.midjourneyService.drawFailed(job.data, err.message);
      }
    } catch (fallbackErr) {
      Logger.error(`兜底退费检查异常: ${fallbackErr?.message || fallbackErr}`, 'QueueProcessor');
    }
  }

  /* 队列暂停的时候调用 */
  @OnQueuePaused()
  onQueuePaused() {
    console.log('队列暂停的时候调用');
  }

  /* 队列恢复工作时候调用 */
  @OnQueueResumed()
  onQueueResumed() {
    console.log('队列恢复的时候调用');
  }

  /* 队列被清空的时候调用的 */
  @OnQueueCleaned()
  onQueueCleaned(jobs: Job[], type: string) {
    Logger.log(`Queue cleaned: ${jobs.length} jobs of type ${type} were cleaned.`, 'QueueProcessor');
  }

  /* 队列为空的时候调用的 */
  @OnQueueDrained()
  onQueueDrained() {
    // console.log('OnQueueDrained 当前队列已经空了');
  }
}

@Processor('SUNO')
export class SunoQueueProcessor {
  constructor(private readonly sunoService: SunoService, private readonly modelsellJobRunner: ModelsellJobRunner) { }
  private readonly logger = new Logger(SunoQueueProcessor.name);

  @Process({
    name: 'suno',
    concurrency: process.env.CONCURRENCY ? +process.env.CONCURRENCY : 3,
  })
  async handleJob(job: Job) {
    const res = await this.modelsellJobRunner.run(job.data, () => this.sunoService.Suno(job.data, job.id));
    return res;
  }

  /* 将在队列中的任务变为活动状态时被调用 */
  @OnQueueActive()
  onQueueActive(job: Job) {
    // console.log('将在队列中的任务变为活动状态时被调用', job.id);
  }

  /* 它在队列中发生错误时触发 */
  @OnQueueError()
  onQueueError(error: Error) {
    console.log('队列发生错误', error);
  }

  /* 队列任务的一个回调用于通知当前进度 */
  @OnQueueProgress()
  onQueueProgress(job: Job, progress: number) {
    console.log('队列任务的一个回调用于通知当前进度', job.id, progress);
  }

  /* 队列任务完成的时候调用 */
  @OnQueueCompleted()
  onQueueCompleted(job: Job, result: any) {
    // console.log('队列任务完成的时候调用', job.id, result);
  }

  /* 任务失败时调用 */
  @OnQueueFailed()
  onQueueFailed(job: Job, err: Error) {
    Logger.error(`Queue failed: ${err.message}: 生成音乐失败 ${job.id}`, 'SunoQueueProcessor');
    this.sunoService.drawFailed(job.data);
  }

  /* 队列暂停的时候调用 */
  @OnQueuePaused()
  onQueuePaused() {
    console.log('队列暂停的时候调用');
  }

  /* 队列恢复工作时候调用 */
  @OnQueueResumed()
  onQueueResumed() {
    console.log('队列恢复的时候调用');
  }

  /* 队列被清空的时候调用的 */
  @OnQueueCleaned()
  onQueueCleaned(jobs: Job[], type: string) {
    Logger.log(`Queue cleaned: ${jobs.length} jobs of type ${type} were cleaned.`, 'SunoQueueProcessor');
  }

  /* 队列为空的时候调用的 */
  @OnQueueDrained()
  onQueueDrained() {
    // console.log('OnQueueDrained 当前队列已经空了');
  }
}

@Processor('LUMA')
export class LumaQueueProcessor {
  constructor(
    private readonly lumaVideoService: lumaVideoService,
    private readonly userBalanceService: UserBalanceService,
    private readonly modelsellJobRunner: ModelsellJobRunner,
  ) { }
  private readonly logger = new Logger(LumaQueueProcessor.name);

  @Process({
    name: 'luma',
    concurrency: process.env.CONCURRENCY ? +process.env.CONCURRENCY : 3,
  })
  async handleJob(job: Job) {
    Logger.log(`lumaVideoService.handleJob ${job.id} 任务开始!`);
    const res = await this.modelsellJobRunner.run(job.data, () => this.lumaVideoService.handleJob(job.data, job.id as string));
    Logger.log(`lumaVideoService.handleJob ${job.id} 任务结束!`);
    return res;
  }

  /* 将在队列中的任务变为活动状态时被调用 */
  @OnQueueActive()
  onQueueActive(job: Job) {
    // console.log('将在队列中的任务变为活动状态时被调用', job.id);
  }

  /* 它在队列中发生错误时触发 */
  @OnQueueError()
  onQueueError(error: Error) {
    console.log('队列发生错误', error);
  }

  /* 队列任务的一个回调用于通知当前进度 */
  @OnQueueProgress()
  onQueueProgress(job: Job, progress: number) {
    console.log('队列任务的一个回调用于通知当前进度', job.id, progress);
  }

  /* 队列任务完成的时候调用 */
  @OnQueueCompleted()
  onQueueCompleted(job: Job, result: any) {
    // console.log('队列任务完成的时候调用', job.id, result);
  }

  /* 任务失败时调用 - 基于流水精确退费 */
  @OnQueueFailed()
  async onQueueFailed(job: Job, err: Error) {
    Logger.error(`Queue failed: ${err.message}: 生成视频失败 ${job.id}`, 'LumaQueueProcessor');

    // 从 job.data 获取任务信息
    const { id: dbId } = job.data as { id: number };

    try {
      // 1. 查找数据库记录获取 userId
      const db = await this.lumaVideoService.findOne({ id: dbId });

      if (db) {
        // 2. 更新任务状态为失败
        db.status = 'failed';
        db.failed_reason = err.message || '生成视频失败';
        await this.lumaVideoService.update(db);

        // 3. 基于 relatedId (dbId) 进行精确退费
        try {
          const refundAmount = await this.userBalanceService.refundByRelatedId(db.userId, 'video_' + dbId);
          if (refundAmount > 0) {
            Logger.log(`LumaQueueProcessor: 任务 ${dbId} 退费成功，金额: ${refundAmount}`, 'LumaQueueProcessor');
          } else {
            Logger.warn(`LumaQueueProcessor: 任务 ${dbId} 未找到关联流水，跳过退费`, 'LumaQueueProcessor');
          }
        } catch (refundErr) {
          Logger.error(`LumaQueueProcessor: 退费异常 - ${refundErr.message}`, 'LumaQueueProcessor');
        }
      } else {
        Logger.warn(`LumaQueueProcessor: 未找到任务记录 ${dbId}，无法退费`, 'LumaQueueProcessor');
      }
    } catch (error) {
      Logger.error(`LumaQueueProcessor.onQueueFailed 处理异常: ${error.message}`, 'LumaQueueProcessor');
    }
  }

  /* 队列暂停的时候调用 */
  @OnQueuePaused()
  onQueuePaused() {
    console.log('队列暂停的时候调用');
  }

  /* 队列恢复工作时候调用 */
  @OnQueueResumed()
  onQueueResumed() {
    console.log('队列恢复的时候调用');
  }

  /* 队列被清空的时候调用的 */
  @OnQueueCleaned()
  onQueueCleaned(jobs: Job[], type: string) {
    Logger.log(`Queue cleaned: ${jobs.length} jobs of type ${type} were cleaned.`, 'LumaQueueProcessor');
  }

  /* 队列为空的时候调用的 */
  @OnQueueDrained()
  onQueueDrained() {
    // console.log('OnQueueDrained 当前队列已经空了');
  }
}

@Processor('RELICATE')
export class RelicateQueueProcessor {
  constructor(private readonly replicateService: replicateService, private readonly modelsellJobRunner: ModelsellJobRunner) { }
  private readonly logger = new Logger(RelicateQueueProcessor.name);

  @Process({
    name: 'relicate',
    concurrency: process.env.CONCURRENCY ? +process.env.CONCURRENCY : 3,
  })
  async handleJob(job: Job) {
    Logger.log(`replicateService.handleJob ${job.id} 任务开始!`);
    const res = await this.modelsellJobRunner.run(job.data, () => this.replicateService.handleJob(job.data, job.id as string));
    Logger.log(`replicateService.handleJob ${job.id} 任务结束!`);
    return res;
  }

  /* 将在队列中的任务变为活动状态时被调用 */
  @OnQueueActive()
  onQueueActive(job: Job) {
    // console.log('将在队列中的任务变为活动状态时被调用', job.id);
  }

  /* 它在队列中发生错误时触发 */
  @OnQueueError()
  onQueueError(error: Error) {
    console.log('队列发生错误', error);
  }

  /* 队列任务的一个回调用于通知当前进度 */
  @OnQueueProgress()
  onQueueProgress(job: Job, progress: number) {
    console.log('队列任务的一个回调用于通知当前进度', job.id, progress);
  }

  /* 队列任务完成的时候调用 */
  @OnQueueCompleted()
  onQueueCompleted(job: Job, result: any) {
    // console.log('队列任务完成的时候调用', job.id, result);
  }

  /* 任务失败时调用 */
  @OnQueueFailed()
  async onQueueFailed(job: Job, err: Error) {
    Logger.error(`Queue failed: ${err.message}: 生成失败 ${job.id}`, 'LumaQueueProcessor');
    try {
      const db = await this.replicateService.getEntity().findOne({
        where: {
          jobId: job.id as string,
        },
      });
      db.status = 'failed';
      db.failed_reason = err.message || '生成失败';
      await this.replicateService.getEntity().save(db);
    } catch (error) { }
    try {
      const Entity = this.replicateService.getEntity();
      Entity.update(
        {
          jobId: job.id as string,
        },
        {
          status: 'failed',
          failed_reason: err.message || '生成失败',
        },
      );
    } catch (error) { }
  }

  /* 队列暂停的时候调用 */
  @OnQueuePaused()
  onQueuePaused() {
    console.log('队列暂停的时候调用');
  }

  /* 队列恢复工作时候调用 */
  @OnQueueResumed()
  onQueueResumed() {
    console.log('队列恢复的时候调用');
  }

  /* 队列被清空的时候调用的 */
  @OnQueueCleaned()
  onQueueCleaned(jobs: Job[], type: string) {
    Logger.log(`Queue cleaned: ${jobs.length} jobs of type ${type} were cleaned.`, 'RelicateQueueProcessor');
  }

  /* 队列为空的时候调用的 */
  @OnQueueDrained()
  onQueueDrained() {
    // console.log('OnQueueDrained 当前队列已经空了');
  }
}

@Processor('MODELING')
export class ModelingQueueProcessor {
  constructor(private readonly modelingService: ModelingService, private readonly modelsellJobRunner: ModelsellJobRunner) { }
  private readonly logger = new Logger(ModelingQueueProcessor.name);

  @Process({
    name: 'modeling',
    concurrency: process.env.CONCURRENCY ? +process.env.CONCURRENCY : 3,
  })
  async handleJob(job: Job) {
    Logger.log(`modelingService.handleJob ${job.id} 任务开始!`);
    const res = await this.modelsellJobRunner.run(job.data, () => this.modelingService.handleJob(job.data, job.id as string));
    Logger.log(`modelingService.handleJob ${job.id} 任务结束!`);
    return res;
  }

  /* 将在队列中的任务变为活动状态时被调用 */
  @OnQueueActive()
  onQueueActive(job: Job) {
    // console.log('将在队列中的任务变为活动状态时被调用', job.id);
  }

  /* 它在队列中发生错误时触发 */
  @OnQueueError()
  onQueueError(error: Error) {
    console.log('队列发生错误', error);
  }

  /* 队列任务的一个回调用于通知当前进度 */
  @OnQueueProgress()
  onQueueProgress(job: Job, progress: number) {
    console.log('队列任务的一个回调用于通知当前进度', job.id, progress);
  }

  /* 队列任务完成的时候调用 */
  @OnQueueCompleted()
  onQueueCompleted(job: Job, result: any) {
    // console.log('队列任务完成的时候调用', job.id, result);
  }

  /* 任务失败时调用 */
  @OnQueueFailed()
  async onQueueFailed(job: Job, err: Error) {
    Logger.error(`Queue failed: ${err.message}: 生成建模失败 ${job.id}`, 'modelingQueueProcessor');
    try {
      await this.modelingService.update({
        id: job.data.id,
        status: 'failed',
        failed_reason: err.message || '生成建模失败',
      });
    } catch {
      this.logger.warn(`建模任务 ${job.id} 已删除或无法更新`);
    }
  }

  /* 队列暂停的时候调用 */
  @OnQueuePaused()
  onQueuePaused() {
    console.log('队列暂停的时候调用');
  }

  /* 队列恢复工作时候调用 */
  @OnQueueResumed()
  onQueueResumed() {
    console.log('队列恢复的时候调用');
  }

  /* 队列被清空的时候调用的 */
  @OnQueueCleaned()
  onQueueCleaned(jobs: Job[], type: string) {
    Logger.log(`Queue cleaned: ${jobs.length} jobs of type ${type} were cleaned.`, 'ModelingQueueProcessor');
  }

  /* 队列为空的时候调用的 */
  @OnQueueDrained()
  onQueueDrained() {
    // console.log('OnQueueDrained 当前队列已经空了');
  }
}
