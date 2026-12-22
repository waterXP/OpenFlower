import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { getTripo3dTaskInfo } from '../common/utils';
import { GlobalConfigService } from '@/modules/globalConfig/globalConfig.service';
import { ModelingEntity } from '../entity/modeling.entity';
import { IsNull, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { Sleep } from '@/common/utils/tools';
import { UploadService } from '@/modules/upload/upload.service';
import { Request } from 'express';
import { modelingFindDto } from '../dto/modeling.dto';

type PartialModelingEntity = Partial<ModelingEntity>;

@Injectable()
export class ModelingService {
  constructor(
    @InjectRepository(ModelingEntity)
    private readonly modelingEntity: Repository<ModelingEntity>,
    private readonly globalConfigService: GlobalConfigService,
    private readonly uploadService: UploadService,
  ) {}

  /**
   * 添加一个建模任务
   * @returns
   */
  async add(modeling: PartialModelingEntity) {
    const { task_id } = modeling;
    const info = await this.findOne({ task_id });
    if (info) {
      throw new HttpException('任务已存在', HttpStatus.BAD_REQUEST);
    } else {
      return await this.modelingEntity.save(modeling);
    }
  }

  /**
   * 查询一个任务详情
   */
  async findOne(query: PartialModelingEntity) {
    const { id, task_id } = query;
    const queryBuilder = this.modelingEntity.createQueryBuilder('modeling');
    id && queryBuilder.andWhere('modeling.id = :id', { id });
    task_id && queryBuilder.andWhere('modeling.task_id = :task_id', { task_id });
    return queryBuilder.getOne();
  }

  /** 获取我的建模列表 */
  async list(query: PartialModelingEntity | modelingFindDto, page = 1, pageSize = 10, req: Request) {
    const {} = query;
    const userId = req.user.id;
    const queryBuilder = this.modelingEntity.createQueryBuilder('modeling');
    queryBuilder.where('modeling.userId = :userId', { userId });

    // name && queryBuilder.andWhere(`luma_video.name like '%${name}%'`);
    // nameAlias && queryBuilder.andWhere(`luma_video.nameAlias like '%${nameAlias}%'`);
    // type && queryBuilder.andWhere(`luma_video.type = '${type}'`);

    const [rows, count] = await queryBuilder
      .addOrderBy('modeling.id', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { rows, count };
  }

  /**
   * 更新一个任务
   */
  async update(data: PartialModelingEntity) {
    const { id, ...resData } = data;
    if (!id) throw new HttpException('缺失ID!', HttpStatus.BAD_REQUEST);
    const info = await this.modelingEntity.findOne({
      where: {
        id,
      },
    });
    if (!info) {
      throw new HttpException('tripo3d 任务不存在', HttpStatus.BAD_REQUEST);
    }
    await this.modelingEntity.update({ id }, resData);
    return await this.modelingEntity.findOne({
      where: { id },
    });
  }

  /**
   * 处理任务
   */
  async handleJob(jobData: Modeling.ModelingJobData, jobId: string) {
    const { id, task_id, timeout, mode } = jobData;
    if (mode !== 'tripo3d') throw new Error('不支持的建模模式');
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      await Sleep(10);
      const { tripo3dUrl, tripo3dToken } = await this.globalConfigService.getConfigs(['tripo3dUrl', 'tripo3dToken']);
      const task = await getTripo3dTaskInfo(task_id, tripo3dUrl, tripo3dToken);
      if (!task) throw new Error('查询建模任务失败');
      const { status, progress, create_time, output } = task;
      if (status === 'queued' || status === 'running' || status === null) {
        await this.update({ id, progress, status, create_time });
        continue;
      }
      if (status !== 'success') throw new Error(`建模任务未完成（${status}）`);

      const model = (jobData.pbr && output?.pbr_model) || output?.model || output?.base_model;
      if (!model) throw new Error('建模服务未返回模型文件');
      const filePath = await this.uploadService.uploadFile(model);
      if (!filePath) throw new Error('模型文件保存失败');

      // A missing cover must not prevent access to the interactive model.
      let imagePath: string | undefined;
      if (output.rendered_image) {
        try {
          imagePath = await this.uploadService.uploadFile(output.rendered_image);
        } catch {
          Logger.warn(`建模任务 ${jobId} 缩略图保存失败`, 'ModelingService');
        }
      }
      await this.update({ id, progress, create_time, filePath, imagePath, status });
      return;
    }
    throw new Error('建模任务超时');
  }

  getEntity() {
    return this.modelingEntity;
  }

  async cleanQueue() {
    await this.modelingEntity.update(
      {
        status: 'queued',
      },
      {
        status: 'failed',
        failed_reason: '系统重启,任务失败!',
      },
    );
    await this.modelingEntity.update(
      {
        status: 'running',
      },
      {
        status: 'failed',
        failed_reason: '系统重启,任务失败!',
      },
    );
    await this.modelingEntity.update(
      {
        status: IsNull(),
      },
      {
        status: 'failed',
        failed_reason: '系统重启,任务失败!',
      },
    );
  }

  async del(params: PartialModelingEntity, req: Request) {
    const { id } = params;
    if (!id) {
      throw new HttpException('缺失ID!', HttpStatus.BAD_REQUEST);
    }
    try {
      await this.modelingEntity.delete({ id, userId: req.user.id });
    } catch (error) {
      throw new HttpException(`正在被其他模块引用，无法删除！`, HttpStatus.BAD_REQUEST);
    }
    return true;
  }
}
