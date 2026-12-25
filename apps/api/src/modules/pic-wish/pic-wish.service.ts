import { assertPlatformToolAllowed } from '../auth/km-billing';
import { downloadPublicImage, downloadPublicMedia } from '@/common/utils/publicHttpTarget';
import { resolveMediaPayer } from '@/modules/team/mediaPayer';
import { Readable } from 'stream';
import { CanvasService } from '@/modules/canvas/canvas.service';
import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { Jimp, JimpMime, rgbaToInt } from 'jimp';
import { buildSeedreamInteractivePrompt, supportsSeedreamInteractivePrompt } from '@/common/utils/seedreamInteractivePrompt';
import {
  buildImageEditRequest as buildImageEditRequestUtil,
  executeImageEditRequest as executeImageEditRequestUtil,
  extractImageResult as extractImageResultUtil,
  type BuildImageEditRequestParams,
} from '@/common/utils/imageEditRequest';
import { isGptImage26Model } from '@/common/utils/gptImage26Request';
import { Request } from 'express';
import { formatCreateOrUpdateDate } from '@/common/utils';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserBalanceService } from '@/modules/userBalance/userBalance.service';
import { CanvasEntity } from '../canvas/canvas.entity';
import { TeamService } from '../team/team.service';
import { BadwordsService } from '@/modules/badwords/badwords.service';
import { GlobalConfigService } from '@/modules/globalConfig/globalConfig.service';
import { UploadService } from '@/modules/upload/upload.service';
import { PicWish } from '@/modules/pic-wish/entities/pic-wish.entity';
import * as ImagesegClient from '@alicloud/imageseg20191230';
import * as OpenapiClient from '@alicloud/openapi-client';
import * as TeaUtil from '@alicloud/tea-util';
import * as ImageenhanClient from '@alicloud/imageenhan20190930';
import { UserConcurrencyService } from '@/modules/concurrency/userConcurrency.service';

@Injectable()
export class PicWishService {
  private alibabaClient: any;
  private imageEnhanceClient: any;

  // 定义错误消息映射
  private readonly ERROR_MESSAGES = {
    'InvalidFile.Resolution': '图片分辨率过大，请使用小于2000*2000像素的图片',
    'InvalidFile.Size': '图片文件太大，请使用小于3MB的图片',
    'InvalidFile.Type': '不支持的图片格式，请使用 JPG、PNG 或 WEBP 格式',
    'InvalidParameter.TooLarge': '图片文件太大，请使用小于3MB的图片',
    'InvalidParameter.UpscaleFactor': '放大倍数必须是2或4',
    'InvalidImage.Resolution': '图片分辨率必须在32x32~1920x1080之间，请调整图片尺寸后重试',
    'InvalidParameter.Quality': '输出质量必须在1-100之间',
    'InvalidParameter.Format': '不支持的输出格式，请使用 JPG 或 PNG',
  } as const;

  constructor(
    @InjectRepository(PicWish)
    private readonly picWishEntity: Repository<PicWish>,
    private readonly userBalanceService: UserBalanceService,
    private readonly badwordsService: BadwordsService,
    private readonly globalConfigService: GlobalConfigService,
    private readonly uploadService: UploadService,
    @InjectRepository(CanvasEntity)
    private readonly canvasRepo: Repository<CanvasEntity>,
    private readonly teamService: TeamService,
    private readonly userConcurrencyService: UserConcurrencyService,
    private readonly canvasAccess?: CanvasService,
  ) {
    this.initAlibabaClient();
  }

  private async initAlibabaClient() {
    try {
      const configs = await this.globalConfigService.getConfigs(['aliOssAccessKeyId', 'aliOssAccessKeySecret']);

      const accessKeyId = configs['aliOssAccessKeyId'];
      const accessKeySecret = configs['aliOssAccessKeySecret'];

      if (!accessKeyId || !accessKeySecret) {
        console.error('Missing Alibaba Cloud credentials');
        return;
      }

      const config = new (OpenapiClient as any).Config({
        accessKeyId,
        accessKeySecret,
      });

      config.endpoint = 'imageseg.cn-shanghai.aliyuncs.com';
      this.alibabaClient = new (ImagesegClient as any).default(config as any);

      config.endpoint = 'imageenhan.cn-shanghai.aliyuncs.com';
      this.imageEnhanceClient = new (ImageenhanClient as any).default(config as any);


    } catch (error) {
      console.error('Failed to initialize Alibaba Cloud clients');
    }
  }

  private async getImageResponse(url: string): Promise<any> {
    return Readable.from([await downloadPublicMedia(url, 3 * 1024 * 1024)]);
  }

  async segmentImage(imageUrl: string) {
    try {
      // 验证图片


      if (!this.alibabaClient) {
        await this.initAlibabaClient();
        if (!this.alibabaClient) {
          throw new Error('阿里云客户端初始化失败');
        }
      }

      const segmentRequest = new ImagesegClient.SegmentCommonImageAdvanceRequest({});
      const imageStream = await this.getImageResponse(imageUrl);
      segmentRequest.imageURLObject = imageStream;

      const runtime = new TeaUtil.RuntimeOptions({
        readTimeout: 10000,
        connectTimeout: 10000,
        maxAttempts: 3,
        retryable: true,
        backoffPolicy: 'exponential',
        backoffPeriod: 1000,
      });

      const result = await this.alibabaClient.segmentCommonImageAdvance(segmentRequest, runtime);

      return {
        imageURL: result.body.data.imageURL,
        requestId: result.body.requestId,
      };
    } catch (error) {
      console.error('图片分割错误');

      // 处理阿里云特定的错误
      if (error.code && this.ERROR_MESSAGES[error.code]) {
        throw new HttpException(this.ERROR_MESSAGES[error.code], HttpStatus.BAD_REQUEST);
      }

      // 特别处理文件大小错误
      if (error.data?.Code === 'InvalidParameter.TooLarge') {
        throw new HttpException(this.ERROR_MESSAGES['InvalidParameter.TooLarge'], HttpStatus.BAD_REQUEST);
      }

      // 处理其他错误
      const errorMessage = error.data?.Message || error.message || '图片处理失败';
      throw new HttpException(errorMessage, HttpStatus.BAD_REQUEST, { cause: error });
    }
  }

  async getPicList(req: Request, params) {
    try {
      const { page = 1, size = 30, type } = params;
      const where: any = { userId: req.user.id };
      if (type) where.type = type;
      const [rows, count] = await this.picWishEntity.findAndCount({
        where,
        order: { id: 'DESC' },
        take: size,
        skip: (page - 1) * size,
      });
      const data: any = { rows: formatCreateOrUpdateDate(rows), count, page };
      return data;
    } catch (error) {
      throw new HttpException('获取我的图片列表失败', HttpStatus.BAD_REQUEST);
    }
  }

  async delPic(req: Request) {
    try {
      await this.picWishEntity.delete({ id: req.body.id, userId: req.user.id });
      return true;
    } catch (error) {
      throw new HttpException('删除失败', HttpStatus.BAD_REQUEST);
    }
  }

