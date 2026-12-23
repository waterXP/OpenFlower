import { kmMediaContext } from '../auth/km-models';
import { sendKmImage } from './km-image';
import { CanvasService } from '@/modules/canvas/canvas.service';
import { downloadPublicImage, downloadPublicMedia } from '@/common/utils/publicHttpTarget';
import { UserEntity } from './../user/user.entity';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MidjourneyEntity } from './midjourney.entity';
import { In, IsNull, Not, Repository } from 'typeorm';
import axios from 'axios';
import * as https from 'https';
let loadImage: any;
try {
  ({ loadImage } = require('@napi-rs/canvas'));
} catch (e) {
  try {
    const { Image } = require('image-js');
    loadImage = async (buf: Buffer) => Image.load(buf);
  } catch (fallbackError) {
    /* 两个解码库都不可用时不阻断模块加载，推迟到实际调用时再报错 */
    loadImage = async () => {
      throw new Error(`图片解码依赖不可用：${fallbackError?.message || fallbackError}`);
    };
  }
}
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { MidjourneyActionEnum, MidjourneyStatusEnum } from '@/common/constants/midjourney.constant';
import { resolveImageTaskTimeoutMs } from '../queue/imageTaskTimeout';
import { UploadService } from '../upload/upload.service';
import { BadwordsService } from '../badwords/badwords.service';
import { Request } from 'express';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { GetListDto, type MjRecDto } from './dto/getList.dto';
import { formatCreateOrUpdateDate } from '@/common/utils';
import { RedisCacheService } from '../redisCache/redisCache.service';
import { mjPromptEntity } from './prompt.entity';
import { isUndefined } from '@nestjs/common/utils/shared.utils';
import type { Job } from 'bull';
import type { MjDrawDto } from '../queue/dto/mjDraw.dto';
import {
  buildImageEditRequest as buildImageEditRequestUtil,
  executeImageEditRequest as executeImageEditRequestUtil,
} from '@/common/utils/imageEditRequest';
import { detectImageOutputFormat } from '@/common/utils/imageOutputFormat';
import { isGptImage26Model } from '@/common/utils/gptImage26Request';
import { createSafeLogger } from '@/common/utils/safeLogger';
import { isSeedream55 } from '@/common/utils/seedream55';

const midjourneyLogger = createSafeLogger('MidjourneyService');

@Injectable()
export class MidjourneyService {
  constructor(
    @InjectRepository(MidjourneyEntity)
    private readonly midjourneyEntity: Repository<MidjourneyEntity>,
    @InjectRepository(UserEntity)
    private readonly userEntity: Repository<UserEntity>,
    @InjectRepository(mjPromptEntity)
    private readonly mjPromptsEntity: Repository<mjPromptEntity>,
    private readonly globalConfigService: GlobalConfigService,
    private readonly uploadService: UploadService,
    private readonly badwordsService: BadwordsService,
    private readonly userBalanceService: UserBalanceService,
    private redisCacheService: RedisCacheService,
    private readonly canvasAccess?: CanvasService,
  ) { }

  private lockPrompt = [];

  /* 睡眠 xs */
  async sleep(time: number) {
    return new Promise((resolve) => setTimeout(resolve, time));
  }

  // 绘图
  /**
   * 从各类错误对象中提取最有意义的错误信息。
   * 优先级：Axios response body > error.message > fallback
   */
  private extractErrorMessage(error: any): string {
    if (error?.response?.data) {
      const d = error.response.data;
      // 常见格式：{ error: { message: '...' } }
      if (d?.error?.message && typeof d.error.message === 'string') return d.error.message;
      // 常见格式：{ message: '...' }
      if (typeof d?.message === 'string' && d.message) return d.message;
      // 兜底：将 response body 序列化（避免直接展示给用户，仅用于调试）
      try {
        const serialized = JSON.stringify(d);
        if (serialized && serialized.length < 300) return serialized;
      } catch { }
    }
    // 普通 Error 对象
    const raw = typeof error?.message === 'string' ? error.message : (typeof error === 'string' ? error : '');
    if (raw) {
      // 超时错误：axios "timeout of Xms exceeded" 或我们自己的超时提示
      const isTimeout = /timeout of \d+ms exceeded|图片生成超时/i.test(raw);
      if (isTimeout) return '图片生成超时，服务器繁忙，请稍后重试';
      // 底层系统级网络错误（SSL、Socket、TCP 等），用户不需要看到技术细节
      const isSystemError = /socket\s*hang\s*up|ssl\s*routines|decryption\s*failed|bad\s*record\s*(mac|length)|econnreset|econnrefused|etimedout|epipe|certificate|network socket|before secure/i.test(raw);
      if (isSystemError) return '图片生成失败，网络异常，请稍后重试';
      return raw;
    }
    // 最终兜底
    return '图片生成失败，请稍后重试';
  }

