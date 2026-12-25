import { assertPlatformToolAllowed } from '../auth/km-billing';
import { Injectable, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MjBatchTaskEntity } from './entities/mj-batch-task.entity';
import { MjBatchSubTaskEntity } from './entities/mj-batch-sub-task.entity';
import { CreateBatchTaskDto } from './dto/create-batch-task.dto';
import { In } from 'typeorm';
import axios from 'axios';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { ChatgptService } from '../chatgpt/chatgpt.service';
import { Request } from 'express';
import { downloadPublicMedia, validatePublicHttpUrl, createPublicOnlyAgents } from '@/common/utils/publicHttpTarget';
import { randomUUID } from 'crypto';
import * as OSS from 'ali-oss';
import { UserBalanceService } from '../userBalance/userBalance.service';

@Injectable()
export class MjBatchService {
  private ossClient: any;

  constructor(
    @InjectRepository(MjBatchTaskEntity)
    private batchTaskRepo: Repository<MjBatchTaskEntity>,
    @InjectRepository(MjBatchSubTaskEntity)
    private subTaskRepo: Repository<MjBatchSubTaskEntity>,
    private readonly globalConfigService: GlobalConfigService,
    private readonly chatgptService: ChatgptService,
    private readonly userBalanceService: UserBalanceService,
  ) {
    // Remove the immediate initialization since it's async
  }

  // Get OSS client with lazy initialization
  private async getOssClient() {
    if (!this.ossClient) {
      await this.initOssClient();
    }
    return this.ossClient;
  }

  private async initOssClient() {
    try {
      const configs = await this.globalConfigService.getConfigs(['aliOssRegion', 'aliOssAccessKeyId', 'aliOssAccessKeySecret', 'aliOssBucket']);

      const { aliOssRegion: region, aliOssAccessKeyId: accessKeyId, aliOssAccessKeySecret: accessKeySecret, aliOssBucket: bucket } = configs;

      // Ensure that the required configurations are present
      if (!region || !accessKeyId || !accessKeySecret || !bucket) {
        throw new Error('OSS configuration missing: region, accessKeyId, accessKeySecret, or bucket');
      }

      this.ossClient = new OSS({
        region,
        accessKeyId,
        accessKeySecret,
        bucket,
        authorizationV4: true,
        secure: true,
      });
    } catch (error) {
      console.error('Failed to initialize OSS client');
      throw error;
    }
  }

  private async privateBucket() {
    const client = await this.getOssClient();
    if ((await client.getBucketACL(client.options.bucket)).acl !== 'private') {
      throw new HttpException('批量存储桶需使用私有读取权限', HttpStatus.SERVICE_UNAVAILABLE);
    }
    return client;
  }

  private async processAndSaveImage(sourceKey: string, taskId: number, subTaskId: number): Promise<string[]> {
    const processedUrls: string[] = [];
    const ossClient = await this.getOssClient();

    try {
      // Get image info first
      const response = await ossClient.get(sourceKey, { process: 'image/info' });
      const imageInfo = JSON.parse(response.content.toString('utf8'));

      const w = parseInt(imageInfo.ImageWidth.value);
      const h = parseInt(imageInfo.ImageHeight.value);

      const processings = [
        // 四象限裁剪操作 - 使用实际像素值而不是百分比
        { process: `image/crop,w_${w / 2},h_${h / 2},x_0,y_0`, suffix: 'C1' }, // 左上
        { process: `image/crop,w_${w / 2},h_${h / 2},x_${w / 2},y_0`, suffix: 'C2' }, // 右上
        { process: `image/crop,w_${w / 2},h_${h / 2},x_0,y_${h / 2}`, suffix: 'C3' }, // 左下
        { process: `image/crop,w_${w / 2},h_${h / 2},x_${w / 2},y_${h / 2}`, suffix: 'C4' }, // 右下
      ];

      for (const { process, suffix } of processings) {
        const targetKey = `batch-tasks/${taskId}/${subTaskId}_${suffix}.jpg`;

        await ossClient.processObjectSave(sourceKey, targetKey, process);

        // Construct the full URL for the processed image
        await ossClient.putACL(targetKey, 'private');
        const processedUrl = 'private-batch:' + targetKey;
        processedUrls.push(processedUrl);
      }
    } catch (error) {
      console.error('Image processing error');
      throw new Error('Failed to process image');
    }

    return processedUrls;
  }