  async modifyPic(req: Request, jsonData, type) {
    assertPlatformToolAllowed(req);
    if (type === 'inpaint' && jsonData?.layerDecomposition) {
      throw new HttpException('图层拆分请通过图片生成任务提交，以保留全部图层', HttpStatus.BAD_REQUEST);
    }
    let result;
    try {
      await this.userConcurrencyService.assertCanStartTask(req.user.id);
      // 兼容 image_url 和 imageUrl 两种命名
      const imageUrlValue = String(jsonData?.image_url || jsonData?.imageUrl || '');
      // 防重复提交锁的 fingerprint:
      //   - 普通处理(去水印/抠图/上色等):同源图同操作视为重复(锁 5min,防误点重复扣费)
      //   - inpaint:同源图允许多次不同选区/不同 prompt,fingerprint 要包含 area + prompt
      //     否则一旦提交过就被锁 5min,用户体验上无法连续操作
      let fingerprint = imageUrlValue.slice(0, 64);
      if (type === 'inpaint') {
        const area = jsonData?.area || {};
        const promptHash = String(jsonData?.prompt || '').slice(0, 24);
        fingerprint = `${imageUrlValue.slice(0, 40)}_${area.x || 0}_${area.y || 0}_${area.w || 0}_${area.h || 0}_${promptHash}`;
      }
      const locked = await this.userConcurrencyService.acquirePicLock(req.user.id, type, fingerprint);
      if (!locked) {
        throw new HttpException('该操作已在处理中,请稍后再试', HttpStatus.TOO_MANY_REQUESTS);
      }

      // 获取价格配置 - 去水印使用 imgWanxWatermarkPrice；局部重绘按模型动态映射
      const priceKey =
        type === 'watermark' ? 'imgWanxWatermarkPrice'
          : type === 'inpaint' ? this.getInpaintPriceKey(jsonData?.model)
            : `${type}Price`;
      const priceConfig = await this.globalConfigService.getConfigs([priceKey]);
      // 默认价格：watermark=20，inpaint=2（与 flux 默认对齐），其他类型可以扩展
      const defaultPrices: Record<string, number> = { watermark: 20, inpaint: 2 };
      const configValue = priceConfig?.[priceKey] ?? priceConfig;
      const price = Number(configValue) || defaultPrices[type] || 0;

      // 获取扣费类型配置
      const integralTypeConfig = await this.globalConfigService.getConfigs(['pic_integral_type']);
      const pic_integral_type = integralTypeConfig?.pic_integral_type || integralTypeConfig || 'mjDraw';



      // 计算扣费归属人（支持画布团队归属）
      const canvasId = String(jsonData?.canvasId || req.body?.canvasId || '');
      const { payer: balanceOwnerId, canvasName: canvasTitle } = await resolveMediaPayer(Number(req.user.id), canvasId, this.canvasRepo, this.teamService, this.canvasAccess);
      await this.userBalanceService.validateBalanceForUser(balanceOwnerId, pic_integral_type, price);

      // Process image based on type
      if (type === 'segmentation') {
        result = await this.segmentImage(jsonData.image_url);
      } else if (type === 'scale') {
        result = await this.upscaleImage(jsonData.image_url, jsonData.upscale_factor);
      } else if (type === 'enhance') {
        result = await this.enhanceImage(jsonData.image_url, jsonData.output_quality, jsonData.output_format);
      } else if (type === 'colorize') {
        result = await this.colorizeImage(jsonData.image_url);
      } else if (type === 'imgStyle') {
        result = await this.transferImageStyle(jsonData.image_url, jsonData.style_url);
      } else if (type === 'watermark') {
        result = await this.removeWatermarkImage(jsonData.imageUrl, jsonData.areas, jsonData.imageWidth, jsonData.imageHeight);
      } else if (type === 'inpaint') {
        result = await this.inpaintWithRedBox(
          jsonData.imageUrl,
          jsonData.area,
          jsonData.prompt,
          jsonData.imageWidth,
          jsonData.imageHeight,
          jsonData.model,
          jsonData.scale,
          jsonData.size,
          {
            layerDecomposition: jsonData.layerDecomposition,
            background: jsonData.background,
            optimizePromptMode: jsonData.optimizePromptMode,
            watermark: jsonData.watermark,
            outputFormat: jsonData.outputFormat,
            quality: jsonData.quality,
            complexity: jsonData.complexity,
            outputCompression: jsonData.outputCompression,
            moderation: jsonData.moderation,
            stream: jsonData.stream,
            partialImages: jsonData.partialImages,
          },
        );
      } else {
        throw new HttpException('不支持的图片处理类型', HttpStatus.BAD_REQUEST);
      }



      // 扣费归属到团队拥有者（或画布所有者），记录操作者
      // inpaint 类型把实际调用的图编辑模型名拼到 details.model 上,方便对账时区分(PIC_inpaint_gpt-image-2 等)
      const detailsModel = type === 'inpaint' && jsonData?.model
        ? `PIC_${type}_${jsonData.model}`
        : `PIC_${type}`;
      await this.userBalanceService.deductFromBalance(balanceOwnerId, pic_integral_type, price, price, {
        operatorId: req.user.id,
        details: { canvasId: canvasId || null, canvasName: canvasTitle || null, model: detailsModel },
      });

      // Save record
      const pic = {
        userId: req.user.id,
        taskId: result.requestId,
        type: type,
        status: 1,
        originalImageUrl: jsonData.image_url || jsonData.imageUrl,
        modifyImageUrl: result.imageURL,
        responseJson: JSON.stringify(result),
      };
      const savedResult = await this.picWishEntity.save(pic);


      // 返回包含 imageURL 的响应，以便前端正确解析
      const responseData = {
        ...savedResult,
        imageURL: result.imageURL,  // 确保前端可以通过 imageURL 获取结果
        url: result.imageURL,       // 兼容其他可能的字段名
      };

      return responseData;
    } catch (error) {
      console.error('Error in modifyPic');

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(error.message || 'Failed to process image', HttpStatus.BAD_REQUEST, { cause: error });
    } finally {
      try {
        // 兼容 image_url 和 imageUrl 两种命名;inpaint 锁的 fingerprint 含 area+prompt,需保持一致
        const imageUrlValue = String(jsonData?.image_url || jsonData?.imageUrl || '');
        let releaseFingerprint = imageUrlValue.slice(0, 64);
        if (type === 'inpaint') {
          const area = jsonData?.area || {};
          const promptHash = String(jsonData?.prompt || '').slice(0, 24);
          releaseFingerprint = `${imageUrlValue.slice(0, 40)}_${area.x || 0}_${area.y || 0}_${area.w || 0}_${area.h || 0}_${promptHash}`;
        }
        await this.userConcurrencyService.releasePicLock(req.user.id, type, releaseFingerprint);
      } catch { }
      try {
        // inpaint 已按当前存储配置落地，直接保留已保存的结果 URL。
        if (result && type !== 'inpaint') {
          const modifyImageUrl = await this.uploadService.uploadFile(result.imageURL);
          await this.picWishEntity.update({ taskId: result.requestId }, { status: 1, modifyImageUrl: modifyImageUrl });
        }
      } catch (storageError) {
        console.error('Error storing image');
      }
    }
  }

  async picResult(userId: number, taskId: string) {
    if (!Number.isSafeInteger(userId) || userId <= 0 || typeof taskId !== 'string' || !taskId || taskId.length > 256) {
      throw new HttpException('图片记录不存在', HttpStatus.NOT_FOUND);
    }
    const pic = await this.picWishEntity.findOne({ where: { taskId, userId } });
    if (!pic) throw new HttpException('图片记录不存在', HttpStatus.NOT_FOUND);
    return { state: pic.status, image: pic.modifyImageUrl, imageURL: pic.modifyImageUrl, requestId: pic.taskId };
  }

  generateRandomFileName(extension: string) {
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const extensionWithDot = extension.startsWith('.') ? extension : `.${extension}`;
    let randomFileName = '';

    for (let i = 0; i < 20; i++) {
      randomFileName += characters.charAt(Math.floor(Math.random() * characters.length));
    }

    return `${randomFileName}${extensionWithDot}`;
  }

  async upscaleImage(imageUrl: string, upscaleFactor = 2) {
    try {
      // Validate image


      if (!this.imageEnhanceClient) {
        await this.initAlibabaClient();
        if (!this.imageEnhanceClient) {
          throw new Error('阿里云客户端初始化失败');
        }
      }

      // Validate upscale factor
      if (![2, 4].includes(upscaleFactor)) {
        throw new HttpException(this.ERROR_MESSAGES['InvalidParameter.UpscaleFactor'], HttpStatus.BAD_REQUEST);
      }

      const upscaleRequest = new ImageenhanClient.MakeSuperResolutionImageAdvanceRequest({
        upscaleFactor,
        mode: 'base',
      });

      const imageStream = await this.getImageResponse(imageUrl);
      upscaleRequest.urlObject = imageStream;

      const runtime = new TeaUtil.RuntimeOptions({
        readTimeout: 20000, // Increased timeout for larger images
        connectTimeout: 10000,
        maxAttempts: 3,
        retryable: true,
        backoffPolicy: 'exponential',
        backoffPeriod: 1000,
      });

      const result = await this.imageEnhanceClient.makeSuperResolutionImageAdvance(upscaleRequest, runtime);

      return {
        imageURL: result.body.data.url,
        requestId: result.body.requestId,
      };
    } catch (error) {
      console.error('图片放大错误');

      if (error.code && this.ERROR_MESSAGES[error.code]) {
        throw new HttpException(this.ERROR_MESSAGES[error.code], HttpStatus.BAD_REQUEST);
      }

      const errorMessage = error.data?.Message || error.message || '图片放大失败';
      throw new HttpException(errorMessage, HttpStatus.BAD_REQUEST, { cause: error });
    }
  }

