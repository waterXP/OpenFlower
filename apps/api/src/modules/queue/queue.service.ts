import { assertPlatformToolAllowed } from '../auth/km-billing';
import { seedanceContent } from '../lumaVideo/common/seedanceRequest';
import { kmSeedanceInput } from '../lumaVideo/common/km-seedance';
import { withKmGeneratedImages } from './kmSeedanceImages';
import { kmContext, kmMediaContext } from '../auth/km-models';
import { HttpException, HttpStatus, Injectable, Logger, OnApplicationBootstrap, Req } from '@nestjs/common';
import { Process, Processor, InjectQueue } from '@nestjs/bull';
import { Queue, Job } from 'bull';
import { MjDrawDto } from './dto/mjDraw.dto';
import { SunoDto } from './dto/suno.dto';
import { convertToBoolean, createRandomUid, getRandomFileName } from '@/common/utils';
import { MidjourneyService } from '../midjourney/midjourney.service';
import { SunoService } from '../suno/suno.service';
import { Request } from 'express';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { isUndefined } from '@nestjs/common/utils/shared.utils';
import { InjectRepository } from '@nestjs/typeorm';
import { MidjourneyEntity } from '@/modules/midjourney/midjourney.entity';
import { Repository } from 'typeorm';
import { UserService } from '../user/user.service';
import { CanvasEntity } from '@/modules/canvas/canvas.entity';
import { CanvasService } from '@/modules/canvas/canvas.service';
import { resolveMediaPayer } from '../team/mediaPayer';
import { TeamService } from '../team/team.service';

import { lumaVideoService } from '../lumaVideo/service/lumaVideo.service';
import type { lumaVideoAddDto } from '../lumaVideo/dto/lumaVideo.dto';

import Utils from '../lumaVideo/common/utils';
import { normalizeSeedanceReferenceAudioUrls, validateSeedanceReferenceAudioRequest } from '../lumaVideo/common/seedanceReferenceAudio';
import { isSeedance20Model, isSeedance2Model, isSeedance25Model } from '../lumaVideo/common/seedanceModel';
import { normalizeSeedance25Request } from '../lumaVideo/common/seedance25Request';
import { normalizeSeedance20Request } from '../lumaVideo/common/seedance20Request';
import { assertSeedanceDraftSource, seedanceCreatedAt } from '../lumaVideo/common/seedanceDraft';
import type { EcommerceddDto, ReplicateDto } from '../replicate/dto/relicate.dto';
import RelicateUtils from '../replicate/common/utils';

import { replicateService } from '../replicate/service/relicate.service';
import { ModelingService } from '../modeling/service/modeling.service';
import { addModelingDto } from '../modeling/dto/modeling.dto';
import { uploadFile } from '../modeling/common/utils';
import { baseRequest, extractUpstreamErrorMessage } from '@/common/utils/baseRequest';
import { UserConcurrencyService } from '@/modules/concurrency/userConcurrency.service';
import { ModelDisplayConfigService } from '@/modules/modelDisplayConfig/modelDisplayConfig.service';
import { createSafeLogger } from '@/common/utils/safeLogger';
import { ModelsellJobRunner } from '../modelsell/modelsell-job-runner';
import { assertGptImage26Request, isGptImage26Model } from '@/common/utils/gptImage26Request';
import { imageModelPriceKey } from './imageModelCatalog';
import { resolveImageTaskTimeoutMs } from './imageTaskTimeout';
import { assertSeedream55Request, isSeedream55 } from '@/common/utils/seedream55';

/** 上游服务不稳定时展示给用户的友好提示 */
const UPSTREAM_BUSY_MSG = '哎呀，AI 画师开小差了~\n由于当前使用模型的小伙伴太多，上游服务出现拥堵，您的作品未能成功生成。我们已自动为您全额退还了本次消耗的算力，请您稍后重新尝试。';
const queueLogger = createSafeLogger('QueueService');

export class QueueService implements OnApplicationBootstrap {
  constructor(
    @InjectQueue('MJDRAW') private readonly mjDrawQueue: Queue,
    @InjectQueue('SUNO') private readonly sunoQueue: Queue,
    @InjectQueue('LUMA') private readonly lumaQueue: Queue,
    @InjectQueue('RELICATE') private readonly replicateQueue: Queue,
    @InjectQueue('MODELING') private readonly modelingQueue: Queue,
    @InjectRepository(MidjourneyEntity)
    private readonly midjourneyEntity: Repository<MidjourneyEntity>,
    @InjectRepository(CanvasEntity)
    private readonly canvasRepo: Repository<CanvasEntity>,
    private readonly midjourneyService: MidjourneyService,
    private readonly sunoService: SunoService,
    private readonly userBalanceService: UserBalanceService,
    private readonly globalConfigService: GlobalConfigService,
    private readonly lumaVideoService: lumaVideoService,
    private readonly userService: UserService,
    private readonly replicateService: replicateService,
    private readonly modelingService: ModelingService,
    private readonly teamService: TeamService,
    private readonly userConcurrencyService: UserConcurrencyService,
    private readonly modelDisplayConfigService: ModelDisplayConfigService,
    private readonly modelsellJobRunner: ModelsellJobRunner,
    private readonly canvasAccess: CanvasService,
  ) { }

  private async resolveCanvasForTask(req: Request, body?: { canvasId?: unknown }) {
    const canvasId = String(body?.canvasId || req.query?.canvasId || req.headers?.['canvas-id'] || req.headers?.['x-canvas-id'] || '').trim();
    const { payer, canvasName } = await resolveMediaPayer(Number(req.user.id), canvasId, this.canvasRepo, this.teamService, this.canvasAccess);
    return { canvasId, payer, canvasName };
  }



  async onApplicationBootstrap() {
    // Logger.debug('服务启动时清除所有之前未执行完毕的队列任务！', 'QueueService');
    await this.mjDrawQueue.clean(0, 'active');
    /* 改变所有数据库状态不对的值 */
    await this.midjourneyService.cleanQueue();

    // Logger.debug('服务启动时清除所有之前未执行完毕的队列任务！', 'QueueService');
    await this.sunoQueue.clean(0, 'active');
    /* 改变所有数据库状态不对的值 */
    await this.sunoService.cleanQueue();

    await this.lumaQueue.clean(0, 'active');
    /* 改变所有数据库状态不对的值 */
    await this.lumaVideoService.cleanQueue();

    await this.replicateQueue.clean(0, 'active');
    /* 改变所有数据库状态不对的值 */
    await this.replicateService.cleanQueue();

    await this.modelingQueue.clean(0, 'active');
    await this.modelingService.cleanQueue();
  }

  /* 提交绘画任务 */
  async addMjDrawQueue(body: MjDrawDto, req: Request) {
    const { payer: credentialOwnerUserId } = await this.resolveCanvasForTask(req, body);
    if (kmContext.getStore()) {
      const model = String(body.catalogModel || body.mode || body.version || body.model || '').trim();
      if (['action', 'swap', 'blend', 'describe'].includes(body.operation)) throw new HttpException('该操作没有对应的 AI-PaaS 模型', HttpStatus.BAD_REQUEST);
      const row = await this.modelDisplayConfigService.assertModelEnabled('image', model);
      const caps = row?.capabilities;
      const references = Math.max(body.image?.length || 0, body.images?.length || 0);
      if (caps && references > caps.maxRefImages) {
        throw new HttpException(caps.maxRefImages ? `当前模型最多支持 ${caps.maxRefImages} 张参考图` : '当前模型不支持参考图', HttpStatus.BAD_REQUEST);
      }
      return this.modelsellJobRunner.withKmModel(credentialOwnerUserId, 'image', model, () =>
        this.enqueueImage({ ...body, catalogModel: model }, req, credentialOwnerUserId));
    }
    return this.enqueueImage(body, req, credentialOwnerUserId);
  }