  // 创建批量任务
  async createBatchTask(userId: number, dto: CreateBatchTaskDto, req: Request) {
    assertPlatformToolAllowed(req);
    //打印请求，并停止任务

    try {
      // 获取相关配置
      const configs = await this.globalConfigService.getConfigs([
        'mjBatchMaxTasks',
        'mjBatchRelaxCost', // 添加relax模式费用配置
        'mjBatchFastCost', // 添加fast模式费用配置
        'mjBatchIntegralType', // 添加积分类型配置
      ]);

      const maxTasks = parseInt(configs?.mjBatchMaxTasks || '10');

      // 检查提交任务数量是否超过限制
      if (dto.planCount > maxTasks) {
        throw new HttpException(`批量提交任务数量不能超过${maxTasks}个`, HttpStatus.BAD_REQUEST);
      }

      // 计算总费用
      const costPerTask = dto.mjType === 'fast' ? parseInt(configs.mjBatchFastCost || '0') : parseInt(configs.mjBatchRelaxCost || '0');
      const totalCost = costPerTask * dto.planCount;

      // 检查用户余额
      await this.userBalanceService.validateBalance(req, configs.mjBatchIntegralType, totalCost);

      // 创建任务实体
      const taskData = {
        userId,
        name: dto.name,
        basePrompt: dto.basePrompt,
        optimizePrompt: dto.optimizePrompt,
        planCount: dto.batchPrompts?.length || dto.planCount,
        status: 1,
        mjType: dto.mjType || 'fast',
        finishedCount: 0,
        failedCount: 0,
        moreParams: dto.moreParams,
      };

      let task;
      try {
        task = await this.batchTaskRepo.save(taskData);
      } catch (error) {
        console.error('Error creating batch task');
        throw new HttpException('创建批量任务失败', HttpStatus.INTERNAL_SERVER_ERROR);
      }

      // Handle prompts generation/processing
      let promptsToProcess;
      if (dto.batchPrompts && dto.batchPrompts.length > 0) {
        // Use provided batch prompts directly
        promptsToProcess = dto.batchPrompts;
      } else {
        // Use original optimization logic
        try {
          promptsToProcess = await this.getOptimizedPrompts(dto.basePrompt, dto.optimizePrompt, dto.planCount, req);
        } catch (error) {
          console.error('Error getting optimized prompts');
          throw new HttpException('优化提示词失败', HttpStatus.INTERNAL_SERVER_ERROR);
        }
      }

      // Make sure promptsToProcess is an array
      const promptsArray = Array.isArray(promptsToProcess) ? promptsToProcess : [promptsToProcess];
      Logger.log('Batch prompt count: ' + promptsArray.length, 'MjBatch');

      // Create sub tasks
      const subTasks = promptsArray.map((prompt) => ({
        batchTaskId: task.id,
        fullPrompt: dto.moreParams ? `${prompt} ${dto.moreParams}` : prompt,
        status: 1,
      }));

      await this.subTaskRepo.save(subTasks);

      // 扣除用户余额
      await this.userBalanceService.deductFromBalance(userId, configs.mjBatchIntegralType, totalCost, totalCost);

      // 开始执行任务
      this.processBatchTask(task.id);

      return task;
    } catch (error) {
      console.error('Error creating batch task');
      throw new HttpException(error.response?.message || '创建批量任务失败', error.status || HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  // 处理批��任务
  private async processBatchTask(batchTaskId: number) {
    const task = await this.batchTaskRepo.findOne({ where: { id: batchTaskId } });
    if (!task) return;

    // 更新任务状态为执行中
    await this.batchTaskRepo.update(batchTaskId, { status: 2 });

    // 获取所有待执行的子任务
    const subTasks = await this.subTaskRepo.find({
      where: { batchTaskId, status: 1 },
    });

    // 创建任务队列处理函数
    const processQueue = async () => {
      while (true) {
        // 获取当前执行中的任务数量
        const executingCount = await this.subTaskRepo.count({
          where: { status: 2 },
        });

        if (executingCount >= 30) {
          // 如果执行中的任务达到30个，等待5秒后重试
          await new Promise((resolve) => setTimeout(resolve, 5000));
          continue;
        }

        // 获取一个待执行的任务
        const pendingTask = await this.subTaskRepo.findOne({
          where: { batchTaskId, status: 1 },
        });

        if (!pendingTask) {
          // 没有待执行的任务了，退出循环
          break;
        }

        try {
          // 更新子任务状态为执行中
          await this.subTaskRepo.update(pendingTask.id, { status: 2 });

          // 调用MJ服务生成图片
          const mjProxyUrl = await this.globalConfigService.getConfigs(['mjBatchApiUrl']);
          const token = await this.globalConfigService.getConfigs(['mjBatchApiKey']);
          const response = await axios.post(
            `${mjProxyUrl}/mj/submit/imagine`,
            {
              botType: 'MID_JOURNEY',
              prompt: pendingTask.fullPrompt,
            },
            {
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          );

          const { code, result } = response.data;
          if (code !== 1) {
            throw new Error('提交任务失败');
          }

          // 更新子任务的MJ任务ID
          await this.subTaskRepo.update(pendingTask.id, {
            mjTaskId: result.toString(),
            progress: 0,
          });

          // 开始监控这个任务的状态
          this.watchTaskStatus([pendingTask.id], [result.toString()], batchTaskId);
        } catch (error) {
          await this.subTaskRepo.update(pendingTask.id, {
            status: 5,
            failReason: error.message,
          });
          // 更新主任务进度
          await this.updateTaskProgress(batchTaskId);
        }

        // 等待1秒后处理下一个任务
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    };

    // 启动队列处理
    processQueue().catch((error) => {
      console.error('Process queue error');
    });
  }

  // 监听任务状态
  private async watchTaskStatus(subTaskIds: number[], mjTaskIds: string[], batchTaskId: number) {
    // 记录任务开始时间
    const taskStartTimes = new Map<string, number>();
    mjTaskIds.forEach((id) => taskStartTimes.set(id, Date.now()));

    // 待监控的任务ID
    let pendingSubTaskIds = [...subTaskIds];
    let pendingMjTaskIds = [...mjTaskIds];

    const checkStatus = async () => {
      try {
        const mjProxyUrl = await this.globalConfigService.getConfigs(['mjBatchApiUrl']);
        const token = await this.globalConfigService.getConfigs(['mjBatchApiKey']);
        const mjProxyImgUrl = await this.globalConfigService.getConfigs(['mjProxyImgUrl']);
        const mjProxyImgUrlStatus = await this.globalConfigService.getConfigs(['mjProxyImgUrlStatus']);

        // 批量查询未完成任务的状态
        const response = await axios.post(
          `${mjProxyUrl}/mj/task/list-by-condition`,
          {
            ids: pendingMjTaskIds,
          },
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );

        const mjTasks = response.data;
        if (!mjTasks || !mjTasks.length) return;

        // 新的待处理任务列表
        const newPendingSubTaskIds: number[] = [];
        const newPendingMjTaskIds: string[] = [];

        // 批量更新子任务状态
        const updatePromises = mjTasks.map(async (mjTask, index) => {
          const mjTaskId = mjTask.id;
          const subTaskId = pendingSubTaskIds[pendingMjTaskIds.indexOf(mjTaskId)];

          // 处理图片URL
          let processedImageUrl = mjTask.imageUrl;
          if (mjProxyImgUrlStatus == '1' && mjTask.imageUrl) {
            try {
              const originalUrl = new URL(mjTask.imageUrl);
              const newUrl = new URL(mjProxyImgUrl);
              processedImageUrl = mjTask.imageUrl.replace(`${originalUrl.protocol}//${originalUrl.host}`, newUrl.origin);
            } catch (error) {
              console.error('Error processing image URL');
              processedImageUrl = mjTask.imageUrl;
            }
          }

          const updateData: any = {
            progress: Number(mjTask.progress) || 0,
            imageUrl: processedImageUrl,
          };

          // 检查任务是否超时（30分钟）
          const isTimeout = Date.now() - taskStartTimes.get(mjTaskId) > 30 * 60 * 1000;

          if (mjTask.status === 'SUCCESS') {
            // 验证图片URL是否有效
            if (!mjTask.imageUrl) {
              updateData.status = 5;
              updateData.failReason = 'MJ返回的图片URL为空';
            } else {
              // 更新为待处理状态，只保存图片URL
              updateData.status = 6; // 绘图完成待处理
              updateData.duration = (mjTask.finishTime - mjTask.startTime) / 1000;
            }
          } else if (mjTask.status === 'FAILURE' || isTimeout) {
            updateData.status = 5;
            updateData.failReason = isTimeout ? '任务执行超时' : mjTask.failReason;
          } else {
            // 任务仍在进行中，添加到新的待处理列表
            newPendingSubTaskIds.push(subTaskId);
            newPendingMjTaskIds.push(mjTaskId);
          }

          await this.subTaskRepo.update(subTaskId, updateData);

          // 如果任务完成、失败或超时，更新主任务进度
          if (mjTask.status === 'SUCCESS' || mjTask.status === 'FAILURE' || isTimeout) {
            const subTask = await this.subTaskRepo.findOne({
              where: { id: subTaskId },
            });
            if (subTask) {
              await this.updateTaskProgress(subTask.batchTaskId);
            }
          }
        });

        await Promise.all(updatePromises);

        // 更新待处理任务列表
        pendingSubTaskIds = newPendingSubTaskIds;
        pendingMjTaskIds = newPendingMjTaskIds;

        // 如果还有未完成的任务，继续监控
        if (pendingMjTaskIds.length > 0) {
          setTimeout(checkStatus, 5000);
        }
      } catch (error) {
        console.error('Check task status error');
        if (pendingMjTaskIds.length > 0) {
          setTimeout(checkStatus, 5000);
        }
      }
    };

    checkStatus();
  }

  // 更新任务进度
  private async updateTaskProgress(batchTaskId: number) {
    const [finishedCount, failedCount, pendingProcessCount] = await Promise.all([
      this.subTaskRepo.count({
        where: { batchTaskId, status: 3 },
      }),
      this.subTaskRepo.count({
        where: { batchTaskId, status: 5 },
      }),
      this.subTaskRepo.count({
        where: { batchTaskId, status: 6 },
      }),
    ]);

    const task = await this.batchTaskRepo.findOne({
      where: { id: batchTaskId },
    });

    // 只有当所有任务都完成（成功、失败或待处理）时才更新主任务状态为完成
    const allTasksCompleted = finishedCount + failedCount + pendingProcessCount === task.planCount;

    await this.batchTaskRepo.update(batchTaskId, {
      finishedCount,
      failedCount,
      status: allTasksCompleted ? 3 : 2,
    });
  }

  // 获取批量任务详情
  async getBatchTaskDetail(taskId: number, userId: number) {
    if (!Number.isSafeInteger(taskId) || !Number.isSafeInteger(userId)) throw new HttpException('任务不存在', HttpStatus.NOT_FOUND);
    const task = await this.batchTaskRepo.findOne({
      where: { id: taskId, userId },
      relations: { subTasks: true },
    });

    if (!task) {
      throw new HttpException('任务不存在', HttpStatus.BAD_REQUEST);
    }

    const signed = async (value: string) => {
      if (!value?.startsWith('private-batch:')) return value;
      const key = value.slice('private-batch:'.length);
      if (!key.startsWith('batch-tasks/' + taskId + '/') && !key.startsWith('batch-tasks/temp/' + taskId + '/')) return null;
      return (await this.getOssClient()).signatureUrlV4('GET', 900, {}, key);
    };
    return { ...task, downloadUrl: null, subTasks: await Promise.all(task.subTasks.map(async sub => ({
      ...sub, ossUrl: await signed(sub.ossUrl), processedImages: await Promise.all((sub.processedImages || []).map(signed)),
    }))) };
  }

  // 获取批量任务列表
  async getBatchTaskList(userId: number, page = 1, size = 10) {
    const [items, total] = await this.batchTaskRepo.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: size,
      skip: (page - 1) * size,
    });

    return {
      items: items.map(task => ({ ...task, downloadUrl: null })),
      total,
    };
  }

  // 取消批量任务
  async cancelBatchTask(userId: number, taskId: number) {
    const task = await this.batchTaskRepo.findOne({
      where: { id: taskId, userId },
    });

    if (!task) {
      throw new HttpException('任务不存在', HttpStatus.BAD_REQUEST);
    }

    if (task.status === 3 || task.status === 4) {
      throw new HttpException('任务已完成或已取消', HttpStatus.BAD_REQUEST);
    }

    // 更新主任务状态
    await this.batchTaskRepo.update(taskId, { status: 4 });

    // 取消所有未完成的子任务
    await this.subTaskRepo.update({ batchTaskId: taskId, status: In([1, 2]) }, { status: 4 });

    return '任务已取消';
  }

  async getOptimizedPrompts(basePrompt: string, optimizePrompt: string, count: number, req: Request) {
    if (!basePrompt) {
      throw new HttpException('请输入基础提示词!', HttpStatus.BAD_REQUEST);
    }

    const systemMessage = `请按照以下要求生成提示词，并将提示词翻译成英文，生成数量为${count}
提示词内容参考下面的提示词：
${basePrompt}
其他要求：
${optimizePrompt}
只按以下格式返回，提示词为英文，确保是扁平的数组，不要其他内容：
["prompt","prompt"]
`;
    const response = await this.chatgptService.chatProcess(
      {
        prompt: basePrompt,
        systemMessage,
        cusromPrompt: true,
      },
      req,
    );

    // 确保我们返回一个数组
    try {
      const cleanedResponse = response.trim(); // 去掉前后的空格和换行
      if (typeof cleanedResponse === 'string') {
        return JSON.parse(cleanedResponse);
      }
      return Array.isArray(cleanedResponse) ? cleanedResponse : [cleanedResponse];
    } catch (error) {
      console.error('Error parsing optimized prompts');
      throw new HttpException('无法解析优化后的提示词', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  // 下载批量任务图片
  async downloadBatchTask(taskId: number, userId: number): Promise<string> {
    if (!Number.isSafeInteger(taskId) || !Number.isSafeInteger(userId)) throw new HttpException('任务不存在', HttpStatus.NOT_FOUND);
    const task = await this.batchTaskRepo.findOne({
      where: { id: taskId, userId },
      relations: { subTasks: true },
    });

    if (!task) {
      throw new HttpException('任务不存在', HttpStatus.BAD_REQUEST);
    }

    // 检查数据库中是否已存在下载链接
    const client = await this.privateBucket();
    if (task.downloadUrl?.startsWith('private-batch:')) {
      const key = task.downloadUrl.slice('private-batch:'.length);
      if (!new RegExp('^download/batch_' + taskId + '_[a-f0-9-]{36}\\.zip$').test(key)) throw new HttpException('下载记录无效', HttpStatus.CONFLICT);
      return client.signatureUrlV4('GET', 900, {}, key);
    }

    const successfulTasks = task.subTasks.filter((subTask) => subTask.status === 3 && subTask.ossUrl);

    if (successfulTasks.length === 0) {
      throw new HttpException('没有可下载的图片', HttpStatus.BAD_REQUEST);
    }

    try {
      const downloadFileName = `download/batch_${taskId}_${randomUUID()}.zip`;

      // Make the request to create the zip file
      await axios.post(await validatePublicHttpUrl(await this.globalConfigService.getConfigs(['mjBatchFcPublicUrl'])), {
        bucket: await this.globalConfigService.getConfigs(['aliOssBucket']),
        'source-dir': `batch-tasks/${taskId}/`,
        'dest-file': downloadFileName,
      }, { ...createPublicOnlyAgents(false), maxRedirects: 0, timeout: 60000 });

      await client.putACL(downloadFileName, 'private');
      await this.batchTaskRepo.update({ id: taskId, userId }, { downloadUrl: 'private-batch:' + downloadFileName });
      return client.signatureUrlV4('GET', 900, {}, downloadFileName);
    } catch (error) {
      console.error('Download batch task error');
      throw new HttpException('下载任务失败', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  // 添加新的处理方法
  async processCompletedImages(taskId: number, userId: number) {
    if (!Number.isSafeInteger(taskId) || !Number.isSafeInteger(userId) ||
        !(await this.batchTaskRepo.findOne({ where: { id: taskId, userId }, select: { id: true } }))) {
      throw new HttpException('任务不存在', HttpStatus.NOT_FOUND);
    }
    try {
      // 获取所有绘图完成但未处理的子任务
      const pendingTasks = await this.subTaskRepo.find({
        where: {
          batchTaskId: taskId,
          status: 6, // 绘图完成待处理状态
        },
      });

      if (!pendingTasks.length) {
        return {
          message: '没有待处理的图片',
          processedCount: 0,
          totalCount: 0,
        };
      }

      let processedCount = 0;
      const errors = [];

      for (const task of pendingTasks) {
        try {
          // 尝试上传和处理图片
          const storage = await this.privateBucket();
          const sourceKey = `batch-tasks/temp/${taskId}/${task.id}_${randomUUID()}.jpg`;
          const buffer = await downloadPublicMedia(task.imageUrl, 32 * 1024 * 1024, 60000);
          await storage.put(sourceKey, buffer, { headers: { 'x-oss-object-acl': 'private' } });
          const ossUrl = 'private-batch:' + sourceKey;
          const processedUrls = await this.processAndSaveImage(sourceKey, taskId, task.id);

          // 更新任务状态
          await this.subTaskRepo.update(task.id, {
            status: 3, // 更新为完成状态
            ossUrl: ossUrl,
            processedImages: processedUrls,
          });

          processedCount++;
        } catch (error) {
          console.error(`处理任务 ${task.id} 失败`);
          errors.push({
            taskId: task.id,
            error: error.message,
          });

          // 更新失败状态
          await this.subTaskRepo.update(task.id, {
            status: 6,
            failReason: error.message,
          });
        }
      }

      // 更新主任务进度
      await this.updateTaskProgress(taskId);

      return {
        message: '处理完成',
        processedCount,
        totalCount: pendingTasks.length,
        errors: errors.length ? errors : undefined,
      };
    } catch (error) {
      console.error('处理完成图片时出错');
      throw new HttpException('处理图片失败', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