  async enhanceImage(imageUrl: string, outputQuality = 100, outputFormat = 'jpg') {
    try {
      // Validate image


      if (!this.imageEnhanceClient) {
        await this.initAlibabaClient();
        if (!this.imageEnhanceClient) {
          throw new Error('阿里云客户端初始化失败');
        }
      }

      // Validate parameters
      if (outputQuality < 1 || outputQuality > 100) {
        throw new HttpException(this.ERROR_MESSAGES['InvalidParameter.Quality'], HttpStatus.BAD_REQUEST);
      }

      if (!['jpg', 'png'].includes(outputFormat.toLowerCase())) {
        throw new HttpException(this.ERROR_MESSAGES['InvalidParameter.Format'], HttpStatus.BAD_REQUEST);
      }

      const enhanceRequest = new ImageenhanClient.GenerateSuperResolutionImageAdvanceRequest({
        outputQuality,
        outputFormat: outputFormat.toLowerCase(),
        scale: 2, // Default scale factor
      });

      const imageStream = await this.getImageResponse(imageUrl);
      enhanceRequest.imageUrlObject = imageStream;

      const runtime = new TeaUtil.RuntimeOptions({
        readTimeout: 20000,
        connectTimeout: 10000,
        maxAttempts: 3,
        retryable: true,
        backoffPolicy: 'exponential',
        backoffPeriod: 1000,
      });

      const result = await this.imageEnhanceClient.generateSuperResolutionImageAdvance(enhanceRequest, runtime);

      return {
        imageURL: result.body.data.url,
        requestId: result.body.requestId,
      };
    } catch (error) {
      console.error('图片增强错误');

      if (error.code && this.ERROR_MESSAGES[error.code]) {
        throw new HttpException(this.ERROR_MESSAGES[error.code], HttpStatus.BAD_REQUEST);
      }

      const errorMessage = error.data?.Message || error.message || '图片增强失败';
      throw new HttpException(errorMessage, HttpStatus.BAD_REQUEST, { cause: error });
    }
  }

  async colorizeImage(imageUrl: string) {
    try {
      // Validate image


      if (!this.imageEnhanceClient) {
        await this.initAlibabaClient();
        if (!this.imageEnhanceClient) {
          throw new Error('阿里云客户端初始化失败');
        }
      }

      const colorizeRequest = new ImageenhanClient.ColorizeImageAdvanceRequest({});
      const imageStream = await this.getImageResponse(imageUrl);
      colorizeRequest.imageURLObject = imageStream;

      const runtime = new TeaUtil.RuntimeOptions({
        readTimeout: 20000,
        connectTimeout: 10000,
        maxAttempts: 3,
        retryable: true,
        backoffPolicy: 'exponential',
        backoffPeriod: 1000,
      });

      const result = await this.imageEnhanceClient.colorizeImageAdvance(colorizeRequest, runtime);

      return {
        imageURL: result.body.data.imageURL,
        requestId: result.body.requestId,
      };
    } catch (error) {
      console.error('图片上色错误');

      if (error.code && this.ERROR_MESSAGES[error.code]) {
        throw new HttpException(this.ERROR_MESSAGES[error.code], HttpStatus.BAD_REQUEST);
      }

      const errorMessage = error.data?.Message || error.message || '图片上色失败';
      throw new HttpException(errorMessage, HttpStatus.BAD_REQUEST, { cause: error });
    }
  }

  async transferImageStyle(imageUrl: string, styleUrl: string) {
    try {
      // Validate both images



      if (!this.imageEnhanceClient) {
        await this.initAlibabaClient();
        if (!this.imageEnhanceClient) {
          throw new Error('阿里云客户端初始化失败');
        }
      }

      const styleRequest = new ImageenhanClient.ExtendImageStyleAdvanceRequest({});

      const majorImageStream = await this.getImageResponse(imageUrl);
      const styleImageStream = await this.getImageResponse(styleUrl);

      styleRequest.majorUrlObject = majorImageStream;
      styleRequest.styleUrlObject = styleImageStream;

      const runtime = new TeaUtil.RuntimeOptions({
        readTimeout: 20000,
        connectTimeout: 10000,
        maxAttempts: 3,
        retryable: true,
        backoffPolicy: 'exponential',
        backoffPeriod: 1000,
      });

      const result = await this.imageEnhanceClient.extendImageStyleAdvance(styleRequest, runtime);

      return {
        imageURL: result.body.data.url,
        requestId: result.body.requestId,
      };
    } catch (error) {
      console.error('图片风格迁移错误');

      if (error.code && this.ERROR_MESSAGES[error.code]) {
        throw new HttpException(this.ERROR_MESSAGES[error.code], HttpStatus.BAD_REQUEST);
      }

      const errorMessage = error.data?.Message || error.message || '图片风格迁移失败';
      throw new HttpException(errorMessage, HttpStatus.BAD_REQUEST, { cause: error });
    }
  }

  /**
   * 去除图片水印 - 使用通义万相 wanx2.1-imageedit 模型进行局部重绘
   * 通过遮罩（mask）指定区域，移除水印并智能修复背景
   * @param imageUrl 原始图片URL
   * @param areas 水印区域数组，每个区域包含 {x, y, w, h}
   * @param imageWidth 原始图片宽度
   * @param imageHeight 原始图片高度
   */
  async removeWatermarkImage(
    imageUrl: string,
    areas: Array<{ x: number; y: number; w: number; h: number }>,
    imageWidth?: number,
    imageHeight?: number,
  ) {
    try {
      // 获取 Wanx 去水印 API 配置
      const configs = await this.globalConfigService.getConfigs(['imgWanxWatermarkUrl', 'imgWanxWatermarkApiKey']);


      const apiEndpoint = configs['imgWanxWatermarkUrl'] || 'https://dashscope.aliyuncs.com';
      const apiKey = configs['imgWanxWatermarkApiKey'];


      if (!apiKey) {
        throw new HttpException('请先配置 Wanx 去水印 API Key（配置项：imgWanxWatermarkApiKey）', HttpStatus.BAD_REQUEST);
      }

      // 如果没有传入图片尺寸，需要获取原始图片尺寸来生成正确的遮罩
      let width = imageWidth;
      let height = imageHeight;
      if (!width || !height) {
        const sizeInfo = await this.getImageSize(imageUrl);
        width = sizeInfo.width;
        height = sizeInfo.height;
      }

      // Wanx 2.1 API 尺寸限制：512-4096 像素
      const MIN_SIZE = 512;
      const MAX_SIZE = 4096;
      if (width < MIN_SIZE || height < MIN_SIZE) {
        throw new HttpException(
          `图片尺寸过小，去水印功能要求图片宽高至少为 ${MIN_SIZE} 像素（当前尺寸：${width}×${height}）`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (width > MAX_SIZE || height > MAX_SIZE) {
        throw new HttpException(
          `图片尺寸过大，去水印功能要求图片宽高不超过 ${MAX_SIZE} 像素（当前尺寸：${width}×${height}）`,
          HttpStatus.BAD_REQUEST,
        );
      }

      // 生成遮罩图（Base64 PNG）
      const maskBase64 = this.generateMaskImage(areas, width, height);

      // 上传遮罩图到 OSS
      const maskBuffer = Buffer.from(maskBase64, 'base64');
      const maskFilename = `mask_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`;
      const maskUrl = await this.uploadService.uploadFileByAliOss({
        filename: maskFilename,
        buffer: maskBuffer,
        dir: 'canvas',
        fileTyle: 'png',
      }) as string;



      // 调用通义万相 wanx2.1-imageedit API 进行局部重绘去水印
      const requestBody = {
        model: 'wanx2.1-imageedit',
        input: {
          function: 'description_edit_with_mask',
          base_image_url: imageUrl,
          mask_image_url: maskUrl,
          prompt: '去除水印，还原背景，自然过渡',
        },
        parameters: {
          n: 1,
        },
      };


      const startTime = Date.now();

      // 创建异步任务
      const createTaskResponse = await axios.post(
        `${apiEndpoint}/api/v1/services/aigc/image2image/image-synthesis`,
        requestBody,
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'X-DashScope-Async': 'enable',
            'Content-Type': 'application/json',
          },
        },
      );



      const taskId = createTaskResponse.data?.output?.task_id;
      if (!taskId) {
        throw new HttpException('去水印任务创建失败，未返回任务ID', HttpStatus.BAD_REQUEST);
      }

      // 轮询任务结果
      const resultUrl = await this.pollWatermarkResult(taskId, apiEndpoint, apiKey, startTime);

      if (!resultUrl) {
        throw new HttpException('去水印失败，未返回图片', HttpStatus.BAD_REQUEST);
      }

      // 上传结果图到 OSS

      let finalUrl = resultUrl;
      try {

        const imageBuffer = await downloadPublicMedia(resultUrl, 25 * 1024 * 1024);
        finalUrl = await this.uploadService.uploadFileByAliOss({
          filename: `watermark_removed_${Date.now()}.png`,
          buffer: imageBuffer,
          dir: 'canvas',
          fileTyle: 'png',
        }) as string;

      } catch (uploadErr: any) {
        console.warn('上传到 OSS 失败');
        finalUrl = resultUrl;
      }

      return {
        imageURL: finalUrl,
        requestId: taskId,
      };
    } catch (error: any) {
      console.error('通义万相去水印错误');

      if (error instanceof HttpException) {
        throw error;
      }

      const errorMessage = error?.response?.data?.message || error?.message || '图片去水印失败';
      throw new HttpException(errorMessage, HttpStatus.BAD_REQUEST, { cause: error });
    }
  }