  private async enqueueImage(body: MjDrawDto, req: Request, credentialOwnerUserId: number) {
    await this.userBalanceService.prepareBillingOwner(credentialOwnerUserId);
    if (body.catalogModel) {
      const configuredModel = String(body.catalogModel).trim();
      if (configuredModel === 'midjourney' || configuredModel === 'niji') {
        body.mode = configuredModel === 'niji' ? 'niji' : 'v';
        body.model = configuredModel === 'niji' ? 'NIJI' : 'MJ';
      } else {
        body.mode = configuredModel;
        body.version = configuredModel;
        body.model = configuredModel;
        body.scale = body.aspectRatio || body.scale;
        body.size = body.resolution || body.size;
      }
    } else {
      const image26Model = [body.version, body.mode, body.model].find(value => isGptImage26Model(String(value || '')));
      if (image26Model) {
        body.catalogModel = image26Model;
        body.mode = image26Model;
        body.version = image26Model;
        body.model = image26Model;
      }
    }
    const {
      prompt = '', //提示词
      imgUrl, //图生图
      extraParam = '', //额外参数,没用到
      maskBase64 = '', //局部重绘
      base64, //咒语解析的图
      sourceBase64, //被换脸图
      targetBase64, //换脸图
      base64Array, //垫图
      action, //操作图的动作
      taskId, //
      operation, //要执行的命令action操作图、swap换脸、blend混图、describe图片解析、空是绘图
      chinese_prompt,
      mode,
      version,
      scale,
      size, //图片尺寸（seedream模型使用）
      image, //参考图片数组（seedream模型使用）
    } = body;
    const catalogModel = String((body as any).catalogModel || (body as any).uiModel || mode || version || body.model || '').trim();
    if (isGptImage26Model(catalogModel)) {
      body.prompt = body.prompt ?? body.chinese_prompt;
      assertGptImage26Request(body as any);
    }
    const imageCount = isGptImage26Model(catalogModel) ? (body.n ?? 1) : 1;
    if (operation !== 'action' && isSeedream55(catalogModel)) {
      assertSeedream55Request({
        prompt: body.prompt, images: body.image, size: body.resolution || body.size,
        scale: body.aspectRatio || body.scale, outputFormat: body.outputFormat, background: body.background,
      });
    }
    if (operation !== 'action' && catalogModel) {
      await this.modelDisplayConfigService.assertModelEnabled('image', catalogModel);
    }
    const mj_integral_type = await this.globalConfigService.getConfigs(['mj_integral_type']);
    let channelType = body['type'] || mode;
    // const channelArray = ['fast', 'relax'];
    // if (operation !== 'action' && channelArray.indexOf(channelType) === -1) {
    //   const mjChannel = await this.globalConfigService.getConfigs(['mjChannel']);
    //   channelType = channelArray[mjChannel];
    // }
    if (operation === 'action') {
      const drawInfo = await this.midjourneyEntity.findOne({ where: { message_id: body['taskId'] }, select: { channelType: true } });
      channelType = drawInfo.channelType;
    }
    let amount = 0;
    queueLogger.debug('add_mj_draw_action', { action, operation, mode, version, userId: req.user.id });
    if (operation === 'action') {
      const actionKey = action.match(/(?<=MJ::)(.*?)(?=::.*?::)/g);
      const actionArr = {
        'JOB::upsample::1': 'ZoomInMjPrice',
        'JOB::upsample::2': 'ZoomInMjPrice',
        'JOB::upsample::3': 'ZoomInMjPrice',
        'JOB::upsample::4': 'ZoomInMjPrice',
        'JOB::upsample_v6_2x_creative::1': 'ZoomInMjPrice',
        'JOB::reroll::0': 'ReMjPrice',
        'JOB::variation::1': 'VariantsMjPrice',
        'JOB::variation::2': 'VariantsMjPrice',
        'JOB::variation::3': 'VariantsMjPrice',
        'JOB::variation::4': 'VariantsMjPrice',
        'JOB::low_variation::1': 'VariantsMjPrice',
        'JOB::high_variation::1': 'VariantsMjPrice',
        'JOB::pan_left::1': 'ArrowMjPrice',
        'JOB::pan_right::1': 'ArrowMjPrice',
        'JOB::pan_up::1': 'ArrowMjPrice',
        'JOB::pan_down::1': 'ArrowMjPrice',
        'Inpaint::1': 'LocalRedrawMjPrice',
        CustomZoom: 'ZoomMjPrice',
        'Outpaint::50::1': 'ZoomMjPrice',
        'Outpaint::75::1': 'ZoomMjPrice',
      };
      const mjKey = isUndefined(actionArr[actionKey[0]]) ? `${channelType}DrawingMjPrice` : `${channelType}${actionArr[actionKey[0]]}`;
      amount = await this.globalConfigService.getConfigs([mjKey]);
    } else {
      const operationArr = {
        swap: 'FaceChangeMjPrice',
        blend: 'MixedGraphMjPrice',
        describe: 'SpellParsingMjPrice',
      };
      const mjKey = isUndefined(operationArr[operation]) ? `${channelType}DrawingMjPrice` : `${channelType}${operationArr[operation]}`;
      amount = await this.globalConfigService.getConfigs([mjKey]);
    }
    await this.userConcurrencyService.assertCanStartTask(req.user.id);
    /* 检测余额 */
    if (mode !== 'v' && mode !== 'niji') {
      // 根据不同模型类型获取对应的价格配置
      let priceConfigKey = 'imgFluxPrice'; // 默认使用flux价格

      // 根据模型类型映射到对应的价格配置项
      const modelPriceMap = {
        flux: 'imgFluxPrice',
        'gpt-image-1.5': 'imgGptImagePrice',
        'gpt-image-2': 'imgGptImage2Price',
        'gpt-image-2.5-sunburst': 'imgGptImage2Price',
        'gpt-image-2.5-flare': 'imgGptImage2Price',
        'gpt-image-2.6-sunburst': 'imgGptImage2Price',
        'gpt-image-2.6-flare': 'imgGptImage2Price',
        'flux-dev': 'imgFluxDev11Price',
        'flux-pro': 'imgFluxPro11Price',
        'flux-kontext-max': 'imgFluxKontextMaxPrice',
        'flux-kontext-pro': 'imgFluxKontextProPrice',
        'qwen-image': 'imgQwenImagePrice',
        'qwen-image-2.0': 'imgQwenImage2Price',
        'qwen-image-2.0-pro': 'imgQwenImage2ProPrice',
        seedream: 'imgSeedream40Price',
        'doubao-seedream-4-5-251128': 'imgSeedream45Price',
        'doubao-seedream-5-0': 'imgSeedream50Price',
        'dola-seedream-5-5-261028': 'imgSeedream55Price',
        'nano-banana': 'imgNanoBananaPrice',
        'nano-banana-pro': 'imgNanoBananaProPrice',
        'gemini-nano-banana-2.1': 'imgNanoBanana21Price',
        'dola-seedream-5-0-flash-260915': 'imgSeedream50FlashPrice',
        'dola-seedream-5-0-pro-260628': 'imgSeedream50ProPrice',
      };

      priceConfigKey = body.catalogModel ? imageModelPriceKey(body.catalogModel) : (modelPriceMap[mode] || priceConfigKey);

      const modelPrice = await this.globalConfigService.getConfigs([priceConfigKey]);
      amount = (modelPrice || 1) * imageCount; // 如果配置项不存在，使用默认值1
      const canvasId = String(
        (body as any).canvasId || (req.query as any)?.canvasId || (req.headers as any)['canvas-id'] || (req.headers as any)['x-canvas-id'] || '',
      );
      let payerUserId = req.user.id;
      if (canvasId) {
        const canvas = await this.canvasRepo.findOne({ where: { canvasId } });
        if (canvas && canvas.teamShareActive === 1 && canvas.teamId) {
          const isMember = await this.teamService.isTeamMember(canvas.teamId, req.user.id);
          if (!isMember) throw new HttpException('forbidden', HttpStatus.FORBIDDEN);
          const ownerId = await this.teamService.getOwnerByCanvas({ userId: canvas.userId, teamId: canvas.teamId });
          payerUserId = ownerId;
        }
      }
      await this.userBalanceService.validateBalanceForUser(payerUserId, mj_integral_type, amount);
    } else if ((await this.globalConfigService.getConfigs([`${channelType}MjPriceFree`])) == 0) {
      const canvasId = String(
        (body as any).canvasId || (req.query as any)?.canvasId || (req.headers as any)['canvas-id'] || (req.headers as any)['x-canvas-id'] || '',
      );
      let payerUserId = req.user.id;
      if (canvasId) {
        const canvas = await this.canvasRepo.findOne({ where: { canvasId } });
        if (canvas && canvas.teamShareActive === 1 && canvas.teamId) {
          const isMember = await this.teamService.isTeamMember(canvas.teamId, req.user.id);
          if (!isMember) throw new HttpException('forbidden', HttpStatus.FORBIDDEN);
          const ownerId = await this.teamService.getOwnerByCanvas({ userId: canvas.userId, teamId: canvas.teamId });
          payerUserId = ownerId;
        }
      }
      await this.userBalanceService.validateBalanceForUser(payerUserId, mj_integral_type, amount);
    }
    /* 绘图或者图生图是相同的 区分一个action即可 */
    const randomDrawId = `${createRandomUid()}`;
    const params = { ...body, userId: req.user.id, randomDrawId };

    /* 绘图或者图生图 */
    let data: any;
    try {
      /* 添加绘制任务进入到db */
      const res = await this.midjourneyService.addDrawQueue(params);
      const timeout = resolveImageTaskTimeoutMs(await this.globalConfigService.getConfigs(['mjTimeoutMs']));
      /* 添加任务到队列 通过imgUrl判断是不是图生图 */
      switch (operation) {
        case 'action':
          data = {
            id: res.id,
            action: action,
            operation: operation,
            taskId: taskId,
            maskBase64: maskBase64,
            userId: req.user.id,
            type: channelType,
          };
          break;
        case 'swap':
          data = {
            id: res.id,
            operation: operation,
            sourceBase64: sourceBase64,
            targetBase64: targetBase64,
            userId: req.user.id,
            type: channelType,
          };
          break;
        case 'blend':
          data = {
            id: res.id,
            action: action,
            operation: operation,
            base64Array: base64Array,
            userId: req.user.id,
            type: channelType,
          };
          break;
        case 'describe':
          data = {
            id: res.id,
            action: action,
            operation: operation,
            base64: base64,
            userId: req.user.id,
            type: channelType,
          };
          break;
        default:
          data = { id: res.id, action: imgUrl ? 4 : 1, userId: req.user.id, type: channelType };
          break;
      }
      const job = await this.mjDrawQueue.add('mjDraw', this.modelsellJobRunner.decorate(data), { delay: 1000, timeout: +timeout });
      /* 绘图和图生图扣除余额4 */

      /* 扣费 */
      if (mode !== 'v' && mode !== 'niji') {
        // 根据不同模型类型获取对应的价格配置
        let priceConfigKey = 'imgFluxPrice'; // 默认使用flux价格

        // 根据模型类型映射到对应的价格配置项
        const modelPriceMap = {
          flux: 'imgFluxPrice',
          'gpt-image-1.5': 'imgGptImagePrice',
          'gpt-image-2': 'imgGptImage2Price',
          'gpt-image-2.5-sunburst': 'imgGptImage2Price',
          'gpt-image-2.5-flare': 'imgGptImage2Price',
          'gpt-image-2.6-sunburst': 'imgGptImage2Price',
          'gpt-image-2.6-flare': 'imgGptImage2Price',
          'flux-dev': 'imgFluxDev11Price',
          'flux-pro': 'imgFluxPro11Price',
          'flux-kontext-max': 'imgFluxKontextMaxPrice',
          'flux-kontext-pro': 'imgFluxKontextProPrice',
          'qwen-image': 'imgQwenImagePrice',
          'qwen-image-2.0': 'imgQwenImage2Price',
          'qwen-image-2.0-pro': 'imgQwenImage2ProPrice',
          seedream: 'imgSeedream40Price',
          'doubao-seedream-4-5-251128': 'imgSeedream45Price',
          'doubao-seedream-5-0': 'imgSeedream50Price',
          'dola-seedream-5-5-261028': 'imgSeedream55Price',
          'nano-banana': 'imgNanoBananaPrice',
          'nano-banana-pro': 'imgNanoBananaProPrice',
          'gemini-nano-banana-2.1': 'imgNanoBanana21Price',
          'dola-seedream-5-0-flash-260915': 'imgSeedream50FlashPrice',
          'dola-seedream-5-0-pro-260628': 'imgSeedream50ProPrice',
        };

        priceConfigKey = body.catalogModel ? imageModelPriceKey(body.catalogModel) : (modelPriceMap[mode] || priceConfigKey);

        const modelPrice = await this.globalConfigService.getConfigs([priceConfigKey]);
        const finalAmount = (modelPrice || 1) * imageCount; // 确保amount不为NaN或undefined
        const canvasId = String(
          (body as any).canvasId || (req.query as any)?.canvasId || (req.headers as any)['canvas-id'] || (req.headers as any)['x-canvas-id'] || '',
        );
        let payerUserId = req.user.id;
        let canvasName = '';
        if (canvasId) {
          const canvas = await this.canvasRepo.findOne({ where: { canvasId } });
          if (canvas) {
            canvasName = canvas.title;
            if (canvas.teamShareActive === 1 && canvas.teamId) {
              const isMember = await this.teamService.isTeamMember(canvas.teamId, req.user.id);
              if (!isMember && canvas.userId !== req.user.id) throw new HttpException('forbidden', HttpStatus.FORBIDDEN);
              const ownerId = await this.teamService.getOwnerByCanvas({ userId: canvas.userId, teamId: canvas.teamId });
              payerUserId = ownerId;
            }
          }
        }
        await this.userBalanceService.deductFromBalance(payerUserId, mj_integral_type, finalAmount, finalAmount, {
          operatorId: req.user.id,
          details: { relatedId: 'mj_' + res.id, canvasId: canvasId || undefined, canvasName: canvasName || undefined, model: mode, prompt: params.prompt },
        });
      } else if ((await this.globalConfigService.getConfigs([`${channelType}MjPriceFree`])) == 0) {
        const finalAmount = amount || 1;
        const canvasId = String(
          (body as any).canvasId || (req.query as any)?.canvasId || (req.headers as any)['canvas-id'] || (req.headers as any)['x-canvas-id'] || '',
        );
        let payerUserId = req.user.id;
        let canvasName = '';
        if (canvasId) {
          const canvas = await this.canvasRepo.findOne({ where: { canvasId } });
          if (canvas) {
            canvasName = canvas.title;
            if (canvas.teamShareActive === 1 && canvas.teamId) {
              const isMember = await this.teamService.isTeamMember(canvas.teamId, req.user.id);
              if (!isMember && canvas.userId !== req.user.id) throw new HttpException('forbidden', HttpStatus.FORBIDDEN);
              const ownerId = await this.teamService.getOwnerByCanvas({ userId: canvas.userId, teamId: canvas.teamId });
              payerUserId = ownerId;
            }
          }
        }
        await this.userBalanceService.deductFromBalance(payerUserId, mj_integral_type, finalAmount, finalAmount, {
          operatorId: req.user.id,
          details: { relatedId: 'mj_' + res.id, canvasId: canvasId || undefined, canvasName: canvasName || undefined, model: mode, prompt: params.prompt },
        });
      }
      return { ok: true, id: res.id, message_id: (res as any)?.message_id || null };
    } catch (error) {
      throw new HttpException(error?.message || '提交绘画任务失败', HttpStatus.BAD_REQUEST);
    }
  }

  /* 查询队列 */
  async getQueue() {
    return { image: await this.mjDrawQueue.getJobCounts(), music: await this.sunoQueue.getJobCounts() };
  }

  /* 提交音乐任务 */
  async addSunoQueue(body: SunoDto, req: Request) {
    assertPlatformToolAllowed(req);
    const suno_integral_type = await this.globalConfigService.getConfigs(['suno_integral_type']);
    /* 检测余额 */
    const { payer: sunoPayerUserId } = await this.resolveCanvasForTask(req, body);
    await this.userBalanceService.validateBalanceForUser(sunoPayerUserId, suno_integral_type, await this.globalConfigService.getConfigs(['sunoPrice']));
    try {
      await this.userConcurrencyService.assertCanStartTask(req.user.id);
      const params = { ...body, userId: req.user.id };
      /* 限制普通用户队列最多可以有两个任务在排队或者等待中 */
      // await this.sunoService.checkLimit(req);
      req.body.instrumental = convertToBoolean(req.body.instrumental);
      params.category && (params.prompt = params.category + params.prompt);
      /* 添加绘制任务进入到db */
      const res = await this.sunoService.addSunoQueue(params);

      // const timeout = 300000; //(await this.globalConfigService.getConfigs(['mjTimeoutMs'])) * 1000 || 200000;

      const timeout = 1000 * 60 * 60 * 1;

      const job = await this.sunoQueue.add(
        'suno',
        this.modelsellJobRunner.decorate({
          id: res.id,
          userId: req.user.id,
          prompt: req.body.prompt, //歌词
          title: req.body.title, //歌名
          category: (body as any)?.customStyle || res.style?.word, //风格流派
          chnCatName: res.style?.name, //风格流派中文
          songMood: (body as any)?.customMood || res.mood?.word, //音乐心情
          instrumental: req.body.instrumental, //true为纯音乐
          continueClipId: req.body.continueClipId, //续写音乐id
          // continueAt: req.body.continueAt, //续写其实时间
          modelVersion: req.body.modelVersion || 'v6', //使用的模型版本,前端默认 v6
          action: req.body.action, //空是生成音乐，concat是合成音乐
          clipId: req.body.clipId, //要合成的音乐id，只可对续写音乐进行合成
          mv: req.body.mv || 'chirp-hawk', //mv参数,默认 chirp-hawk(suno v6)
        }),
        {
          delay: 1000,
          timeout: +timeout,
        },
      );
      /* 绘图和图生图扣除余额4 */

      /* 扣费 */
      const sunoPrice = await this.globalConfigService.getConfigs(['sunoPrice']);
      // 补 details,让 userBalance.deductFromBalance 能根据 model 推断 logType 为 MUSIC,
      // 同时消费记录里能看到实际使用的 mv 模型名(如 SUNO_chirp-hawk)便于对账。
      // 透传 canvasId / canvasName,让画布发起的音乐生成在消费明细里显示画布名前缀,与对话/绘图行格式一致。
      const mvForBilling = req.body.mv || 'chirp-hawk';
      const canvasIdRaw = String((req.body as any)?.canvasId || '').trim();
      const canvasNameRaw = String((req.body as any)?.canvasName || '').trim();
      await this.userBalanceService.deductFromBalance(req.user.id, suno_integral_type, sunoPrice, sunoPrice, {
        operatorId: req.user.id,
        details: {
          relatedId: `suno_${res.id}`,
          model: `SUNO_${mvForBilling}`,
          canvasId: canvasIdRaw || undefined,
          canvasName: canvasNameRaw || undefined,
        },
      });
      return { ok: true, id: res.id };
    } catch (error) {
      const errMsg = error.message || error;
      Logger.error(`添加音乐任务失败 error: ${error}`, 'QueueService');
      throw new HttpException(errMsg, HttpStatus.BAD_REQUEST);
    }
  }

