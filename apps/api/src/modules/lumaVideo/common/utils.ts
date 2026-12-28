import { kmMediaContext } from '../../auth/km-models';
import { kmSeedanceInput, kmSeedancePayload, unwrapSeedanceResponse } from './km-seedance';
import { GlobalConfigService } from '@/modules/globalConfig/globalConfig.service';
import { baseRequest } from '@/common/utils/baseRequest';
import { HttpException, HttpStatus } from '@nestjs/common';
import { createSafeLogger } from '@/common/utils/safeLogger';
import { randomUUID } from 'crypto';
import { isSeedance20Model, isSeedance25Model, resolveSeedanceUpstreamModel } from './seedanceModel';
import { buildSeedance25Payload, normalizeSeedance25Request, SeedanceVideoRequest } from './seedance25Request';
import { buildSeedance20Payload, normalizeSeedance20Request } from './seedance20Request';
import { seedanceCreatedAt } from './seedanceDraft';
import { buildSeedanceNativePayload } from './seedanceRequest';

const videoProviderLogger = createSafeLogger('VideoProvider');

function bearerAuthorization(token: string): string {
  const trimmed = String(token || '').trim();
  return /^Bearer\s+/i.test(trimmed) ? trimmed : `Bearer ${trimmed}`;
}

function firstDefined(source: any, paths: string[]): any {
  for (const path of paths) {
    const value = path.split('.').reduce((current, key) => current?.[key], source);
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

export default class Utils {
  /**
   * @description:提交任务
   */
  static async generationsTask(GlobalConfigService: GlobalConfigService, data: lumaVideo.lumaBody) {
    const url = await this.getLumaUrl(GlobalConfigService, '/luma/generations');
    videoProviderLogger.debug(`[Luma创建视频] 请求URL: ${url}`, 'generationsTask');
    videoProviderLogger.debug(`[Luma创建视频] 请求Body: ${JSON.stringify(data)}`, 'generationsTask');
    const resp = await baseRequest<lumaVideo.lumaRsponse>({
      url,
      method: 'POST',
      data,
    });
    videoProviderLogger.debug(`[Luma创建视频] 响应: ${JSON.stringify(resp)}`, 'generationsTask');
    let taskInfo: lumaVideo.lumaRsponse;
    if (Array.isArray(resp)) {
      taskInfo = resp[0];
    } else {
      taskInfo = resp;
    }
    return taskInfo;
  }
  /**
   * @description:查询任务状态
   */
  static async getLumaTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string) {
    const url = await this.getLumaUrl(GlobalConfigService, `/luma/generations/${taskId}`);
    const resp = await baseRequest<lumaVideo.lumaRsponse>({
      url,
      timeout: 1000 * 10,
    });
    let taskInfo: lumaVideo.lumaRsponse;
    if (Array.isArray(resp)) {
      taskInfo = resp[0];
    } else {
      taskInfo = resp;
    }
    videoProviderLogger.debug(`getLumaTaskInfo: url:${url} taskInfo:${JSON.stringify(taskInfo)}`);
    return taskInfo;
  }

  // other平台的提交任务方法
  static async generationsTaskOther(GlobalConfigService: GlobalConfigService, data: lumaVideo.lumaBody, loumaPlatform: lumaVideo.lumaPlatform) {
    let lumaUrl = '';
    switch (loumaPlatform) {
      case 'lumaGPTNB':
        lumaUrl = `/luma-vip/luma/v1/generations`;
        break;
      case 'lumaYiFeng':
      case 'lumaGo':
      case 'lumaOther':
      default:
        lumaUrl = '/luma/generations';
        break;
    }

    const url = await this.getLumaUrl(GlobalConfigService, lumaUrl);
    const Authorization = ((await GlobalConfigService.getConfigs(['lumaToken'])) as string).trim();
    if (!Authorization) {
      throw new HttpException('lumaToken不存在', HttpStatus.BAD_REQUEST);
    }
    videoProviderLogger.debug(`[LumaOther创建视频] 请求URL: ${url}`, 'generationsTaskOther');
    videoProviderLogger.debug(`[LumaOther创建视频] 请求Body: ${JSON.stringify(data)}`, 'generationsTaskOther');
    try {
      const resp = await baseRequest<lumaVideo.OtherResponse>({
        url,
        method: 'POST',
        data,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Authorization,
        },
      });
      videoProviderLogger.debug(`[LumaOther创建视频] 响应: ${JSON.stringify(resp)}`, 'generationsTaskOther');
      let taskInfo: lumaVideo.OtherResponse;
      if (Array.isArray(resp)) {
        taskInfo = resp[0];
      } else {
        taskInfo = resp;
      }
      return taskInfo;
    } catch (error) {
      throw new HttpException(error.message, HttpStatus.BAD_REQUEST);
    }
  }

  // other平台的查询任务详情方法
  static async getLumaTaskInfoOther(GlobalConfigService: GlobalConfigService, params: lumaVideo.lumaOtherQuery) {
    const { loumaPlatform } = params;
    let lumaUrl = '';
    // loumaPlatform == 'lumaGo' && (lumaUrl = `/luma/generations/${params.id}`);
    // loumaPlatform == 'lumaYiFeng' && (lumaUrl = `/luma/generations/${params.server_id}`);
    // (loumaPlatform == 'lumaGPTNB' || loumaPlatform == 'lumaOther') && (lumaUrl = `/luma/v1/task`);

    switch (loumaPlatform) {
      case 'lumaGo':
        lumaUrl = `/luma/generations/${params.id}`;
        break;
      case 'lumaBlt':
      case 'lumaYiFeng':
        lumaUrl = `/luma/generations/${params.server_id}`;
        break;
      case 'lumaGPTNB':
        lumaUrl = `/luma/v1/task`;
        break;
      default:
      case 'lumaOther':
        lumaUrl = `/luma/generations/${params.server_id}`;
        break;
    }

    const url = await this.getLumaUrl(GlobalConfigService, lumaUrl);
    const Authorization = ((await GlobalConfigService.getConfigs(['lumaToken'])) as string).trim();
    if (!Authorization) {
      throw new Error('lumaToken不存在');
    }

    if (loumaPlatform == 'lumaYiFeng') {
      params = {} as any;
    }

    videoProviderLogger.debug(`[LumaOther查询任务] 请求URL: ${url}`, 'getLumaTaskInfoOther');
    videoProviderLogger.debug(`[LumaOther查询任务] 请求Params: ${JSON.stringify(params)}`, 'getLumaTaskInfoOther');
    const resp = await baseRequest<lumaVideo.lumaRsponse>({
      url,
      timeout: 1000 * 10,
      params,
      headers: { Authorization },
    });
    videoProviderLogger.debug(`[LumaOther查询任务] 响应: ${JSON.stringify(resp)}`, 'getLumaTaskInfoOther');
    let taskInfo: lumaVideo.lumaRsponse;
    if (Array.isArray(resp)) {
      taskInfo = resp[0] as lumaVideo.lumaRsponse;
    } else {
      taskInfo = resp;
    }
    return taskInfo;
  }

  // 延长视频
  static async extendVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.lumaExtendBody, loumaPlatform: lumaVideo.lumaPlatform) {
    let lumaUrl = '';
    (loumaPlatform == 'lumaOther' || loumaPlatform == 'lumaGo') && (lumaUrl = '/luma-vip/luma/v1/generations');

    if (loumaPlatform == 'lumaYiFeng') {
      if (!data.task_id) {
        throw new HttpException('延长视频task_id不存在!', HttpStatus.BAD_REQUEST);
      }
      lumaUrl = `/luma/generations/${data.task_id}/extend`;
    }

    const url = await this.getLumaUrl(GlobalConfigService, lumaUrl);
    const Authorization = ((await GlobalConfigService.getConfigs(['lumaToken'])) as string).trim();
    if (!Authorization) {
      throw new HttpException('lumaToken不存在', HttpStatus.BAD_REQUEST);
    }
    videoProviderLogger.debug(`[Luma续长视频] 请求URL: ${url}`, 'extendVideo');
    videoProviderLogger.debug(`[Luma续长视频] 请求Body: ${JSON.stringify(data)}`, 'extendVideo');
    const resp = await baseRequest<lumaVideo.lumaRsponse>({
      url,
      method: 'POST',
      data,
      headers: {
        Authorization,
      },
    });
    videoProviderLogger.debug(`[Luma续长视频] 响应: ${JSON.stringify(resp)}`, 'extendVideo');
    return resp;
  }

  /**
   * @description:智谱创建视频
   */
  static async bigModelCreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.BigModel.CreateParams): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getBigModelUrl(GlobalConfigService, `/api/paas/v4/videos/generations`);
    const Authorization = await this.getBigModelToken(GlobalConfigService);
    videoProviderLogger.debug(`[智谱创建视频] 请求URL: ${url}`, 'bigModelCreateVideo');
    videoProviderLogger.debug(`[智谱创建视频] 请求Body: ${JSON.stringify(data)}`, 'bigModelCreateVideo');
    const resp = await baseRequest<lumaVideo.BigModel.CreateResponse>({
      url,
      method: 'POST',
      data,
      headers: {
        Authorization,
      },
    });
    videoProviderLogger.debug(`[智谱创建视频] 响应: ${JSON.stringify(resp)}`, 'bigModelCreateVideo');
    const { task_status, id } = resp;
    if (task_status == 'FAIL') {
      throw new HttpException('创建智谱任务失败!', HttpStatus.BAD_REQUEST);
    }

    return {
      id,
      liked: null,
      estimate_wait_seconds: null,
      prompt: data.prompt,
      video: null,
      created_at: new Date().toISOString(),
      state: this.convertBigModelStatus(task_status),
    };
  }
  /**
   * @description:智谱查询视频结果
   */
  static async bigModelGetVideo(GlobalConfigService: GlobalConfigService, id: string): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getBigModelUrl(GlobalConfigService, `/api/paas/v4/async-result/${id}`);
    const Authorization = await this.getBigModelToken(GlobalConfigService);
    videoProviderLogger.debug(`[智谱查询任务] 请求URL: ${url}`, 'bigModelGetVideo');
    const resp = await baseRequest<lumaVideo.BigModel.QueryOrderResponse>({
      url,
      headers: {
        Authorization,
      },
    });
    videoProviderLogger.debug(`[智谱查询任务] 响应: ${JSON.stringify(resp)}`, 'bigModelGetVideo');
    const { task_status, video_result } = resp;

    return {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id,
      liked: null,
      prompt: '',
      state: this.convertBigModelStatus(task_status),
      video:
        Array.isArray(video_result) && video_result.length
          ? {
              height: 0,
              width: 0,
              url: video_result[0].url,
              thumbnail: video_result[0].cover_image_url,
            }
          : null,
    };
  }
  /**
   * @description:获取智谱链接地址
   */
  static async getBigModelUrl(GlobalConfigService: GlobalConfigService, url: string) {
    const zhipuUrl = await GlobalConfigService.getConfigs(['lumaBigModelUrl']);
    return zhipuUrl + url;
  }
  /**
   * @description:转换智谱状态
   */
  static convertBigModelStatus(status: lumaVideo.BigModel.Status): lumaVideo.lumaStatus {
    switch (status) {
      case 'PROCESSING':
        return 'processing';
      case 'SUCCESS':
        return 'completed';
      case 'FAIL':
        return 'failed';
      default:
        videoProviderLogger.warn('unknown_status', { provider: 'zhipu', status });
        return 'failed';
    }
  }
  /**
   * @description:获取智谱token
   */
  static async getBigModelToken(GlobalConfigService: GlobalConfigService) {
    const token = await GlobalConfigService.getConfigs(['lumaBigModelToken']);
    if (!token) {
      throw new HttpException('请配置智谱Token!', HttpStatus.BAD_REQUEST);
    }
    return token;
  }

  static async getLumaUrl(GlobalConfigService: GlobalConfigService, url: string) {
    return (await GlobalConfigService.getConfigs(['lumaUrl'])) + url;
  }

  static getArrId(str: string | number[], name: string) {
    if (!str) {
      return [];
    }
    let idArr: number[] = [];
    try {
      if (Array.isArray(str)) {
        idArr = str;
      } else if (typeof str === 'string') {
        idArr = [Number(str)];
      } else {
        idArr = JSON.parse(str);
      }
    } catch (error) {}
    if (!Array.isArray(idArr)) {
      throw new HttpException(`${name}必须是数组 ${str}`, HttpStatus.BAD_REQUEST);
    }
    return idArr;
  }

  /**
   * @description:获取runway链接地址
   */
  static async getRunwayUrl(GlobalConfigService: GlobalConfigService, url: string) {
    const runwayUrl = await GlobalConfigService.getConfigs(['lumaRunwayModelUrl']);
    return runwayUrl + url;
  }

  /**
   * @description:获取runway token
   */
  static async getRunwayModelToken(GlobalConfigService: GlobalConfigService) {
    const token = await GlobalConfigService.getConfigs(['lumaRunwayModelToken']);
    if (!token) {
      throw new HttpException('请配置Runway Token!', HttpStatus.BAD_REQUEST);
    }
    return token;
  }

  /**
   * @description:创建runway任务
   */
  static async runwayCreateVideo(
    GlobalConfigService: GlobalConfigService,
    data: lumaVideo.RunwayModel.CreateParams,
  ): Promise<lumaVideo.RunwayModel.lumaRsponse> {
    const url = await this.getRunwayUrl(GlobalConfigService, '/runway/pro/generate');
    const Authorization = await this.getRunwayModelToken(GlobalConfigService);
    videoProviderLogger.debug(`[Runway创建视频] 请求URL: ${url}`, 'runwayCreateVideo');
    videoProviderLogger.debug(`[Runway创建视频] 请求Body: ${JSON.stringify(data)}`, 'runwayCreateVideo');

    const resp = await baseRequest<lumaVideo.RunwayModel.CreateResponse>({
      url,
      method: 'POST',
      data,
      headers: {
        Authorization,
      },
    });
    videoProviderLogger.debug(`[Runway创建视频] 响应: ${JSON.stringify(resp)}`, 'runwayCreateVideo');

    const {
      code,
      data: { task_id },
    } = resp;
    if (code !== 200) {
      throw new HttpException('创建Runway任务失败!', HttpStatus.BAD_REQUEST);
    }

    return {
      created_at: new Date().toISOString(),
      id: task_id,
      state: code !== 200 ? 'failed' : 'processing',
    };
  }

  /**
   * @description:转换Runway状态
   */
  static convertRunwayModelStatus(status: lumaVideo.RunwayModel.Status): lumaVideo.lumaStatus {
    switch (status) {
      case '0':
        return 'processing';
      case '1':
        return 'processing';
      case '3':
        return 'completed';
      case '2':
        return 'failed';
      default:
        videoProviderLogger.warn('unknown_status', { provider: 'runway', status });
        return 'failed';
    }
  }

  /**
   * @description:获取runway任务状态
   */
  static async runwayModelGetVideo(GlobalConfigService: GlobalConfigService, taskId: string): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getRunwayUrl(GlobalConfigService, `/runway/feed`);
    const Authorization = await this.getRunwayModelToken(GlobalConfigService);
    const queryBody = { task_id: taskId };
    videoProviderLogger.debug(`[Runway查询任务] 请求URL: ${url}`, 'runwayModelGetVideo');
    videoProviderLogger.debug(`[Runway查询任务] 请求Body: ${JSON.stringify(queryBody)}`, 'runwayModelGetVideo');
    const resp = await baseRequest<lumaVideo.RunwayModel.QueryOrderResponse>({
      url,
      method: 'POST',
      data: queryBody,
      headers: {
        Authorization,
      },
    });
    videoProviderLogger.debug(`[Runway查询任务] 响应: ${JSON.stringify(resp)}`, 'runwayModelGetVideo');
    const {
      code,
      data: { status, video_url, prompt },
    } = resp;
    if (code !== 200) {
      throw new HttpException('获取Runway任务失败!', HttpStatus.BAD_REQUEST);
    }

    return {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id: taskId,
      liked: null,
      prompt,
      state: this.convertRunwayModelStatus(status),
      video: {
        height: 0,
        width: 0,
        url: video_url,
        thumbnail: null,
      },
    };
  }

  /**
   * @description:创建 文生可灵任务
   */
  static async kelingTextCreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.KeLing.Params): Promise<lumaVideo.lumaRsponse> {
    const Authorization = ((await GlobalConfigService.getConfigs(['kelingToken'])) as string)?.trim();
    if (!Authorization) {
      throw new HttpException('kelingToken不存在', HttpStatus.BAD_REQUEST);
    }
    const isTurbo = String(data.model || '').toLowerCase() === 'kling-3.0-turbo';
    const url = isTurbo
      ? await this.getKlingTurboUrl(GlobalConfigService, 'text-to-video')
      : await this.getKelingUrl(GlobalConfigService, '/kling/v1/videos/text2video');
    const { model, model_name, ...restData } = data;
    const requestBody = isTurbo
      ? this.buildKlingTurboTextRequestBody(data)
      : {
          ...restData,
          model_name: model_name || model || 'kling-v1',
          duration: data.duration ? String(data.duration) : '5',
        };
    videoProviderLogger.debug(`[Kling文生视频] 请求URL: ${url}`, 'kelingTextCreateVideo');
    videoProviderLogger.debug(`[Kling文生视频] 请求Body: ${JSON.stringify(requestBody)}`, 'kelingTextCreateVideo');
    const respInfo = await baseRequest<lumaVideo.KeLing.Info>({
      url,
      method: 'POST',
      data: requestBody,
      headers: {
        Authorization: bearerAuthorization(Authorization),
        'Content-Type': 'application/json',
      },
    });
    videoProviderLogger.debug(`[Kling文生视频] 响应: ${JSON.stringify(respInfo)}`, 'kelingTextCreateVideo');
    const resp = (respInfo as any).data || respInfo;
    const taskId = isTurbo ? resp.id : resp.task_id;
    if (!taskId) {
      throw new HttpException(isTurbo ? 'Kling 3.0 Turbo 创建任务未返回 data.id' : '可灵创建任务未返回 task_id', HttpStatus.BAD_GATEWAY);
    }
    return {
      created_at: new Date().toISOString(),
      id: taskId,
      state: this.convertKeLingStatus(resp.status || resp.task_status || 'submitted'),
      video: null,
      prompt: data.prompt,
      liked: null,
      estimate_wait_seconds: null,
    };
  }

  static async viduCreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.Vidu.Params): Promise<any> {
    let url = '';
    if (Array.isArray((data as any).subjects) && (data as any).subjects.length) {
      url = await this.getViduUrl(GlobalConfigService, '/vidu/v2/reference2video');
      delete (data as any).images;
    } else if (data.images) {
      const mdl = String(data.model || '').toLowerCase();
      if (data.template) {
        url = await this.getViduUrl(GlobalConfigService, '/vidu/v2/template2video');
        delete data.aspect_ratio;
      } else if (mdl === 'viduq2') {
        url = await this.getViduUrl(GlobalConfigService, '/vidu/v2/reference2video');
      } else if (mdl === 'viduq2-pro' || mdl === 'viduq2-turbo' || mdl === 'viduq3-pro' || mdl === 'viduq3-turbo') {
        const imgs = Array.isArray(data.images) ? data.images.slice(0, 2) : [];
        (data as any).images = imgs;
        url = await this.getViduUrl(GlobalConfigService, imgs.length >= 2 ? '/vidu/v2/start-end2video' : '/vidu/v2/img2video');
      } else {
        url = await this.getViduUrl(GlobalConfigService, '/vidu/v2/img2video');
      }
    } else {
      url = await this.getViduUrl(GlobalConfigService, '/vidu/v2/text2video');
    }

    const Authorization = ((await GlobalConfigService.getConfigs(['viduToken'])) as string).trim();
    if (!Authorization) {
      throw new HttpException('viduToken不存在', HttpStatus.BAD_REQUEST);
    }
    videoProviderLogger.debug(`[Vidu创建视频] 请求URL: ${url}`, 'viduCreateVideo');
    videoProviderLogger.debug(`[Vidu创建视频] 请求Body: ${JSON.stringify(data)}`, 'viduCreateVideo');

    const respInfo = await baseRequest<lumaVideo.Vidu.Response>({
      url,
      method: 'POST',
      data: data,
      headers: {
        Authorization: 'Bearer ' + Authorization,
      },
    });
    const resp = respInfo;
    videoProviderLogger.debug(`[Vidu创建视频] 响应: ${JSON.stringify(resp)}`, 'viduCreateVideo');

    return {
      created_at: new Date().toISOString(),
      id: resp.task_id,
      server_id: resp.task_id,
      state: this.convertKeLingStatus(resp.state as lumaVideo.KeLing.Data['task_status']),
      video: null,
      prompt: data.prompt,
      liked: null,
      estimate_wait_seconds: null,
    };
  }

  static async viduGetVideoTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getViduUrl(GlobalConfigService, `/vidu/v2/tasks/${taskId}/creations`);
    const Authorization = ((await GlobalConfigService.getConfigs(['viduToken'])) as string).trim();
    videoProviderLogger.debug(`[Vidu查询任务] 请求URL: ${url}`, 'viduGetVideoTaskInfo');

    const respInfo = await baseRequest<any>({
      url,
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + Authorization,
      },
    });

    const resp = respInfo;
    videoProviderLogger.debug(`[Vidu查询任务] 响应: ${JSON.stringify(resp)}`, 'viduGetVideoTaskInfo');

    return {
      created_at: new Date().toISOString(),
      id: resp.id,
      state: this.convertKeLingStatus(resp.state as any),
      prompt: resp.prompt,
      liked: null,
      estimate_wait_seconds: null,
      video: {
        height: 0,
        width: 0,
        url: resp.creations[0] ? resp.creations[0].url : '',
        thumbnail: resp.creations[0] ? resp.creations[0].cover_url : '',
      },
    };
  }

  static async pixverseCreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.Pixverse.Params): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getPixverseUrl(GlobalConfigService, '/pixverse/video/create');
    const Authorization = ((await GlobalConfigService.getConfigs(['pixverseToken'])) as string).trim();
    if (!Authorization) {
      throw new HttpException('pixverseToken不存在', HttpStatus.BAD_REQUEST);
    }
    videoProviderLogger.debug(`[Pixverse创建视频] 请求URL: ${url}`, 'pixverseCreateVideo');
    videoProviderLogger.debug(`[Pixverse创建视频] 请求Body: ${JSON.stringify(data)}`, 'pixverseCreateVideo');
    const respInfo = await baseRequest<lumaVideo.Pixverse.Response>({
      url,
      method: 'POST',
      data: data,
      headers: {
        Authorization: 'Bearer ' + Authorization,
      },
    });
    const resp = respInfo;
    videoProviderLogger.debug(`[Pixverse创建视频] 响应: ${JSON.stringify(resp)}`, 'pixverseCreateVideo');
    return {
      created_at: new Date().toISOString(),
      id: resp.Resp.video_id.toString(),
      state: resp.ErrMsg == 'success' ? 'processing' : 'failed',
      video: null,
      prompt: data.prompt,
      liked: null,
      estimate_wait_seconds: null,
    };
  }

  /**
   * @description:可灵 图生视频
   */
  static async kelingImageCreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.KeLing.ImageParams): Promise<lumaVideo.lumaRsponse> {
    const Authorization = ((await GlobalConfigService.getConfigs(['kelingToken'])) as string).trim();
    if (!Authorization) {
      throw new HttpException('kelingToken不存在', HttpStatus.BAD_REQUEST);
    }
    const isTurbo = String(data.model || '').toLowerCase() === 'kling-3.0-turbo';
    if (isTurbo && !String(data.image || '').trim()) {
      throw new HttpException('Kling 3.0 Turbo 图生视频必须提供首帧图片', HttpStatus.BAD_REQUEST);
    }
    const url = isTurbo
      ? await this.getKlingTurboUrl(GlobalConfigService, 'image-to-video')
      : await this.getKelingUrl(GlobalConfigService, '/kling/v1/videos/image2video');
    delete data.camera_control;
    const { model, model_name, ...restData } = data;
    const requestBody = isTurbo
      ? this.buildKlingTurboImageRequestBody(data)
      : {
          ...restData,
          model_name: model_name || model || 'kling-v1',
          duration: data.duration ? String(data.duration) : '5',
        };
    videoProviderLogger.debug(`[Kling图生视频] 请求URL: ${url}`, 'kelingImageCreateVideo');
    videoProviderLogger.debug(`[Kling图生视频] 请求Body: ${JSON.stringify(requestBody)}`, 'kelingImageCreateVideo');
    const respInfo = await baseRequest<lumaVideo.KeLing.Info>({
      url,
      method: 'POST',
      data: requestBody,
      headers: {
        Authorization: bearerAuthorization(Authorization),
        'Content-Type': 'application/json',
      },
    });
    videoProviderLogger.debug(`[Kling图生视频] 响应: ${JSON.stringify(respInfo)}`, 'kelingImageCreateVideo');
    const resp = (respInfo as any).data || respInfo;
    const taskId = isTurbo ? resp.id : resp.task_id;
    if (!taskId) {
      throw new HttpException(isTurbo ? 'Kling 3.0 Turbo 创建任务未返回 data.id' : '可灵创建任务未返回 task_id', HttpStatus.BAD_GATEWAY);
    }
    return {
      created_at: new Date().toISOString(),
      id: taskId,
      state: this.convertKeLingStatus(resp.status || resp.task_status || 'submitted'),
      video: null,
      prompt: data.prompt || '',
      liked: null,
      estimate_wait_seconds: null,
    };
  }
  static async kelingMultiImageCreateVideo(
    GlobalConfigService: GlobalConfigService,
    data: { image_list: { image: string }[]; prompt?: string; mode?: string; duration?: string; model?: string; aspect_ratio?: string },
  ): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getKelingUrl(GlobalConfigService, '/kling/v1/videos/multi-image2video');
    const Authorization = ((await GlobalConfigService.getConfigs(['kelingToken'])) as string).trim();
    if (!Authorization) {
      throw new HttpException('kelingToken不存在', HttpStatus.BAD_REQUEST);
    }
    const { model, ...restData } = data;
    const requestBody = {
      ...restData,
      model_name: model || 'kling-v1',
      duration: data.duration ? String(data.duration) : '5',
    };
    videoProviderLogger.debug(`[Kling多图生视频] 请求URL: ${url}`, 'kelingMultiImageCreateVideo');
    videoProviderLogger.debug(`[Kling多图生视频] 请求Body: ${JSON.stringify(requestBody)}`, 'kelingMultiImageCreateVideo');
    const respInfo = await baseRequest<lumaVideo.KeLing.Info>({
      url,
      method: 'POST',
      data: requestBody,
      headers: { Authorization },
    });
    videoProviderLogger.debug(`[Kling多图生视频] 响应: ${JSON.stringify(respInfo)}`, 'kelingMultiImageCreateVideo');
    const resp = (respInfo as any).data || respInfo;
    return {
      created_at: new Date().toISOString(),
      id: resp.task_id,
      state: this.convertKeLingStatus(resp.task_status || 'submitted'),
      video: null,
      prompt: data.prompt || '',
      liked: null,
      estimate_wait_seconds: null,
    };
  }
  /**
   * @description:查询可灵状态
   */
  static async kelingGetVideoTaskInfo(
    GlobalConfigService: GlobalConfigService,
    taskId: string,
    actionType: string,
    model?: string,
  ): Promise<lumaVideo.lumaRsponse> {
    const isTurbo = String(model || '').toLowerCase() === 'kling-3.0-turbo';
    const capability = actionType === 'image2video' ? 'image2video' : 'text2video';
    const url = isTurbo
      ? await this.getKlingTurboTaskUrl(GlobalConfigService, taskId)
      : await this.getKelingUrl(GlobalConfigService, `/kling/v1/videos/${capability}/${encodeURIComponent(taskId)}`);
    const Authorization = ((await GlobalConfigService.getConfigs(['kelingToken'])) as string).trim();
    videoProviderLogger.debug(`[Kling查询任务] 请求URL: ${url}`, 'kelingGetVideoTaskInfo');
    const respInfo = await baseRequest<any>({
      url,
      headers: {
        Authorization: bearerAuthorization(Authorization),
      },
    });
    const resp = isTurbo ? this.extractKlingTurboTask(respInfo, taskId) : (respInfo as any).data || respInfo;
    videoProviderLogger.debug(`[Kling查询任务] 响应: ${JSON.stringify(resp)}`, 'kelingGetVideoTaskInfo');
    const status = firstDefined(resp, ['status', 'task_status', 'state']) || 'submitted';
    const videoUrl = firstDefined(resp, [
      'outputs.0.url',
      'task_result.videos.0.url',
      'result.videos.0.url',
      'result.video.url',
      'result.url',
      'output.videos.0.url',
      'output.video.url',
      'output.url',
      'video.url',
      'video_url',
      'url',
    ]);
    const videoInfo: lumaVideo.lumaRsponse['video'] = {
      height: 0,
      width: 0,
      url: videoUrl || '',
      thumbnail: videoUrl || '',
    };
    const o: lumaVideo.lumaRsponse = {
      created_at: new Date().toISOString(),
      id: firstDefined(resp, ['id', 'task_id']) || taskId,
      state: this.convertKeLingStatus(status),
      video: videoInfo,
      prompt: '',
      liked: null,
      estimate_wait_seconds: null,
    };
    return o;
  }

  private static buildKlingTurboSettings(data: lumaVideo.KeLing.Params | lumaVideo.KeLing.ImageParams) {
    const settings: Record<string, any> = {};
    if (data.resolution) settings.resolution = data.resolution;
    if (data.duration) settings.duration = Number(data.duration);
    return settings;
  }

  private static buildKlingTurboOptions(data: lumaVideo.KeLing.Params | lumaVideo.KeLing.ImageParams) {
    const options: Record<string, any> = {};
    if (data.callback_url !== undefined) options.callback_url = data.callback_url;
    options.external_task_id = data.external_task_id ?? '';
    if (data.watermark_info) options.watermark_info = data.watermark_info;
    else options.watermark_info = { enabled: data.watermark === true };
    return options;
  }

  private static buildKlingTurboTextRequestBody(data: lumaVideo.KeLing.Params) {
    const settings = this.buildKlingTurboSettings(data);
    if (data.aspect_ratio) settings.aspect_ratio = data.aspect_ratio;
    return {
      prompt: data.prompt,
      options: this.buildKlingTurboOptions(data),
      settings,
    };
  }

  private static buildKlingTurboImageRequestBody(data: lumaVideo.KeLing.ImageParams) {
    const contents: Array<Record<string, any>> = [{ type: 'prompt', text: data.prompt || '' }];
    if (data.image) contents.push({ type: 'first_frame', url: data.image });

    return {
      contents,
      options: this.buildKlingTurboOptions(data),
      settings: this.buildKlingTurboSettings(data),
    };
  }

  private static extractKlingTurboTask(respInfo: any, taskId: string): any {
    const data = respInfo?.data ?? respInfo;
    if (data && !Array.isArray(data) && firstDefined(data, ['id', 'task_id', 'status', 'task_status', 'state']) !== undefined) {
      return data;
    }
    const result = data?.result ?? data?.results ?? data?.tasks ?? data;
    const tasks = Array.isArray(result) ? result : result ? [result] : [];
    const task = tasks.find((item: any) => String(item?.id || item?.task_id || '') === String(taskId)) || tasks[0];
    if (!task) {
      throw new HttpException('Kling 3.0 Turbo 查询未返回任务数据', HttpStatus.BAD_GATEWAY);
    }
    return task;
  }
  /**
   * @description:转换可灵状态
   */
  static convertKeLingStatus(status: lumaVideo.KeLing.Data['task_status'] | string): lumaVideo.lumaStatus {
    const normalizedStatus = String(status || '').toLowerCase();
    switch (normalizedStatus) {
      case 'submitted':
      case 'created':
      case 'pending':
      case 'queued':
      case 'queueing':
      case 'processing':
      case 'running':
        return 'processing';
      case 'success':
      case 'succeed':
      case 'succeeded':
      case 'completed':
        return 'completed';
      case 'failed':
      case 'failure':
      case 'error':
        return 'failed';
      default:
        videoProviderLogger.warn('unknown_status', { provider: 'kling', status: normalizedStatus });
        return 'failed';
    }
  }
  /**
   * @description:获取可灵url
   */
  static async getKelingUrl(GlobalConfigService: GlobalConfigService, url: string) {
    // return `https://api.ephone.ai${url}`;
    const kelingUrl = await GlobalConfigService.getConfigs(['kelingUrl']);
    return `${String(kelingUrl || 'https://api.ephone.ai').replace(/\/$/, '')}${url}`;
  }

  private static async getKlingTurboUrl(GlobalConfigService: GlobalConfigService, capability: 'text-to-video' | 'image-to-video') {
    const configuredBaseUrl = String((await GlobalConfigService.getConfigs(['kelingUrl'])) || 'https://api.ephone.ai').replace(/\/$/, '');
    const isOfficialKlingUrl = /^https:\/\/api-[^/]+\.klingai\.com$/i.test(configuredBaseUrl);
    const prefix = isOfficialKlingUrl ? '' : '/kling';
    return `${configuredBaseUrl}${prefix}/${capability}/kling-3.0-turbo`;
  }

  private static async getKlingTurboTaskUrl(GlobalConfigService: GlobalConfigService, taskId: string) {
    const configuredBaseUrl = String((await GlobalConfigService.getConfigs(['kelingUrl'])) || 'https://api.ephone.ai').replace(/\/$/, '');
    const isOfficialKlingUrl = /^https:\/\/api-[^/]+\.klingai\.com$/i.test(configuredBaseUrl);
    const prefix = isOfficialKlingUrl ? '' : '/kling';
    return `${configuredBaseUrl}${prefix}/tasks?task_ids=${encodeURIComponent(taskId)}`;
  }

  static async getPixverseUrl(GlobalConfigService: GlobalConfigService, url: string) {
    const pixverseUrl = await GlobalConfigService.getConfigs(['pixverseUrl']);
    return `${pixverseUrl || 'https://api.vidu.cn'}${url}`;
  }

  static async getViduUrl(GlobalConfigService: GlobalConfigService, url: string) {
    const pixverseUrl = await GlobalConfigService.getConfigs(['viduUrl']);
    return `${pixverseUrl || 'https://api.vidu.cn'}${url}`;
  }

  /**
   * @description:获取pika url
   */
  static async getPikaUrl(GlobalConfigService: GlobalConfigService, url: string) {
    // return `https://api.ephone.ai${url}`;
    const pikaUrl = await GlobalConfigService.getConfigs(['lumaPikaModelUrl']);
    return `${pikaUrl || 'https://api.ephone.ai'}${url}`;
  }
  /**
   * @description:创建 pika任务
   */
  static async pikaTextCreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.Pika.Params): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getPikaUrl(GlobalConfigService, '/pika/generate');
    const Authorization = ((await GlobalConfigService.getConfigs(['lumaPikaModelToken'])) as string)?.trim();
    const UserAgent = 'Apifox/1.0.0';
    const ContentType = 'application/json';
    if (!Authorization) {
      throw new HttpException('pikaToken不存在', HttpStatus.BAD_REQUEST);
    }
    videoProviderLogger.debug(`[Pika创建视频] 请求URL: ${url}`, 'pikaTextCreateVideo');
    videoProviderLogger.debug(`[Pika创建视频] 请求Body: ${JSON.stringify(data)}`, 'pikaTextCreateVideo');
    const respInfo = await baseRequest<lumaVideo.Pika.InfoB>({
      url,
      method: 'POST',
      data: {
        ...data,
      },
      headers: {
        Authorization,
        'User-Agent': UserAgent,
        'Content-Type': ContentType,
      },
    });
    videoProviderLogger.debug(`[Pika创建视频] 响应: ${JSON.stringify(respInfo)}`, 'pikaTextCreateVideo');
    const resp = respInfo.id;
    return {
      created_at: new Date().toISOString(),
      id: resp,
      state: 'processing',
      video: null,
      prompt: data.user_prompt,
      liked: null,
      estimate_wait_seconds: null,
    };
  }
  /**
   * @description:查询Pika状态
   */
  static async pikaGetVideoTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getPikaUrl(GlobalConfigService, `/pika/feed/${taskId}`);
    const Authorization = ((await GlobalConfigService.getConfigs(['lumaPikaModelToken'])) as string).trim();
    videoProviderLogger.debug(`[Pika查询任务] 请求URL: ${url}`, 'pikaGetVideoTaskInfo');
    const respInfo = await baseRequest<lumaVideo.Pika.Data>({
      url,
      method: 'GET',
      headers: {
        Authorization,
      },
    });
    const resp = respInfo;
    videoProviderLogger.debug(`[Pika查询任务] 响应: ${JSON.stringify(resp)}`, 'pikaGetVideoTaskInfo');
    const { id, promptText, videos } = resp;
    const vidoePikaUrl = videos[0].resultUrl ? videos[0].resultUrl.replace('cdn.pika.art', 'cdn.gptbest.vip/pika') : null;

    return {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id,
      liked: null,
      prompt: promptText,
      state: this.convertPikaStatus(videos[0].status),
      video:
        Array.isArray(videos) && videos.length
          ? {
              height: 0,
              width: 0,
              url: vidoePikaUrl,
              thumbnail: videos[0].videoPoster,
            }
          : null,
    };
  }
  /**
   * @description:转换Pika状态
   */
  static convertPikaStatus(status: lumaVideo.Pika.Data['videos'][0]['status']): lumaVideo.lumaStatus {
    if (status === null || status === undefined || status === '') {
      // 检查状态为空值的情况
      videoProviderLogger.warn('empty_status', { provider: 'pika', fallback: 'failed' });
      return 'processing'; // 返回默认状态
    }

    switch (status) {
      case 'queued':
        return 'processing';
      case 'pending':
        return 'processing';
      case 'running':
        return 'processing';
      case 'finished':
        return 'completed';
      case 'failed':
        return 'failed';
      default:
        const v: never = status;
        videoProviderLogger.warn('unknown_status', { provider: 'pika', status });
        return 'failed';
    }
  }

  static async getSora2Url(GlobalConfigService: GlobalConfigService, url: string) {
    const base = await GlobalConfigService.getConfigs(['sora2Url']);
    return `${base}${url}`;
  }

  static async getSora2Token(GlobalConfigService: GlobalConfigService) {
    const token = await GlobalConfigService.getConfigs(['sora2Token']);
    if (!token) {
      throw new HttpException('请配置Sora2 Token!', HttpStatus.BAD_REQUEST);
    }
    return token;
  }

  static convertSora2Status(status: string): lumaVideo.lumaStatus {
    switch ((status || '').toLowerCase()) {
      case 'queued':
      case 'submitted':
      case 'processing':
      case 'running':
      case 'in_progress':
      case 'pending':
        return 'processing';
      case 'success':
      case 'succeed':
      case 'finished':
      case 'completed':
        return 'completed';
      case 'fail':
      case 'failed':
      case 'failure':
      case 'error':
      case 'timeout':
        return 'failed';
      default:
        videoProviderLogger.warn('unknown_status', { provider: 'sora2', status });
        return 'processing';
    }
  }

  static async sora2CreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.Sora2.CreateParams): Promise<lumaVideo.lumaRsponse> {
    const base: string = await GlobalConfigService.getConfigs(['sora2Url']);
    const is302 = typeof base === 'string' && base.includes('302.ai');
    const path = is302 ? '/sora/v2/video' : '/v2/videos/generations';
    const url = await this.getSora2Url(GlobalConfigService, path);
    const Authorization = await this.getSora2Token(GlobalConfigService);
    const headers: any = { 'Content-Type': 'application/json' };
    if (Authorization) headers.Authorization = `Bearer ${Authorization}`;
    videoProviderLogger.debug(`[Sora2创建视频] 请求URL: ${url}`, 'sora2CreateVideo');
    videoProviderLogger.debug(`[Sora2创建视频] 请求Body: ${JSON.stringify(data)}`, 'sora2CreateVideo');
    const resp = await baseRequest<lumaVideo.Sora2.CreateResponse>({ url, method: 'POST', data, headers });
    videoProviderLogger.debug(`[Sora2创建视频] 响应: ${JSON.stringify(resp)}`, 'sora2CreateVideo');
    const taskId = resp.task_id;
    if (!taskId) {
      throw new HttpException('创建Sora2任务失败!', HttpStatus.BAD_REQUEST);
    }
    return {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id: taskId,
      liked: null as any,
      prompt: data.prompt,
      state: 'processing',
      video: null,
    };
  }

  static async sora2GetVideoTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string): Promise<lumaVideo.lumaRsponse> {
    const base: string = await GlobalConfigService.getConfigs(['sora2Url']);
    const is302 = typeof base === 'string' && base.includes('302.ai');
    const path = is302 ? `/sora/v2/video/${taskId}` : `/v2/videos/generations/${taskId}`;
    const url = await this.getSora2Url(GlobalConfigService, path);
    const Authorization = await this.getSora2Token(GlobalConfigService);
    const headers: any = {};
    if (Authorization) headers.Authorization = `Bearer ${Authorization}`;
    videoProviderLogger.debug(`[Sora2查询任务] 请求URL: ${url}`, 'sora2GetVideoTaskInfo');
    const resp: any = await baseRequest<any>({ url, method: 'GET', headers });
    videoProviderLogger.debug(`[Sora2查询任务] 响应: ${JSON.stringify(resp)}`, 'sora2GetVideoTaskInfo');
    const state = this.convertSora2Status(resp?.state || resp?.status);
    // Apifox 文档：视频地址位于 data.output
    const videoUrl = resp?.data?.output || resp?.video?.url || resp?.url;
    const id = resp?.task_id || taskId;
    const progress = resp?.progress;
    const failReason =
      state === 'failed' ? resp?.fail_reason || resp?.message || resp?.error || resp?.error_message || resp?.status_detail || '' : '';
    const out: any = {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id,
      liked: null as any,
      prompt: resp?.prompt || '',
      state,
      progress,
      video: videoUrl
        ? {
            height: 0,
            width: 0,
            url: videoUrl,
            thumbnail: null,
          }
        : null,
    };
    if (failReason) out.fail_reason = failReason;
    return out as lumaVideo.lumaRsponse;
  }

  static async getVeoUrl(GlobalConfigService: GlobalConfigService, url: string) {
    const base = await GlobalConfigService.getConfigs(['veoUrl']);
    return `${base}${url}`;
  }

  static async grokCreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.Grok.Params): Promise<lumaVideo.lumaRsponse> {
    const base = await GlobalConfigService.getConfigs(['grokUrl']);
    const token = await GlobalConfigService.getConfigs(['grokToken']);
    const url = `${String(base || '').replace(/\/$/, '')}/v1/videos`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = bearerAuthorization(String(token));
    videoProviderLogger.debug(`[Grok创建视频] 请求URL: ${url}`, 'grokCreateVideo');
    const resp: any = await baseRequest<any>({ url, method: 'POST', data, headers });
    const taskId = resp?.task_id || resp?.id || resp?.data?.task_id || resp?.data?.id;
    if (!taskId) throw new HttpException('创建Grok视频任务失败!', HttpStatus.BAD_REQUEST);
    return {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id: taskId,
      liked: null as any,
      prompt: data.prompt,
      state: 'processing',
      video: null,
    };
  }

  static async grokGetVideoTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string): Promise<lumaVideo.lumaRsponse> {
    const base = await GlobalConfigService.getConfigs(['grokUrl']);
    const token = await GlobalConfigService.getConfigs(['grokToken']);
    const url = `${String(base || '').replace(/\/$/, '')}/v1/videos/${encodeURIComponent(taskId)}`;
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = bearerAuthorization(String(token));
    const resp: any = await baseRequest<any>({ url, method: 'GET', headers });
    const task = resp?.data && !Array.isArray(resp.data) ? resp.data : resp;
    const status = String(task?.status || task?.state || '').toLowerCase();
    const state: lumaVideo.lumaStatus = ['succeeded', 'success', 'completed'].includes(status)
      ? 'completed'
      : ['failed', 'failure', 'error', 'cancelled', 'canceled'].includes(status)
        ? 'failed'
        : 'processing';
    const output = Array.isArray(task?.output) ? task.output[0] : task?.output;
    const videoUrl = task?.video_url || task?.content_url || task?.url || output?.video_url || output?.url || task?.video?.url;
    const out: any = {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id: task?.id || task?.task_id || taskId,
      liked: null,
      prompt: task?.prompt || '',
      state,
      progress: task?.progress,
      video: videoUrl ? { height: 0, width: 0, url: videoUrl, thumbnail: null } : null,
    };
    if (state === 'failed') out.fail_reason = task?.error?.message || task?.error || task?.message || task?.fail_reason || 'Grok视频生成失败';
    return out;
  }

  static async getVeoToken(GlobalConfigService: GlobalConfigService) {
    const token = await GlobalConfigService.getConfigs(['veoToken']);
    if (!token) {
      throw new HttpException('请配置Veo Token!', HttpStatus.BAD_REQUEST);
    }
    return token;
  }

  static async veoCreateVideo(
    GlobalConfigService: GlobalConfigService,
    data: {
      prompt: string;
      model?: string;
      seconds?: number | string;
      aspect_ratio?: string;
      resolution?: string;
      first_image_url?: string;
      last_image_url?: string;
      images?: string[];
      video?: string;
      video_url?: string;
      input_video?: string;
    },
  ): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getVeoUrl(GlobalConfigService, '/v1/videos');
    const Authorization = await this.getVeoToken(GlobalConfigService);
    const headers: any = {
      'Content-Type': 'application/json',
    };
    if (Authorization) headers.Authorization = bearerAuthorization(Authorization);

    const referenceVideo = data.video || data.video_url || data.input_video;
    const payload: any = {
      prompt: data.prompt,
      model: referenceVideo ? 'omni-fast-v2v' : 'omni-fast',
      resolution: data.resolution || '1080p',
    };
    if (data.seconds !== undefined && data.seconds !== null && String(data.seconds).trim()) payload.seconds = String(data.seconds);
    if (data.aspect_ratio) payload.aspect_ratio = data.aspect_ratio;
    if (data.first_image_url) payload.first_image_url = data.first_image_url;
    if (data.last_image_url) payload.last_image_url = data.last_image_url;
    if (Array.isArray(data.images) && data.images.length) payload.images = data.images.slice(0, 5);
    if (referenceVideo) payload.video = referenceVideo;

    videoProviderLogger.debug(`[Veo创建视频] 请求URL: ${url}`, 'veoCreateVideo');
    videoProviderLogger.debug(`[Veo创建视频] 请求Body: ${JSON.stringify(payload)}`, 'veoCreateVideo');
    const resp: any = await baseRequest<any>({ url, method: 'POST', data: payload, headers });
    videoProviderLogger.debug(`[Veo创建视频] 响应: ${JSON.stringify(resp)}`, 'veoCreateVideo');
    const taskId = resp?.task_id || resp?.id;
    if (!taskId) {
      throw new HttpException('创建Veo任务失败!', HttpStatus.BAD_REQUEST);
    }
    return {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id: taskId,
      liked: null as any,
      prompt: data.prompt,
      state: 'processing',
      video: null,
    };
  }

  static async veoGetVideoTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getVeoUrl(GlobalConfigService, `/v1/videos/${taskId}`);
    const Authorization = await this.getVeoToken(GlobalConfigService);
    const headers: any = {};
    if (Authorization) headers.Authorization = bearerAuthorization(Authorization);
    videoProviderLogger.debug(`[Veo查询任务] 请求URL: ${url}`, 'veoGetVideoTaskInfo');
    const resp: any = await baseRequest<any>({ url, method: 'GET', headers });
    videoProviderLogger.debug(`[Veo查询任务] 响应: ${JSON.stringify(resp)}`, 'veoGetVideoTaskInfo');
    // Modelsell Omni 的 data 是结果数组；旧代理响应的 data 才可能是任务对象。
    const taskData = resp?.data && !Array.isArray(resp.data) ? resp.data : resp;
    const resultItem = Array.isArray(taskData?.data) ? taskData.data[0] : undefined;
    const innerData = !Array.isArray(taskData?.data) ? taskData?.data : undefined;

    // 状态优先从 taskData.status 读取（"SUCCESS"/"FAILED"），其次从 innerData.status（"completed"）
    const stateRaw = taskData?.status || innerData?.status || resp?.status || resp?.state || '';
    const s = String(stateRaw).toLowerCase();
    const state = (s === 'success' || s === 'completed') ? 'completed' : (s === 'failed' || s === 'failure' || s.includes('fail')) ? 'failed' : 'processing';

    // 优先使用已转存的 MP4 video_url，data[0].url 的 /content 地址仅作为兜底。
    const videoUrl = taskData?.video_url || resp?.video_url || innerData?.video_url || resultItem?.url || resp?.video?.url || resp?.url;
    const progress = taskData?.progress ?? resp?.progress;
    const id = taskData?.task_id || resp?.task_id || taskData?.id || resp?.id || taskId;
    const failReason =
      state === 'failed' ? (taskData?.fail_reason || innerData?.fail_reason || resp?.fail_reason || resp?.message || resp?.error || '') : '';
    const out: any = {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id,
      liked: null as any,
      prompt: taskData?.prompt || resp?.prompt || resultItem?.revised_prompt || '',
      state,
      progress,
      video: videoUrl ? { height: 0, width: 0, url: videoUrl, thumbnail: null } : null,
    };
    if (failReason) out.fail_reason = failReason;
    return out as lumaVideo.lumaRsponse;
  }

  static async getSeedanceUrl(GlobalConfigService: GlobalConfigService, url: string) {
    const base = await GlobalConfigService.getConfigs(['seedanceUrl']);
    return `${String(base || '').trim().replace(/\/+$/, '')}${url}`;
  }

  static async getSeedanceToken(GlobalConfigService: GlobalConfigService) {
    const token = await GlobalConfigService.getConfigs(['seedanceToken']);
    if (!token) {
      throw new HttpException('请配置Seedance Token!', HttpStatus.BAD_REQUEST);
    }
    return token;
  }

  static async seedanceCreateVideo(
    GlobalConfigService: GlobalConfigService,
    data: SeedanceVideoRequest,
  ): Promise<lumaVideo.lumaRsponse> {
    const km = kmMediaContext.getStore();
    if (km) data = kmSeedanceInput({ ...data, model: km.km.upstream });
    if (!isSeedance25Model(data.model) && (data.draft === true || data.draft_task_id != null || (Array.isArray(data.content) && data.content.some(item => item?.type === 'draft_task')))) {
      throw new HttpException('草稿模式仅支持 Seedance 2.5', HttpStatus.BAD_REQUEST);
    }
    if (isSeedance25Model(data.model)) data = normalizeSeedance25Request(data);
    else if (isSeedance20Model(data.model)) data = normalizeSeedance20Request(data);
    const pathCreate = '/api/v3/contents/generations/tasks';
    const url = await this.getSeedanceUrl(GlobalConfigService, pathCreate);
    const Authorization = await this.getSeedanceToken(GlobalConfigService);
    const headers: any = { 'Content-Type': 'application/json' };
    if (Authorization) headers.Authorization = bearerAuthorization(Authorization);

    // Keep public media URLs unchanged; native content carries every reference and its role.
    const modelName = resolveSeedanceUpstreamModel(data.model);
    const request = { ...data, model: modelName };
    const nativePayload = isSeedance25Model(modelName)
      ? buildSeedance25Payload(request)
      : isSeedance20Model(modelName)
        ? buildSeedance20Payload(request)
        : buildSeedanceNativePayload({ ...request, watermark: request.watermark ?? false });

    const payload = km ? await kmSeedancePayload(nativePayload, GlobalConfigService, km) : nativePayload;
    videoProviderLogger.debug(`[Seedance创建视频] 请求URL: ${url}`, 'seedanceCreateVideo');
    videoProviderLogger.debug('seedance_submit', { model: payload.model, contentTypes: payload.content.map(item => item.type) });
    const resp: any = unwrapSeedanceResponse(await baseRequest<any>({ url, method: 'POST', data: payload, headers }));
    const taskId = resp?.id || resp?.task_id || resp?.data?.id || resp?.data?.task_id;
    videoProviderLogger.debug('seedance_submit_response', { hasTaskId: Boolean(taskId) });
    if (!taskId) {
      throw new HttpException(`创建Seedance任务失败! resp: ${JSON.stringify(resp)}`, HttpStatus.BAD_REQUEST);
    }
    return {
      created_at: seedanceCreatedAt(resp?.created_at ?? resp?.data?.created_at) || new Date().toISOString(),
      estimate_wait_seconds: null,
      id: taskId,
      liked: null as any,
      prompt: data.prompt || '',
      state: 'processing',
      video: null,
    };
  }

  static async seedanceGetVideoTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string, model?: string): Promise<lumaVideo.lumaRsponse> {
    const pathQuery = `/api/v3/contents/generations/tasks/${encodeURIComponent(taskId)}`;
    const url = await this.getSeedanceUrl(GlobalConfigService, pathQuery);
    const Authorization = await this.getSeedanceToken(GlobalConfigService);
    const headers: any = {};
    if (Authorization) headers.Authorization = bearerAuthorization(Authorization);
    videoProviderLogger.debug(`[Seedance查询任务] 请求URL: ${url}`, 'seedanceGetVideoTaskInfo');
    const resp: any = unwrapSeedanceResponse(await baseRequest<any>({ url, method: 'GET', headers }));
    videoProviderLogger.debug(`[Seedance查询任务] 响应: ${JSON.stringify(resp)}`, 'seedanceGetVideoTaskInfo');

    const responseData = resp?.data && typeof resp.data === 'object' ? resp.data : resp;
    const providerTask = responseData?.data?.task || responseData?.task || responseData?.data || null;
    let state: lumaVideo.lumaStatus;
    let videoUrl: string | null = null;
    let failReason = '';
    const id = responseData?.id || responseData?.task_id || taskId;
    const progress = responseData?.progress ?? providerTask?.progress ?? resp?.progress;

    // Modelsell may return either the native task shape or a generic envelope.
    const statusStr = String(providerTask?.status || responseData?.status || resp?.status || '').toLowerCase();
    state = ['succeeded', 'success', 'completed'].includes(statusStr)
      ? 'completed'
      : ['failed', 'failure', 'error', 'cancelled', 'canceled', 'expired'].includes(statusStr)
        ? 'failed'
        : 'processing';
    videoUrl =
      responseData?.content?.video_url ||
      responseData?.content?.videoUrl ||
      responseData?.metadata?.url ||
      responseData?.result_url ||
      providerTask?.metadata?.url ||
      providerTask?.content?.video_url ||
      providerTask?.content?.videoUrl ||
      providerTask?.output?.video_url ||
      providerTask?.output?.videoUrl ||
      providerTask?.video_url ||
      providerTask?.outputs?.[0] ||
      responseData?.output?.video_url ||
      responseData?.output?.videoUrl ||
      responseData?.video_url ||
      responseData?.outputs?.[0] ||
      null;
    if (state === 'failed') {
      failReason =
        providerTask?.error?.message ||
        providerTask?.error ||
        responseData?.fail_reason ||
        responseData?.error?.message ||
        responseData?.message ||
        responseData?.error ||
        '';
    }

    const out: any = {
      created_at: seedanceCreatedAt(responseData?.created_at ?? responseData?.metadata?.created_at ?? providerTask?.created_at ?? providerTask?.metadata?.created_at),
      estimate_wait_seconds: null,
      id,
      liked: null as any,
      prompt: responseData?.prompt || providerTask?.prompt || '',
      state,
      progress,
      video: videoUrl ? { height: 0, width: 0, url: videoUrl, thumbnail: null } : null,
    };
    const lastFrameUrl = responseData?.content?.last_frame_url || providerTask?.content?.last_frame_url || responseData?.last_frame_url || providerTask?.last_frame_url || responseData?.metadata?.last_frame_url || providerTask?.metadata?.last_frame_url || responseData?.metadata?.content?.last_frame_url || providerTask?.metadata?.content?.last_frame_url;
    if (lastFrameUrl) {
      out.last_frame_url = lastFrameUrl;
      if (out.video) out.video.thumbnail = lastFrameUrl;
    }
    for (const key of ['duration', 'resolution', 'ratio', 'output_format', 'draft', 'draft_task_id', 'return_last_frame', 'watermark'] as const) {
      const value = responseData?.[key] ?? responseData?.metadata?.[key] ?? providerTask?.[key] ?? providerTask?.metadata?.[key];
      if (value !== undefined && value !== null) out[key] = value;
    }
    const upstreamError = providerTask?.error || responseData?.error || resp?.error;
    if (upstreamError && typeof upstreamError === 'object') {
      out.error = { ...(upstreamError.code ? { code: upstreamError.code } : {}), ...(upstreamError.message ? { message: upstreamError.message } : {}) };
    }
    if (failReason) out.fail_reason = failReason;
    // 透传 usage 字段供结算使用
    const usage: Record<string, any> = {};
    // Service Inference may split token counts and tool usage between task and metadata.
    for (const source of [resp?.metadata?.usage, resp?.usage, responseData?.metadata?.usage, responseData?.usage, providerTask?.metadata?.usage, providerTask?.usage]) {
      if (!source || typeof source !== 'object' || Array.isArray(source)) continue;
      const toolUsage = source.tool_usage && typeof source.tool_usage === 'object'
        ? { ...usage.tool_usage, ...source.tool_usage }
        : usage.tool_usage;
      Object.assign(usage, source);
      if (toolUsage) usage.tool_usage = toolUsage;
    }
    if (Object.keys(usage).length) out.usage = usage;
    return out as lumaVideo.lumaRsponse;
  }

  static async getWanUrl(GlobalConfigService: GlobalConfigService, url: string) {
    const base = await GlobalConfigService.getConfigs(['wanUrl']);
    return `${base}${url}`;
  }

  static async getWanToken(GlobalConfigService: GlobalConfigService) {
    const token = await GlobalConfigService.getConfigs(['wanToken']);
    if (!token) {
      throw new HttpException('请配置Wan Token!', HttpStatus.BAD_REQUEST);
    }
    return token;
  }

  static async wanCreateVideo(
    GlobalConfigService: GlobalConfigService,
    data: {
      prompt: string;
      model: string;
      duration?: number | string;
      resolution?: string;
      size?: string;
      ratio?: string;
      images?: string[];
      first_frame_url?: string;
      last_frame_url?: string;
      img_url?: string;
      reference_video_urls?: string[];
      shot_type?: 'single' | 'multi';
      prompt_extend?: boolean;
      audio_url?: string;
      audio?: boolean;
    },
  ): Promise<lumaVideo.lumaRsponse> {
    const modelLower = String(data.model || '').toLowerCase();
    const isWan27 = modelLower.startsWith('wan2.7');
    const isWan26 = modelLower.startsWith('wan2.6');
    const isHappyHorse = modelLower.startsWith('happyhorse');
    const isDashScope = isWan26 || isWan27 || isHappyHorse;
    const Authorization = await this.getWanToken(GlobalConfigService);
    const headers: any = { 'Content-Type': 'application/json' };
    if (Authorization) headers.Authorization = `Bearer ${Authorization}`;
    if (isDashScope) headers['X-DashScope-Async'] = 'enable';

    let url = await this.getWanUrl(GlobalConfigService, '/v2/videos/generations');
    let payload: any = { prompt: data.prompt, model: data.model };

    if (isHappyHorse) {
      // HappyHorse-1.0 使用 DashScope 异步端点，input 结构使用 media 数组（参考 wan2.7）
      url = await this.getWanUrl(
        GlobalConfigService,
        '/api/v1/services/aigc/video-generation/video-synthesis',
      );
      const input: any = { prompt: data.prompt };
      const media: Array<{ type: string; url: string }> = [];
      // i2v: 首帧
      if (data.first_frame_url) media.push({ type: 'first_frame', url: data.first_frame_url });
      if (media.length) input.media = media;
      const parameters: any = { watermark: false };
      if (typeof data.duration !== 'undefined') parameters.duration = Number(data.duration);
      if (typeof data.resolution !== 'undefined') parameters.resolution = data.resolution;
      // t2v 需要 ratio 参数
      if (typeof data.ratio !== 'undefined') parameters.ratio = data.ratio;
      payload = { model: data.model, input, parameters };
    } else if (isWan27) {
      // wan2.7 使用与 wan2.6 相同的异步端点，但 input 结构使用 media 数组
      url = await this.getWanUrl(
        GlobalConfigService,
        '/api/v1/services/aigc/video-generation/video-synthesis',
      );
      const input: any = { prompt: data.prompt };
      const media: Array<{ type: string; url: string }> = [];
      // i2v: 首帧/尾帧
      if (data.first_frame_url) media.push({ type: 'first_frame', url: data.first_frame_url });
      if (data.last_frame_url) media.push({ type: 'last_frame', url: data.last_frame_url });
      // r2v: 参考视频 / videoedit: 输入视频
      if (Array.isArray(data.reference_video_urls)) {
        const isVideoEdit = String(data.model || '').toLowerCase().includes('videoedit');
        const videoType = isVideoEdit ? 'video' : 'reference_video';
        data.reference_video_urls.forEach(u => media.push({ type: videoType, url: u }));
      }
      if (Array.isArray(data.images)) {
        data.images.forEach(u => media.push({ type: 'reference_image', url: u }));
      }
      if (data.audio_url) media.push({ type: 'driving_audio', url: data.audio_url });
      if (media.length) input.media = media;
      const parameters: any = {};
      if (typeof data.duration !== 'undefined') parameters.duration = Number(data.duration);
      if (typeof data.resolution !== 'undefined') parameters.resolution = data.resolution;
      if (typeof data.ratio !== 'undefined') parameters.ratio = data.ratio;
      if (typeof data.prompt_extend !== 'undefined') parameters.prompt_extend = data.prompt_extend;
      payload = { model: data.model, input, parameters };
    } else if (isWan26) {
      // wan2.6 全部子模型统一使用 video-generation 端点
      url = await this.getWanUrl(
        GlobalConfigService,
        '/api/v1/services/aigc/video-generation/video-synthesis',
      );
      const input: any = { prompt: data.prompt };
      // wan2.6-i2v 要求使用 img_url 参数名（不接受 first_frame_url）
      if (data.first_frame_url) {
        if (data.model.includes('i2v')) {
          input.img_url = data.first_frame_url;
        } else {
          input.first_frame_url = data.first_frame_url;
        }
      }
      if (data.last_frame_url) input.last_frame_url = data.last_frame_url;
      if (data.img_url && !input.img_url) input.img_url = data.img_url;
      if (Array.isArray(data.reference_video_urls) && data.reference_video_urls.length) input.reference_video_urls = data.reference_video_urls;
      if (data.audio_url) input.audio_url = data.audio_url;
      const parameters: any = {};
      if (typeof data.duration !== 'undefined') parameters.duration = Number(data.duration);
      if (typeof data.resolution !== 'undefined') parameters.resolution = data.resolution;
      if (typeof data.size !== 'undefined') parameters.size = data.size;
      if (typeof data.shot_type !== 'undefined') parameters.shot_type = data.shot_type;
      if (typeof data.prompt_extend !== 'undefined') parameters.prompt_extend = data.prompt_extend;
      payload = { model: data.model, input, parameters };
    } else {
      // 仅传递接口所需参数
      if (typeof data.duration !== 'undefined') payload.duration = data.duration;
      if (typeof data.resolution !== 'undefined') payload.resolution = data.resolution;
      if (Array.isArray(data.images) && data.images.length) payload.images = data.images.slice(0, 1);
      if (typeof data.audio_url !== 'undefined') payload.audio_url = data.audio_url;
      if (typeof data.audio !== 'undefined') payload.audio = data.audio;
    }

    videoProviderLogger.debug(`[Wan创建视频] 请求URL: ${url}`, 'wanCreateVideo');
    videoProviderLogger.debug(`[Wan创建视频] 请求Body: ${JSON.stringify(payload)}`, 'wanCreateVideo');

    const resp: any = await baseRequest<any>({ url, method: 'POST', data: payload, headers });
    videoProviderLogger.debug(`[Wan创建视频] 响应: ${JSON.stringify(resp)}`, 'wanCreateVideo');
    const taskId = isDashScope ? resp?.output?.task_id || resp?.task_id : resp.task_id;
    if (!taskId) {
      throw new HttpException('创建Wan任务失败!', HttpStatus.BAD_REQUEST);
    }
    return {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id: taskId,
      liked: null as any,
      prompt: data.prompt,
      state: 'processing',
      video: null,
    };
  }

  static async wanGetVideoTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string, model?: string): Promise<lumaVideo.lumaRsponse> {
    const modelLower = String(model || '').toLowerCase();
    const isHappyHorse = modelLower.startsWith('happyhorse');
    const isDashScope = modelLower.startsWith('wan2.6') || modelLower.startsWith('wan2.7') || isHappyHorse;
    const queryPath = isDashScope
      ? `/api/v1/tasks/${taskId}`
      : `/v2/videos/generations/${taskId}`;
    const url = await this.getWanUrl(GlobalConfigService, queryPath);
    const Authorization = await this.getWanToken(GlobalConfigService);
    const headers: any = {};
    if (Authorization) headers.Authorization = `Bearer ${Authorization}`;
    videoProviderLogger.debug(`[Wan查询任务] 请求URL: ${url}`, 'wanGetVideoTaskInfo');
    const resp: any = await baseRequest<any>({ url, method: 'GET', headers });
    videoProviderLogger.debug(`[Wan查询任务] 响应: ${JSON.stringify(resp)}`, 'wanGetVideoTaskInfo');
    let s = String(resp?.status || '').toUpperCase();
    if (isDashScope) s = String(resp?.output?.task_status || resp?.task_status || '').toUpperCase();
    const state =
      s === 'SUCCEEDED' || s === 'SUCCESS' ? 'completed' : s === 'FAILED' || s === 'FAILURE' || s === 'CANCELED' ? 'failed' : 'processing';
    let videoUrl = isDashScope ? resp?.output?.video_url : resp?.data?.output || resp?.video?.url || resp?.url;
    if (typeof videoUrl === 'string') videoUrl = videoUrl.replace(/`/g, '').trim();
    const progress = resp?.progress;
    const id = resp?.task_id || resp?.output?.task_id || taskId;
    const failReason = isDashScope
      ? state === 'failed'
        ? resp?.output?.message || resp?.output?.code || resp?.message || resp?.error || ''
        : ''
      : state === 'failed'
      ? resp?.fail_reason || resp?.message || resp?.error || resp?.error_message || resp?.status_detail || ''
      : '';
    const out: any = {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id,
      liked: null as any,
      prompt: resp?.prompt || '',
      state,
      progress,
      video: videoUrl ? { height: 0, width: 0, url: videoUrl, thumbnail: null } : null,
    };
    if (failReason) out.fail_reason = failReason;
    return out as lumaVideo.lumaRsponse;
  }

  static async getMiniMaxUrl(GlobalConfigService: GlobalConfigService, url: string) {
    const base = await GlobalConfigService.getConfigs(['minimaxUrl']);
    // 如果没有配置minimaxUrl，默认使用 https://api.minimax.chat (如果用户没提供，暂时留空或报错，但最好有一个默认值)
    // 假设用户会配置基础URL
    return `${base}${url}`;
  }

  static async getMiniMaxToken(GlobalConfigService: GlobalConfigService) {
    const token = await GlobalConfigService.getConfigs(['minimaxToken']);
    if (!token) {
      throw new HttpException('请配置MiniMax Token!', HttpStatus.BAD_REQUEST);
    }
    return token;
  }

  static async minimaxCreateVideo(GlobalConfigService: GlobalConfigService, data: lumaVideo.MiniMax.Params): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getMiniMaxUrl(GlobalConfigService, '/minimax/v1/video_generation');
    const Authorization = await this.getMiniMaxToken(GlobalConfigService);
    const headers: any = { 'Content-Type': 'application/json' };
    if (Authorization) headers.Authorization = `Bearer ${Authorization}`;

    videoProviderLogger.debug(`[MiniMax创建视频] 请求URL: ${url}`, 'minimaxCreateVideo');
    videoProviderLogger.debug(`[MiniMax创建视频] 请求Body: ${JSON.stringify(data)}`, 'minimaxCreateVideo');
    const resp = await baseRequest<lumaVideo.MiniMax.Response>({ url, method: 'POST', data, headers });
    videoProviderLogger.debug(`[MiniMax创建视频] 响应: ${JSON.stringify(resp)}`, 'minimaxCreateVideo');

    const taskId = resp.task_id;
    if (!taskId) {
      throw new HttpException('创建MiniMax任务失败!', HttpStatus.BAD_REQUEST);
    }
    return {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id: taskId,
      liked: null as any,
      prompt: data.prompt,
      state: 'processing',
      video: null,
    };
  }

  static async minimaxGetVideoTaskInfo(GlobalConfigService: GlobalConfigService, taskId: string): Promise<lumaVideo.lumaRsponse> {
    const url = await this.getMiniMaxUrl(GlobalConfigService, `/minimax/v1/query/video_generation`);
    const Authorization = await this.getMiniMaxToken(GlobalConfigService);
    const headers: any = {};
    if (Authorization) headers.Authorization = `Bearer ${Authorization}`;

    const queryUrl = `${url}?task_id=${taskId}`;
    videoProviderLogger.debug(`[MiniMax查询任务] 请求URL: ${queryUrl}`, 'minimaxGetVideoTaskInfo');
    const resp = await baseRequest<lumaVideo.MiniMax.TaskInfo>({
      url: queryUrl,
      method: 'GET',
      headers,
    });
    videoProviderLogger.debug(`[MiniMax查询任务] 响应: ${JSON.stringify(resp)}`, 'minimaxGetVideoTaskInfo');

    let state: lumaVideo.lumaStatus = 'processing';
    let failReason = '';
    let videoUrl = '';
    let fileId = '';

    const status = resp.status;
    if (status === 'Success') {
      state = 'completed';
      fileId = resp.file_id;
    } else if (status === 'Fail') {
      state = 'failed';
      failReason = '任务失败'; // MiniMax doesn't seem to provide detailed error in the example
    } else {
      state = 'processing';
    }

    if (state === 'completed' && fileId) {
      // 获取下载链接
      try {
        const retrieveUrl = await this.getMiniMaxUrl(GlobalConfigService, `/minimax/v1/files/retrieve`);
        const fileResp = await baseRequest<lumaVideo.MiniMax.FileInfo>({
          url: `${retrieveUrl}?file_id=${fileId}`,
          method: 'GET',
          headers,
        });
        videoProviderLogger.debug(`[MiniMax获取文件] 响应: ${JSON.stringify(fileResp)}`, 'minimaxGetVideoTaskInfo');
        if (fileResp?.file?.download_url) {
          videoUrl = fileResp.file.download_url;
        }
      } catch (e) {
        videoProviderLogger.error('file_retrieve_failed', e, { provider: 'minimax' });
      }
    }

    const out: any = {
      created_at: new Date().toISOString(),
      estimate_wait_seconds: null,
      id: taskId,
      liked: null as any,
      prompt: '', // Query response doesn't have prompt
      state,
      video: videoUrl
        ? {
            height: resp.video_height || 0,
            width: resp.video_width || 0,
            url: videoUrl,
            thumbnail: null,
          }
        : null,
    };
    if (failReason) out.fail_reason = failReason;
    return out as lumaVideo.lumaRsponse;
  }
}