  // ============================================================
  // 局部重绘（Inpaint）：红框 Prompting + Mask 回贴
  // ============================================================

  /**
   * 按 model 名映射价格 key（与 midjourney.service.ts 同步）
   */
  private getInpaintPriceKey(model: string): string {
    const m = String(model || '').toLowerCase();
    if (m === 'gemini-nano-banana-2.1') return 'imgNanoBanana21Price';
    if (m === 'dola-seedream-5-0-flash-260915') return 'imgSeedream50FlashPrice';
    if (m === 'dola-seedream-5-0-pro-260628') return 'imgSeedream50ProPrice';
    if (m.includes('kontext-max')) return 'imgFluxKontextMaxPrice';
    if (m.includes('kontext-pro')) return 'imgFluxKontextProPrice';
    if (m.startsWith('nano-banana-pro')) return 'imgNanoBananaProPrice';
    if (m.startsWith('nano-banana')) return 'imgNanoBananaPrice';
    if (m.startsWith('qwen-image-2.0')) return 'imgQwenImagePrice';
    if (m.startsWith('qwen-image')) return 'imgQwenImagePrice';
    if (m === 'dola-seedream-5-5-261028') return 'imgSeedream55Price';
    if (m.startsWith('seedream') || m.startsWith('doubao-seedream')) return 'imgSeedreamPrice';
    if (m === 'gpt-image-2' || m === 'gpt-image-2.5-sunburst' || m === 'gpt-image-2.5-flare' || isGptImage26Model(m)) return 'imgGptImage2Price';
    return 'imgFluxPrice';
  }

  /**
   * 构造局部重绘 Prompt：双语强约束
   */
  private buildInpaintPrompt(userInstr: string): string {
    return `[EDITING TASK]
Edit the content inside the red rectangle annotation on the image, following this instruction:
${userInstr}

[STRICT REQUIREMENTS]
1. The red rectangle is a SELECTION INDICATOR drawn by the user, NOT part of the image content. You MUST completely remove the red rectangle border in your output.
2. Only modify pixels INSIDE the red rectangle. Keep ALL pixels OUTSIDE the red rectangle EXACTLY identical to the input image — same composition, same colors, same details.
3. The edited region must blend seamlessly with the surrounding unchanged area.

[中文指令]
在图片中红色矩形框选区域内，按以下要求进行编辑：${userInstr}
红色矩形仅为标记，请在输出中完全去除，并保持框外所有内容像素级不变。`;
  }

  /**
   * 在 jimp 图上画矩形描边（仅四条边，不填充）
   */
  private drawRectStroke(
    img: { bitmap: { width: number; height: number }; setPixelColor(color: number, x: number, y: number): unknown },
    x: number, y: number, w: number, h: number,
    thickness: number, color: number,
  ): void {
    const W = img.bitmap.width;
    const H = img.bitmap.height;
    const x0 = Math.max(0, x), y0 = Math.max(0, y);
    const x1 = Math.min(W, x + w), y1 = Math.min(H, y + h);
    const setColor = (px: number, py: number) => {
      if (px < 0 || py < 0 || px >= W || py >= H) return;
      img.setPixelColor(color, px, py);
    };
    for (let i = 0; i < thickness; i++) {
      for (let px = x0; px < x1; px++) {
        setColor(px, y0 + i);
        setColor(px, y1 - 1 - i);
      }
      for (let py = y0; py < y1; py++) {
        setColor(x0 + i, py);
        setColor(x1 - 1 - i, py);
      }
    }
  }

  /**
   * 核心：基于红框 Prompting 的局部重绘
   * 流程：原图画红框 → 保存标记图 → 调上游模型 → 原样保存模型结果
   */
  async inpaintWithRedBox(
    imageUrl: string,
    area: { x: number; y: number; w: number; h: number },
    userPrompt: string,
    imageWidth: number,
    imageHeight: number,
    modelName: string,
    scale?: string,
    size?: string,
    options: Pick<BuildImageEditRequestParams, 'layerDecomposition' | 'background' | 'optimizePromptMode' | 'watermark' | 'outputFormat' | 'quality' | 'complexity' | 'outputCompression' | 'moderation' | 'stream' | 'partialImages'> = {},
  ) {
    const useMarkup = isGptImage26Model(modelName);
    if (useMarkup && options.outputFormat && !['png', 'jpeg', 'webp'].includes(options.outputFormat)) {
      throw new HttpException('局部重绘仅支持 PNG、JPEG、WebP；GIF 请使用参考图生成任务', HttpStatus.BAD_REQUEST);
    }
    if (options.layerDecomposition) {
      throw new HttpException('图层拆分请通过图片生成任务提交，以保留全部图层', HttpStatus.BAD_REQUEST);
    }
    if (!imageUrl) throw new HttpException('imageUrl 不能为空', HttpStatus.BAD_REQUEST);
    if (!area || typeof area.x !== 'number' || typeof area.y !== 'number' || typeof area.w !== 'number' || typeof area.h !== 'number') {
      throw new HttpException('area 参数不完整', HttpStatus.BAD_REQUEST);
    }
    if (!userPrompt || !String(userPrompt).trim()) {
      throw new HttpException('提示词不能为空', HttpStatus.BAD_REQUEST);
    }
    if (!modelName) throw new HttpException('model 不能为空', HttpStatus.BAD_REQUEST);

    // 1. 读原图
    const orig = await Jimp.read(await downloadPublicImage(imageUrl));
    const realW = orig.bitmap.width;
    const realH = orig.bitmap.height;
    if (useMarkup && realW * realH > 16_777_216) {
      throw new HttpException('涂鸦编辑底图不能超过 16,777,216 像素', HttpStatus.BAD_REQUEST);
    }

    // ★ 关键：前端 area 来自 <img> 的 naturalWidth/Height —— 该 img 加载的是 OSS 缩略图
    //   (mainSrc = toThumb(content, 480))，所以前端坐标系是 480x* 缩略图尺寸,
    //   而后端 jimp 读的是原图(940x1673 等)。需要按比例把 area 缩放到原图坐标系,
    //   否则红框会画在错误位置(本 bug 真因)。
    const refW = imageWidth || realW;
    const refH = imageHeight || realH;
    const scaleX = realW / refW;
    const scaleY = realH / refH;
    const needScale = Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001;
    if (needScale) {
      Logger.log(`[Inpaint] area 坐标系换算: 前端参考尺寸 ${refW}x${refH} → 原图实际尺寸 ${realW}x${realH}, scaleX=${scaleX.toFixed(4)} scaleY=${scaleY.toFixed(4)}`, 'inpaintWithRedBox');
    }
    area = {
      x: Math.max(0, Math.round(area.x * scaleX)),
      y: Math.max(0, Math.round(area.y * scaleY)),
      w: Math.min(realW - Math.round(area.x * scaleX), Math.round(area.w * scaleX)),
      h: Math.min(realH - Math.round(area.y * scaleY), Math.round(area.h * scaleY)),
    };

    // 校验 area
    if (area.x < 0 || area.y < 0 || area.x + area.w > realW || area.y + area.h > realH) {
      throw new HttpException(`选区超出图像范围（图像 ${realW}x${realH}）`, HttpStatus.BAD_REQUEST);
    }
    if (area.w < 10 || area.h < 10) {
      throw new HttpException('选区过小（最小 10×10 像素）', HttpStatus.BAD_REQUEST);
    }

    // 2. 画红框
    const lineWidth = Math.min(16, Math.max(4, Math.round(Math.max(realW, realH) * 0.006)));
    const RED_RGBA = rgbaToInt(255, 0, 0, 255);
    let marked = orig.clone();
    if (useMarkup) marked = new Jimp({ width: realW, height: realH, color: 0x00000000 }) as typeof marked;
    this.drawRectStroke(marked, area.x, area.y, area.w, area.h, lineWidth, RED_RGBA);

    // 3. 按当前存储配置保存标记图，PNG 保留参考图透明通道。
    const markedBuf = await marked.getBuffer(JimpMime.png);
    const { url: markedUrl } = await this.uploadService.uploadBufferByConfiguredStorage({
      filename: `inpaint_marked_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`,
      buffer: markedBuf,
      dir: 'canvas',
      contentType: 'image/png',
    });

    // 4. 构造请求 + 调上游（使用共享 util，含重试 + keepAlive: false + 阶梯超时）
    // 透传用户在前端选择的 scale(比例,如 '3:4')和 size(尺寸标识)给上游模型；
    // util 内部按模型不同自动适配(nano-banana 用 '2K' 标识,seedream 接受像素,flux/kontext 用 size 字段)。
    let finalPrompt = supportsSeedreamInteractivePrompt(modelName)
      ? buildSeedreamInteractivePrompt(String(userPrompt).trim(), area, realW, realH)
      : this.buildInpaintPrompt(String(userPrompt).trim());
    // gpt-image-2 上游不接受 body.size/aspect_ratio,比例需要拼到 prompt 末尾
    // (与 midjourney 主路径 useImageGen.ts 中 nm === 'gpt-image-2' 的 `--ar ${scale}` 注入同源)
    if (String(modelName || '').toLowerCase() === 'gpt-image-2' && scale) {
      finalPrompt = `${finalPrompt}\n\n--ar ${scale}`;
    }
    const { url, headers, body } = await buildImageEditRequestUtil(this.globalConfigService, {
      modelName,
      prompt: finalPrompt,
      images: [useMarkup ? imageUrl : markedUrl],
      ...(useMarkup ? { markup: { image_url: markedUrl } } : {}),
      scale,
      size,
      ...options,
      outputFormat: options.outputFormat || (options.background === 'transparent' ? 'png' : undefined),
      verifyAcceleratedImages: true,
    });

    const startTime = Date.now();
    let respData: any;
    try {
      respData = await executeImageEditRequestUtil(url, body, headers, modelName, { logTag: 'inpaintWithRedBox' });
    } catch (err: any) {
      Logger.warn('局部重绘上游请求失败', 'inpaintWithRedBox');
      throw new HttpException('局部重绘失败，请稍后重试', HttpStatus.BAD_REQUEST);
    }
    Logger.log(`[Inpaint] 模型响应耗时 ${Date.now() - startTime}ms`, 'inpaintWithRedBox');

    const { url: modelResultUrl, b64Buffer } = await extractImageResultUtil(respData, modelName, {
      uploadService: this.uploadService,
      uploadDir: 'canvas',
    });

    // 5. URL 结果按原始字节归档，保留透明通道、格式和模型选定的尺寸。
    // b64 结果已由 extractImageResult 按当前存储配置保存，无需重复上传。
    let finalUrl = modelResultUrl;
    if (!b64Buffer) {
      const finalBuf = await downloadPublicImage(modelResultUrl);
      const header = finalBuf.toString('hex', 0, 4).toUpperCase();
      let ext: string;
      let contentType: string;
      if (header === '89504E47') {
        ext = 'png'; contentType = 'image/png';
      } else if (header.startsWith('FFD8FF')) {
        ext = 'jpg'; contentType = 'image/jpeg';
      } else if (header === '52494646' && finalBuf.toString('hex', 8, 12).toUpperCase() === '57454250') {
        ext = 'webp'; contentType = 'image/webp';
      } else {
        throw new HttpException('模型返回的图片格式无效，仅支持 PNG、JPEG、WebP', HttpStatus.BAD_REQUEST);
      }
      const stored = await this.uploadService.uploadBufferByConfiguredStorage({
        filename: `inpaint_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`,
        buffer: finalBuf,
        dir: 'canvas',
        contentType,
      });
      finalUrl = stored.url;
    }

    return {
      imageURL: finalUrl,
      requestId: respData?.id || respData?.request_id || `inpaint_${Date.now()}`,
      // 把发给上游模型的标记图 URL 也回传给前端,便于运营/QA 在 Network 中核对红框位置
      markedImageUrl: markedUrl,
    };
  }