  // 添加新的错误处理方法
  async handleVideoTaskFailed(userId: number, mode: string, params: any, errorMsg?: string) {
    const all_video_integral_type = await this.globalConfigService.getConfigs(['all_video_integral_type']);
    let amount = 0;

    // 根据不同的视频生成模式获取对应的价格配置
    switch (mode) {
      case 'lumaOther': {
        amount = await this.globalConfigService.getConfigs(['lumaPrice']);
        break;
      }
      case 'lumaBigModel': {
        amount = await this.globalConfigService.getConfigs(['lumaBigModelPrice']);
        break;
      }
      case 'lumaRunwayModel': {
        if (params.seconds === 5) {
          amount = await this.globalConfigService.getConfigs(['lumaRunwayModelPrice5']);
        } else {
          amount = await this.globalConfigService.getConfigs(['lumaRunwayModelPrice10']);
        }
        break;
      }
      case 'keling': {
        if (params.kelingMode === 'std') {
          amount = await this.globalConfigService.getConfigs([params.seconds === 5 ? 'kelingStdPrice5' : 'kelingStdPrice10']);
        } else {
          amount = await this.globalConfigService.getConfigs([params.seconds === 5 ? 'kelingProPrice5' : 'kelingProPrice10']);
        }
        break;
      }
      case 'lumaPikaModel': {
        amount = await this.globalConfigService.getConfigs(['lumaPikaModelPrice']);
        break;
      }
    }

    // 退还余额
    if (amount > 0) {
      await this.userBalanceService.refundToBalance(userId, all_video_integral_type, amount);
    }

    // 记录错误日志
    Logger.error(`视频任务失败! ${errorMsg || '上游错误导致失败!'}`, 'QueueService');
  }

  // 在 addLumaVideoQueue 方法中添加错误处理
  async addLumaVideoQueue(body: lumaVideoAddDto, req: Request) {
    const canvas = await this.resolveCanvasForTask(req, body);
    if (kmContext.getStore()) {
      const model = String(body.catalogModel || (body as any).uiModel || body.model || '').trim();
      await this.modelDisplayConfigService.assertModelEnabled('video', model);
      return this.modelsellJobRunner.withKmModel(canvas.payer, 'video', model, () =>
        this.enqueueVideo({ ...body, catalogModel: model }, req, canvas));
    }
    return this.enqueueVideo(body, req, canvas);
  }