  /**
   * 绝对超时包裹器：无论对方是否在传输数据（trickling），满 ms 后强制拒绝。
   * 与 axios timeout（仅限首次响应头）形成双层防护。
   */
  private withTimeout<T>(promise: Promise<T>, ms: number, errorMsg: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(errorMsg)), ms);
      promise
        .then((val) => { clearTimeout(timer); resolve(val); })
        .catch((err) => { clearTimeout(timer); reject(err); });
    });
  }

  /**
   * 判断是否为可安全重试的瞬态网络错误。
   * TLS握手失败时 HTTP 层尚未建立，服务端未收到任何数据，重试不会造成重复提交。
   * HTTP 业务错误（4xx/5xx）不在重试范围内。
   */
  private isRetryableNetworkError(e: any): boolean {
    const code = String(e?.code || '').toLowerCase();
    const msg = String(e?.message || '').toLowerCase();
    return (
      ['econnreset', 'etimedout', 'econnrefused', 'epipe'].includes(code) ||
      msg.includes('socket disconnected') ||
      msg.includes('socket hang up') ||
      msg.includes('tls') ||
      msg.includes('network socket') ||
      msg.includes('before secure')
    );
  }

  async draw(jobData, jobId, job: Job) {
    const { id, action, operation } = jobData;
    const drawInfo = await this.midjourneyEntity.findOne({ where: { id } });
    try {
      /* 把任务ID绑定到DB去 */
      await this.bindJobId(id, jobId);
      /* 修改绘画记录状态为绘制中 */
      await this.updateDrawStatus(id, MidjourneyStatusEnum.DRAWING);
      const defaultOperations = ['action', 'blend', 'swap', 'describe', MidjourneyActionEnum.GENERATE, MidjourneyActionEnum.DRAW];

      if (!defaultOperations.includes(operation) && !defaultOperations.includes(action)) {
        throw new Error('发送操作类型错误');
      }
      /* 绘制图片 | 图生图 */
      if (action === MidjourneyActionEnum.DRAW || action === MidjourneyActionEnum.GENERATE) {
        const message_id = await this.sendDrawCommand(drawInfo, jobData);
        // 除了mj和niji外的其他模型都按flux方式处理
        if (drawInfo.mode !== 'v' && drawInfo.mode !== 'niji') {
          if (message_id.error) {
            throw new Error(message_id.error);
          } else {
            const results = message_id?.data;
            if (!Array.isArray(results) || results.length === 0) {
              throw new Error('图片生成响应格式异常，无法获取图片结果');
            }
            for (const item of results) {
              if (item?.error) {
                throw new Error(item.error?.message || (typeof item.error === 'string' ? item.error : '上游部分图片生成失败'));
              }
              if (!item?.url && !item?.b64_json) {
                throw new Error('图片生成响应存在缺失结果，请稍后重试');
              }
            }
            let requestOptions: any = {};
            try { requestOptions = JSON.parse(drawInfo.extend || '{}'); } catch {}
            if (isGptImage26Model(drawInfo.version || drawInfo.mode) && results.length !== (requestOptions.n ?? 1)) {
              throw new Error('图片生成结果数量与请求不符，请稍后重试');
            }
            await this.updateDrawData(jobData, {
              ...message_id,
              imageUrls: results,
              layerDecomposition: !!requestOptions.layerDecomposition,
              progress: '100%',
              mode: drawInfo.mode,
            });
          }
          return true;
        }
        /* 开始执行检测逻辑 */
        const drawRes = await this.pollComparisonResultDraw(message_id, jobData);
        /* 把所有绘制记录存入 */
        if (drawRes.progress === '100%') {
          await this.updateDrawData(jobData, drawRes);
        }
      }
      // 动作
      if (operation === 'action') {
        const message_id = await this.sendDrawActions(drawInfo, jobData);
        /* 开始执行检测逻辑 */
        const drawRes = await this.pollComparisonResultDraw(message_id, jobData);
        /* 把所有绘制记录存入 */
        if (drawRes.progress === '100%') {
          await this.updateDrawData(jobData, drawRes);
        }
      }
      // 混图
      if (operation === 'blend') {
        const message_id = await this.sendDrawBlend(drawInfo, jobData);
        /* 开始执行检测逻辑 */
        const drawRes = await this.pollComparisonResultDraw(message_id, jobData);
        /* 把所有绘制记录存入 */
        if (drawRes.progress === '100%') {
          await this.updateDrawData(jobData, drawRes);
        }
      }
      // 换脸
      if (operation === 'swap') {
        const message_id = await this.sendDrawSwap(drawInfo, jobData);
        /* 开始执行检测逻辑 */
        const drawRes = await this.pollComparisonResultDraw(message_id, jobData);
        /* 把所有绘制记录存入 */
        if (drawRes.progress === '100%') {
          await this.updateDrawData(jobData, drawRes);
        }
      }
      // 图片解析
      if (operation === 'describe') {
        const message_id = await this.sendDrawDescribe(drawInfo, jobData);
        /* 开始执行检测逻辑 */
        const drawRes = await this.pollComparisonResultDraw(message_id, jobData);
        /* 把所有绘制记录存入 */
        if (drawRes.progress === '100%') {
          await this.updateDrawData(jobData, drawRes);
        }
      }
      return true;
    } catch (error) {
      this.lockPrompt = this.lockPrompt.filter((item) => item !== drawInfo.randomDrawId);
      const errMsg = this.extractErrorMessage(error);
      await this.drawFailed(jobData, errMsg);
      return true;
    }
  }

  /* 添加一条等待中的绘制任务 */
  async addDrawQueue(params: MjDrawDto) {
    // Check before enqueueing and billing. A description only returns text.
    if (params.operation !== 'describe') await this.uploadService.requireImageStorage();
    let {
      mode,
      scale,
      size,
      image,
      prompt,
      type,
      imgUrl = '',
      extraParam = '',
      action = 1,
      userId,
      randomDrawId,
      orderId,
      custom_id,
      taskId,
      chinese_prompt,
      version,
      model,
      canvasId,
      canvasNodeId,
      catalogModel,
      aspectRatio,
      resolution,
      outputFormat,
      quality,
      width,
      height,
      seed,
      negativePrompt,
      promptExpansion,
      thinkingMode,
      webSearch,
      imageSearch,
      layerDecomposition,
      background,
      optimizePromptMode,
      watermark,
      complexity, outputCompression, moderation, n, frameCount, frameDurationMs, svg,
      safetyIdentifier, user, stream, partialImages, mask, markup, images,
    } = params as any;

    /* 特殊处理 Nano Banana 模型：提取 Prompt 中的 URL 作为图片参数 */
    const ver = String(version || '').toLowerCase();
    const isNanoBanana = ver.startsWith('nano-banana') || ver.startsWith('gemini-nano-banana');
    const isNanoBananaPro = ver.startsWith('nano-banana-pro');

    if (isNanoBanana || isNanoBananaPro) {
      const urlRegex = /^(https?:\/\/[^\s]+)/;
      const match = prompt.match(urlRegex);
      if (match) {
        const extractedUrl = match[1];
        prompt = prompt.replace(urlRegex, '').trim();
        // 如果没有传入 image，则使用提取的 URL
        if (!image) {
          image = [extractedUrl];
        }
      }
    }
    const fullPrompt = imgUrl ? `${imgUrl} ${prompt} ${extraParam}` : `${prompt} ${extraParam}`;
    /* 敏感词检测 */
    if (isUndefined(type)) {
      if (taskId) {
        const res = await this.midjourneyEntity.findOne({ where: { message_id: taskId }, select: { channelType: true } });
        type = res?.channelType || 'fast';
      } else {
        type = 'fast';
      }
    }
    await this.badwordsService.checkBadWords(fullPrompt, userId);
    const drawInfo = {
      userId,
      extraParam,
      prompt,
      imgUrl,
      fullPrompt,
      randomDrawId,
      status: MidjourneyStatusEnum.WAITING,
      action: action,
      orderId,
      custom_id,
      channelType: type,
      chinese_prompt,
      mode,
      scale,
      size,
      image: image ? JSON.stringify(image) : null, // 将数组转换为字符串存储
      version,
      model,
      canvasId: canvasId ? String(canvasId) : null,
      canvasNodeId: canvasNodeId ? String(canvasNodeId) : null,
      extend: catalogModel || isGptImage26Model(ver) || ver === 'gemini-nano-banana-2.1' || ver.startsWith('dola-seedream-5-0-') || isSeedream55(ver) ? JSON.stringify({
        catalogModel, aspectRatio, resolution, outputFormat, quality, width, height, seed,
        negativePrompt, promptExpansion, thinkingMode, webSearch, imageSearch,
        layerDecomposition, background, optimizePromptMode, watermark,
        complexity, outputCompression, moderation, n, frameCount, frameDurationMs, svg,
        safetyIdentifier, user, stream, partialImages, mask, markup, images,
      }) : null,
    };
    const res = await this.midjourneyEntity.save(drawInfo);
    midjourneyLogger.log('created', {
      id: res.id,
      mode,
      model,
      version,
      userId,
      canvasId,
      canvasNodeId,
    });
    return res;
  }

  /* 修改绘制记录状态 */
  async updateDrawStatus(id, status) {
    await this.midjourneyEntity.update({ id }, { status });
  }

  /* 绘制完成后修改数据 */
  async updateDrawData(jobData, drawRes) {
    try {
      const { id, content, channel_id, attachments = [], timestamp, durationSpent, mode } = drawRes;
      const mjProxyImgUrl = await this.globalConfigService.getConfigs(['mjProxyImgUrl']);
      const mjProxyImgUrlStatus = await this.globalConfigService.getConfigs(['mjProxyImgUrlStatus']);

      // 检查是否为UPSCALE操作
      const isUpscaleAction =
        jobData?.action && typeof jobData.action === 'string' && (jobData.action.includes('JOB::upsample::') || jobData.action.includes('upsample'));

      // 处理多张图片 - 支持imageUrls数组和partnerTaskInfo.imgUrls
      let imageUrls = [];

      if (drawRes.imageUrls && Array.isArray(drawRes.imageUrls)) {
        // 如果返回的是imageUrls数组，处理每个图片URL
        imageUrls = drawRes.imageUrls.map((imgObj) => {
          let url = typeof imgObj === 'string' ? imgObj : imgObj.url;
          if (url && mjProxyImgUrlStatus == '1' && mode !== 'flux') {
            url = url.replace('https://cdn.discordapp.com', mjProxyImgUrl);
          }
          return { ...(typeof imgObj === 'object' ? imgObj : {}), url };
        });
      } else if (drawRes.partnerTaskInfo && drawRes.partnerTaskInfo.imgUrls && Array.isArray(drawRes.partnerTaskInfo.imgUrls)) {
        // 处理partnerTaskInfo中的imgUrls数组
        imageUrls = drawRes.partnerTaskInfo.imgUrls.map((imgObj) => {
          let url = imgObj.url || imgObj.webp || imgObj;
          if (mjProxyImgUrlStatus == '1' && mode !== 'flux') {
            url = url.replace('https://cdn.discordapp.com', mjProxyImgUrl);
          }
          return { url };
        });

        // 如果是UPSCALE操作，只保存partnerTaskInfo中的imageUrl
        if (isUpscaleAction) {
          const url = drawRes.imageUrl;
          imageUrls = [url];
        }
      } else if (drawRes.imageUrl) {
        // 兼容原有单张图片逻辑
        let url = drawRes.imageUrl;
        if (mjProxyImgUrlStatus == '1' && mode !== 'flux') {
          midjourneyLogger.debug('proxy_image_url_replaced', { id: jobData.id, mode, proxy: mjProxyImgUrl, originalUrl: url });
          url = url.replace('https://cdn.discordapp.com', mjProxyImgUrl);
        }
        imageUrls = [{ url }];
      }

      const cosType = await this.uploadService.getUploadType();

      // 处理多张图片的文件信息
      const imageInfos = [];

      /**
       * 带重试的图片下载工具函数。
       * 先下载一次 buffer，同时用于获取宽高和上传，避免对同一 URL 发起两次网络请求。
       * 当 cdn.aiznt.com 网络抖动时，任意一次请求超时都会导致「存储图片失败」。
       * 只发起一次下载，复用同一 buffer 获取宽高并上传到当前配置的存储。
       */
      const downloadBufferWithRetry = async (imgUrl: string, maxRetries = 3): Promise<Buffer> => {
        let lastErr: any;
        for (let attempt = 0; attempt < maxRetries; attempt++) {
          try {
            return await downloadPublicMedia(imgUrl, 25 * 1024 * 1024, 120000);
          } catch (e: any) {
            if (e instanceof HttpException && e.getStatus() === HttpStatus.BAD_REQUEST) throw e;
            lastErr = e;
            const backoff = Math.min(8000, 1000 * Math.pow(2, attempt));
            midjourneyLogger.warn('image_download_retry', {
              id: jobData.id,
              imageUrl: imgUrl,
              attempt: attempt + 1,
              backoffMs: backoff,
              reason: e?.message || e,
            });
            await new Promise((r) => setTimeout(r, backoff));
          }
        }
        throw lastErr;
      };

      // 对对象存储上传做轻量重试，应对偶发 503/timeout。
      const withStorageRetry = async (exec: () => Promise<any>, tries = 2): Promise<any> => {
        let lastErr: any;
        for (let i = 0; i < tries; i++) {
          try {
            return await exec();
          } catch (e: any) {
            lastErr = e;
            midjourneyLogger.warn('image_upload_retry', { id: jobData.id, attempt: i + 1, reason: e?.message || e });
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
        throw lastErr;
      };

      for (let i = 0; i < imageUrls.length; i++) {
        const { url, b64_json, ...resultMetadata } = imageUrls[i];

        try {
          // 单次下载：获取 buffer 后，同时用于获取宽高和上传，不再二次下载
          midjourneyLogger.debug('image_download_start', { id: jobData.id, index: i + 1, imageUrl: url });
          const downloadStart = Date.now();
          const imgBuffer = b64_json ? Buffer.from(b64_json, 'base64') : await downloadBufferWithRetry(url);
          midjourneyLogger.debug('image_downloaded', { id: jobData.id, index: i + 1, costMs: Date.now() - downloadStart, bytes: imgBuffer.length });

          // 从 buffer 获取宽高（失败不影响上传）
          let width = 0;
          let height = 0;
          const size = imgBuffer.length;
          try {
            const image = await loadImage(imgBuffer);
            width = image.width;
            height = image.height;
          } catch (err) {
            midjourneyLogger.warn('image_size_probe_failed', { id: jobData.id, imageUrl: url, reason: err.message });
            const pixelSize = typeof resultMetadata.size === 'string' ? resultMetadata.size.match(/^(\d+)x(\d+)$/) : null;
            if (pixelSize) { width = Number(pixelSize[1]); height = Number(pixelSize[2]); }
          }

          const output = detectImageOutputFormat(imgBuffer);
          const filename = this.generateRandomFileName(output.extension);

          // 复用统一存储入口，确保遵循后台当前选择且保留已确定的文件名。
          const uploadStart = Date.now();
          midjourneyLogger.debug('image_upload_start', { id: jobData.id, index: i + 1, provider: cosType });
          const uploadResult = await withStorageRetry(() =>
            this.uploadService.uploadBufferByConfiguredStorage({
              filename,
              buffer: imgBuffer,
              dir: 'aigc',
              contentType: output.contentType,
            }),
          );
          const cosUrl = uploadResult.url;
          midjourneyLogger.debug('image_uploaded', { id: jobData.id, index: i + 1, provider: uploadResult.storageType, costMs: Date.now() - uploadStart });

          imageInfos.push({ ...resultMetadata, output_format: output.fileType, filename, url: cosUrl, cosUrl, cosType: uploadResult.storageType, width, height, size: resultMetadata.size ?? size, byteSize: size, originalUrl: url || cosUrl });
        } catch (error) {
          midjourneyLogger.error('image_process_failed', error, { id: jobData.id, index: i + 1, imageUrl: url, provider: cosType });
          throw error;
        }
      }

      const layers = drawRes.layerDecomposition || imageInfos.some(item => typeof item.z_index === 'number')
        ? imageInfos.map((item, index) => ({ ...item, z_index: item.z_index ?? index }))
        : [];
      const storedResult = {
        ...drawRes,
        status: 'SUCCESS',
        data: imageInfos,
        imageUrl: imageInfos[0]?.cosUrl || '',
        imageUrls: imageInfos,
        images: imageInfos,
        ...(layers.length ? { layers } : {}),
      };
      const drawInfo = {
        status: MidjourneyStatusEnum.DRAWED,
        message_id: id,
        progress: 100,
        fileInfo: JSON.stringify({
          images: imageInfos,
          ...(layers.length ? { layers } : {}),
          ...(drawRes.usage ? { usage: drawRes.usage } : {}),
          ...(drawRes.svg_usage ? { svg_usage: drawRes.svg_usage } : {}),
          // 保持向后兼容，使用第一张图片作为主图片信息
          width: imageInfos[0]?.width || 0,
          height: imageInfos[0]?.height || 0,
          cosUrl: imageInfos[0]?.cosUrl || '',
          filename: imageInfos[0]?.filename || '',
          cosType: imageInfos[0]?.cosType || cosType,
        }),
        extend: this.removeEmoji(JSON.stringify(storedResult)),
        messageInfo: this.removeEmoji(JSON.stringify(storedResult)),
        durationSpent,
        isSaveImg: true,
      };

      await this.midjourneyEntity.update({ id: jobData.id }, drawInfo);
    } catch (error) {
      midjourneyLogger.error('image_store_failed', error, { id: jobData.id, raw: drawRes });
      throw new Error('存储图片失败');
    }
  }

  /* 发送绘画指令 */
  async sendDrawCommand(drawInfo, jobData) {
    const { fullPrompt, randomDrawId, imgUrl } = drawInfo;
    const prompt = `${fullPrompt}`;
    midjourneyLogger.debug('draw_command_prompt', { id: drawInfo.id, prompt });
    const type = jobData['type'].toUpperCase();
    const payloadJson = {
      base64Array: [],
      botType: 'MID_JOURNEY',
      notifyHook: '',
      prompt: prompt,
      state: '',
      // accountFilter: {
      //   channelId: '',
      //   instanceId: '',
      //   modes: [type],
      //   remark: '',
      // },
    };
    midjourneyLogger.debug('draw_command_payload', { id: drawInfo.id, payload: payloadJson });
    try {
      let res: any = {};
      // 除了mj和niji外的其他模型都按flux方式处理
      if (drawInfo.mode !== 'v' && drawInfo.mode !== 'niji') {
        const { version, prompt, scale, size, image } = drawInfo;
        const km = kmMediaContext.getStore();
        let normalizedOptions: any = {};
        try { normalizedOptions = drawInfo.extend ? JSON.parse(drawInfo.extend) : {}; } catch {}

        // 参考图归一化（字符串 JSON / 单字符串 / 数组 → 字符串数组）
        let imageArray: string[] = [];
        if (image) {
          let raw: any = image;
          if (typeof raw === 'string') {
            try { raw = JSON.parse(raw); } catch { raw = [raw]; }
          }
          if (!Array.isArray(raw)) raw = [raw];
          // 后端兜底过滤：保留 HTTP(S) 公网直链及对应模型支持的 Data URL。
          const supportsDataUrl = isGptImage26Model(String(version || '')) || String(version || '').startsWith('dola-seedream-5-0-');
          const filtered = raw.filter((u: any) => typeof u === 'string' && (
            /^https?:\/\//.test(u) || (isSeedream55(version) && /^data:image\/[a-z0-9.+-]+;base64,/.test(u))
            || (supportsDataUrl && /^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/.test(u))
          ));
          if (filtered.length < raw.length) {
            if (km?.km.upstream === 'qwen-image-2.0') {
              throw new HttpException('千问参考图未上传完成或地址无效，请重新上传', HttpStatus.BAD_REQUEST);
            }
            midjourneyLogger.warn('invalid_image_url_filtered', {
              id: drawInfo.id,
              removed: raw.length - filtered.length,
              raw,
            });
          }
          imageArray = isGptImage26Model(String(version || '')) ? raw : filtered;
        }

        // 构造请求（模型路由 + body 字段）
        const { url: resUrl, headers, body } = await buildImageEditRequestUtil(this.globalConfigService, {
          modelName: version,
          catalogModel: normalizedOptions.catalogModel,
          prompt,
          images: imageArray,
          size: normalizedOptions.resolution || size,
          scale: normalizedOptions.aspectRatio || scale,
          outputFormat: normalizedOptions.outputFormat,
          quality: normalizedOptions.quality,
          width: normalizedOptions.width,
          height: normalizedOptions.height,
          seed: normalizedOptions.seed,
          negativePrompt: normalizedOptions.negativePrompt,
          promptExpansion: normalizedOptions.promptExpansion,
          thinkingMode: normalizedOptions.thinkingMode,
          webSearch: normalizedOptions.webSearch,
          imageSearch: normalizedOptions.imageSearch,
          layerDecomposition: normalizedOptions.layerDecomposition,
          background: normalizedOptions.background,
          optimizePromptMode: normalizedOptions.optimizePromptMode,
          watermark: normalizedOptions.watermark,
          complexity: normalizedOptions.complexity,
          outputCompression: normalizedOptions.outputCompression,
          moderation: normalizedOptions.moderation,
          n: normalizedOptions.n,
          frameCount: normalizedOptions.frameCount,
          frameDurationMs: normalizedOptions.frameDurationMs,
          svg: normalizedOptions.svg,
          safetyIdentifier: normalizedOptions.safetyIdentifier,
          user: normalizedOptions.user,
          stream: normalizedOptions.stream,
          partialImages: normalizedOptions.partialImages,
          mask: normalizedOptions.mask,
          markup: normalizedOptions.markup,
          imageReferences: normalizedOptions.images,
          verifyAcceleratedImages: true,
        });
        if (km) return await sendKmImage(km, body, {
          ...normalizedOptions, prompt, scale: normalizedOptions.aspectRatio || scale, size: normalizedOptions.resolution || size,
        }, this.globalConfigService);
        midjourneyLogger.debug('provider_request', { id: drawInfo.id, provider: version, url: resUrl, body });

        // 执行请求（重试 + 阶梯超时 + keepAlive: false）
        res = { data: await executeImageEditRequestUtil(resUrl, body, headers, version, { logTag: 'sendDrawCommand' }) };
        return res.data;
      } else {
        let key = `${jobData['type']}MjProxyUrl`;

        const mjProxyUrl = await this.globalConfigService.getConfigs([key]);
        key = `${jobData['type']}MjProxyKey`;
        const authorization = await this.globalConfigService.getConfigs([key]);
        const url = `${mjProxyUrl}/mj/submit/imagine`;
        const headers = { 'Mj-Api-Secret': authorization };
        midjourneyLogger.debug('provider_request', { id: drawInfo.id, provider: drawInfo.mode, url, headers });
        // MJ/niji 代理路径同样加重试保护（最多2次，仅瞬态网络错误）
        // TLS失败时 HTTP 未发送，代理服务端未收到数据，重试安全
        const MAX_RETRIES_MJ = 2;
        for (let attempt = 0; attempt <= MAX_RETRIES_MJ; attempt++) {
          try {
            const agent = new https.Agent({ keepAlive: false });
            res = await axios.post(url, payloadJson, { headers, httpsAgent: agent }); // 不设 timeout：MJ代理响应时间不固定，原实现亦无超时
            break;
          } catch (e: any) {
            if (!this.isRetryableNetworkError(e) || attempt === MAX_RETRIES_MJ) throw e;
            const backoff = attempt === 0 ? 2000 : 4000;
            midjourneyLogger.warn('provider_retry', {
              id: drawInfo.id,
              provider: drawInfo.mode,
              attempt: attempt + 1,
              backoffMs: backoff,
              reason: e?.message || e,
            });
            await new Promise((r) => setTimeout(r, backoff));
          }
        }
        this.midjourneyEntity.update({ id: drawInfo.id }, { message_id: res.data.result });
        midjourneyLogger.debug('provider_response', { id: drawInfo.id, provider: drawInfo.mode, url, raw: res.data });
        if (res.data.code != 1 && res.data.code != 22) {
          if (res.data.code == 24) {
            const bannedWord = res.data.properties?.bannedWord || '未知';
            midjourneyLogger.error('provider_failed', new Error(`提示词包含敏感词: ${bannedWord}`), {
              id: drawInfo.id,
              provider: drawInfo.mode,
              code: res.data.code,
              raw: res.data,
            });
            throw new Error(`提示词包含敏感词: ${bannedWord}，请修改后重试。`);
          } else {
            midjourneyLogger.error('provider_failed', new Error(res.data.description || '发送绘画指令失败'), {
              id: drawInfo.id,
              provider: drawInfo.mode,
              code: res.data.code,
              raw: res.data,
            });
            throw new Error(`提交任务失败：${res.data.description}`);
          }
        }
      }

      return res.data.result;
    } catch (error) {
      // 详细的错误日志记录
      midjourneyLogger.error('draw_command_failed', error, { id: drawInfo.id, provider: drawInfo.mode });
      throw error; // 直接抛出错误，包含具体的错误信息
    }
  }

  /* 发送图片动作指令 */
  async sendDrawActions(params, jobData) {
    const customId = jobData['action'];
    const taskId = jobData['taskId'];
    const jsonData = {
      customId,
      taskId: `${taskId}`,
    };
    midjourneyLogger.debug('action_payload', { id: params.id, taskId, payload: jsonData });
    let key = `${params['channelType']}MjProxyUrl`;
    const mjProxyUrl = await this.globalConfigService.getConfigs([key]);
    key = `${params['channelType']}MjProxyKey`;
    const authorization = await this.globalConfigService.getConfigs([key]);
    const url = `${mjProxyUrl}/mj/submit/action`;
    const headers = { 'Mj-Api-Secret': authorization };
    type mjResponse = {
      // 1 提交成功 22 排队中  other 错误
      code: 1 | 22 | number;
      description: string;
      properties: any;
      result: string;
    };
    try {
      if (jobData['maskBase64']) {
        midjourneyLogger.debug('provider_request', { id: params.id, provider: params?.mode, action: 'mask_action', url, headers });
        const res = await axios.post(url, jsonData, { headers });
        const Reprompt = JSON.parse(JSON.stringify(params)).prompt;
        //等待10秒后执行,JSON.stringify(params)['prompt']
        await this.sleep(10000);
        const modalBody = { taskId: res.data.result, maskBase64: jobData['maskBase64'], prompt: Reprompt };
        midjourneyLogger.debug('provider_request', {
          id: params.id,
          provider: params?.mode,
          action: 'mask_modal',
          url: `${mjProxyUrl}/mj/submit/modal`,
          headers,
          body: modalBody,
        });
        const response = await axios.post(
          `${mjProxyUrl}/mj/submit/modal`,
          modalBody,
          { headers },
        );
        const { description } = response.data;
        if (response.data.code != 1 && response.data.code != 22) {
          const errMsg = typeof description == 'string' ? description : JSON.stringify(description) || '局部重绘失败！';
          midjourneyLogger.error('provider_failed', new Error(errMsg), {
            id: params.id,
            provider: params?.mode,
            action: 'mask_modal',
            code: response.data.code,
            raw: response.data,
          });
          throw new Error(errMsg);
        }
        this.midjourneyEntity.update({ id: params.id }, { message_id: response.data.result });
        return response.data.result;
      } else {
        midjourneyLogger.debug('provider_request', { id: params.id, provider: params?.mode, action: 'action', url, headers, body: jsonData });
        const res = await axios.post<mjResponse>(url, jsonData, { headers });
        // 请求体
        const { description } = res.data;
        if (res.data.code != 1 && res.data.code != 22) {
          const errMsg = typeof description == 'string' ? description : JSON.stringify(description);
          midjourneyLogger.error('provider_failed', new Error(errMsg), {
            id: params.id,
            provider: params?.mode,
            action: 'action',
            code: res.data.code,
            raw: res.data,
          });
          throw new Error(errMsg);
        }
        this.midjourneyEntity.update({ id: params.id }, { message_id: res.data.result });
        return res.data.result;
      }
    } catch (error) {
      const erroMsg = `对图片操作失败: ${error.message || error.toString()}`;
      midjourneyLogger.error('action_failed', error, { id: params.id, taskId, provider: params?.mode });
      throw new Error(erroMsg);
    }
  }

  /* 发送混图指令 */
  async sendDrawBlend(params, jobData) {
    const base64Array = jobData['base64Array'];
    const type = jobData['type'].toUpperCase();
    const jsonData = {
      base64Array,
      botType: 'MID_JOURNEY',
      dimensions: 'SQUARE',
      // accountFilter: {
      //   channelId: '',
      //   instanceId: '',
      //   modes: [type],
      //   remark: '',
      // },
    };
    let key = `${jobData['type']}MjProxyUrl`;
    const mjProxyUrl = await this.globalConfigService.getConfigs([key]);
    key = `${jobData['type']}MjProxyKey`;
    const authorization = await this.globalConfigService.getConfigs([key]);
    const url = `${mjProxyUrl}/mj/submit/blend`;
    const headers = { 'Mj-Api-Secret': authorization };
    try {
      midjourneyLogger.debug('provider_request', { id: params.id, provider: params?.mode, action: 'blend', url, headers });
      const res = await axios.post(url, jsonData, { headers });
      if (res.data.code != 1 && res.data.code != 22) {
        midjourneyLogger.error('provider_failed', new Error(res.data.description || '发送混图指令失败'), {
          id: params.id,
          provider: params?.mode,
          action: 'blend',
          code: res.data.code,
          raw: res.data,
        });
        throw new Error(`提交任务失败：${res.data.description}`);
      }
      this.midjourneyEntity.update({ id: params.id }, { message_id: res.data.result });
      return res.data.result;
    } catch (error) {
      const errorMsg = `混图指令失败 ${error.message || error}`;
      midjourneyLogger.error('blend_failed', error, { id: params.id, provider: params?.mode });
      throw new Error(errorMsg);
    }
  }

  /* 发送换脸指令 */
  async sendDrawSwap(params, jobData) {
    const { sourceBase64, targetBase64 } = jobData;
    const type = jobData['type'].toUpperCase();
    const jsonData = {
      sourceBase64,
      targetBase64,
      // accountFilter: {
      //   channelId: '',
      //   instanceId: '',
      //   modes: [type],
      //   remark: '',
      // },
    };
    let key = `${jobData['type']}MjProxyUrl`;
    const mjProxyUrl = await this.globalConfigService.getConfigs([key]);
    key = `${jobData['type']}MjProxyKey`;
    const authorization = await this.globalConfigService.getConfigs([key]);
    midjourneyLogger.debug('swap_payload', { id: params.id, payload: jsonData });
    const url = `${mjProxyUrl}/mj/insight-face/swap`;
    const headers = { 'Mj-Api-Secret': authorization };
    try {
      midjourneyLogger.debug('provider_request', { id: params.id, provider: params?.mode, action: 'swap', url, headers });
      const res = await axios.post(url, jsonData, { headers });
      if (res.data.code != 1 && res.data.code != 22) {
        midjourneyLogger.error('provider_failed', new Error(res.data.description || '发送换脸指令失败'), {
          id: params.id,
          provider: params?.mode,
          action: 'swap',
          code: res.data.code,
          raw: res.data,
        });
        throw new Error(`提交任务失败：${res.data.description}`);
      }
      this.midjourneyEntity.update({ id: params.id }, { message_id: res.data.result });
      return res.data.result;
    } catch (error) {
      const erorMsg = `换脸指令失败 ${error.message || error}`;
      midjourneyLogger.error('swap_failed', error, { id: params.id, provider: params?.mode });
      throw new Error(erorMsg);
    }
  }

  /* 发送咒语解析指令 */
  async sendDrawDescribe(params, jobData) {
    const { base64 } = jobData;
    const type = jobData['type'].toUpperCase();
    const jsonData = {
      base64,
      // accountFilter: {
      //   channelId: '',
      //   instanceId: '',
      //   modes: [type],
      //   remark: '',
      // },
    };
    let key = `${jobData['type']}MjProxyUrl`;
    const mjProxyUrl = await this.globalConfigService.getConfigs([key]);
    key = `${jobData['type']}MjProxyKey`;
    const authorization = await this.globalConfigService.getConfigs([key]);
    const url = `${mjProxyUrl}/mj/submit/describe`;
    const headers = { 'Mj-Api-Secret': authorization };
    try {
      midjourneyLogger.debug('provider_request', { id: params.id, provider: params?.mode, action: 'describe', url, headers });
      const res = await axios.post(url, jsonData, { headers });
      if (res.data.code != 1 && res.data.code != 22) {
        midjourneyLogger.error('provider_failed', new Error(res.data.description || '发送咒语解析指令失败'), {
          id: params.id,
          provider: params?.mode,
          action: 'describe',
          code: res.data.code,
          raw: res.data,
        });
        throw new Error(`提交任务失败：${res.data.description}`);
      }
      this.midjourneyEntity.update({ id: params.id }, { message_id: res.data.result });
      return res.data.result;
    } catch (error) {
      const errorMsg = `咒语解析指令失败 ${error.message || error}`;
      midjourneyLogger.error('describe_failed', error, { id: params.id, provider: params?.mode });
      throw new Error(errorMsg);
    }
  }

  /* 轮询比对绘画结果 */
  async pollComparisonResultDraw(message_id: any, jobData) {
    midjourneyLogger.log('poll_started', { messageId: message_id, id: jobData?.id, type: jobData?.type });
    const drawInfo = await this.midjourneyEntity.findOne({ where: { message_id: message_id } });
    const startTime = Date.now();
    const INTERVAL_BEFORE_90S = 10000; // 0s-90s之间每十秒查一次
    const INTERVAL_AFTER_90S = 30000; // 90s之后每30秒查一次
    const timeout = resolveImageTaskTimeoutMs(await this.globalConfigService.getConfigs(['mjTimeoutMs']));
    const TIMEOUT = timeout;
    let pollingCount = 0; // 记录轮询次数
    let drawRes = null;
    let isMatchSuccessful = false;
    try {
      while (!isMatchSuccessful && Date.now() - startTime < TIMEOUT) {
        let interval: number;
        if (Date.now() - startTime < 90000) {
          interval = INTERVAL_BEFORE_90S;
        } else {
          interval = INTERVAL_AFTER_90S;
        }
        await this.sleep(interval);
        midjourneyLogger.debug('poll_tick', { messageId: message_id, id: jobData?.id, pollCount: pollingCount + 1 });
        drawRes = await this.getMessage(message_id, jobData);
        if (drawRes && drawRes.status !== 'FAILURE') {
          const progress =
            drawRes.progress !== null && drawRes.progress !== '' && drawRes.progress !== undefined && typeof drawRes.progress === 'string'
              ? parseFloat(drawRes.progress.replace('%', ''))
              : 0;
          let myProgress = drawRes.progress;
          if (myProgress) {
            myProgress = myProgress.replace('%', '');
            myProgress = isNaN(myProgress) ? 0 : myProgress;
          }
          const mjProxyImgUrl = await this.globalConfigService.getConfigs(['mjProxyImgUrl']);
          const mjProxyImgUrlStatus = await this.globalConfigService.getConfigs(['mjProxyImgUrlStatus']);

          // 处理多张图片的代理URL替换
          if (mjProxyImgUrlStatus == '1') {
            // 处理单张图片（向后兼容）
            if (drawRes.imageUrl) {
              drawRes.imageUrl = drawRes.imageUrl.replace('https://cdn.discordapp.com', mjProxyImgUrl);
              midjourneyLogger.debug('proxy_image_url_replaced', { messageId: message_id, proxy: mjProxyImgUrl, imageUrl: drawRes.imageUrl });
            }

            // 处理多张图片
            if (drawRes.imageUrls && Array.isArray(drawRes.imageUrls)) {
              drawRes.imageUrls = drawRes.imageUrls.map((imgObj) => {
                const url = imgObj.url || imgObj;
                const newUrl = url.replace('https://cdn.discordapp.com', mjProxyImgUrl);
                return typeof imgObj === 'string' ? newUrl : { ...imgObj, url: newUrl };
              });
              midjourneyLogger.debug('proxy_image_urls_replaced', { messageId: message_id, proxy: mjProxyImgUrl, count: drawRes.imageUrls.length });
            }
          }

          midjourneyLogger.debug('poll_response', { messageId: message_id, id: jobData?.id, pollCount: pollingCount + 1, progress, status: drawRes?.status });
          this.midjourneyEntity.update({ message_id: message_id }, { messageInfo: JSON.stringify(drawRes) });
          /* TODO 实时去改变db记录当前解结果  更多信息是否存储 待考虑 */
          await this.midjourneyEntity.update({ message_id: message_id }, { progress: progress ? (isNaN(progress) ? myProgress : progress) : 0 });
        }
        /* 比对是否绘制完成 */
        isMatchSuccessful = drawRes.status === 'FAILURE' || drawRes.status === 'SUCCESS';
        pollingCount++;
      }
      if (!drawRes || drawRes.status === 'FAILURE') {
        midjourneyLogger.error('provider_failed', new Error(drawRes?.failReason || drawRes?.partnerTaskInfo?.comment || '图片生成失败'), {
          id: jobData?.id,
          messageId: message_id,
          pollCount: pollingCount + 1,
          provider: jobData?.type,
          status: drawRes?.status,
          raw: drawRes,
        });
        await this.updateDrawStatus({ message_id: message_id }, { status: MidjourneyStatusEnum.DRAWTIMEOUT });
        // drawFailed 已移至 draw() catch 统一处理，避免重复调用
        // 优先读取详细失败原因：failReason > partnerTaskInfo.comment > 兜底
        // 注意：description 是提交时的描述（如"提交成功"），不是失败原因，不应使用
        const failureReason =
          drawRes?.failReason ||
          drawRes?.partnerTaskInfo?.comment ||
          '图片生成失败，请稍后重试';
        throw new Error(failureReason);
      }
      const endTime = Date.now();
      return { ...drawRes, durationSpent: Math.floor((endTime - startTime) / 1000) };
    } catch (error) {
      throw new Error(this.extractErrorMessage(error));
    }
  }

  /* 获取Mj参数 */
  async getMjDefaultParams() {
    const configs = await this.globalConfigService.getConfigs([
      'mjId',
      'mjApplicationId',
      'mjGuildId',
      'mjChannelId',
      'mjSessionId',
      'mjVersion',
      'mjAuthorization',
      'mjRateLimit',
      'fastMjProxyUrl',
      'fastMjProxyKey',
      'relaxMjProxyUrl',
      'relaxMjProxyKey',
    ]);
    const params = {
      application_id: configs.mjApplicationId,
      guild_id: configs.mjGuildId,
      channel_id: configs.mjChannelId,
      session_id: configs.mjSessionId,
      version: configs.mjVersion,
      id: configs.mjId,
      authorization: configs.mjAuthorization,
      mjRateLimit: configs.mjRateLimit,
      mjProxy: configs.mjProxy || 0,
    };
    return params;
  }

  async getMessage(messageId, jobData) {
    try {
      if (messageId === null) {
        await this.updateDrawStatus({ message_id: messageId }, { status: MidjourneyStatusEnum.DRAWTIMEOUT });
        // drawFailed 已移至 draw() catch 统一处理，避免重复调用
        throw new HttpException('绘画失败，请稍后再试！', HttpStatus.BAD_REQUEST);
      }
      const res = await this.midjourneyEntity.findOne({ where: { message_id: messageId }, select: { channelType: true } });
      if (isUndefined(jobData['type']) || jobData['type'] === null || jobData.length == 0) {
        jobData['type'] = res?.channelType || 'fast'; // Default to 'fast' if not found
      }

      let key = `${jobData['type']}MjProxyUrl`;
      const mjProxyUrl = await this.globalConfigService.getConfigs([key]);
      if (!mjProxyUrl) {
        midjourneyLogger.error('config_missing', new Error(`Configuration missing for key: ${key}`), { key, type: jobData['type'] });
        throw new Error(`Configuration missing for key: ${key}`);
      }
      let url = `${mjProxyUrl}/mj/task/${messageId}/fetch`;
      if (jobData.length === 0) {
        url = `${mjProxyUrl}/mj/task/${messageId}/image-seed`;
      }
      key = `${jobData['type']}MjProxyKey`;
      const authorization = await this.globalConfigService.getConfigs([key]);
      const headers = { 'Mj-Api-Secret': authorization };
      const response = await axios.get(url, { headers });
      if (response.data.description === 'success' && jobData.length === 0) {
        await this.midjourneyEntity.update({ message_id: messageId }, { seed_id: response.data.result });
      }
      return response.data;
    } catch (error) {
      midjourneyLogger.warn('get_message_failed_using_cache', {
        messageId,
        type: jobData?.type,
        reason: error?.message || error,
        raw: error?.response?.data,
      });
      try {
        const local = await this.midjourneyEntity.findOne({ where: { message_id: messageId }, select: { messageInfo: true, fileInfo: true } });
        if (local) {
          let info: any = {};
          try {
            info = local.messageInfo ? JSON.parse(local.messageInfo) : {};
          } catch { }
          // 如果本地 messageInfo 不可用，尝试从 fileInfo 构造一个成功结果
          if ((!info || Object.keys(info).length === 0) && local.fileInfo) {
            let fi: any = {};
            try {
              fi = typeof local.fileInfo === 'string' ? JSON.parse(local.fileInfo) : local.fileInfo;
            } catch { }
            if (fi && (fi.cosUrl || (fi.images && fi.images.length))) {
              const imageUrl = fi.cosUrl || (fi.images && fi.images[0]?.cosUrl) || '';
              const imageUrls = fi.images ? fi.images.map((i: any) => ({ ...i, url: i.cosUrl || i.originalUrl })) : [];
              return { status: 'SUCCESS', progress: '100%', imageUrl, imageUrls, images: imageUrls, layers: fi.layers || [], usage: fi.usage, svg_usage: fi.svg_usage };
            }
          }
          if (info && Object.keys(info).length > 0) {
            return info;
          }
        }
      } catch { }
      // 最后回退为空对象，避免上游抛错
      return { status: 'UNKNOWN', progress: '0%' };
    }
  }

  async getRecordById(id: number) {
    try {
      const d = await this.midjourneyEntity.findOne({ where: { id } });
      if (!d) return d;
      let fileInfo: any = {};
      try { fileInfo = typeof d.fileInfo === 'string' ? JSON.parse(d.fileInfo) : d.fileInfo || {}; } catch {}
      const images = Array.isArray(fileInfo?.images) ? fileInfo.images.map(item => ({ ...item, url: item.cosUrl || item.url || item.originalUrl })) : [];
      return { ...d, images, layers: fileInfo?.layers || [], usage: fileInfo?.usage, svg_usage: fileInfo?.svg_usage };
    } catch (error) {
      return null;
    }
  }

  /* 去除字符串表情 防止低版本数据库存入失败 */
  removeEmoji(str) {
    const regex = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
    return str.replace(regex, '');
  }

  /* 绑定jobId到绘画记录 */
  async bindJobId(id, jobId) {
    await this.midjourneyEntity.update({ id }, { jobId });
  }

  /* 获取我的绘制列表 */
  async getDrawList(req: Request, params) {
    try {
      const { page = 1, size = 30 } = params;
      const [rows, count] = await this.midjourneyEntity.findAndCount({
        where: { userId: req.user.id, isDelete: 0 },
        order: { id: 'DESC' },
        take: size,
        skip: (page - 1) * size,
      });
      const mjProxyImgUrl = await this.globalConfigService.getConfigs(['mjProxyImgUrl']);
      rows.forEach((item: any) => {
        try {
          const { extend, isSaveImg, fileInfo, mode } = item;
          const originUrl = JSON.parse(extend)?.imageUrl;
          item.fileInfo = JSON.parse(fileInfo);
          const needHide = (mode === 'v' || mode === 'niji') && !!isSaveImg;
          const hasStored =
            item.fileInfo && (item.fileInfo.cosUrl || (item.fileInfo.images && item.fileInfo.images.some((img: any) => !!img.cosUrl)));
          let imageUrls = [];
          if (item.fileInfo.images && Array.isArray(item.fileInfo.images)) {
            imageUrls = item.fileInfo.images.map((img) => ({ ...img, url: img.cosUrl || (needHide ? '' : img.originalUrl || '') })).filter((i) => !!i.url);
          } else if (item.fileInfo.cosUrl) {
            imageUrls = [{ url: item.fileInfo.cosUrl }];
          } else if (!needHide && originUrl) {
            imageUrls = [{ url: originUrl }];
          }
          item.imageUrls = imageUrls;
          item.images = imageUrls;
          item.layers = item.fileInfo.layers || [];
          item.usage = item.fileInfo.usage;
          item.svg_usage = item.fileInfo.svg_usage;
          item.isGroup = JSON.parse(extend)?.components?.[0]?.components?.[0]?.label === 'U1';
          item.originUrl = needHide && !hasStored ? '' : originUrl;
          item.messageInfo = JSON.parse(item.messageInfo);
        } catch (error) { }
      });
      const countQueue = await this.midjourneyEntity.count({ where: { isDelete: 0, status: In([1, 2]) } });
      const data: any = { rows: formatCreateOrUpdateDate(rows), count, countQueue };
      return data;
    } catch (error) {
      throw new HttpException('获取我得绘制列表失败', HttpStatus.BAD_REQUEST);
    }
  }

  /* 格式化fileinfo  对于不同平台的图片进行压缩 */
  formatFileInfo(fileInfo, isSaveImg, mjProxyImgUrl, originUrl) {
    if (!fileInfo) return {};
    let parseFileInfo: any = null;
    try {
      parseFileInfo = JSON.parse(fileInfo);
    } catch (error) {
      parseFileInfo = null;
    }
    if (!parseFileInfo) return;
    const { url, filename, size, cosUrl, width, height } = parseFileInfo;
    const targetSize = 310; // 目标宽度或高度

    // TODO判断逻辑有误 腾讯云会导致也判断为 chevereto  更换判断规则
    const imgType = cosUrl.includes('cos') ? 'tencent' : cosUrl.includes('oss') ? 'ali' : 'chevereto';
    let compress;
    let thumbImg;
    if (imgType === 'tencent') {
      const ratio = width / height;
      const targetHeight = Math.round(targetSize / ratio); // 计算目标高度
      thumbImg = cosUrl + `?imageView2/1/w/${targetSize}/h/${targetHeight}/q/55`;
    }
    if (imgType === 'ali') {
      const ratio = height / width;
      const targetWidth = Math.round(targetSize / ratio); // 计算目标宽度
      thumbImg = cosUrl + `?x-oss-process=image/resize,w_${targetWidth}`;
    }
    if (imgType === 'chevereto') {
      thumbImg = cosUrl.replace(/\.png$/, '.md.png');
    }
    parseFileInfo.thumbImg = thumbImg;
    /* 如果配置了不存储图片 则 isSaceImg 为false的则需要使用反代地址拼接 */
    if (!isSaveImg) {
      const proxyImgUrl = `${mjProxyImgUrl}/mj/pipe?url=${originUrl}`;
      parseFileInfo.thumbImg = proxyImgUrl;
      parseFileInfo.cosUrl = proxyImgUrl;
    }
    return parseFileInfo;
  }

  /* 删除图片 */
  async deleteDraw(id: number, req: Request) {
    const d = await this.midjourneyEntity.findOne({ where: { id, userId: req.user.id, isDelete: 0 } });
    if (!d) {
      throw new HttpException('当前图片不存在！', HttpStatus.BAD_REQUEST);
    }
    const res = await this.midjourneyEntity.update({ id }, { isDelete: 1 });
    if (res.affected > 0) {
      return '删除成功！';
    } else {
      throw new HttpException('删除失败！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 队列回调绘图失败时候 - 使用精确退费方案 */
  async drawFailed(jobData, errorMsg?: string) {
    const { id, userId } = jobData;

    // 幂等性检查：如果任务已经是失败或成功状态，则跳过退费，防止重复退费
    const existingRecord = await this.midjourneyEntity.findOne({ where: { id }, select: { status: true } });
    if (existingRecord && (existingRecord.status === 5 || existingRecord.status === 3)) {
      midjourneyLogger.warn('refund_skipped_terminal_status', { id, userId, status: existingRecord.status });
      return;
    }

    // 精确退费：基于扣费流水查询实际扣除金额并原样退回
    try {
      const refundAmount = await this.userBalanceService.refundByRelatedId(userId, 'mj_' + id);
      if (refundAmount > 0) {
        midjourneyLogger.log('refund_completed', { id, userId, amount: refundAmount });
      } else {
        midjourneyLogger.warn('refund_skipped_no_transaction', { id, userId });
      }
    } catch (refundErr) {
      midjourneyLogger.error('refund_failed', refundErr, { id, userId });
    }

    // 更新绘制记录状态为失败
    let failedReason = errorMsg || '哎呀，AI 画师开小差了~\n由于当前使用模型的小伙伴太多，上游服务出现拥堵，您的作品未能成功生成。我们已自动为您全额退还了本次消耗的算力，请您稍后重新尝试。';

    // 确保failedReason是字符串类型，避免replace方法报错
    if (typeof failedReason !== 'string') {
      failedReason = String(failedReason);
    }

    midjourneyLogger.error('failed', new Error(failedReason), { id, userId });
    // 使用参数化查询避免SQL注入，对特殊字符进行安全处理
    const sanitizedFailedReason = failedReason.replace(/'/g, "''").substring(0, 500); // 转义单引号并限制长度
    await this.midjourneyEntity.update(
      { id },
      {
        status: 5,
        failedReason: sanitizedFailedReason,
      },
    );
  }

  /* 获取绘画列表  */
  async getList(params: GetListDto) {
    const page = Math.max(1, Math.trunc(Number(params.page) || 1));
    const size = Math.min(999, Math.max(1, Math.trunc(Number(params.size) || 20)));
    const where = { rec: 1, status: 3, isDelete: 0 };
    if (params.category_id) Object.assign(where, { category_id: params.category_id });
    if (params.userId) Object.assign(where, { userId: params.userId });
    const [records, count] = await this.midjourneyEntity.findAndCount({
      where, order: { id: 'DESC' }, skip: (page - 1) * size, take: size,
      select: { id: true, createdAt: true, prompt: true, fullPrompt: true, rec: true, category_id: true, fileInfo: true, extend: true, isSaveImg: true },
    });
    const proxy = await this.globalConfigService.getConfigs(['mjProxyImgUrl']);
    const rows = records.map(record => {
      let originUrl = '';
      try { originUrl = JSON.parse(record.extend || '{}')?.attachments?.[0]?.url || ''; } catch {}
      const file = this.formatFileInfo(record.fileInfo, record.isSaveImg, proxy, originUrl);
      return { id: record.id, createdAt: record.createdAt, prompt: record.prompt, fullPrompt: record.fullPrompt,
        rec: record.rec, category_id: record.category_id, originUrl,
        fileInfo: { cosUrl: file?.cosUrl, images: Array.isArray(file?.images) ? file.images.map(img => ({ cosUrl: img.cosUrl, url: img.url })) : [] } };
    });
    return { rows, count };
  }

  async getFullPrompt(id: number) {
    const recordId = Number(id);
    if (!Number.isSafeInteger(recordId) || recordId <= 0) return '';
    const record = await this.midjourneyEntity.findOne({ where: { id: recordId, rec: 1, status: 3, isDelete: 0 }, select: { fullPrompt: true } });
    return record?.fullPrompt || '';
  }

  async requireActiveDraw(req: Request, target: { id: number } | { message_id: string }) {
    const session = req.user as { id: number; exp?: number };
    if (!session?.exp || session.exp * 1000 <= Date.now()) throw new HttpException('登录已过期', HttpStatus.UNAUTHORIZED);
    await this.redisCacheService.checkTokenAuth(req.headers.authorization?.slice('Bearer '.length), { user: { id: session.id } });
    return this.requireReadableDraw(session.id, target);
  }

  async requireReadableDraw(userId: number, target: { id: number } | { message_id: string }) {
    if (!Number.isSafeInteger(userId) || userId <= 0 ||
        ('id' in target ? !Number.isSafeInteger(target.id) || target.id <= 0 : !target.message_id || target.message_id.length > 256)) {
      throw new HttpException('任务不可用', HttpStatus.NOT_FOUND);
    }
    const draw = await this.midjourneyEntity.findOne({ where: { ...target, isDelete: 0 } });
    if (!draw) throw new HttpException('任务不可用', HttpStatus.NOT_FOUND);
    if (Number(draw.userId) !== userId) {
      if (!draw.canvasId || !this.canvasAccess) throw new HttpException('任务不可用', HttpStatus.NOT_FOUND);
      await this.canvasAccess.requireCanvasMember(userId, draw.canvasId);
    }
    return draw;
  }

  /* 管理端获取绘画列表 */
  async getAdminDrawList(req: Request, params: GetListDto) {
    try {
      const { page = 1, size = 10, rec, userId, status } = params;
      const where = { isDelete: 0 };
      rec && Object.assign(where, { rec });
      userId && Object.assign(where, { userId });
      status && Object.assign(where, { status });
      const [rows, count] = await this.midjourneyEntity.findAndCount({
        where,
        order: { id: 'DESC' },
        take: size,
        skip: (page - 1) * size,
      });

      const userIds = rows.map((item: any) => item.userId).filter((id) => id < 100000);
      const userInfos = await this.userEntity.find({
        where: { id: In(userIds) },
        select: { id: true, username: true, avatar: true, email: true },
      });
      rows.forEach((item: any) => {
        item.userInfo = userInfos.find((user) => user.id === item.userId);
      });
      const mjProxyImgUrl = await this.globalConfigService.getConfigs(['mjProxyImgUrl']);
      rows.forEach((item: any) => {
        try {
          const { extend, isSaveImg, fileInfo, mode } = item;
          const originUrl = JSON.parse(extend)?.imageUrl;
          item.fileInfo = JSON.parse(fileInfo);
          const needHide = (mode === 'v' || mode === 'niji') && !!isSaveImg;
          const hasStored =
            item.fileInfo && (item.fileInfo.cosUrl || (item.fileInfo.images && item.fileInfo.images.some((img: any) => !!img.cosUrl)));
          item.images = item.fileInfo?.images || [];
          item.layers = item.fileInfo?.layers || [];
          item.usage = item.fileInfo?.usage;
        item.svg_usage = item.fileInfo?.svg_usage;
          item.isGroup = JSON.parse(extend)?.components?.[0]?.components?.[0]?.label === 'U1';
          item.originUrl = needHide && !hasStored ? '' : originUrl;
          item.messageInfo = JSON.parse(item.messageInfo);
        } catch (error) { }
      });
      if (req.user.role !== 'super') {
        rows.forEach((item: any) => {
          if (item.userInfo && item.userInfo.email) {
            item.userInfo.email = item.userInfo.email.replace(/(.{2}).+(.{2}@.+)/, '$1****$2');
          }
        });
      }
      return { rows, count };
    } catch (error) {
      throw new HttpException('查询失败！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 推荐与取消推荐图片 */
  async recDraw(params) {
    const { id } = params;
    const draw = await this.midjourneyEntity.findOne({ where: { id, status: 3, isDelete: 0 } });
    if (!draw) {
      throw new HttpException('当前图片不存在！', HttpStatus.BAD_REQUEST);
    }
    const { rec } = draw;
    const res = await this.midjourneyEntity.update({ id }, { rec: rec === 1 ? 0 : 1 });
    if (res.affected > 0) {
      return '操作成功！';
    }
  }

  /* 推荐与取消推荐图片 */
  async categoryDraw(params) {
    const { id, category_id } = params;
    const draw = await this.midjourneyEntity.findOne({ where: { id, status: 3, isDelete: 0 } });
    if (!draw) {
      throw new HttpException('当前图片不存在！', HttpStatus.BAD_REQUEST);
    }
    const res = await this.midjourneyEntity.update({ id }, { category_id });
    if (res.affected > 0) {
      return '操作成功！';
    }
  }

  /* 清空数据库的队列 */
  async cleanQueue() {
    try {
      await this.midjourneyEntity.update({ status: 2 }, { status: 4 });
    } catch (error) {
      midjourneyLogger.error('clean_queue_failed', error);
    }
  }

  /* 删除记录 */
  async delLog(req: Request, body) {
    const { id } = body;
    if (!id) {
      throw new HttpException('非法操作！', HttpStatus.BAD_REQUEST);
    }
    const res = await this.midjourneyEntity.delete({ id });
    if (res.affected > 0) {
      return '删除记录成功！';
    } else {
      throw new HttpException('删除记录失败！', HttpStatus.BAD_REQUEST);
    }
  }

  async setPrompt(req: Request, body) {
    try {
      const { prompt, status, isCarryParams, title, order, id, aspect } = body;
      if (id) {
        return await this.mjPromptsEntity.update({ id }, { prompt, status, isCarryParams, order, aspect });
      } else {
        return await this.mjPromptsEntity.save({ prompt, status, isCarryParams, title, order, aspect });
      }
    } catch (error) {
      midjourneyLogger.error('set_prompt_failed', error);
    }
  }

  async delPrompt(req: Request, body) {
    const { id } = body;
    if (!id) {
      throw new HttpException('非法操作！', HttpStatus.BAD_REQUEST);
    }
    return await this.mjPromptsEntity.delete({ id });
  }

  async queryPrompt() {
    return await this.mjPromptsEntity.find({
      order: { order: 'DESC' },
    });
  }

  async proxyImg(params) {
    const { url } = params;
    if (!url) return;
    return (await downloadPublicImage(url)).toString('base64');
  }

  /*
   * @description: 重命名图片名
   * @param {*} fileInfo
   * @param {*} isSaveImg
   * @param {*} mjProxyImgUrl
   * @param {*} originUrl
   * @return {*}
   */
  generateRandomFileName(extension: string) {
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const extensionWithDot = extension.startsWith('.') ? extension : `.${extension}`;
    let randomFileName = '';

    for (let i = 0; i < 10; i++) {
      randomFileName += characters.charAt(Math.floor(Math.random() * characters.length));
    }

    return `${randomFileName}${extensionWithDot}`;
  }
}