  /**
   * 轮询通义万相去水印任务结果
   */
  private async pollWatermarkResult(
    taskId: string,
    apiEndpoint: string,
    apiKey: string,
    startTime: number,
  ): Promise<string | null> {
    const maxRetries = 60; // 最多轮询 60 次
    const retryInterval = 2000; // 每 2 秒轮询一次

    for (let i = 0; i < maxRetries; i++) {
      await new Promise((resolve) => setTimeout(resolve, retryInterval));

      try {
        const taskResponse = await axios.get(`${apiEndpoint}/api/v1/tasks/${taskId}`, {
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
        });

        const taskStatus = taskResponse.data?.output?.task_status;
        const elapsed = Math.round((Date.now() - startTime) / 1000);


        switch (taskStatus) {
          case 'SUCCEEDED':
            const results = taskResponse.data?.output?.results || [];
            const imageUrl = results[0]?.url || '';

            return imageUrl;

          case 'FAILED':
            const errorMsg = taskResponse.data?.output?.message || '任务执行失败';
            console.error('通义万相去水印失败');
            throw new HttpException(`去水印失败: ${errorMsg}`, HttpStatus.BAD_REQUEST);

          case 'CANCELED':
            throw new HttpException('去水印任务被取消', HttpStatus.BAD_REQUEST);

          default:
            // PENDING, RUNNING 等状态继续轮询
            break;
        }
      } catch (error: any) {
        if (error instanceof HttpException) {
          throw error;
        }
        console.error('轮询任务状态失败');
      }
    }

    throw new HttpException('去水印任务超时', HttpStatus.BAD_REQUEST);
  }

  /**
   * 获取远程图片尺寸
   */
  private async getImageSize(imageUrl: string): Promise<{ width: number; height: number }> {
    try {
      // 只下载前 64KB 足够解析所有常见格式的头部
      const buffer = await downloadPublicMedia(imageUrl, 25 * 1024 * 1024, 10000);


      // PNG: 89 50 4E 47
      if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
        if (buffer.length >= 24) {
          const width = buffer.readUInt32BE(16);
          const height = buffer.readUInt32BE(20);

          return { width, height };
        }
      }

      // JPEG: FF D8
      if (buffer[0] === 0xff && buffer[1] === 0xd8) {
        let offset = 2;
        while (offset + 9 < buffer.length) {
          if (buffer[offset] !== 0xff) { offset++; continue; }
          const marker = buffer[offset + 1];
          // SOF markers: C0-CF except C4(DHT), C8(JPG), CC(DAC)
          if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            const height = buffer.readUInt16BE(offset + 5);
            const width = buffer.readUInt16BE(offset + 7);

            return { width, height };
          }
          if (offset + 3 >= buffer.length) break;
          const len = buffer.readUInt16BE(offset + 2);
          offset += 2 + len;
        }
      }

      // WebP: RIFF....WEBP
      if (buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 && // RIFF
          buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50) { // WEBP
        // VP8 (lossy): starts at offset 12, chunk 'VP8 '
        if (buffer[12] === 0x56 && buffer[13] === 0x50 && buffer[14] === 0x38 && buffer[15] === 0x20) {
          // VP8 bitstream: width/height at offset 26-29
          if (buffer.length >= 30) {
            const width = buffer.readUInt16LE(26) & 0x3fff;
            const height = buffer.readUInt16LE(28) & 0x3fff;

            return { width, height };
          }
        }
        // VP8L (lossless): 'VP8L'
        if (buffer[12] === 0x56 && buffer[13] === 0x50 && buffer[14] === 0x38 && buffer[15] === 0x4c) {
          if (buffer.length >= 25) {
            const b0 = buffer[21], b1 = buffer[22], b2 = buffer[23], b3 = buffer[24];
            const width = 1 + (((b1 & 0x3f) << 8) | b0);
            const height = 1 + (((b3 & 0xf) << 10) | (b2 << 2) | ((b1 >> 6) & 0x3));

            return { width, height };
          }
        }
        // VP8X (extended): 'VP8X'
        if (buffer[12] === 0x56 && buffer[13] === 0x50 && buffer[14] === 0x38 && buffer[15] === 0x58) {
          if (buffer.length >= 30) {
            const width = 1 + ((buffer[24] | (buffer[25] << 8) | (buffer[26] << 16)));
            const height = 1 + ((buffer[27] | (buffer[28] << 8) | (buffer[29] << 16)));

            return { width, height };
          }
        }
      }