  private async enqueueVideo(body: lumaVideoAddDto, req: Request, canvas: Awaited<ReturnType<QueueService['resolveCanvasForTask']>>) {
    const { canvasId: dedCid, payer: dedPayer, canvasName } = canvas;
    // 提升变量声明以便在 catch 块中访问（用于精确退费）
    let db: any = null;
    let seedanceMetadata: Record<string, any> | null = null;
    try {
      await this.userConcurrencyService.assertCanStartTask(req.user.id);
      await this.userBalanceService.prepareBillingOwner(dedPayer);
      const all_video_integral_type = await this.globalConfigService.getConfigs(['all_video_integral_type']);
      const { mode } = body;
      let model = body.model;
      const catalogModel = String((body as any).catalogModel || (body as any).uiModel || model || '').trim();
      let catalogConfig: any = null;
      if (catalogModel) {
        await this.modelDisplayConfigService.assertModelEnabled('video', catalogModel);
        catalogConfig = await this.modelDisplayConfigService.findEnabledModel('video', catalogModel);
      }
      const runtimeCapabilities = catalogConfig?.capabilities || {};
      let modeRef: lumaVideo.lumaPlatform = String(runtimeCapabilities.runtimeMode || mode) as any;
      if (catalogConfig) {
        model = String(runtimeCapabilities.runtimeModel || catalogConfig.model);
        body.model = model;
      }
      const mdlLower = String(model || '').toLowerCase();
      if (modeRef === 'veoModel' || mdlLower.startsWith('veo3.1')) modeRef = 'veoModel' as any;
      const userInfo = req.user;
      const userId = userInfo.id;
      const usesUserCredential = this.modelsellJobRunner.hasCurrentCredential();

      // 判断模型
      const includeModels = [
        'lumaOther',
        'lumaBigModel',
        'lumaRunwayModel',
        'keling',
        'lumaPikaModel',
        'sora2Model',
        'veoModel',
        'seedanceModel',
        'wanModel',
        'grokModel',
        'viduModule',
        'minimaxModel',
      ];
      if (!includeModels.includes(modeRef)) {
        throw new HttpException(`mode参数错误`, HttpStatus.BAD_REQUEST);
      }

      const lumaStatus = await this.globalConfigService.getConfigs(['lumaStatus']);
      const lumaBigModelStatus = await this.globalConfigService.getConfigs(['lumaBigModelStatus']);

      const lumaBigModelPrice = await this.globalConfigService.getConfigs(['lumaBigModelPrice']);
      const lumaPrice = await this.globalConfigService.getConfigs(['lumaPrice']);

      const lumaRunwayModelStatus = await this.globalConfigService.getConfigs(['lumaRunwayModelStatus']);
      const lumaRunwayModelPrice10 = await this.globalConfigService.getConfigs(['lumaRunwayModelPrice10']);
      const lumaRunwayModelPrice5 = await this.globalConfigService.getConfigs(['lumaRunwayModelPrice5']);

      // 可灵信息
      const kelingStatus = await this.globalConfigService.getConfigs(['kelingStatus']);
      const kelingStdPrice5 = await this.globalConfigService.getConfigs(['kelingStdPrice5']);
      const kelingStdPrice10 = await this.globalConfigService.getConfigs(['kelingStdPrice10']);
      const kelingProPrice5 = await this.globalConfigService.getConfigs(['kelingProPrice5']);
      const kelingProPrice10 = await this.globalConfigService.getConfigs(['kelingProPrice10']);

      // pika信息
      const lumaPikaModelStatus = await this.globalConfigService.getConfigs(['lumaPikaModelStatus']);
      const lumaPikaModelPrice = await this.globalConfigService.getConfigs(['lumaPikaModelPrice']);

      const sora2Status = await this.globalConfigService.getConfigs(['sora2Status']);
      const sora2Price = await this.globalConfigService.getConfigs(['sora2Price']);
      const veoStatus = await this.globalConfigService.getConfigs(['veoStatus']);
      const veo31Price = await this.globalConfigService.getConfigs(['veo31Price']);
      const veo31ProPrice = await this.globalConfigService.getConfigs(['veo31ProPrice']);
      const veo31ComponentsPrice = await this.globalConfigService.getConfigs(['veo31ComponentsPrice']);
      const seedanceStatus = await this.globalConfigService.getConfigs(['seedanceStatus']);
      const wanStatus = await this.globalConfigService.getConfigs(['wanStatus']);
      const viduStatus = await this.globalConfigService.getConfigs(['viduStatus']);
      const grokStatus = await this.globalConfigService.getConfigs(['grokStatus']);
      const grokPrice6 = await this.globalConfigService.getConfigs(['grokPrice6']);
      const grokPrice10 = await this.globalConfigService.getConfigs(['grokPrice10']);

      // 调用平台
      const loumaPlatform = (await this.globalConfigService.getConfigs(['lumaPlatform'])) as lumaVideo.lumaPlatform;

      const { image_url, user_prompt, aspect_ratio, seconds } = body;
      if (image_url && !user_prompt && !(modeRef === 'seedanceModel' && isSeedance25Model(model))) {
        throw new HttpException(`图生视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
      }
      const data: lumaVideo.lumaBody = {
        image_url,
        user_prompt,
        aspect_ratio,
        // 默认true
        expand_prompt: true,
      };
      let taskInfo: lumaVideo.lumaRsponse | lumaVideo.OtherResponse | lumaVideo.RunwayModel.lumaRsponse;

      // 判断是否功能开关 和 对比余额
      switch (modeRef) {
        // luma平台
        case 'lumaOther': {
          if (!usesUserCredential && lumaStatus == '0') {
            throw new HttpException(`luma生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }

          Logger.debug('调用平台:' + loumaPlatform, 'QueueService');
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, lumaPrice);

          if (body.expand_prompt) {
            if (!body.video_url) {
              throw new HttpException(`延长视频,视频链接不能为空!`, HttpStatus.BAD_REQUEST);
            }
            // 延长视频
            try {
              taskInfo = await Utils.extendVideo(
                this.globalConfigService,
                {
                  user_prompt,
                  expand_prompt: false,
                  aspect_ratio: '16:9',
                  video_url: body.video_url,
                  task_id: body.task_id,
                },
                loumaPlatform,
              );
            } catch (error) {
              Logger.error(`续长视频接口 generationsTask:${error.message}`, 'QueueService');
              throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
            }
          } else {
            switch (loumaPlatform) {
              case 'lumaGo': {
                try {
                  taskInfo = await Utils.generationsTask(this.globalConfigService, data);
                } catch (error) {
                  Logger.error(`generationsTask:${error.message}`, 'QueueService');
                  throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
                }
                break;
              }
              case 'lumaBlt':
              case 'lumaOther':
              case 'lumaYiFeng':
              case 'lumaGPTNB':
              default: {
                try {
                  const o: Partial<lumaVideo.lumaBody> = {
                    expand_prompt: false,
                  };
                  data.user_prompt && (o.user_prompt = data.user_prompt);
                  // data.aspect_ratio && (o.aspect_ratio = data.aspect_ratio);
                  data.image_url && (o.image_url = data.image_url);
                  o.aspect_ratio = '16:9';
                  o.expand_prompt = false;
                  // taskInfo = await Utils.generationsTaskOther(this.globalConfigService, {
                  //   user_prompt: 'robot fighting',
                  //   aspect_ratio: '16:9',
                  //   expand_prompt: false,
                  // } as lumaVideo.lumaBody);

                  if (loumaPlatform == 'lumaYiFeng') {
                    o.expand_prompt = true;
                  }

                  taskInfo = await Utils.generationsTaskOther(this.globalConfigService, o as lumaVideo.lumaBody, loumaPlatform);
                  if (loumaPlatform == 'lumaYiFeng') {
                    (taskInfo as lumaVideo.OtherResponse).server_id = taskInfo.id;
                  }
                } catch (error) {
                  Logger.error(`generationsTaskOther错误:${error.message}`, 'QueueService');
                  throw new HttpException(`创建失败,请检查第三方平台配置!`, HttpStatus.BAD_REQUEST);
                }
              }
            }
          }
          break;
        }

        // 智谱生成视频
        case 'lumaBigModel': {
          if (!usesUserCredential && lumaBigModelStatus == '0') {
            throw new HttpException(`智谱生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, lumaBigModelPrice);

          if (body.expand_prompt || body.video_url) {
            throw new HttpException(`智谱生成视频,不支持延长视频!`, HttpStatus.BAD_REQUEST);
          }

          const o: lumaVideo.BigModel.CreateParams = {
            model: 'cogvideox',
            prompt: user_prompt,
            image_url: image_url,
            // user_id: userId as any,
          };
          try {
            taskInfo = await Utils.bigModelCreateVideo(this.globalConfigService, o);
          } catch (error) {
            Logger.error(`bigModelCreateVideo错误:${error.message}`, 'QueueService');
            throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
          }

          break;
        }

        // Runway生成视频
        case 'lumaRunwayModel': {
          if (!usesUserCredential && lumaRunwayModelStatus == '0') {
            throw new HttpException(`Runway生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          if (body.seconds == 10) {
            await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, lumaRunwayModelPrice10);
          } else if (body.seconds == 5) {
            await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, lumaRunwayModelPrice5);
          }

          if (body.expand_prompt || body.video_url) {
            throw new HttpException(`Runway生成视频,不支持延长视频!`, HttpStatus.BAD_REQUEST);
          }

          const data: lumaVideo.RunwayModel.CreateParams = {
            callback_url: 'string',
            prompt: user_prompt,
            image: image_url,
            model: 'gen3',
            options: {
              seconds: seconds,
            },
          };

          try {
            taskInfo = await Utils.runwayCreateVideo(this.globalConfigService, data);
          } catch (error) {
            Logger.error(`runwayCreateVideo错误:${error.message}`, 'QueueService');
            throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
          }
          break;
        }

        // MiniMax生成视频
        case 'minimaxModel': {
          const minimaxStatus = await this.globalConfigService.getConfigs(['minimaxStatus']);
          if (!usesUserCredential && minimaxStatus == '0') {
            throw new HttpException(`MiniMax生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }

          // 计算价格 Key
          // model: 'MiniMax-Hailuo-2.3' | 'MiniMax-Hailuo-2.3-Fast' | 'S2V-01'
          const m = body.model;
          let specificPriceKey = '';

          if (m === 'S2V-01' || m === 'minimax-s2v-01') {
            specificPriceKey = 'minimaxS2V01Price';
          } else {
            let modelKey = '';
            if (m === 'MiniMax-Hailuo-2.3' || m === 'minimax-hailuo-2.3') modelKey = 'Hailuo23';
            else if (m === 'MiniMax-Hailuo-2.3-Fast' || m === 'minimax-hailuo-2.3-fast') modelKey = 'Hailuo23Fast';

            const resKey = body.resolution || '1080P';
            const durKey = body.seconds || 6;

            if (modelKey) {
              // key format: minimaxHailuo23Price768P6
              specificPriceKey = `minimax${modelKey}Price${resKey}${durKey}`;
            }
          }

          const fallbackPriceKey = 'minimaxPrice';

          const specificPrice = specificPriceKey ? await this.globalConfigService.getConfigs([specificPriceKey]) : null;
          const fallbackPrice = await this.globalConfigService.getConfigs([fallbackPriceKey]);

          // 优先使用特定价格，否则使用通用价格
          const finalPrice = specificPrice || fallbackPrice;

          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, finalPrice);

          // Fast 模型必须传入图片，否则提示“价格只支持图生视频”
          if (m === 'MiniMax-Hailuo-2.3-Fast' || m === 'minimax-hailuo-2.3-fast') {
            const hasImage = !!(body as any).image_url || !!(body as any).image_tail;
            if (!hasImage) {
              throw new HttpException(`minimax-hailuo-2.3-fast 模型只支持图生视频，请添加图片节点`, HttpStatus.BAD_REQUEST);
            }
          }

          const o: lumaVideo.MiniMax.Params = {
            model: body.model as any,
            prompt: user_prompt,
            duration: body.seconds,
            resolution: body.resolution as any,
            prompt_optimizer: body.prompt_optimizer,
            subject_reference: body.subject_reference,
          };
          // 如果有首帧/尾帧图片，映射到 MiniMax 参数
          if (body.image_url) {
            o.first_frame_image = body.image_url;
          }
          if (body.image_tail) {
            o.last_frame_image = body.image_tail;
          }

          try {
            taskInfo = await Utils.minimaxCreateVideo(this.globalConfigService, o);
          } catch (error) {
            Logger.error(`minimaxCreateVideo错误:${error.message}`, 'QueueService');
            throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
          }
          break;
        }

        // 可灵生成视频
        case 'keling': {
          if (!usesUserCredential && kelingStatus == '0') {
            throw new HttpException(`可灵生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          // 消费方式
          const consumeTypes = ['std', 'pro'];
          const kModeRaw = body.kelingMode;
          let kMode = kModeRaw && consumeTypes.includes(kModeRaw) ? kModeRaw : 'std';
          if (kModeRaw && !consumeTypes.includes(kModeRaw)) {
            throw new HttpException(`可灵生成视频,消费方式参数错误!`, HttpStatus.BAD_REQUEST);
          }
          const uiModel = String(model || '').toLowerCase();
          const isKlingTurbo = uiModel === 'kling-3.0-turbo';
          const forcePro = uiModel.includes('v2-6');
          if (forcePro) kMode = 'pro';
          body.kelingMode = kMode;
          const modeStr = kMode === 'pro' ? 'Pro' : 'Std';
          const durStr = (body as any).image_tail && !isKlingTurbo ? 5 : Number(body.seconds) <= 5 ? 5 : 10;
          const modelKey = uiModel.includes('v2-5')
            ? 'V25Turbo'
            : uiModel.includes('v2-6')
              ? 'V26'
              : uiModel.includes('o1')
                ? 'O1'
                : uiModel.includes('v2-1')
                  ? 'V21'
                  : uiModel.includes('v1-6')
                    ? 'V16'
                    : '';
          let kelingFinalModel = uiModel;
          if (modelKey === 'V26' || modelKey === 'O1') kelingFinalModel = 'kling-v2-6';
          else if (modelKey === 'V25Turbo') kelingFinalModel = 'kling-v2-5-turbo';
          else if (modelKey === 'V21') kelingFinalModel = 'kling-v2-1-master';
          else if (modelKey === 'V16') kelingFinalModel = 'kling-v1-6';
          else if (!kelingFinalModel) kelingFinalModel = 'kling-v1';
          const specificPriceKey = modelKey ? `keling${modelKey}${modeStr}Price${durStr}` : '';
          const fallbackPriceKey =
            kMode === 'pro' ? (durStr === 5 ? 'kelingProPrice5' : 'kelingProPrice10') : durStr === 5 ? 'kelingStdPrice5' : 'kelingStdPrice10';
          const specificPrice = specificPriceKey ? await this.globalConfigService.getConfigs([specificPriceKey]) : null;
          const fallbackPrice = await this.globalConfigService.getConfigs([fallbackPriceKey]);
          const comboPrice = specificPrice || fallbackPrice;
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, comboPrice || 1);

          if (!user_prompt) {
            throw new HttpException(`可灵生成视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
          }
          const { negative_prompt, cfg_scale, camera_control, aspect_ratio, seconds, image_url, image_tail, callback_url, external_task_id } = body;
          // 时长
          const isValidKlingDuration = isKlingTurbo
            ? Number.isInteger(seconds) && seconds >= 3 && seconds <= 15
            : [5, 10].includes(seconds);
          if (seconds !== undefined && seconds !== null && !isValidKlingDuration) {
            throw new HttpException(`可灵生成视频,时长参数错误!`, HttpStatus.BAD_REQUEST);
          }
          const requestDuration = isKlingTurbo ? (seconds == null ? undefined : String(seconds)) : seconds == 5 ? '5' : '10';

          // 比例
          const kelingAspectRatios = ['16:9', '9:16', '1:1'];
          if (aspect_ratio && !kelingAspectRatios.includes(aspect_ratio)) {
            throw new HttpException(`可灵生成视频,比例参数错误!`, HttpStatus.BAD_REQUEST);
          }
          // 提示词
          if (negative_prompt && negative_prompt.length > 200) {
            throw new HttpException(`可灵生成视频,负面提示词不能超过200个字符!`, HttpStatus.BAD_REQUEST);
          }
          // 自由度
          if (typeof cfg_scale == 'number' && (cfg_scale < 0 || cfg_scale > 1)) {
            throw new HttpException(`可灵生成视频,自由度参数错误!`, HttpStatus.BAD_REQUEST);
          }
          // 摄像机运动模式
          if (camera_control) {
            const CameraControlTypes = ['down_back', 'forward_up', 'left_turn_forward', 'right_turn_forward', 'simple', ''];
            if (!CameraControlTypes.includes(camera_control.type)) {
              throw new HttpException(`可灵生成视频,摄像机运动的协议type参数错误!`, HttpStatus.BAD_REQUEST);
            }
          }
          // 重新计算 uiModel 用于创建
          const imagesArr = Array.isArray((body as any).images) ? (body as any).images : [];
          const sanitizedImgs = imagesArr
            .map((u: any) =>
              String(u || '')
                .replace(/`/g, '')
                .trim(),
            )
            .filter((u: string) => !!u);
          const hasRefs = sanitizedImgs.length > 0 && (uiModel.includes('v1-6') || uiModel.includes('o1'));
          const hasStart = !!image_url;
          const hasEnd = !!image_tail;

          if (hasRefs) {
            const o: any = {
              image_list: sanitizedImgs.map((u: string) => ({ image: u })),
              prompt: user_prompt,
              aspect_ratio,
              mode: kMode,
              duration: seconds == 5 ? '5' : '10',
              model: kelingFinalModel,
            };
            taskInfo = await Utils.kelingMultiImageCreateVideo(this.globalConfigService, o);
          } else if (hasStart || hasEnd) {
            const o: lumaVideo.KeLing.ImageParams = {
              image: String(image_url || '')
                .replace(/`/g, '')
                .trim(),
              image_tail,
              prompt: user_prompt,
              negative_prompt,
              cfg_scale,
              aspect_ratio,
              mode: kMode,
              camera_control,
              duration: image_tail && !isKlingTurbo ? '5' : requestDuration,
              model: kelingFinalModel,
              resolution: (body as any).resolution,
              watermark: (body as any).watermark,
              callback_url,
              external_task_id,
            };
            taskInfo = await Utils.kelingImageCreateVideo(this.globalConfigService, o);
          } else {
            const o: lumaVideo.KeLing.Params = {
              prompt: user_prompt,
              negative_prompt,
              cfg_scale,
              aspect_ratio,
              mode: kMode,
              camera_control,
              duration: requestDuration,
              model: kelingFinalModel,
              resolution: (body as any).resolution,
              watermark: (body as any).watermark,
              callback_url,
              external_task_id,
            };
            taskInfo = await Utils.kelingTextCreateVideo(this.globalConfigService, o);
          }
          break;
        }

        // Pika生成视频
        case 'lumaPikaModel': {
          if (!usesUserCredential && lumaPikaModelStatus == '0') {
            throw new HttpException(`Pika生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          // 消费方式
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, lumaPikaModelPrice);

          if (!user_prompt) {
            throw new HttpException(`pika生成视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
          }
          const { negative_prompt, style, aspect_ratio, frameRate, image_url, guidanceScale, motion, sfx } = body;

          // 比例
          const pikaAspectRatios = ['16:9', '9:16', '1:1', '5:2', '4:5', '4:3'];
          if (aspect_ratio && !pikaAspectRatios.includes(aspect_ratio)) {
            throw new HttpException(`Pika生成视频,比例参数错误!`, HttpStatus.BAD_REQUEST);
          }
          // 提示词
          if (negative_prompt && negative_prompt.length > 200) {
            throw new HttpException(`Pika生成视频,负面提示词不能超过200个字符!`, HttpStatus.BAD_REQUEST);
          }

          const [width, height] = aspect_ratio.split(':').map(Number);
          const o: lumaVideo.Pika.Params = {
            pikaffect: style,
            promptText: user_prompt,
            model: '1.5',
            ...(image_url ? { image: image_url } : {}), // 仅在 image_url 有值时传入 image
            options: {
              ...(image_url ? {} : { aspectRatio: width / height }),
              frameRate,
              camera: {},
              parameters: {
                guidanceScale,
                motion,
                negativePrompt: negative_prompt,
              },
              extend: false,
            },
          };

          taskInfo = await Utils.pikaTextCreateVideo(this.globalConfigService, o);

          break;
        }
        case 'sora2Model': {
          if (!usesUserCredential && sora2Status == '0') {
            throw new HttpException(`Sora2生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, sora2Price);

          if (!user_prompt) {
            throw new HttpException(`Sora2生成视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
          }

          const aspectRatios = ['16:9', '9:16'];
          if (aspect_ratio && !aspectRatios.includes(aspect_ratio)) {
            throw new HttpException(`Sora2生成视频,仅支持 16:9 与 9:16`, HttpStatus.BAD_REQUEST);
          }

          let durationStr: lumaVideo.Sora2.Duration | undefined = undefined;
          if (body.seconds) {
            const secondsToStr = String(body.seconds) as lumaVideo.Sora2.Duration;
            const allowDurations: lumaVideo.Sora2.Duration[] = ['10', '15', '25'];
            if (!allowDurations.includes(secondsToStr)) {
              throw new HttpException(`Sora2生成视频,时长参数错误!`, HttpStatus.BAD_REQUEST);
            }
            durationStr = secondsToStr;
          }

          const uiModel = String((body.model as any) || 'sora-2').toLowerCase();
          const requestModel = uiModel === 'sora-2' ? 'sora_video2' : uiModel;

          const soraParams: lumaVideo.Sora2.CreateParams = {
            prompt: user_prompt,
            model: requestModel as any,
            images: body.image_url ? [body.image_url] : undefined,
            aspect_ratio: aspect_ratio as lumaVideo.Sora2.AspectRatio,
            duration: durationStr,
            hd: body['hd'] as any,
          };

          try {
            taskInfo = await Utils.sora2CreateVideo(this.globalConfigService, soraParams);
          } catch (error) {
            Logger.error(`sora2CreateVideo错误:${error.message}`, 'QueueService');
            throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
          }
          break;
        }
        case 'veoModel': {
          if (!usesUserCredential && veoStatus == '0') {
            throw new HttpException(`Veo生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          if (!user_prompt) {
            throw new HttpException(`Veo生成视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
          }
          const mdl = String(model || '').toLowerCase();

          let price = veo31Price;
          if (mdl === 'veo3.1-pro') price = veo31ProPrice;
          if (mdl === 'veo3.1-components') price = veo31ComponentsPrice;
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, price);

          const resolution = (body as any).resolution || '1080p';
          const veoSeconds = seconds === undefined || seconds === null ? undefined : Number(seconds);
          if (veoSeconds !== undefined && (!Number.isInteger(veoSeconds) || veoSeconds < 4 || veoSeconds > 30)) {
            throw new HttpException(`Veo生成视频,时长参数必须为4到30秒的整数!`, HttpStatus.BAD_REQUEST);
          }
          const imgsArr = Array.isArray((body as any).images)
            ? (body as any).images.map((value: any) => String(value || '').trim()).filter(Boolean).slice(0, 5)
            : [];
          const firstImage = String((body as any).first_image_url || (body as any).first_frame_url || (body as any).head_image || (!imgsArr.length ? image_url : '') || '').trim();
          const lastImage = String((body as any).last_image_url || (body as any).last_frame_url || (body as any).tail_image || '').trim();
          const referenceVideos = Array.isArray((body as any).reference_video_urls)
            ? (body as any).reference_video_urls.map((value: any) => String(value || '').trim()).filter(Boolean)
            : [];
          const referenceVideo = String((body as any).video || referenceVideos[0] || (body as any).video_url || (body as any).input_video || '').trim();
          const params = {
            prompt: user_prompt,
            model,
            seconds: veoSeconds,
            aspect_ratio,
            resolution,
            first_image_url: firstImage || undefined,
            last_image_url: lastImage || undefined,
            images: imgsArr.length ? imgsArr : undefined,
            video: referenceVideo || undefined,
          } as any;
          try {
            taskInfo = await Utils.veoCreateVideo(this.globalConfigService, params);
          } catch (error) {
            Logger.error(`veoCreateVideo错误:${error.message}`, 'QueueService');
            throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
          }
          break;
        }
        case 'grokModel': {
          if (!usesUserCredential && grokStatus == '0') {
            throw new HttpException(`Grok生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          if (!user_prompt) throw new HttpException(`Grok生成视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
          const grokModel = String(model || 'grok-imagine-video');
          if (!['grok-imagine-video', 'grok-imagine-video-1.5-preview'].includes(grokModel)) {
            throw new HttpException(`Grok视频模型参数错误!`, HttpStatus.BAD_REQUEST);
          }
          const grokDuration = Number(seconds || 6);
          if (![6, 10].includes(grokDuration)) throw new HttpException(`Grok视频时长仅支持6秒或10秒!`, HttpStatus.BAD_REQUEST);
          const grokRatio = String(aspect_ratio || '16:9');
          if (!['16:9', '9:16', '1:1', '2:3', '3:2'].includes(grokRatio)) {
            throw new HttpException(`Grok视频比例参数错误!`, HttpStatus.BAD_REQUEST);
          }
          const grokResolution = String((body as any).resolution || '480p').toLowerCase();
          if (!['480p', '720p'].includes(grokResolution)) throw new HttpException(`Grok视频分辨率仅支持480p或720p!`, HttpStatus.BAD_REQUEST);
          const refs = Array.isArray((body as any).images)
            ? (body as any).images.map((value: any) => String(value || '').trim()).filter(Boolean).slice(0, 1)
            : image_url ? [String(image_url).trim()] : [];
          const referenceVideos = Array.isArray((body as any).reference_video_urls)
            ? (body as any).reference_video_urls.map((value: any) => String(value || '').trim()).filter(Boolean).slice(0, 1)
            : [];
          const grokPrice = grokDuration === 10 ? grokPrice10 : grokPrice6;
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, grokPrice || 1);
          taskInfo = await Utils.grokCreateVideo(this.globalConfigService, {
            model: grokModel,
            prompt: user_prompt,
            aspect_ratio: grokRatio,
            seconds: String(grokDuration),
            resolution: grokResolution,
            custom_domain: 'true',
            reference_images: refs.length ? refs.map((url) => ({ url })) : undefined,
            video: referenceVideos.length ? { url: referenceVideos[0] } : undefined,
          });
          break;
        }
        case 'wanModel': {
          if (!usesUserCredential && wanStatus == '0') {
            throw new HttpException(`Wan生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          if (!user_prompt) {
            throw new HttpException(`Wan生成视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
          }
          // 模型映射：根据是否有参考图选择 t2v/i2v；2.5 优先 i2v-preview（支持音频），2.2 支持 t2v-plus/i2v-plus
          const uiModel = String(model || '').toLowerCase();
          let finalModel = uiModel;
          const hasImage = !!image_url || (Array.isArray((body as any).images) && (body as any).images.length > 0);
          const isWan27 = uiModel.startsWith('wan2.7');
          const isWan26 = uiModel.startsWith('wan2.6');
          const isHappyHorse = uiModel.startsWith('happyhorse');
          const hasFrames = !!(body as any).first_frame_url || !!(body as any).last_frame_url;

          if (isHappyHorse) {
            // HappyHorse: 前端直接传具体子模型 (happyhorse-1.0-i2v, happyhorse-1.0-t2v)
            finalModel = uiModel;
            // 兼容前端仅传 "happyhorse" 时自动推断
            if (finalModel === 'happyhorse' || finalModel === 'happyhorse-1.0') {
              if (hasFrames || hasImage) finalModel = 'happyhorse-1.0-i2v';
              else finalModel = 'happyhorse-1.0-t2v';
            }
          } else if (isWan27) {
            // 2.7: 前端直接传具体子模型 (wan2.7-t2v, wan2.7-i2v, wan2.7-r2v)
            finalModel = uiModel;
            // 兼容前端仅传 "wan2.7" 时自动推断
            if (finalModel === 'wan2.7') {
              const refVideosRaw27 = Array.isArray((body as any).reference_video_urls) ? (body as any).reference_video_urls : [];
              if (refVideosRaw27.length === 1 && !hasImage && !hasFrames) finalModel = 'wan2.7-videoedit';
              else if (refVideosRaw27.length || (hasImage && !hasFrames)) finalModel = 'wan2.7-r2v';
              else if (hasFrames || (body as any).first_frame_url) finalModel = 'wan2.7-i2v';
              else finalModel = 'wan2.7-t2v';
            }
          } else if (isWan26) {
            finalModel = uiModel;
          } else if (uiModel.startsWith('wan2.5')) {
            finalModel = 'wan2.5-i2v-preview';
          } else if (uiModel.startsWith('wan2.2')) {
            finalModel = hasImage ? 'wan2.2-i2v-plus' : 'wan2.2-t2v-plus';
          }
          // 价格
          const dur = String(seconds || 5);
          const resRaw = String((body as any).resolution || (isWan27 ? '1080P' : (isWan26 ? '720P' : '480P')));
          const res = resRaw.toUpperCase();

          let comboPrice: any = null;
          if (isHappyHorse) {
            // HappyHorse 按秒计费：price = duration * rate
            const d = Number(seconds || 5);
            const cfgKeysHH = ['happyhorseRate720P', 'happyhorseRate1080P'];
            const cfgHHVals: any = {};
            for (const k of cfgKeysHH) {
              cfgHHVals[k] = await this.globalConfigService.getConfigs([k]);
            }
            if (res === '1080P') {
              const rate = Number(cfgHHVals.happyhorseRate1080P) || 16;
              comboPrice = Math.ceil(d * rate);
            } else {
              const rate = Number(cfgHHVals.happyhorseRate720P) || 9;
              comboPrice = Math.ceil(d * rate);
            }
          } else if (isWan27) {
            // Wan2.7 按次动态计费：从后台配置读取 base 和 step，带默认兜底
            const d = Number(seconds || 5);
            const cfgKeys27 = ['wan27Base1080P', 'wan27Step1080P', 'wan27Base720P', 'wan27Step720P'];
            const cfg27Vals: any = {};
            for (const k of cfgKeys27) {
              cfg27Vals[k] = await this.globalConfigService.getConfigs([k]);
            }
            const base1080 = Number(cfg27Vals.wan27Base1080P) || 20;
            const step1080 = Number(cfg27Vals.wan27Step1080P) || 10;
            const base720 = Number(cfg27Vals.wan27Base720P) || 12;
            const step720 = Number(cfg27Vals.wan27Step720P) || 6;
            if (res === '1080P') {
              comboPrice = base1080 + Math.max(0, d - 2) * step1080;
            } else {
              comboPrice = base720 + Math.max(0, d - 2) * step720;
            }
          } else {
            let pricePrefix = 'wan22Price';
            if (uiModel.startsWith('wan2.5')) pricePrefix = 'wan25Price';
            if (uiModel.startsWith('wan2.6')) pricePrefix = 'wan26Price';
            const priceKey = `${pricePrefix}_${dur}_${res}`;
            comboPrice = await this.globalConfigService.getConfigs([priceKey]);
          }
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, comboPrice || 1);
          // 校验分辨率与比例大致合法（不强约束到像素）
          const allowRes = (isWan26 || isWan27) ? ['720P', '1080P'] : isHappyHorse ? ['720P', '1080P'] : ['480P', '720P', '1080P'];
          if (!allowRes.includes(res)) throw new HttpException(`Wan生成视频,分辨率参数错误!`, HttpStatus.BAD_REQUEST);
          const cleanUrl = (u: any) =>
            String(u || '')
              .replace(/`/g, '')
              .trim();
          const imgUrlRaw = cleanUrl((body as any).img_url || '') || cleanUrl((body as any).image_url || '');
          const aspect = String((body as any).aspect_ratio || (body as any).ratio || (body as any).aspect || '').trim();
          const shotType = String((body as any).shot_type || 'single').toLowerCase() as 'single' | 'multi';
          const promptExtend =
            typeof (body as any).prompt_extend === 'boolean' ? (body as any).prompt_extend : shotType === 'multi' ? true : undefined;
          const audioUrl = cleanUrl((body as any).audio_url || '');
          const isHttpUrl = (u: string) => /^https?:\/\//i.test(String(u || '').trim());
          if (shotType === 'multi' && !finalModel.includes('i2v')) {
            throw new HttpException(`Wan2.6多镜头仅支持 i2v 模型`, HttpStatus.BAD_REQUEST);
          }
          if (audioUrl && !isHttpUrl(audioUrl)) {
            throw new HttpException(`Wan2.6 音频URL需为 http(s) 地址`, HttpStatus.BAD_REQUEST);
          }
          const refVideosRaw = Array.isArray((body as any).reference_video_urls) ? (body as any).reference_video_urls : [];
          const referenceVideoUrls = refVideosRaw.map((u: any) => cleanUrl(u)).filter((u: string) => !!u);
          // 构造参数
          const imgsArr = Array.isArray((body as any).images) ? (body as any).images : image_url ? [image_url] : [];
          const sanitizedImgs = imgsArr.map((u: any) => cleanUrl(u)).filter((u: string) => !!u);
          // 兼容前端传入 "wan2.6" 时自动推断模型
          if (isWan26 && finalModel === 'wan2.6') {
            if (referenceVideoUrls.length) finalModel = 'wan2.6-r2v';
            else if (hasFrames || imgUrlRaw) finalModel = 'wan2.6-i2v';
            else finalModel = 'wan2.6-t2v';
          }

          const params: any = { prompt: user_prompt, model: finalModel };
          // videoedit 模式不传 duration（输出时长由原视频决定）
          if (seconds && !finalModel.includes('videoedit')) params.duration = Number(dur);
          const shouldSendResolution = !(isWan26 || isWan27) || finalModel.includes('i2v');
          if (shouldSendResolution && ((isWan26 || isWan27) || (body as any).resolution)) params.resolution = res;
          // wan2.7 使用 ratio 而非 size
          if (isWan27 || isHappyHorse) {
            const ratio = aspect || '16:9';
            params.ratio = ratio;
            if ((body as any).resolution) params.resolution = res;
          }
          if (shotType) params.shot_type = shotType;
          if (typeof promptExtend !== 'undefined') params.prompt_extend = promptExtend;
          if (audioUrl && !finalModel.includes('r2v')) params.audio_url = audioUrl;
          // Wan2.7 / HappyHorse i2v 首尾帧处理
          if ((isWan27 || isHappyHorse) && finalModel.includes('i2v')) {
            const firstFrame = cleanUrl((body as any).first_frame_url || '');
            const lastFrame = cleanUrl((body as any).last_frame_url || '');
            if (firstFrame) params.first_frame_url = firstFrame;
            if (lastFrame) params.last_frame_url = lastFrame;
          }
          // Wan2.7 r2v 参考图/参考视频处理
          if (isWan27 && finalModel.includes('r2v')) {
            if (sanitizedImgs.length) params.images = sanitizedImgs;
            if (referenceVideoUrls.length) params.reference_video_urls = referenceVideoUrls;
            const firstFrame27 = cleanUrl((body as any).first_frame_url || '');
            if (firstFrame27) params.first_frame_url = firstFrame27;
          }
          // Wan2.7 videoedit 输入视频处理
          if (isWan27 && finalModel.includes('videoedit')) {
            if (referenceVideoUrls.length) params.reference_video_urls = referenceVideoUrls;
          }
          // Wan i2v 仅支持一张参考图；t2v 不传 images（wan2.7 / happyhorse 走上面的 media 数组分支）
          if (finalModel.includes('i2v') && !isWan27 && !isHappyHorse) {
            if (isWan26) {
              const firstFrame = cleanUrl((body as any).first_frame_url || '');
              const lastFrame = cleanUrl((body as any).last_frame_url || '');
              const imgUrl =
                cleanUrl((body as any).img_url || '') || cleanUrl((body as any).image_url || '') || (sanitizedImgs.length ? sanitizedImgs[0] : '');
              if (firstFrame || lastFrame) {
                if (!firstFrame) {
                  throw new HttpException(`Wan2.6 i2v 需要首帧`, HttpStatus.BAD_REQUEST);
                }
                if (firstFrame && !isHttpUrl(firstFrame)) {
                  throw new HttpException(`Wan2.6 首帧URL无效，请使用 http(s) 地址`, HttpStatus.BAD_REQUEST);
                }
                if (lastFrame && !isHttpUrl(lastFrame)) {
                  throw new HttpException(`Wan2.6 尾帧URL无效，请使用 http(s) 地址`, HttpStatus.BAD_REQUEST);
                }
                params.first_frame_url = firstFrame;
                // wan2.6-i2v 的 image2video 端点不支持 last_frame_url（尾帧），传入会导致 InvalidParameter url error
                // 此处仅记录警告并忽略尾帧，如需首尾帧控制请使用 wan2.2-kf2v 系列模型
                if (lastFrame) {
                  Logger.warn(`wan2.6-i2v 不支持尾帧(last_frame_url)，将忽略尾帧`, 'QueueService');
                }
              } else if (imgUrl) {
                if (!isHttpUrl(imgUrl)) {
                  throw new HttpException(`Wan2.6 参考图URL无效，请使用 http(s) 地址`, HttpStatus.BAD_REQUEST);
                }
                params.img_url = imgUrl;
              } else {
                throw new HttpException(`Wan2.6 i2v 需要首帧或单图`, HttpStatus.BAD_REQUEST);
              }
            } else if (sanitizedImgs.length) {
              params.images = sanitizedImgs.slice(0, 1);
            }
          }
          if (finalModel.includes('r2v') && !isWan27) {
            if (!referenceVideoUrls.length) {
              throw new HttpException(`Wan2.6 r2v 需要参考视频`, HttpStatus.BAD_REQUEST);
            }
            if (referenceVideoUrls.some((u) => !isHttpUrl(u))) {
              throw new HttpException(`Wan2.6 参考视频URL无效，请使用 http(s) 地址`, HttpStatus.BAD_REQUEST);
            }
            params.reference_video_urls = referenceVideoUrls;
          }
          if (isWan26 && (finalModel.includes('t2v') || finalModel.includes('r2v'))) {
            const ratio = aspect || '16:9';
            const sizeMap: Record<string, Record<string, string>> = {
              '720P': { '16:9': '1280*720', '9:16': '720*1280', '1:1': '960*960', '4:3': '1088*832', '3:4': '832*1088' },
              '1080P': { '16:9': '1920*1080', '9:16': '1080*1920', '1:1': '1440*1440', '4:3': '1632*1248', '3:4': '1248*1632' },
            };
            const size = sizeMap[res]?.[ratio];
            if (!size) {
              throw new HttpException(`Wan2.6生成视频,分辨率或比例参数错误!`, HttpStatus.BAD_REQUEST);
            }
            params.size = size;
          }

          if (isWan26) {
            Logger.debug(
              `wan2.6 params: ${JSON.stringify({
                model: finalModel,
                hasFirst: !!params.first_frame_url,
                hasLast: !!params.last_frame_url,
                hasImg: !!params.img_url,
                refVideoCount: Array.isArray(params.reference_video_urls) ? params.reference_video_urls.length : 0,
                resolution: params.resolution,
                size: params.size,
                duration: params.duration,
                shot_type: params.shot_type,
                prompt_extend: params.prompt_extend,
                audio_url: params.audio_url ? 'set' : undefined,
              })}`,
              'QueueService',
            );
          }

          try {
            taskInfo = await Utils.wanCreateVideo(this.globalConfigService, params);
          } catch (error) {
            Logger.error(`wanCreateVideo错误:${error?.message || error}`, 'QueueService');
            let errMsg = UPSTREAM_BUSY_MSG;
            try {
              const raw = error?.response || error?.message || error;
              const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
              errMsg = parsed?.message || parsed?.msg || errMsg;
              // 如果 message 本身还是 JSON 字符串（代理嵌套），再解析一层
              if (typeof errMsg === 'string' && errMsg.startsWith('{')) {
                const inner = JSON.parse(errMsg);
                errMsg = inner?.message || inner?.msg || errMsg;
              }
            } catch { }
            throw new HttpException(errMsg, HttpStatus.BAD_REQUEST);
          }
          body.model = finalModel as any;
          break;
        }
        case 'seedanceModel': {
          if (!usesUserCredential && seedanceStatus == '0') {
            throw new HttpException(`Seedance生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          if (!isSeedance25Model(model) && (body.draft === true || body.draft_task_id != null || (Array.isArray(body.content) && body.content.some(item => item?.type === 'draft_task')))) {
            throw new HttpException('草稿模式仅支持 Seedance 2.5', HttpStatus.BAD_REQUEST);
          }
          if (!user_prompt && !isSeedance25Model(model)) {
            throw new HttpException(`Seedance生成视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
          }
          const mdlLiteText = 'doubao-seedance-1-0-lite-t2v-250428';
          const mdlLiteImage = 'doubao-seedance-1-0-lite-i2v-250428';
          const mdlPro = 'doubao-seedance-1-0-pro-250528';
          let finalModel = model;
          if (!finalModel) {
            finalModel = image_url ? mdlLiteImage : mdlLiteText;
          }
          if (kmMediaContext.getStore()) Object.assign(body, kmSeedanceInput({ ...body, model: finalModel }));
          const request25 = isSeedance25Model(finalModel) ? normalizeSeedance25Request({ ...body, model: finalModel }) : null;
          const request20 = isSeedance20Model(finalModel) ? normalizeSeedance20Request({ ...body, model: finalModel }) : null;
          const seedanceRequest = request25 || request20;
          let sourceDraft: any = null;
          let sourceDraftInfo: Record<string, any> = null;
          const seedanceBaseUrl = String(await this.globalConfigService.getConfigs(['seedanceUrl']) || '').trim().replace(/\/+$/, '');
          const seedanceOwnerUserId = usesUserCredential ? dedPayer : null;
          if (seedanceRequest?.draft_task_id) {
            sourceDraft = await this.lumaVideoService.findSeedanceDraftTask(seedanceRequest.draft_task_id, Number(userId));
            sourceDraftInfo = assertSeedanceDraftSource(sourceDraft, { userId: Number(userId), ownerUserId: seedanceOwnerUserId, model: finalModel, baseUrl: seedanceBaseUrl });
            seedanceRequest.draft_task_id = sourceDraft.luma_video_id;
            seedanceRequest.content = [{ type: 'draft_task', draft_task: { id: sourceDraft.luma_video_id } }];
          }
          if (seedanceRequest && kmMediaContext.getStore()) {
            const content = seedanceContent(seedanceRequest);
            const count = (role: string) => content.filter(item => item.role === role).length;
            if (count('reference_image') > runtimeCapabilities.maxRefImages ||
                count('reference_video') > runtimeCapabilities.maxRefVideos ||
                count('reference_audio') > runtimeCapabilities.maxRefAudios ||
                (count('first_frame') && runtimeCapabilities.supportsHeadImage === false) ||
                (count('last_frame') && runtimeCapabilities.supportsTailImage === false)) {
              throw new HttpException('参考素材超出当前模型配置，请检查图片、视频和音频数量', HttpStatus.BAD_REQUEST);
            }
          }
          if (seedanceRequest) {
            body.seconds = Number(sourceDraft ? sourceDraftInfo.duration ?? -1 : seedanceRequest.duration);
            body.resolution = seedanceRequest.resolution;
            body.aspect_ratio = sourceDraft?.aspect_ratio || seedanceRequest.ratio;
            body.user_prompt = sourceDraft?.user_prompt || seedanceRequest.prompt || '';
            body.cnPrompt = sourceDraft?.cnPrompt || body.cnPrompt || seedanceRequest.prompt || '';
            body.enPrompt = sourceDraft?.enPrompt || body.enPrompt || seedanceRequest.prompt || '';
          }
          const is20 = isSeedance2Model(finalModel);
          const dur = String(seedanceRequest ? body.seconds : (seconds || 5));
          const res = String((body as any).resolution || '720p');
          const isLite = String(finalModel || '').includes('lite');
          const seedancePricePrefix = is20 ? 'seedance20Price' : isLite ? 'seedanceLitePrice' : 'seedanceProPrice';
          const priceKey = `${seedancePricePrefix}_${dur}_${res}`;
          let comboPrice = await this.globalConfigService.getConfigs([priceKey]);
          // 兜底：若精确 key 无配置，取该前缀下已配置的最高价格
          if (!comboPrice && is20) {
            const fallbackKeys = ['5_480p','5_720p','10_480p','10_720p','15_480p','15_720p'].map(k => `${seedancePricePrefix}_${k}`);
            const fallbackVals = await this.globalConfigService.getConfigs(fallbackKeys);
            const maxVal = Object.values(fallbackVals || {}).map(Number).filter(v => v > 0).reduce((a, b) => Math.max(a, b), 0);
            if (maxVal > 0) comboPrice = maxVal;
          }
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, comboPrice || 1);
          const imgsArr = Array.isArray((body as any).images) ? (body as any).images : image_url ? [image_url] : [];
          const sanitizedImgs = imgsArr
            .map((u: any) =>
              String(u || '')
                .replace(/`/g, '')
                .trim(),
            )
            .filter((u: string) => !!u);
          const params: any = seedanceRequest || { prompt: user_prompt, model: finalModel, duration: Number(dur), resolution: res, aspect_ratio, ratio: aspect_ratio };
          if (!seedanceRequest) {
            if (sanitizedImgs.length) params.images = sanitizedImgs;
            const cleanUrl = (u: any) => String(u || '').replace(/`/g, '').trim();
            if ((body as any).head_image) params.head_image = cleanUrl((body as any).head_image);
            if ((body as any).tail_image) params.tail_image = cleanUrl((body as any).tail_image);
            if (typeof (body as any).generate_audio === 'boolean') {
              params.generate_audio = !!(body as any).generate_audio;
            }
            if (typeof (body as any).watermark === 'boolean') {
              params.watermark = !!(body as any).watermark;
            }
            const seedanceAudioUrl = cleanUrl((body as any).audio_url || (body as any).audioUrl || '');
            const seedanceAdvancedAudio = !!(body as any).seedance_advanced_enabled && (Array.isArray((body as any).reference_audio_urls) || Array.isArray((body as any).audio_urls));
            const seedanceAudioUrls = normalizeSeedanceReferenceAudioUrls(body);
            if (Array.isArray((body as any).reference_video_urls)) {
              const cleanUrl = (u: any) => String(u || '').replace(/`/g, '').trim();
              const refVids = ((body as any).reference_video_urls as any[])
                .map((u: any) => cleanUrl(u))
                .filter((u: string) => !!u)
                .slice(0, 3);
              if (refVids.length) params.reference_video_urls = refVids;
            }
            if (seedanceAdvancedAudio && seedanceAudioUrls.length) {
              const hasVisualReference = !!(sanitizedImgs.length || params.head_image || params.tail_image || (Array.isArray(params.reference_video_urls) && params.reference_video_urls.length));
              const audioValidation = validateSeedanceReferenceAudioRequest({
                audioUrls: seedanceAudioUrls,
                metas: Array.isArray((body as any).reference_audio_metas) ? (body as any).reference_audio_metas : [],
                hasVisualReference,
                advanced: true,
              });
              if (!audioValidation.ok) throw new HttpException(audioValidation.message, HttpStatus.BAD_REQUEST);
              params.reference_audio_urls = seedanceAudioUrls;
            } else if (seedanceAudioUrl) {
              params.audio_url = seedanceAudioUrl;
            }
          }
          try {
            const submission = kmMediaContext.getStore() ? await withKmGeneratedImages(params, userId, this.midjourneyEntity) : params;
            taskInfo = await Utils.seedanceCreateVideo(this.globalConfigService, submission);
            if (request25) {
              seedanceMetadata = {
                ...taskInfo,
                draft: request25.draft === true,
                ...(request25.draft_task_id ? {
                  draft_task_id: request25.draft_task_id,
                  draft_source_created_at: seedanceCreatedAt(sourceDraftInfo.created_at) || seedanceCreatedAt(sourceDraft.createdAt),
                } : {}),
                created_at: seedanceCreatedAt(taskInfo.created_at) || new Date().toISOString(),
                duration: body.seconds,
                ratio: body.aspect_ratio,
                resolution: request25.resolution,
                catalogModel,
                seedance_account_context: { ownerUserId: seedanceOwnerUserId, baseUrl: seedanceBaseUrl },
                ...Object.fromEntries(['output_format', 'return_last_frame', 'watermark'].filter(key => request25[key] !== undefined).map(key => [key, request25[key]])),
              };
            }
          } catch (error) {
            const upstreamMsg = extractUpstreamErrorMessage(error);
            // Do not copy signed URLs or inline file content into canvas errors.
            if (kmMediaContext.getStore()) {
              const media = /data:(video|audio|image)\//i.exec(upstreamMsg)?.[1]
                || (/resource download failed|must be a public http\(s\) url|upload the file to \/v1\/uploads/i.test(upstreamMsg)
                  ? /(video|audio|image)_url/i.exec(upstreamMsg)?.[1] : undefined);
              if (media || /X-Tos-/i.test(upstreamMsg)) {
                const label = { video: '视频', audio: '音频', image: '图' }[media?.toLowerCase() || 'image'];
                Logger.error(`Seedance 参考${label}读取失败`, 'QueueService');
                throw new HttpException(`视频模型无法读取参考${label}，请重新上传或更换素材后再试`, HttpStatus.BAD_REQUEST);
              }
            }
            Logger.error('Seedance 创建视频失败', 'QueueService');
            throw new HttpException(upstreamMsg || UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
          }
          body.model = finalModel as any;
          break;
        }
        case 'viduModule': {
          if (!usesUserCredential && viduStatus == '0') {
            throw new HttpException(`Vidu生成视频功能已关闭!`, HttpStatus.BAD_REQUEST);
          }
          if (!user_prompt) {
            throw new HttpException(`Vidu生成视频,提示词不能为空!`, HttpStatus.BAD_REQUEST);
          }
          const uiModel = String(model || '').toLowerCase();
          // 按 5/10 两档计费：≤5s 用 _5_ 档，>5s 用 _10_ 档
          const dur = Number(seconds || 5) <= 5 ? '5' : '10';
          const res = String((body as any).resolution || '720p');
          const viduPricePrefix = uiModel === 'viduq3-pro' ? 'viduQ3ProPrice' : uiModel === 'viduq3-turbo' ? 'viduQ3TurboPrice' : uiModel === 'viduq2-pro' ? 'viduQ2ProPrice' : uiModel === 'viduq2-turbo' ? 'viduQ2TurboPrice' : 'viduQ2Price';
          const priceKey = `${viduPricePrefix}_${dur}_${res}`;
          const comboPrice = await this.globalConfigService.getConfigs([priceKey]);
          await this.userBalanceService.validateBalanceForUser(dedPayer, all_video_integral_type, comboPrice || 1);
          const imgsArr = Array.isArray((body as any).images) ? (body as any).images : image_url ? [image_url] : [];
          const sanitizedImgs = imgsArr
            .map((u: any) =>
              String(u || '')
                .replace(/`/g, '')
                .trim(),
            )
            .filter((u: string) => !!u);
          const subjectsRaw = Array.isArray((body as any).subjectsList) ? (body as any).subjectsList : [];
          const subjectsList = subjectsRaw
            .map((item: any) => {
              const id = String(item?.id || '').trim();
              const images = Array.isArray(item?.images)
                ? item.images
                  .map((u: any) =>
                    String(u || '')
                      .replace(/`/g, '')
                      .trim(),
                  )
                  .filter(Boolean)
                : [];
              if (!id || !images.length) return null;
              const isQ3 = uiModel === 'viduq3-pro' || uiModel === 'viduq3-turbo';
              const voiceId = !isQ3 && typeof item?.voice_id === 'string' && item.voice_id.trim() ? item.voice_id.trim() : undefined;
              return { id, images: images.slice(0, 3), ...(voiceId ? { voice_id: voiceId } : {}) };
            })
            .filter(Boolean)
            .slice(0, 7) as any[];
          const hasSubjects = subjectsList.length > 0;
          const hasImage = !hasSubjects && (!!image_url || sanitizedImgs.length > 0);
          const finalModel = uiModel || 'viduq2';
          const params: lumaVideo.Vidu.Params = hasSubjects
            ? ({
              model: finalModel,
              prompt: user_prompt,
              duration: Number(dur),
              subjects: subjectsList,
              aspect_ratio,
              resolution: res,
              audio: (uiModel === 'viduq3-pro' || uiModel === 'viduq3-turbo') ? true : ((body as any).audio === true ? true : undefined),
            } as any)
            : ({
              model: hasImage ? finalModel : 'viduq2',
              prompt: user_prompt,
              duration: Number(dur),
              aspect_ratio,
              resolution: res,
              images: sanitizedImgs.length ? sanitizedImgs : undefined,
              audio: (uiModel === 'viduq3-pro' || uiModel === 'viduq3-turbo') ? true : ((body as any).audio === true ? true : undefined),
            } as any);
          // duration 兜底校验：根据实际 model 和图片数量（首尾帧 vs 参考图）clamp 到合法范围
          {
            const actualModel = String(params.model || '').toLowerCase();
            const isQ3 = actualModel === 'viduq3-pro' || actualModel === 'viduq3-turbo';
            const isQ2Series = actualModel === 'viduq2-pro' || actualModel === 'viduq2-turbo' || actualModel === 'viduq2' || actualModel === 'viduq2-pro-fast';
            const isStartEnd = !hasSubjects && sanitizedImgs.length >= 2;
            const isRefOrImg = !hasSubjects && sanitizedImgs.length === 1;
            // viduq3: 1-16; viduq2系列: 首尾帧1-8, 参考图1-10, 文生视频1-8
            const maxDur = isQ3 ? 16 : isQ2Series ? (isRefOrImg ? 10 : 8) : 10;
            if (params.duration > maxDur) {
              Logger.warn(`Vidu duration ${params.duration} 超出上限 ${maxDur}（model=${actualModel}, isStartEnd=${isStartEnd}, isRef=${isRefOrImg}），已自动修正`, 'QueueService');
              params.duration = maxDur;
            }
            if (params.duration < 1) {
              params.duration = 1;
            }
          }
          try {
            taskInfo = await Utils.viduCreateVideo(this.globalConfigService, params);
          } catch (error) {
            Logger.error(`viduCreateVideo错误:${error?.message || error}`, 'QueueService');
            throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
          }
          body.model = params.model as any;
          break;
        }
      }

      if (!taskInfo) {
        throw new HttpException(UPSTREAM_BUSY_MSG, HttpStatus.BAD_REQUEST);
      }
      const { id } = taskInfo;
      if (!id || !taskInfo) {
        throw new HttpException(`获取任务ID失败!`, HttpStatus.BAD_REQUEST);
      }
      const luma_video_id = id;
      if (taskInfo.state == 'failed') {
        throw new HttpException(`创建任务失败!`, HttpStatus.BAD_REQUEST);
      }

      const canvasNodeId = String((body as any).canvasNodeId || '').trim();
      let server_id: null | string = null;
      if ('server_id' in taskInfo) {
        server_id = taskInfo.server_id;
      }

      const db = await this.lumaVideoService.add({
        user_prompt: body.user_prompt ?? user_prompt ?? '',
        aspect_ratio: body.aspect_ratio || aspect_ratio,
        image_url,
        luma_video_id,
        jobId: '',
        userId,
        modelsellOwnerUserId: usesUserCredential ? dedPayer : null,
        server_id,
        mode: modeRef,
        model,
        cnPrompt: body.cnPrompt,
        enPrompt: body.enPrompt,
        status: taskInfo.state,
        canvasId: dedCid || null,
        canvasNodeId: canvasNodeId || null,
        ...(seedanceMetadata ? { video_info: seedanceMetadata as any } : {}),
      });

      const km = kmMediaContext.getStore();
      if (km) await this.modelsellJobRunner.bindVideo(db.id, km.binding);
      /* 扣费 */
      switch (modeRef) {
        case 'lumaOther': {
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, lumaPrice, lumaPrice, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
        case 'lumaBigModel': {
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, lumaBigModelPrice, lumaBigModelPrice, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
        case 'lumaRunwayModel': {
          if (body.seconds == 5) {
            await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, lumaRunwayModelPrice5, lumaRunwayModelPrice5, {
              operatorId: req.user.id,
              details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
            });
          } else {
            await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, lumaRunwayModelPrice10, lumaRunwayModelPrice10, {
              operatorId: req.user.id,
              details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
            });
          }
          break;
        }
        case 'keling': {
          const uiModel2 = String(model || body.model || '').toLowerCase();
          const kMode2 = body.kelingMode && ['std', 'pro'].includes(body.kelingMode) ? body.kelingMode : 'std';
          const modeStr2 = kMode2 === 'pro' ? 'Pro' : 'Std';
          const durStr2 = (body as any).image_tail ? 5 : body.seconds == 5 ? 5 : 10;
          const modelKey2 = uiModel2.includes('v2-5')
            ? 'V25Turbo'
            : uiModel2.includes('v2-6')
              ? 'V26'
              : uiModel2.includes('o1')
                ? 'O1'
                : uiModel2.includes('v2-1')
                  ? 'V21'
                  : uiModel2.includes('v1-6')
                    ? 'V16'
                    : '';
          const specificPriceKey2 = modelKey2 ? `keling${modelKey2}${modeStr2}Price${durStr2}` : '';
          const fallbackPriceKey2 =
            kMode2 === 'pro' ? (durStr2 === 5 ? 'kelingProPrice5' : 'kelingProPrice10') : durStr2 === 5 ? 'kelingStdPrice5' : 'kelingStdPrice10';
          const specificPrice2 = specificPriceKey2 ? await this.globalConfigService.getConfigs([specificPriceKey2]) : null;
          const fallbackPrice2 = await this.globalConfigService.getConfigs([fallbackPriceKey2]);
          const finalPrice = specificPrice2 || fallbackPrice2 || 1;
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, finalPrice, finalPrice, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });

          break;
        }
        case 'lumaPikaModel': {
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, lumaPikaModelPrice, lumaPikaModelPrice, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });

          break;
        }
        case 'sora2Model': {
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, sora2Price, sora2Price, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
        case 'minimaxModel': {
          const m = body.model;
          let specificPriceKey = '';
          if (m === 'S2V-01' || m === 'minimax-s2v-01') {
            specificPriceKey = 'minimaxS2V01Price';
          } else {
            let modelKey = '';
            if (m === 'MiniMax-Hailuo-2.3' || m === 'minimax-hailuo-2.3') modelKey = 'Hailuo23';
            else if (m === 'MiniMax-Hailuo-2.3-Fast' || m === 'minimax-hailuo-2.3-fast') modelKey = 'Hailuo23Fast';
            const resKey = body.resolution || '1080P';
            const durKey = body.seconds || 6;
            if (modelKey) {
              specificPriceKey = `minimax${modelKey}Price${resKey}${durKey}`;
            }
          }
          const fallbackPriceKey = 'minimaxPrice';
          const specificPrice = specificPriceKey ? await this.globalConfigService.getConfigs([specificPriceKey]) : null;
          const fallbackPrice = await this.globalConfigService.getConfigs([fallbackPriceKey]);
          const finalPrice = specificPrice || fallbackPrice || 1;
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, finalPrice, finalPrice, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
        case 'veoModel': {
          const mdl = String(model || '').toLowerCase();
          let price = veo31Price;
          if (mdl === 'veo3.1-pro') price = veo31ProPrice;
          if (mdl === 'veo3.1-components') price = veo31ComponentsPrice;
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, price, price, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
        case 'grokModel': {
          const price = Number(seconds || 6) === 10 ? grokPrice10 : grokPrice6;
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, price || 1, price || 1, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
        case 'wanModel': {
          const dur = String(seconds || 5);
          const res = String((body as any).resolution || '1080P').toUpperCase();
          const uiModel = String(model || body.model || '').toLowerCase();
          let finalPrice: any = 1;
          if (uiModel.startsWith('happyhorse')) {
            // HappyHorse 按秒计费：price = duration * rate
            const d = Number(seconds || 5);
            const cfgKeysHH = ['happyhorseRate720P', 'happyhorseRate1080P'];
            const cfgHHVals: any = {};
            for (const k of cfgKeysHH) {
              cfgHHVals[k] = await this.globalConfigService.getConfigs([k]);
            }
            if (res === '1080P') {
              const rate = Number(cfgHHVals.happyhorseRate1080P) || 16;
              finalPrice = Math.ceil(d * rate);
            } else {
              const rate = Number(cfgHHVals.happyhorseRate720P) || 9;
              finalPrice = Math.ceil(d * rate);
            }
          } else if (uiModel.startsWith('wan2.7')) {
            // Wan2.7 动态计费：从后台配置读取 base 和 step
            const d = Number(seconds || 5);
            const cfgKeys27 = ['wan27Base1080P', 'wan27Step1080P', 'wan27Base720P', 'wan27Step720P'];
            const cfg27Vals: any = {};
            for (const k of cfgKeys27) {
              cfg27Vals[k] = await this.globalConfigService.getConfigs([k]);
            }
            const base1080 = Number(cfg27Vals.wan27Base1080P) || 20;
            const step1080 = Number(cfg27Vals.wan27Step1080P) || 10;
            const base720 = Number(cfg27Vals.wan27Base720P) || 12;
            const step720 = Number(cfg27Vals.wan27Step720P) || 6;
            if (res === '1080P') {
              finalPrice = base1080 + Math.max(0, d - 2) * step1080;
            } else {
              finalPrice = base720 + Math.max(0, d - 2) * step720;
            }
          } else {
            let pricePrefix = 'wan22Price';
            if (uiModel.startsWith('wan2.5')) pricePrefix = 'wan25Price';
            if (uiModel.startsWith('wan2.6')) pricePrefix = 'wan26Price';
            const priceKey = `${pricePrefix}_${dur}_${res}`;
            const comboPrice = await this.globalConfigService.getConfigs([priceKey]);
            finalPrice = comboPrice || 1;
          }
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, finalPrice, finalPrice, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
        case 'seedanceModel': {
          const mdl = String(model || body.model || '').toLowerCase();
          const dur = String(isSeedance25Model(mdl) ? (body.seconds ?? -1) : (seconds || 5));
          const res = String((body as any).resolution || '720p');
          const is20Deduct = isSeedance2Model(mdl);
          const seedancePricePrefix2 = is20Deduct ? 'seedance20Price' : mdl.includes('lite') ? 'seedanceLitePrice' : 'seedanceProPrice';
          const priceKey = `${seedancePricePrefix2}_${dur}_${res}`;
          let comboPrice = await this.globalConfigService.getConfigs([priceKey]);
          // 兜底：若精确 key 无配置，取该前缀下已配置的最高价格
          if (!comboPrice && is20Deduct) {
            const fallbackKeys = ['5_480p','5_720p','10_480p','10_720p','15_480p','15_720p'].map(k => `${seedancePricePrefix2}_${k}`);
            const fallbackVals = await this.globalConfigService.getConfigs(fallbackKeys);
            const maxVal = Object.values(fallbackVals || {}).map(Number).filter(v => v > 0).reduce((a, b) => Math.max(a, b), 0);
            if (maxVal > 0) comboPrice = maxVal;
          }
          const finalPrice = comboPrice || 1;
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, finalPrice, finalPrice, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
        case 'viduModule': {
          const uiModel = String(model || body.model || '').toLowerCase();
          // 按 5/10 两档计费：≤5s 用 _5_ 档，>5s 用 _10_ 档
          const dur = Number(seconds || 5) <= 5 ? '5' : '10';
          const res = String((body as any).resolution || '720p');
          const viduPricePrefix2 = uiModel === 'viduq3-pro' ? 'viduQ3ProPrice' : uiModel === 'viduq3-turbo' ? 'viduQ3TurboPrice' : uiModel === 'viduq2-pro' ? 'viduQ2ProPrice' : uiModel === 'viduq2-turbo' ? 'viduQ2TurboPrice' : 'viduQ2Price';
          const priceKey = `${viduPricePrefix2}_${dur}_${res}`;
          const comboPrice = await this.globalConfigService.getConfigs([priceKey]);
          Logger.debug(`viduModule 扣费: model=${uiModel}, dur=${dur}, res=${res}, priceKey=${priceKey}, comboPrice=${comboPrice}`, 'QueueService');
          const finalPrice = comboPrice || 1;
          await this.userBalanceService.deductFromBalance(dedPayer, all_video_integral_type, finalPrice, finalPrice, {
            operatorId: req.user.id,
            details: { relatedId: 'video_' + db.id, canvasId: dedCid || undefined, canvasName: canvasName || undefined, mode: modeRef, model: body.model },
          });
          break;
        }
      }

      const timeout = 1000 * 60 * 60;
      const jobData: lumaVideo.lumaJobData = {
        id: db.id,
        luma_video_id,
        server_id,
        loumaPlatform: loumaPlatform,
        timeout,
        mode: modeRef,
      };
      const job = await this.lumaQueue.add('luma', this.modelsellJobRunner.decorate(jobData as any), {
        timeout,
      });
      db.jobId = job.id as string;
      await this.lumaVideoService.update(db);
      return db;
    } catch (error) {
      // 精确退费：仅在 db 已创建（即扣费可能已完成）时触发基于流水的退费
      if (db && db.id && dedPayer) {
        try {
          await this.userBalanceService.refundByRelatedId(dedPayer, 'video_' + db.id);
          // 标记任务为失败
          db.status = 'failed';
          db.failed_reason = error.message || '任务执行失败';
          await this.lumaVideoService.update(db);
        } catch (refundError) {
          Logger.error(`addLumaVideoQueue: 退费异常 - ${refundError.message}`, 'QueueService');
        }
      }
      throw error;
    }
  }

  /**
   * @description:添加试衣任务
   */
  async addEcommerce(params: EcommerceddDto, @Req() req: Request) {
    assertPlatformToolAllowed(req);
    await this.userConcurrencyService.assertCanStartTask(req.user.id);
    const { face_image, commerce_image } = params;
    // 判断状态是否打开
    const status = await this.globalConfigService.getConfigs(['replicate_ecommerce_state']);
    const replicate_integral_type = await this.globalConfigService.getConfigs(['replicate_integral_type']);
    if (status != '1') {
      throw new HttpException('试衣功能暂未开放', HttpStatus.BAD_REQUEST);
    }
    if (!face_image || !commerce_image) {
      throw new HttpException('参数错误', HttpStatus.BAD_REQUEST);
    }

    const userId = req.user.id;
    const price = await this.globalConfigService.getConfigs(['replicate_ecommerce_price']);
    // 检测余额
    {
      const { payer } = await this.resolveCanvasForTask(req, req.body);
      await this.userBalanceService.validateBalanceForUser(payer, replicate_integral_type, price);
    }
    const replicateEntity = this.replicateService.getEntity();
    const dbInfo = await replicateEntity.save({
      userId,
      type: 'ecommerce',
    });
    // 扣费
    {
      const cid = String(
        ((req.body as any) || {}).canvasId ||
        (req.query as any)?.canvasId ||
        (req.headers as any)['canvas-id'] ||
        (req.headers as any)['x-canvas-id'] ||
        '',
      );
      let payer = req.user.id;
      if (cid) {
        const c = await this.canvasRepo.findOne({ where: { canvasId: cid } });
        if (c && c.teamShareActive === 1 && c.teamId) {
          const ok = await this.teamService.isTeamMember(c.teamId, req.user.id);
          if (!ok) throw new HttpException('forbidden', HttpStatus.FORBIDDEN);
          const ownerId = await this.teamService.getOwnerByCanvas({ userId: c.userId, teamId: c.teamId });
          payer = ownerId;
        }
      }
      await this.userBalanceService.deductFromBalance(payer, replicate_integral_type, price, price);
    }
    try {
      const taskInfo = await RelicateUtils.taskEcommerce(this.globalConfigService, {
        version: '39860afc9f164ce9734d5666d17a771f986dd2bd3ad0935d845054f73bbec447',
        input: {
          steps: 25,
          face_image,
          commerce_image,
        },
      });

      let timeout = (await this.globalConfigService.getConfigs(['replicate_timeout'])) || '10';
      timeout = Number(timeout) * 60 * 1000;
      Logger.debug(`addEcommerce: timeout:${timeout}`);
      const jobData: Replicate.Job = {
        dbInfo,
        getUrl: taskInfo.urls.get,
        timeout,
      };
      this.replicateQueue.add('relicate', this.modelsellJobRunner.decorate(jobData as any), {
        timeout,
      });
    } catch (error) {
      dbInfo.status = 'failed';
      dbInfo.failed_reason = error.message || UPSTREAM_BUSY_MSG;
      await replicateEntity.save(dbInfo);
      Logger.error(`addEcommerce: error:${error}`);
    }
  }
  /**
   * @description:添加背景扩图任务
   */
  async addRealisticoutpainter(params: ReplicateDto, @Req() req: Request) {
    assertPlatformToolAllowed(req);
    await this.userConcurrencyService.assertCanStartTask(req.user.id);
    const replicate_integral_type = await this.globalConfigService.getConfigs(['replicate_integral_type']);
    const { image, prompt } = params;
    // 判断状态是否打开
    const status = await this.globalConfigService.getConfigs(['replicate_realisticoutpainter_state']);
    if (status != '1') {
      throw new HttpException('功能暂未开放', HttpStatus.BAD_REQUEST);
    }
    if (!image || !prompt) {
      throw new HttpException('参数错误', HttpStatus.BAD_REQUEST);
    }

    const userId = req.user.id;
    const price = await this.globalConfigService.getConfigs(['replicate_realisticoutpainter_price']);
    // 检测余额
    {
      const { payer } = await this.resolveCanvasForTask(req, req.body);
      await this.userBalanceService.validateBalanceForUser(payer, replicate_integral_type, price);
    }
    const replicateEntity = this.replicateService.getEntity();
    const dbInfo = await replicateEntity.save({
      userId,
      type: 'realisticoutpainter',
    });
    // 扣费
    {
      const cid = String(
        ((req.body as any) || {}).canvasId ||
        (req.query as any)?.canvasId ||
        (req.headers as any)['canvas-id'] ||
        (req.headers as any)['x-canvas-id'] ||
        '',
      );
      let payer = req.user.id;
      if (cid) {
        const c = await this.canvasRepo.findOne({ where: { canvasId: cid } });
        if (c && c.teamShareActive === 1 && c.teamId) {
          const ok = await this.teamService.isTeamMember(c.teamId, req.user.id);
          if (!ok) throw new HttpException('forbidden', HttpStatus.FORBIDDEN);
          const ownerId = await this.teamService.getOwnerByCanvas({ userId: c.userId, teamId: c.teamId });
          payer = ownerId;
        }
      }
      await this.userBalanceService.deductFromBalance(payer, replicate_integral_type, price, price);
    }
    try {
      const data: Replicate.Realisticoutpainter.Data = {
        version: 'e68b0ec017719fc2c7455d2333183e1016312353c250981a23d04a20970b6824',
        input: {
          image,
          steps: 25,
          prompt,
          sampler_name: 'DPM++ SDE',
        },
      };
      const taskInfo = await RelicateUtils.taskEcommerce(this.globalConfigService, data);

      let timeout = (await this.globalConfigService.getConfigs(['replicate_timeout'])) || '10';
      timeout = Number(timeout) * 60 * 1000;
      Logger.debug(`addRealisticoutpainter: timeout:${timeout}`);
      const jobData: Replicate.Job = {
        dbInfo,
        getUrl: taskInfo.urls.get,
        timeout,
      };
      this.replicateQueue.add('relicate', this.modelsellJobRunner.decorate(jobData as any), {
        timeout,
      });
    } catch (error) {
      dbInfo.status = 'failed';
      dbInfo.failed_reason = error.message || UPSTREAM_BUSY_MSG;
      await replicateEntity.save(dbInfo);
      Logger.error(`addRealisticoutpainter: error:${error}`);
    }
  }
  /**
   * @description:添加背景替换任务
   */
  async addRealistic(params: ReplicateDto, @Req() req: Request) {
    assertPlatformToolAllowed(req);
    await this.userConcurrencyService.assertCanStartTask(req.user.id);
    const { image, prompt } = params;
    const replicate_integral_type = await this.globalConfigService.getConfigs(['replicate_integral_type']);
    // 判断状态是否打开
    const status = await this.globalConfigService.getConfigs(['replicate_realistic_state']);
    if (status != '1') {
      throw new HttpException('功能暂未开放', HttpStatus.BAD_REQUEST);
    }
    if (!image || !prompt) {
      throw new HttpException('参数错误', HttpStatus.BAD_REQUEST);
    }

    const userId = req.user.id;
    const price = await this.globalConfigService.getConfigs(['replicate_realistic_price']);
    // 检测余额
    {
      const { payer } = await this.resolveCanvasForTask(req, req.body);
      await this.userBalanceService.validateBalanceForUser(payer, replicate_integral_type, price);
    }
    const replicateEntity = this.replicateService.getEntity();
    const dbInfo = await replicateEntity.save({
      userId,
      type: 'realistic',
    });
    // 扣费
    {
      const cid = String(
        ((req.body as any) || {}).canvasId ||
        (req.query as any)?.canvasId ||
        (req.headers as any)['canvas-id'] ||
        (req.headers as any)['x-canvas-id'] ||
        '',
      );
      let payer = req.user.id;
      if (cid) {
        const c = await this.canvasRepo.findOne({ where: { canvasId: cid } });
        if (c && c.teamShareActive === 1 && c.teamId) {
          const ok = await this.teamService.isTeamMember(c.teamId, req.user.id);
          if (!ok) throw new HttpException('forbidden', HttpStatus.FORBIDDEN);
          const ownerId = await this.teamService.getOwnerByCanvas({ userId: c.userId, teamId: c.teamId });
          payer = ownerId;
        }
      }
      await this.userBalanceService.deductFromBalance(payer, replicate_integral_type, price, price);
    }
    try {
      const data: Replicate.Realisticoutpainter.Data = {
        version: '1fbd2b79f5cc40346dece1f1bba461c4239e012497b479ade7a493979b493ca4',
        input: {
          image,
          steps: 25,
          prompt,
          sampler_name: 'DPM++ SDE',
        },
      };
      const taskInfo = await RelicateUtils.taskEcommerce(this.globalConfigService, data);

      let timeout = (await this.globalConfigService.getConfigs(['replicate_timeout'])) || '10';
      timeout = Number(timeout) * 60 * 1000;
      Logger.debug(`addRealistic: timeout:${timeout}`);
      const jobData: Replicate.Job = {
        dbInfo,
        getUrl: taskInfo.urls.get,
        timeout,
      };
      this.replicateQueue.add('relicate', this.modelsellJobRunner.decorate(jobData as any), {
        timeout,
      });
    } catch (error) {
      dbInfo.status = 'failed';
      dbInfo.failed_reason = error.message || UPSTREAM_BUSY_MSG;
      await replicateEntity.save(dbInfo);
      Logger.error(`addRealistic: error:${error}`);
    }
  }

  async addModelingTask(body: addModelingDto, req: Request) {
    assertPlatformToolAllowed(req);
    const { mode, type, prompt, fileList = [], viewMode, pbr } = body;
    if (mode !== 'tripo3d') throw new HttpException('不支持的建模模式', HttpStatus.BAD_REQUEST);
    if (type === 'text_to_model' && (!prompt?.trim() || fileList.length)) {
      throw new HttpException('文生模型需要文字描述且不能附带图片', HttpStatus.BAD_REQUEST);
    }
    if (type === 'image_to_model' && fileList.length !== 1) {
      throw new HttpException('图生模型需要一张图片', HttpStatus.BAD_REQUEST);
    }
    if (type === 'multiview_to_model' && fileList.length !== 3) {
      throw new HttpException('多视图生模型需要三张图片，分别表示前、左或右、后视图', HttpStatus.BAD_REQUEST);
    }

    const { payer } = await this.resolveCanvasForTask(req, req.body);
    const skipBilling = await this.userBalanceService.prepareBillingOwner(payer);
    const { tripo3dStatus, tripo3dPrice, tripo3dToken, tripo3dUrl, tripo3d_integral_type } = await this.globalConfigService.getConfigs([
      'tripo3dStatus', 'tripo3dPrice', 'tripo3dToken', 'tripo3dUrl', 'tripo3d_integral_type',
    ]);
    if (tripo3dStatus != '1') throw new HttpException('管理员尚未开启 3D 生成', HttpStatus.BAD_REQUEST);
    if (!tripo3dToken?.trim() || !tripo3dUrl?.trim()) {
      throw new HttpException('Tripo 3D 服务配置不完整，请联系管理员', HttpStatus.BAD_REQUEST);
    }
    if (!skipBilling && (!Number.isFinite(Number(tripo3dPrice)) || Number(tripo3dPrice) <= 0)) {
      throw new HttpException('Tripo 3D 消费积分配置无效，请联系管理员', HttpStatus.BAD_REQUEST);
    }
    await this.userBalanceService.validateBalanceForUser(payer, tripo3d_integral_type, tripo3dPrice);

    const files = await Promise.all(fileList.map(url => uploadFile(this.globalConfigService, url)));
    const params = {
      type, prompt, model_version: body.model_version, negative_prompt: body.negative_prompt,
      text_seed: body.text_seed ?? undefined, model_seed: body.model_seed ?? undefined,
      face_limit: body.face_limit, texture: body.texture, texture_seed: body.texture_seed, pbr,
      ...(type === 'multiview_to_model' && { mode: viewMode, orthographic_projection: body.orthographic_projection }),
    };
    const res = await baseRequest<Modeling.AddModelingRepDto>({
      url: tripo3dUrl.replace(/\/+$/, '') + '/task',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tripo3dToken}` },
      data: {
        ...params,
        ...(type === 'image_to_model' && { file: files[0] }),
        ...(type === 'multiview_to_model' && { files }),
      },
    });
    const taskId = res?.data?.task_id;
    if (typeof taskId !== 'string' || !taskId.trim()) {
      throw new HttpException('Tripo 3D 未返回任务编号，创建失败', HttpStatus.BAD_GATEWAY);
    }

    const db = await this.modelingService.add({
      ...params, text_seed: params.text_seed?.toString(), model_seed: params.model_seed?.toString(),
      task_id: taskId, userId: req.user.id, status: 'queued',
      orginFiles: files.length ? JSON.stringify(fileList) : undefined,
    });
    try {
      await this.userBalanceService.deductFromBalance(payer, tripo3d_integral_type, tripo3dPrice, tripo3dPrice);
      const timeout = 1000 * 60 * 60 * 5;
      const jobData: Modeling.ModelingJobData = { id: db.id, task_id: taskId, type, mode, timeout, pbr };
      const job = await this.modelingQueue.add('modeling', this.modelsellJobRunner.decorate(jobData), { timeout });
      db.jobId = String(job.id);
    } catch (error) {
      await this.modelingService.update({ id: db.id, status: 'failed', failed_reason: '提交建模任务失败' });
      throw error;
    }
    await this.modelingService.update({ id: db.id, jobId: db.jobId });
    return db;
  }
}