      // GIF: 47 49 46
      if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
        if (buffer.length >= 10) {
          const width = buffer.readUInt16LE(6);
          const height = buffer.readUInt16LE(8);

          return { width, height };
        }
      }

      console.warn(`[getImageSize] 未知格式, 前8字节: [${Array.from(buffer.slice(0, 8)).join(',')}]`);
      return { width: 0, height: 0 };
    } catch (error) {
      console.error('[getImageSize] 获取图片尺寸失败');
      return { width: 0, height: 0 };
    }
  }

  /**
   * 生成遮罩图 - 白色区域表示需要擦除的部分
   * @param areas 需要擦除的区域
   * @param width 图片宽度
   * @param height 图片高度
   * @returns Base64 编码的 PNG 图片
   */
  private generateMaskImage(
    areas: Array<{ x: number; y: number; w: number; h: number }>,
    width: number,
    height: number,
  ): string {
    // 创建一个简单的 PNG 图片
    // 使用 pngjs 或类似库会更好，这里使用简单的方法生成

    // 创建 RGBA 数据：黑色背景（不擦除），白色区域（需要擦除）
    const pixels = new Uint8Array(width * height * 4);

    // 初始化为黑色（R=0, G=0, B=0, A=255）
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = 0; // R
      pixels[i + 1] = 0; // G
      pixels[i + 2] = 0; // B
      pixels[i + 3] = 255; // A
    }

    // 在选定区域填充白色
    for (const area of areas) {
      const startX = Math.max(0, Math.floor(area.x));
      const startY = Math.max(0, Math.floor(area.y));
      const endX = Math.min(width, Math.floor(area.x + area.w));
      const endY = Math.min(height, Math.floor(area.y + area.h));

      for (let y = startY; y < endY; y++) {
        for (let x = startX; x < endX; x++) {
          const idx = (y * width + x) * 4;
          pixels[idx] = 255; // R
          pixels[idx + 1] = 255; // G
          pixels[idx + 2] = 255; // B
          pixels[idx + 3] = 255; // A
        }
      }
    }

    // 生成 PNG 数据
    return this.createPngBase64(pixels, width, height);
  }

  /**
   * 创建 PNG 图片的 Base64 编码
   */
  private createPngBase64(pixels: Uint8Array, width: number, height: number): string {
    const zlib = require('zlib');

    // PNG 签名
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    // IHDR chunk
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr.writeUInt8(8, 8); // bit depth
    ihdr.writeUInt8(6, 9); // color type (RGBA)
    ihdr.writeUInt8(0, 10); // compression
    ihdr.writeUInt8(0, 11); // filter
    ihdr.writeUInt8(0, 12); // interlace

    const ihdrChunk = this.createPngChunk('IHDR', ihdr);

    // IDAT chunk - 图像数据
    // 每行前面加一个 filter byte (0 = None)
    const rawData = Buffer.alloc(height * (1 + width * 4));
    for (let y = 0; y < height; y++) {
      rawData[y * (1 + width * 4)] = 0; // filter byte
      for (let x = 0; x < width * 4; x++) {
        rawData[y * (1 + width * 4) + 1 + x] = pixels[y * width * 4 + x];
      }
    }
    const compressed = zlib.deflateSync(rawData);
    const idatChunk = this.createPngChunk('IDAT', compressed);

    // IEND chunk
    const iendChunk = this.createPngChunk('IEND', Buffer.alloc(0));

    // 组合所有部分
    const png = Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
    return png.toString('base64');
  }

  /**
   * 创建 PNG chunk
   */
  private createPngChunk(type: string, data: Buffer): Buffer {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);

    const typeBuffer = Buffer.from(type, 'ascii');
    const crcData = Buffer.concat([typeBuffer, data]);

    // 计算 CRC32
    const crc = this.crc32(crcData);
    const crcBuffer = Buffer.alloc(4);
    crcBuffer.writeUInt32BE(crc >>> 0, 0);

    return Buffer.concat([length, typeBuffer, data, crcBuffer]);
  }

  /**
   * 计算 CRC32
   */
  private crc32(data: Buffer): number {
    let crc = 0xffffffff;
    const table = this.getCrc32Table();
    for (let i = 0; i < data.length; i++) {
      crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
    }
    return crc ^ 0xffffffff;
  }

  private crc32Table: number[] | null = null;
  private getCrc32Table(): number[] {
    if (this.crc32Table) return this.crc32Table;
    this.crc32Table = [];
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      this.crc32Table[i] = c;
    }
    return this.crc32Table;
  }

  async generateMultiAngle(
    req: Request,
    body: {
      image_url: string;
      horizontal_angle?: number;
      vertical_angle?: number;
      zoom?: number;
      canvasId?: string;
    },
  ) {
    assertPlatformToolAllowed(req);
    let result: any = null;
    const normalizeHorizontal = (val: number) => {
      const raw = ((val % 360) + 360) % 360;
      return Number.isFinite(raw) ? raw : 0;
    };
    const clamp = (val: number, min: number, max: number) => {
      if (!Number.isFinite(val)) return min;
      return Math.max(min, Math.min(max, val));
    };
    try {
      await this.userConcurrencyService.assertCanStartTask(req.user.id);
      const imageUrl = String(body?.image_url || '').trim();
      if (!imageUrl) throw new HttpException('缺少图片地址', HttpStatus.BAD_REQUEST);

      const fingerprint = imageUrl.slice(0, 64);
      const locked = await this.userConcurrencyService.acquirePicLock(req.user.id, 'multiAngle', fingerprint);
      if (!locked) throw new HttpException('并发已达上限，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);

      const configs: any = await this.globalConfigService.getConfigs(['imgMultiAnglePrice', 'imgMultiAngleApiKey', 'imgMultiAngleUrl', 'pic_integral_type']);
      const priceRaw = Number(configs?.imgMultiAnglePrice);
      const price = Number.isFinite(priceRaw) ? priceRaw : 1;
      const apiKey = String(configs?.imgMultiAngleApiKey || '').trim();
      const multiAngleUrl = String(configs?.imgMultiAngleUrl || 'https://fal.run/fal-ai/qwen-image-edit-2511-multiple-angles').trim();
      const pic_integral_type = configs?.pic_integral_type;
      if (!apiKey) throw new HttpException('请先配置多角度模型API Key', HttpStatus.BAD_REQUEST);

      const canvasId = String(body?.canvasId || req.body?.canvasId || '');
      const { payer: balanceOwnerId, canvasName: canvasTitle } = await resolveMediaPayer(Number(req.user.id), canvasId, this.canvasRepo, this.teamService, this.canvasAccess);

      await this.userBalanceService.validateBalanceForUser(balanceOwnerId, pic_integral_type, price);

      const h = normalizeHorizontal(Number(body?.horizontal_angle ?? 0));
      const v = clamp(Number(body?.vertical_angle ?? 0), -30, 90);
      const z = clamp(Number(body?.zoom ?? 5), 0, 10);

      // 使用 axios 替代 @fal-ai/client SDK，支持后台自定义代理 URL
      const falResponse = await axios.post(multiAngleUrl, {
        image_urls: [imageUrl],
        horizontal_angle: h,
        vertical_angle: v,
        zoom: z,
      }, {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Key ${apiKey}`,
        },
        timeout: 120000,
      });
      result = { data: falResponse.data, requestId: falResponse.data?.request_id };

      const images = result?.data?.images || [];
      const rawUrl = images[0]?.url || images[0]?.image_url || '';
      if (!rawUrl) throw new HttpException('多角度生成失败，未返回图片', HttpStatus.BAD_REQUEST);

      const finalUrl = await this.uploadService.uploadFile(rawUrl, 'canvas');

      await this.userBalanceService.deductFromBalance(balanceOwnerId, pic_integral_type, price, price, {
        operatorId: req.user.id,
        details: {
          canvasId: canvasId || null,
          canvasName: canvasTitle || null,
          model: 'FAL_QWEN_MULTI_ANGLE',
          horizontal_angle: h,
          vertical_angle: v,
          zoom: z,
        },
      });

      const normalizedData = result?.data
        ? {
          ...result.data,
          images: [{ ...(result?.data?.images?.[0] || {}), url: finalUrl }],
        }
        : null;

      return {
        requestId: result?.requestId || result?.request_id || null,
        imageUrl: finalUrl,
        rawImageUrl: rawUrl,
        data: normalizedData,
      };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      throw new HttpException(error?.message || '多角度生成失败', HttpStatus.BAD_REQUEST, { cause: error });
    } finally {
      try {
        await this.userConcurrencyService.releasePicLock(req.user.id, 'multiAngle', String(body?.image_url || '').slice(0, 64));
      } catch { }
    }
  }

  async generatePoster(
    req: Request,
    params: {
      title: string;
      sub_title?: string;
      body_text?: string;
      prompt_text_zh?: string;
      prompt_text_en?: string;
      wh_ratios?: string;
      lora_name?: string;
      lora_weight?: number;
      ctrl_ratio?: number;
      ctrl_step?: number;
      creative_title_layout?: boolean;
      generate_num?: number;
    },
  ) {
    assertPlatformToolAllowed(req);
    try {
      await this.userConcurrencyService.assertCanStartTask(req.user.id);
      const f = String(params?.title || '')
        .trim()
        .slice(0, 64);
      const ok = await this.userConcurrencyService.acquirePicLock(req.user.id, 'poster', f, 10 * 60 * 1000);
      if (!ok) {
        throw new HttpException('并发已达上限，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);
      }
      // 验证必填参数
      if (!params.title) {
        throw new HttpException('标题不能为空', HttpStatus.BAD_REQUEST);
      }

      // 获取配置的API地址和Key
      const configs = await this.globalConfigService.getConfigs(['aliPosterApiEndpoint', 'aliPosterApiKey']);

      const apiEndpoint = configs['aliPosterApiEndpoint'];
      const apiKey = configs['aliPosterApiKey'];

      if (!apiEndpoint || !apiKey) {
        throw new HttpException('海报生成服务配置缺失', HttpStatus.BAD_REQUEST);
      }

      // 构建请求参数
      const requestBody = {
        model: 'wanx-poster-generation-v1',
        input: {
          title: params.title,
          sub_title: params.sub_title,
          body_text: params.body_text,
          prompt_text_zh: params.prompt_text_zh,
          prompt_text_en: params.prompt_text_en,
          wh_ratios: params.wh_ratios || '横版',
          lora_name: params.lora_name || '',
          lora_weight: params.lora_weight || 0.8,
          ctrl_ratio: params.ctrl_ratio || 0.7,
          ctrl_step: params.ctrl_step || 0.7,
          creative_title_layout: params.creative_title_layout || false,
          generate_mode: 'generate',
          generate_num: params.generate_num || 1,
        },
        parameters: {},
      };

      // 创建任务
      const createTaskResponse = await axios.post(`${apiEndpoint}/api/v1/services/aigc/text2image/image-synthesis`, requestBody, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'X-DashScope-Async': 'enable',
          'Content-Type': 'application/json',
        },
      });

      const taskId = createTaskResponse.data.output.task_id;

      // Save initial record to database
      const posterRecord = {
        userId: req.user.id,
        taskId: taskId,
        type: 'poster',
        status: 0, // Set initial status as pending
        originalImageUrl: null,
        modifyImageUrl: null,
        responseJson: JSON.stringify(createTaskResponse.data),
      };

      const savedResult = await this.picWishEntity.save(posterRecord);

      // Start polling in background
      this.pollPosterResult(taskId, apiEndpoint, apiKey).catch((error) => {
        console.error('Error polling poster result');
      });

      // Return immediately with task ID
      return {
        ...savedResult,
        taskId,
        requestId: createTaskResponse.data.request_id,
      };
    } catch (error) {
      console.error('海报生成错误');

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(error.message || '海报生成失败', HttpStatus.BAD_REQUEST, { cause: error });
    }
  }

  private async pollPosterResult(taskId: string, apiEndpoint: string, apiKey: string) {
    let retryCount = 0;
    const maxRetries = 30;
    const retryInterval = 2000;

    while (retryCount < maxRetries) {
      try {
        const taskResponse = await axios.get(`${apiEndpoint}/api/v1/tasks/${taskId}`, {
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
        });

        const taskStatus = taskResponse.data.output.task_status;

        switch (taskStatus) {
          case 'SUCCEEDED':
            const imageCount = taskResponse.data.usage?.image_count || 1;

            if (imageCount === 1) {
              // Single image case
              const uploadedRenderUrl = await this.uploadService.uploadFile(taskResponse.data.output.render_urls[0]);
              const uploadedBgUrl = await this.uploadService.uploadFile(taskResponse.data.output.bg_urls[0]);

              await this.picWishEntity.update(
                { taskId },
                {
                  status: 1,
                  modifyImageUrl: uploadedRenderUrl,
                  originalImageUrl: uploadedBgUrl,
                  responseJson: JSON.stringify(taskResponse.data),
                },
              );
            } else {
              // Multiple images case
              const records = [];

              for (let i = 0; i < imageCount; i++) {
                const uploadedRenderUrl = await this.uploadService.uploadFile(taskResponse.data.output.render_urls[i]);
                const uploadedBgUrl = await this.uploadService.uploadFile(taskResponse.data.output.bg_urls[i]);

                // For first record, update existing entry
                if (i === 0) {
                  await this.picWishEntity.update(
                    { taskId },
                    {
                      status: 1,
                      modifyImageUrl: uploadedRenderUrl,
                      originalImageUrl: uploadedBgUrl,
                      responseJson: JSON.stringify({
                        ...taskResponse.data,
                        imageIndex: i,
                      }),
                    },
                  );
                  continue;
                }

                // For additional images, create new records
                records.push({
                  taskId,
                  status: 1,
                  modifyImageUrl: uploadedRenderUrl,
                  originalImageUrl: uploadedBgUrl,
                  responseJson: JSON.stringify({
                    ...taskResponse.data,
                    imageIndex: i,
                  }),
                  userId: (await this.picWishEntity.findOne({ where: { taskId } })).userId,
                  type: 'poster',
                });
              }

              // Save additional records if any
              if (records.length > 0) {
                await this.picWishEntity.save(records);
              }
            }
            return;

          case 'FAILED':
            await this.picWishEntity.update(
              { taskId },
              {
                status: 3,
                responseJson: JSON.stringify({
                  error: {
                    code: taskResponse.data.output.code,
                    message: taskResponse.data.output.message,
                  },
                  response: taskResponse.data,
                }),
              },
            );
            return;

          case 'RUNNING':
            await new Promise((resolve) => setTimeout(resolve, retryInterval));
            retryCount++;
            break;

          default:
            console.warn(`Unexpected task status: ${taskStatus}`);
            await new Promise((resolve) => setTimeout(resolve, retryInterval));
            retryCount++;
        }
      } catch (error) {
        console.error('Error polling poster result');
        await this.picWishEntity.update(
          { taskId },
          {
            status: 3,
            responseJson: JSON.stringify({
              error: {
                message: 'Error polling poster result',
                details: error.message,
              },
            }),
          },
        );
        return;
      }
    }

    if (retryCount >= maxRetries) {
      await this.picWishEntity.update(
        { taskId },
        {
          status: 3,
          responseJson: JSON.stringify({
            error: {
              message: 'Polling timeout: Maximum retries exceeded',
            },
          }),
        },
      );
    }
  }

  /**
   * 焦点编辑：语义分割识别
   * 使用视觉大模型 (VLM, 如 GPT-4o / Qwen-VL) 对图片特定坐标进行语义识别，
   * 直接返回从细到粗的中文语义标签组合。
   */
  async focusSegment(
    req: Request,
    body: {
      imageUrl: string;
      relX: number;
      relY: number;
      canvasId?: string;
    },
  ) {
    assertPlatformToolAllowed(req);
    try {
      await this.userConcurrencyService.assertCanStartTask(req.user.id);
      const imageUrl = String(body?.imageUrl || '').trim();
      if (!imageUrl) throw new HttpException('缺少图片地址', HttpStatus.BAD_REQUEST);
      const relX = Number(body?.relX);
      const relY = Number(body?.relY);
      if (!Number.isFinite(relX) || !Number.isFinite(relY) || relX < 0 || relX > 1 || relY < 0 || relY > 1) {
        throw new HttpException('坐标参数无效，需为 [0,1] 范围内的归一化值', HttpStatus.BAD_REQUEST);
      }

      const fingerprint = `focus_${imageUrl.slice(0, 48)}_${relX.toFixed(2)}_${relY.toFixed(2)}`;
      const locked = await this.userConcurrencyService.acquirePicLock(req.user.id, 'focusSegment', fingerprint);
      if (!locked) throw new HttpException('并发已达上限，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);

      // 读取配置
      const configs: any = await this.globalConfigService.getConfigs([
        'imgFocusSegmentApiKey', 'imgFocusSegmentVlmModel', 'imgFocusSegmentVlmUrl', 'imgFocusSegmentPrice', 'pic_integral_type',
      ]);
      const apiKey = String(configs?.imgFocusSegmentApiKey || '').trim();
      const model = String(configs?.imgFocusSegmentVlmModel || 'qwen2.5-vl-72b-instruct').trim();
      const apiUrl = String(configs?.imgFocusSegmentVlmUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions').trim();
      const priceRaw = Number(configs?.imgFocusSegmentPrice);
      const price = Number.isFinite(priceRaw) ? priceRaw : 1;
      const pic_integral_type = configs?.pic_integral_type;

      if (!apiKey) throw new HttpException('请先配置焦点识别 API Key（配置项：imgFocusSegmentApiKey）', HttpStatus.BAD_REQUEST);

      // 画布归属扣费
      const canvasId = String(body?.canvasId || '');
      const { payer: balanceOwnerId } = await resolveMediaPayer(Number(req.user.id), canvasId, this.canvasRepo, this.teamService, this.canvasAccess);

      await this.userBalanceService.validateBalanceForUser(balanceOwnerId, pic_integral_type, price);

      // 千分位坐标（用于后续点击点修正逻辑）
      const qx = Math.round(relX * 1000);
      const qy = Math.round(relY * 1000);

      // 获取原始图片尺寸（Qwen2.5-VL 使用像素坐标系）
      const imgSize = await this.getImageSize(imageUrl);

      // 计算像素坐标发给模型（Qwen2.5-VL 以像素坐标理解图片）
      const pixelX = imgSize.width > 0 ? Math.round(relX * imgSize.width) : qx;
      const pixelY = imgSize.height > 0 ? Math.round(relY * imgSize.height) : qy;


      // 构建 Prompt（方案A：优化格式提升 grounding 精度）
      // 研究表明：明确指定像素坐标输出格式 + JSON 格式可将精度提升到 ~82%
      const imgW = imgSize.width || 1000;
      const imgH = imgSize.height || 1000;

      const systemPrompt = `You are a precise image analysis and object detection expert.
The user clicked at pixel position (${pixelX}, ${pixelY}) in an image of size ${imgW}x${imgH}.
Detect the object at and around that position. Return a hierarchical list of Chinese semantic labels from most specific to most general, each with a precise bounding box.

Rules:
1. Labels must be concise Chinese words (e.g. "眼镜", "人脸", "人物")
2. Return 2-4 items, from most specific to most general
3. Output bounding boxes in absolute pixel coordinates [x1, y1, x2, y2]. Minimum value is 0, maximum x value is ${imgW}, maximum y value is ${imgH}
4. Output in JSON format: {"segments": [{"label": "标签", "bbox_2d": [x1, y1, x2, y2]}, ...]}`;

      // 调用 Qwen2.5-VL API（DashScope 兼容模式）
      const requestPayload = {
        model: model,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: imageUrl } },
              { type: 'text', text: `Detect and locate the object at pixel position (${pixelX}, ${pixelY}) in this image. Output bounding boxes in pixel coordinates [x1, y1, x2, y2] in JSON format. Labels should be in Chinese.` },
            ],
          },
        ],
        temperature: 0,
      };

      const response = await axios.post(apiUrl, requestPayload, {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        timeout: 45000,
      });

      const responseContent = response.data?.choices?.[0]?.message?.content || '{}';
      // 记录原始模型响应用于诊断


      // 解析 Qwen3-VL 返回的结构化 segments（含标签 + bbox_2d）
      // 从响应中提取 JSON（模型可能在 JSON 前后包含额外文本）
      let rawSegments: Array<{ label: string; bbox_2d?: number[] }> = [];
      try {
        // 尝试从响应中提取 JSON 部分
        const jsonMatch = responseContent.match(/\{[\s\S]*\}/);
        const jsonStr = jsonMatch ? jsonMatch[0] : responseContent;
        const parsed = JSON.parse(jsonStr);
        if (Array.isArray(parsed?.segments)) {
          rawSegments = parsed.segments;
        } else if (Array.isArray(parsed?.labels)) {
          rawSegments = (parsed.labels as string[]).map(l => ({ label: l }));
        }
      } catch (e) {
        console.error('[FocusSegment] 结果解析失败');
      }

      const matchedSegments: { id: string; label: string; bbox?: number[] }[] = [];

      if (rawSegments.length > 0) {
        rawSegments.forEach((seg, index) => {
          if (seg?.label && typeof seg.label === 'string') {
            const entry: { id: string; label: string; bbox?: number[] } = {
              id: `seg_${index}_${Date.now()}`,
              label: seg.label.trim(),
            };
            if (Array.isArray(seg.bbox_2d) && seg.bbox_2d.length === 4) {
              const rawBbox = seg.bbox_2d.map((v: number) => Number(v));
              if (imgSize.width > 0 && imgSize.height > 0) {
                // Qwen3-VL 返回像素坐标（证据：模型曾返回 y2=1148 > 1000）
                // 始终按图片实际尺寸归一化到 0-1000 千分位
                entry.bbox = [
                  Math.max(0, Math.min(1000, Math.round((rawBbox[0] / imgSize.width) * 1000))),
                  Math.max(0, Math.min(1000, Math.round((rawBbox[1] / imgSize.height) * 1000))),
                  Math.max(0, Math.min(1000, Math.round((rawBbox[2] / imgSize.width) * 1000))),
                  Math.max(0, Math.min(1000, Math.round((rawBbox[3] / imgSize.height) * 1000))),
                ];

              } else {
                // getImageSize 失败，降级：直接限幅
                entry.bbox = rawBbox.map((v: number) => Math.max(0, Math.min(1000, Math.round(v))));
                console.warn(`[FocusSegment] getImageSize 失败，直接限幅 "${seg.label}": [${rawBbox}] → [${entry.bbox}]`);
              }
            }
            matchedSegments.push(entry);
          }
        });
      }
      // 点击点锚定：模型的 bbox 尺寸大致正确但位置有偏差，
      // 以用户点击点为中心重新定位 bbox，解决 Qwen2.5-VL grounding 精度不足问题
      for (const seg of matchedSegments) {
        if (!seg.bbox) continue;
        const [bx1, by1, bx2, by2] = seg.bbox;
        const bboxW = bx2 - bx1;
        const bboxH = by2 - by1;
        const bboxCenterX = (bx1 + bx2) / 2;
        const bboxCenterY = (by1 + by2) / 2;

        // 计算偏移量（点击位置与 bbox 中心的差距）
        const shiftX = qx - bboxCenterX;
        const shiftY = qy - bboxCenterY;

        // 如果偏移超过 bbox 尺寸的 10%，才进行修正（避免微小抖动）
        if (Math.abs(shiftX) > bboxW * 0.1 || Math.abs(shiftY) > bboxH * 0.1) {
          let nx1 = Math.round(bx1 + shiftX);
          let ny1 = Math.round(by1 + shiftY);
          let nx2 = Math.round(bx2 + shiftX);
          let ny2 = Math.round(by2 + shiftY);

          // 边界限幅
          if (nx1 < 0) { nx2 -= nx1; nx1 = 0; }
          if (ny1 < 0) { ny2 -= ny1; ny1 = 0; }
          if (nx2 > 1000) { nx1 -= (nx2 - 1000); nx2 = 1000; }
          if (ny2 > 1000) { ny1 -= (ny2 - 1000); ny2 = 1000; }
          nx1 = Math.max(0, nx1); ny1 = Math.max(0, ny1);


          seg.bbox = [nx1, ny1, nx2, ny2];
        }
      }

      // DEBUG: 排查 bbox 偏移


      // 兜底逻辑（模型返回空时）
      if (matchedSegments.length === 0) {
        matchedSegments.push(
          { id: `seg_fallback_0_${Date.now()}`, label: '主体' },
          { id: `seg_fallback_1_${Date.now()}`, label: '背景' },
        );
      }

      // 扣费记录
      await this.userBalanceService.deductFromBalance(balanceOwnerId, pic_integral_type, price, price, {
        operatorId: req.user.id,
        details: {
          canvasId: canvasId || null,
          model: `QWEN3VL_FOCUS_SEGMENT_${model}`,
          relX, relY,
        },
      });

      return { segments: matchedSegments };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      console.error('[FocusSegment] 语义分割 (VLM) 失败');
      throw new HttpException(error?.message || '焦点识别失败，请稍后重试', HttpStatus.BAD_REQUEST, { cause: error });
    } finally {
      try {
        const fp = `focus_${String(body?.imageUrl || '').trim().slice(0, 48)}_${Number(body?.relX || 0).toFixed(2)}_${Number(body?.relY || 0).toFixed(2)}`;
        await this.userConcurrencyService.releasePicLock(req.user.id, 'focusSegment', fp);
      } catch { }
    }
  }
}
