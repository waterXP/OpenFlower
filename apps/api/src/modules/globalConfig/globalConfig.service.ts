import { deploymentOss } from '@/config/deployment-oss';
import { UserService } from './../user/user.service';
import { ModelsService } from './../models/models.service';
import { ChatLogEntity } from './../chatLog/chatLog.entity';
import { Global, HttpException, HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SetConfigDto } from './dto/setConfig.dto';
import { ConfigEntity } from './config.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Like, MoreThan, Not, Repository } from 'typeorm';
import { QueryConfigDto } from './dto/queryConfig.dto';
import { getDiffArray } from '@/common/utils';
import { Request } from 'express';
import axios from 'axios';
import * as fs from 'fs';
import FormData from 'form-data';
import { NoticeEntity } from '@/modules/globalConfig/notice.entity';
import { ModelsellExecutionContext } from '../modelsell/modelsell-context';
import { overrideModelsellConfig } from '../modelsell/modelsell-config';
import { parseNewApiProxySites } from '../auth/new-api-proxy-sites';

const packageJsonContent = fs.readFileSync(require.resolve('../../../package.json'), 'utf-8');
const packageJson = JSON.parse(packageJsonContent);
const version = packageJson.version;

const MASKED_CONFIG_VALUE = '••••••••';

// Keep the documented response types for clients with a cached login screen.
const DISABLED_WECHAT_LOGIN = {
  isUseWxLogin: false,
  wechatRegisterStatus: '0',
  wechatSilentLoginStatus: '0',
} as const;

const retiredWechatKeys = new Set([
  ...Object.keys(DISABLED_WECHAT_LOGIN),
  'wechatAccessToken', 'wechatJsapiTicket',
  'officialApproveStatus', 'officialNotApproveQrCode', 'officialSubscribeText',
  'officialBindAccountText', 'officialScanLoginText', 'officialAutoReplyText',
].map(key => key.toLowerCase()));

function isRetiredWechatConfig(key: string): boolean {
  const name = String(key ?? '').trim().toLowerCase();
  return retiredWechatKeys.has(name) || name.startsWith('wechatofficial') || name.startsWith('wechatmini');
}

function assertWritableConfigKey(key: string): void {
  if (isRetiredWechatConfig(key)) {
    throw new HttpException('微信身份配置已停用', HttpStatus.GONE);
  }
  if (String(key).trim().toLowerCase() === 'rocketaikey') {
    throw new HttpException('旧版站点激活服务已停用', HttpStatus.GONE);
  }
}

function containsConfigSecret(key: string, value: unknown): boolean {
  if (/secret|password|passwd|private.?key|api.?key|access.?key|credential|authorization|authcode|cookie|ticket|token|key$/i.test(key)) return true;
  // A few provider settings bundle multiple credential fields into a serialized object.
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return /"(?:[^"\\\\]*(?:secret|password|privateKey|apiKey|accessKey|credential|authorization|token))"\s*:/i.test(text);
}

@Injectable()
export class GlobalConfigService implements OnModuleInit {
  constructor(
    @InjectRepository(ConfigEntity)
    private readonly configEntity: Repository<ConfigEntity>,
    @InjectRepository(ChatLogEntity)
    private readonly chatLogEntity: Repository<ChatLogEntity>,
    @InjectRepository(NoticeEntity)
    private readonly noticeEntity: Repository<NoticeEntity>,
    private readonly modelsService: ModelsService,
    private readonly modelsellContext: ModelsellExecutionContext,
  ) { }

  private globalConfigs: any = {};
  private publicNoticeConfigs: Record<string, string | null> = {};
  private readonly publicNoticeKeys = ['privacyAgreement', 'userAgreement', 'privacyAgreement_en', 'userAgreement_en'];
  private rocketAiToken = true;

  async onModuleInit() {
    await this.initGetAllConfig();
  }

  /* 对外提供给其他service  */
  async getConfigs(configKey: string[]) {
    if (configKey.length === 0) return;
    const modelsellCredential = this.modelsellContext.current();
    if (configKey.length === 1) {
      return overrideModelsellConfig(configKey[0], this.globalConfigs[configKey[0]], modelsellCredential);
    } else {
      const result = {};
      configKey.forEach((key) => (result[key] = overrideModelsellConfig(key, this.globalConfigs[key], modelsellCredential)));
      return result;
    }
  }

  /* 初始化查询所有config 不对外调用 */
  async initGetAllConfig() {
    const data = await this.configEntity.find();
    this.globalConfigs = data.reduce((prev, cur) => {
      if (cur.configKey && !isRetiredWechatConfig(cur.configKey)) prev[cur.configKey] = cur.configVal;
      return prev;
    }, { ...DISABLED_WECHAT_LOGIN });

    // Only the upload route and public origin belong in the shared config cache.
    const oss = deploymentOss();
    if (oss) {
      Object.assign(this.globalConfigs, {
        storageStatus: '1', storageType: 'ali', aliOssStatus: '1', aliOssAcceleratedDomain: oss.cdnOrigin,
      });
    }

    await this.ensureDefaultConfigs({
      emailLoginStatus: '0',
      emailRegisterStatus: '0',
      phoneCaptchaStatus: '1',
      yidunSmsStatus: '0',
      yidunSmsSecretId: '',
      yidunSmsSecretKey: '',
      yidunSmsBusinessId: '',
      yidunSmsTemplateId: '17983',
      yidunSmsApiUrl: 'https://sms.dun.163yun.com/v2/sendsms',
      grokStatus: '0',
      grokUrl: 'https://www.modelsell.com',
      grokToken: '',
      grokPrice6: '1',
      grokPrice10: '1',
    });

    /* 为缺少独立 URL/Token 配置的模型自动填充默认值（继承 Flux 配置，确保旧用户升级后功能不中断） */
    const fallbackPairs: Array<{ urlKey: string; tokenKey: string }> = [
      { urlKey: 'imgGptImage2Url', tokenKey: 'imgGptImage2Token' },
      { urlKey: 'imgGptImageUrl', tokenKey: 'imgGptImageToken' },
      { urlKey: 'imgSeedreamUrl', tokenKey: 'imgSeedreamToken' },
    ];
    for (const { urlKey, tokenKey } of fallbackPairs) {
      if (!this.globalConfigs[urlKey] && this.globalConfigs['imgFluxUrl']) {
        await this.createOrUpdate({ configKey: urlKey, configVal: this.globalConfigs['imgFluxUrl'], status: 1 });
        this.globalConfigs[urlKey] = this.globalConfigs['imgFluxUrl'];
      }
      if (!this.globalConfigs[tokenKey] && this.globalConfigs['imgFluxToken']) {
        await this.createOrUpdate({ configKey: tokenKey, configVal: this.globalConfigs['imgFluxToken'], status: 1 });
        this.globalConfigs[tokenKey] = this.globalConfigs['imgFluxToken'];
      }
    }

    this.initBaiduSensitive();
    await this.refreshPublicNoticeConfigs();
  }

  private buildPublicConfigFromMemory(allowKeys: string[]): Record<string, any> {
    return allowKeys.reduce((prev, key) => {
      if (this.globalConfigs[key] !== undefined) {
        prev[key] = this.globalConfigs[key];
      }
      return prev;
    }, {});
  }

  private async refreshPublicNoticeConfigs(): Promise<void> {
    const next = this.publicNoticeKeys.reduce((prev, key) => {
      prev[key] = null;
      return prev;
    }, {} as Record<string, string | null>);
    try {
      const rows = await this.noticeEntity.find({ where: { configKey: In(this.publicNoticeKeys) } });
      for (const row of rows || []) {
        if (this.publicNoticeKeys.includes(row.configKey)) {
          next[row.configKey] = row.configVal ?? null;
        }
      }
      this.publicNoticeConfigs = next;
    } catch (error) {
      Logger.warn(`refresh_public_notice_failed ${(error as any)?.message || error}`, 'GlobalConfigService');
    }
  }

  private async ensureDefaultConfigs(defaults: Record<string, string>) {
    let changed = false;
    for (const [configKey, configVal] of Object.entries(defaults)) {
      if (typeof this.globalConfigs[configKey] !== 'undefined') continue;
      await this.createOrUpdate({ configKey, configVal, status: 1 });
      this.globalConfigs[configKey] = configVal;
      changed = true;
    }
    if (changed) {
      Logger.log('网易易盾短信默认配置已初始化', 'GlobalConfigService');
    }
  }

  /* 初始化百度敏感词 拿到百度的access_token isInit: 初始化报错不检测  管理端手动修改则提示 */
  async initBaiduSensitive(isInit = true) {
    const { baiduTextApiKey, baiduTextSecretKey } = await this.getConfigs(['baiduTextApiKey', 'baiduTextSecretKey']);
    if (!baiduTextApiKey || !baiduTextSecretKey) {
      Logger.error('百度敏感词初始化失败，如果需要敏感检测、请前往后台系统配置!', 'GlobalConfigService');
      return;
    }
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    const url = `https://aip.baidubce.com/oauth/2.0/token?client_id=${baiduTextApiKey}&client_secret=${baiduTextSecretKey}&grant_type=client_credentials`;
    try {
      const response = await axios.post(url, { headers });
      this.globalConfigs.baiduTextAccessToken = response.data.access_token;
    } catch (error) {
      if (isInit) {
        Logger.error('百度敏感词配置检测失败，您的参数可能配置的不正确!', 'GlobalConfigService');
      } else {
        throw new HttpException(error.response.data.error_description, HttpStatus.BAD_REQUEST);
      }
    }
  }

  /* 查询所有配置信息 */
  async queryAllConfig(req: Request) {
    return this.queryFrontConfig({}, req);
  }

  /* 前端网站的所有查阅权限的配置信息 */
  async queryFrontConfig(query, req) {
    const start = Date.now();
    /* 指定前端可以访问范围 */
    const allowKeys = [
      'lumaPlatform',
      'vxNumber',
      'registerSendStatus',
      'registerSendModel3Count',
      'registerSendModel4Count',
      'registerSendDrawMjCount',
      'firstRegisterSendStatus',
      'firstRegisterSendRank',
      'firstRregisterSendModel3Count',
      'firstRregisterSendModel4Count',
      'firstRregisterSendDrawMjCount',
      'inviteSendStatus',
      'inviteGiveSendModel3Count',
      'inviteGiveSendModel4Count',
      'inviteGiveSendDrawMjCount',
      'invitedGuestSendModel3Count',
      'invitedGuestSendModel4Count',
      'invitedGuestSendDrawMjCount',
      'clientHomePath',
      'clientLogoPath',
      'clientFavoIconPath',
      'siteName',
      'siteTitleName',
      'robotAvatar',
      'siteRobotName',
      'buyCramiAddress',
      'mindDefaultData',
      'baiduCode',
      'payEpayChannel',
      'payMpayChannel',
      'payEpayApiPayUrl',
      'payEpayStatus',
      'payHupiStatus',
      'payHupiStatus',
      'payWechatStatus',
      'payMpayStatus',
      'payStripeStatus',
      'isAutoOpenNotice',
      'isShowAppCatIcon',
      'salesBaseRatio',
      'salesSeniorRatio',
      'salesAllowDrawMoney',
      'companyName',
      'filingNumber',
      'phoneRegisterStatus',
      'phoneCaptchaStatus',
      'emailRegisterStatus',
      'emailLoginStatus',
      'phoneLoginStatus',
      'signInStatus',
      'signInModel3Count',
      'signInModel4Count',
      'signInMjDrawToken',
      'appMenuHeaderTips',
      'appMenuHeaderBgUrl',
      'mjUseBaiduFy',
      'mjHideNotBlock',
      'mjHideWorkIn',
      'isVerifyEmail',
      'fastMjPriceFree',
      'fastDrawingMjPrice',
      'fastMixedGraphMjPrice',
      'fastZoomInMjPrice',
      'fastReMjPrice',
      'fastArrowMjPrice',
      'fastFaceChangeMjPrice',
      'fastVariantsMjPrice',
      'fastZoomMjPrice',
      'fastLocalRedrawMjPrice',
      'fastSpellParsingMjPrice',
      'relaxMjPriceFree',
      'relaxDrawingMjPrice',
      'relaxMixedGraphMjPrice',
      'relaxZoomInMjPrice',
      'relaxReMjPrice',
      'relaxArrowMjPrice',
      'relaxFaceChangeMjPrice',
      'relaxVariantsMjPrice',
      'relaxZoomMjPrice',
      'relaxLocalRedrawMjPrice',
      'relaxSpellParsingMjPrice',
      'mjProxyImgUrl',
      'mjNoticeInfo',
      'mjChannel',
      'mjProxyImgUrl',
      'clientIntegralIcon',
      'clientIntegralName',
      'sunoPrice',
      'galleryNoticeInfo',
      'packageNoticeInfo',
      'appNoticeInfo',
      'privacyAgreement',
      'userAgreement',
      'privacyAgreement_en',
      'userAgreement_en',
      'sunoNoticeInfo',
      'pptNoticeInfo',
      'pptPrice',
      'darkClientLogoPath',
      'primaryColor',
      'primaryDarkColor',
      'primarySecondColor',
      'primaryHoverColor',
      'primaryPressedColor',
      'primarySupplColor',
      'globalBoxRadius',
      'globalCustomCss',
      'discoverBg',
      'segmentationPrice',
      'enhancePrice',
      'colorizePrice',
      'imgStylePrice',
      'scalePrice',
      'inpaintPrice',
      'watermarkPrice',
      'imgposterPrice',
      'imgMultiAnglePrice',
      'rBackgroundPrice',
      'idphotoPrice',
      'colorizationPrice',
      'aiFaceNoticeInfo',
      'blendNoticeInfo',
      'dellDrawNoticeInfo',
      'segmentationNotice',
      'scaleNotice',
      'searchNotice',
      'searchVals',
      'lumaPrice',
      'lumaNotice',
      'lumaBigModelStatus',
      'lumaStatus',
      'lumaBigModelPrice',
      'lumaRunwayModelStatus',
      'lumaRunwayModelPrice5',
      'lumaRunwayModelPrice10',
      'lumaPikaModelStatus',
      'lumaPikaModelPrice',
      'sora2Status',
      'sora2Price',
      'veoStatus',
      'veoUrl',
      'veo31Price',
      'veo31ProPrice',
      'veo31ComponentsPrice',
      'grokStatus',
      'grokUrl',
      'grokPrice6',
      'grokPrice10',
      // Vidu Q2
      'viduStatus',
      'viduUrl',
      'viduQ2Price_5_540p',
      'viduQ2Price_5_720p',
      'viduQ2Price_5_1080p',
      'viduQ2Price_10_540p',
      'viduQ2Price_10_720p',
      'viduQ2Price_10_1080p',
      'viduQ2ProPrice_5_540p',
      'viduQ2ProPrice_5_720p',
      'viduQ2ProPrice_5_1080p',
      'viduQ2ProPrice_10_540p',
      'viduQ2ProPrice_10_720p',
      'viduQ2ProPrice_10_1080p',
      'viduQ2TurboPrice_5_540p',
      'viduQ2TurboPrice_5_720p',
      'viduQ2TurboPrice_5_1080p',
      'viduQ2TurboPrice_10_540p',
      'viduQ2TurboPrice_10_720p',
      'viduQ2TurboPrice_10_1080p',
      // Vidu Q3
      'viduQ3ProPrice_5_540p',
      'viduQ3ProPrice_5_720p',
      'viduQ3ProPrice_5_1080p',
      'viduQ3ProPrice_10_540p',
      'viduQ3ProPrice_10_720p',
      'viduQ3ProPrice_10_1080p',
      'viduQ3TurboPrice_5_540p',
      'viduQ3TurboPrice_5_720p',
      'viduQ3TurboPrice_5_1080p',
      'viduQ3TurboPrice_10_540p',
      'viduQ3TurboPrice_10_720p',
      'viduQ3TurboPrice_10_1080p',
      'seedanceStatus',
      'seedanceUrl',
      'seedanceLitePrice_5_480p',
      'seedanceLitePrice_5_720p',
      'seedanceLitePrice_5_1080p',
      'seedanceLitePrice_10_480p',
      'seedanceLitePrice_10_720p',
      'seedanceLitePrice_10_1080p',
      'seedanceProPrice_5_480p',
      'seedanceProPrice_5_720p',
      'seedanceProPrice_5_1080p',
      'seedanceProPrice_10_480p',
      'seedanceProPrice_10_720p',
      'seedanceProPrice_10_1080p',
      // Seedance 2.0
      'seedance20Price_5_480p',
      'seedance20Price_5_720p',
      'seedance20Price_5_1080p',
      'seedance20Price_10_480p',
      'seedance20Price_10_720p',
      'seedance20Price_10_1080p',
      // Seedance 2.0 Token 计费参数
      'seedance20TokenBase',
      'seedance20FloatingRatio',
      'wanStatus',
      'wanUrl',
      'wan22Price_5_480P',
      'wan22Price_5_720P',
      'wan22Price_5_1080P',
      'wan22Price_10_480P',
      'wan22Price_10_720P',
      'wan22Price_10_1080P',
      'wan25Price_5_480P',
      'wan25Price_5_720P',
      'wan25Price_5_1080P',
      'wan25Price_10_480P',
      'wan25Price_10_720P',
      'wan25Price_10_1080P',
      'wan26Price_5_720P',
      'wan26Price_5_1080P',
      'wan26Price_10_720P',
      'wan26Price_10_1080P',
      'wan26Price_15_720P',
      'wan26Price_15_1080P',
      'minimaxStatus',
      'minimaxUrl',
      'minimaxHailuo23Price768P6',
      'minimaxHailuo23Price1080P6',
      'minimaxHailuo23Price768P10',
      'minimaxHailuo23Price1080P10',
      'minimaxHailuo23FastPrice768P6',
      'minimaxHailuo23FastPrice1080P6',
      'minimaxHailuo23FastPrice768P10',
      'minimaxHailuo23FastPrice1080P10',
      'minimaxS2V01Price',
      'imgFluxStatus',
      'imgFluxPrice',
      'imgFluxUrl',
      'imgNanoBananaStatus',
      'imgNanoBananaUrl',
      'imgNanoBananaProStatus',
      'imgNanoBananaProUrl',
      // 新增AI图像模型价格配置
      'imgFluxPrice',
      'imgGptImagePrice',
      'imgGptImageUrl',
      'imgGptImage2Price',
      'imgGptImage2Url',
      'imgFluxDev11Price',
      'imgFluxPro11Price',
      'imgFluxKontextMaxPrice',
      'imgFluxKontextProPrice',
      'imgFluxSchnellPrice',
      'imgQwenImagePrice',
      'imgQwenImageUrl',
      'imgQwenImage2Price',
      'imgQwenImage2ProPrice',
      'imgSeedreamUrl',
      'imgSeedream40Price',
      'imgSeedream45Price',
      'imgSeedream50Price',
      'imgSeedream55Price',
      'imgMultiAngleUrl',
      'imgNanoBananaPrice',
      'imgNanoBananaProPrice',
      'imgNanoBanana2Price',
      'imgNanoBanana21Price',
      'imgNanoBanana2LitePrice',
      'imgSeedream50LitePrice',
      'imgSeedream50FlashPrice',
      'imgSeedream50ProPrice',
      'imgWan27Price',
      'imgWan26Price',
      'imgWan25Price',
      'imgFlux2KleinPrice',
      'imgZImageTurboPrice',
      'packageStatus',
      'downStatus',
      'downUrl',
      'contactStatus',
      'contactUrl',
      'customButton1',
      'customButton2',
      'customButton3',
      'customButton1Url',
      'customButton2Url',
      'customButton3Url',
      'customButton1Icon',
      'customButton2Icon',
      'customButton3Icon',
      'aiToolsStatus',
      'inviteImgUrl',
      'homepageTitleInfo',
      'homepageTitleInfoDesc',
      'inviteImgDetailUrl',
      'inviteDetailDocUrl',
      'invite2ImgDetailUrl',
      'invite2DetailDocUrl',
      'vxNumberImg',
      'midjourneyVideoUrl',
      'midjourneyTutorialUrl',
      'defaultUserConcurrencyLimit',

      // -----------------
      // relicate配置
      'replicate_notice',
      'replicate_ecommerce_state',
      'replicate_ecommerce_price',
      'replicate_realisticoutpainter_state',
      'replicate_realisticoutpainter_price',
      'replicate_realistic_state',
      'replicate_realistic_price',
      'runwayPlatform',
      // -----------------

      //聊天任务布局
      'chatHistoryMood',

      // 新自定义积分 名称
      'mjDrawName',
      'model3Name',
      'model4Name',
      'mj_integral_type',
      'suno_integral_type',
      'ppt_integral_type',
      'all_video_integral_type',
      'replicate_integral_type',
      'pic_integral_type',

      // 可灵
      'kelingStatus',
      'kelingStdPrice5',
      'kelingStdPrice10',
      'kelingProPrice5',
      'kelingProPrice10',
      'kelingV25TurboStdPrice5',
      'kelingV25TurboStdPrice10',
      'kelingV25TurboProPrice5',
      'kelingV25TurboProPrice10',
      'kelingV21StdPrice5',
      'kelingV21StdPrice10',
      'kelingV21ProPrice5',
      'kelingV21ProPrice10',
      'kelingV16StdPrice5',
      'kelingV16StdPrice10',
      'kelingV16ProPrice5',
      'kelingV16ProPrice10',
      'kelingV26StdPrice5',
      'kelingV26StdPrice10',
      'kelingV26ProPrice5',
      'kelingV26ProPrice10',
      'kelingO1StdPrice5',
      'kelingO1StdPrice10',
      'kelingO1ProPrice5',
      'kelingO1ProPrice10',

      // 论文生成 公告
      'chatThesisNotice',

      // tripo3d
      'tripo3dStatus',
      'tripo3dPrice',
      'tripo3d_integral_type',
      // 小说公告
      'novelNotice',
      // 小说推荐模型文字
      'novelRecommend',
      'aliPosterApiEndpoint',
      'posterPrice',
      'mjBatchMaxTasks',
      'mjBatchRelaxCost',
      'mjBatchFastCost',
      'aliOssAcceleratedDomain',

      //Logo样式
      'LogoSiderBarStatus',
      //左侧菜单展示
      'SiderBarStatus',
    ];

    const result = {
      ...this.buildPublicConfigFromMemory(allowKeys),
      ...this.publicNoticeConfigs,
      ...DISABLED_WECHAT_LOGIN,
    };
    const totalMs = Date.now() - start;
    if (totalMs > 1000) {
      Logger.warn(`query_front_config_slow totalMs=${totalMs} source=memory fields=${Object.keys(result).length}`, 'GlobalConfigService');
    }
    return result;
  }

  /* 查询所有gptkey */
  async queryGptKeys(req: Request) {
    const data = await this.configEntity.find({ where: { configKey: Like('chatGptKey:%') } });
    return data.map(row => ({ ...row, configVal: row.configVal ? MASKED_CONFIG_VALUE : '' }));
  }

  /* 设置gpt的key */
  async setGptKeys(body) {
    const previous = await this.configEntity.find({ where: { configKey: Like('chatGptKey:%') } });
    const currentByKey = new Map(previous.map(row => [row.configKey, row.configVal]));
    const effectiveConfig = body.configs.filter(item => item.configVal);
    const keys = effectiveConfig.map(item => item.configKey);
    const replacements = effectiveConfig.map(item => {
      if (item.configVal !== MASKED_CONFIG_VALUE) return item.configVal;
      const original = currentByKey.get(item.configKey);
      if (!original) throw new HttpException('找不到待保留的原密钥', HttpStatus.BAD_REQUEST);
      return original;
    });
    for (const [index, item] of effectiveConfig.entries()) {
      await this.createOrUpdate({ configKey: `chatGptKey:${index + 1}`, configVal: replacements[index], status: item.status });
    }
    const likeChatGptKeys = previous;
    const allKey = likeChatGptKeys.map((t) => t.configKey);

    if (allKey.length > keys.length) {
      const diffKey = getDiffArray(allKey.length, keys.length, 'chatGptKey:');
      for (const key of diffKey) {
        await this.configEntity.delete({ configKey: key });
      }
    }
    await this.initGetAllConfig();
    return '操作完成！';
  }

  /* 查询配置 */
  async queryConfig(body: QueryConfigDto, req: Request) {
    const keys = body.keys.filter(key => !isRetiredWechatConfig(key));
    const data = keys.length ? await this.configEntity.find({ where: { configKey: In(keys) } }) : [];
    const publicConfig = await this.queryFrontConfig({}, req);
    return Object.fromEntries(data.filter(row => row.configKey && !isRetiredWechatConfig(row.configKey)).map(row => {
      const isPublic = Object.prototype.hasOwnProperty.call(publicConfig, row.configKey);
      const isStatusFlag = /status$/i.test(row.configKey) && ['0', '1'].includes(String(row.configVal));
      const restricted = !isPublic && !isStatusFlag && (req.user.role !== 'super' || containsConfigSecret(row.configKey, row.configVal));
      return [row.configKey, restricted && row.configVal ? MASKED_CONFIG_VALUE : row.configVal];
    }));
  }

  /* 设置配置信息 */
  async setConfig(body: SetConfigDto) {
    body.settings.forEach(item => assertWritableConfigKey(item.configKey));
    const settings = body.settings.filter(item => item.configVal !== MASKED_CONFIG_VALUE);
    const proxySites = settings.find((item) => item.configKey === 'newApiProxySites');
    if (proxySites) parseNewApiProxySites(proxySites.configVal);
    for (const item of settings) {
      await this.createOrUpdate(item);
    }
    await this.initGetAllConfig();
    const keys = settings.map((t) => t.configKey);
    /* 如果修改的包含了百度云文本检测选择、则需要触发更新重新获取token */
    if (keys.includes('baiduTextApiKey') || keys.includes('baiduTextSecretKey')) {
      await this.initBaiduSensitive(false);
    }
    return '设置完成！';
  }

  /* 创建或更新配置信息 */
  async createOrUpdate(setting) {
    assertWritableConfigKey(setting.configKey);
    /* 后期追加配置非自动化的需要手动追加为public让前端查找 */
    try {
      const { configKey, configVal, status = 1 } = setting;
      const c = await this.configEntity.findOne({ where: { configKey } });
      if (c) {
        await this.configEntity.update(c.id, { configVal, status });
        await this.configEntity.delete({ configKey, id: Not(c.id) });
      } else {
        await this.configEntity.save({ configKey, configVal, status });
      }
    } catch (error) {
      Logger.error('configuration write failed', 'GlobalConfigService');
      throw new HttpException('设置配置信息错误！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 查询公告信息 */
  async queryNotice() {
    return await this.getConfigs(['noticeInfo', 'noticeTitle']);
  }

  /* 查询版权 */
  async getCopyright() {
    return await this.getConfigs(['copyrightUrl', 'copyrightTitle']);
  }

  /* 开启多个支付规则的时候 按顺序只使用一个 */
  async queryPayType() {
    const {
      payHupiStatus = 0,
      payEpayStatus = 0,
      payWechatStatus = 0,
      payMpayStatus = 0,
    } = await this.getConfigs(['payHupiStatus', 'payEpayStatus', 'payMpayStatus', 'payWechatStatus']);
    if ([payHupiStatus, payEpayStatus, payWechatStatus, payMpayStatus].every((status) => status === 0)) {
      throw new HttpException('支付功能暂未开放!', HttpStatus.BAD_REQUEST);
    }
    if (Number(payWechatStatus) === 1) {
      return 'wechat';
    }
    if (Number(payEpayStatus) === 1) {
      return 'epay';
    }
    if (Number(payMpayStatus) === 1) {
      return 'mpay';
    }
    if (Number(payHupiStatus) === 1) {
      return 'hupi';
    }
  }

  /* get auth info */
  async getAuthInfo() {
    const { siteName, siteTitleName, qqNumber, vxNumber, registerBaseUrl, domain } = await this.getConfigs([
      'siteName',
      'siteTitleName',
      'qqNumber',
      'vxNumber',
      'registerBaseUrl',
      'domain',
    ]);
    return { siteName, siteTitleName, qqNumber, vxNumber, registerBaseUrl, domain };
  }

  /* get phone verify config */
  async getPhoneVerifyConfig() {
    const { phoneRegisterStatus, aliPhoneAccessKeyId, aliPhoneAccessKeySecret, aliPhoneSignName, aliPhoneTemplateCode } = await this.getConfigs([
      'phoneRegisterStatus',
      'aliPhoneAccessKeyId',
      'aliPhoneAccessKeySecret',
      'aliPhoneSignName',
      'aliPhoneTemplateCode',
    ]);
    if (Number(phoneRegisterStatus) !== 1) {
      throw new HttpException('手机验证码功能暂未开放!', HttpStatus.BAD_REQUEST);
    }
    return {
      accessKeyId: aliPhoneAccessKeyId,
      accessKeySecret: aliPhoneAccessKeySecret,
      SignName: aliPhoneSignName,
      TemplateCode: aliPhoneTemplateCode,
    };
  }

  async getYidunSmsConfig() {
    const { phoneRegisterStatus, yidunSmsSecretId, yidunSmsSecretKey, yidunSmsBusinessId, yidunSmsTemplateId, yidunSmsApiUrl } = await this.getConfigs([
      'phoneRegisterStatus',
      'yidunSmsSecretId',
      'yidunSmsSecretKey',
      'yidunSmsBusinessId',
      'yidunSmsTemplateId',
      'yidunSmsApiUrl',
    ]);
    if (Number(phoneRegisterStatus) !== 1) {
      throw new HttpException('手机验证码功能暂未开放!', HttpStatus.BAD_REQUEST);
    }
    if (!yidunSmsSecretId || !yidunSmsSecretKey || !yidunSmsBusinessId || !yidunSmsTemplateId) {
      throw new HttpException('网易易盾短信配置不完整，请联系管理员！', HttpStatus.BAD_REQUEST);
    }
    return {
      secretId: yidunSmsSecretId,
      secretKey: yidunSmsSecretKey,
      businessId: yidunSmsBusinessId,
      templateId: yidunSmsTemplateId,
      apiUrl: yidunSmsApiUrl || 'https://sms.dun.163yun.com/v2/sendsms',
    };
  }

  /* get namespace */
  getNamespace() {
    return process.env.NAMESPACE || 'ROOKETAI';
  }

  /* 获取签名赠送额度 */
  async getSignatureGiftConfig() {
    const {
      signInStatus = 0,
      signInModel3Count = 0,
      signInModel4Count = 0,
      signInMjDrawToken = 0,
    } = await this.getConfigs(['signInStatus', 'signInModel3Count', 'signInModel4Count', 'signInMjDrawToken']);
    if (Number(signInStatus) !== 1) {
      throw new HttpException('签到功能暂未开放!', HttpStatus.BAD_REQUEST);
    }
    return {
      model3Count: Number(signInModel3Count),
      model4Count: Number(signInModel4Count),
      drawMjCount: Number(signInMjDrawToken),
    };
  }

  /* 拿到敏感次配置 都开启优先使用百度云 */
  async getSensitiveConfig() {
    const {
      baiduTextStatus = 0,
      baiduTextAccessToken,
      rocketaiBuiltInSensitiveStatus = 0,
      rocketaiBuiltInSensitiveApiBase,
      rocketaiBuiltInSensitiveAuthKey,
    } = await this.getConfigs([
      'baiduTextStatus',
      'baiduTextAccessToken',
      'rocketaiBuiltInSensitiveStatus',
      'rocketaiBuiltInSensitiveApiBase',
      'rocketaiBuiltInSensitiveAuthKey',
    ]);
    if (Number(baiduTextStatus) === 1) {
      return {
        useType: 'baidu',
        baiduTextAccessToken,
      };
    }
    /* 官方提供的检测Api */
    if (Number(rocketaiBuiltInSensitiveStatus) === 1) {
      return {
        useType: 'rocketai',
        rocketaiBuiltInSensitiveApiBase,
        rocketaiBuiltInSensitiveAuthKey,
      };
    }
    return null;
  }

  /* 设置公告配置信息 */
  async setNoticeConfig(body: SetConfigDto) {
    body.settings.forEach(item => assertWritableConfigKey(item.configKey));
    try {
      const { settings } = body;
      for (const item of settings) {
        const { configKey, configVal } = item;
        const c = await this.noticeEntity.findOne({ where: { configKey } });
        if (c) {
          await this.noticeEntity.update({ configKey }, { configVal });
        } else {
          await this.noticeEntity.save({ configKey, configVal });
        }
      }
      await this.refreshPublicNoticeConfigs();
      return '设置完成！';
    } catch (error) {
      Logger.error('configuration write failed', 'GlobalConfigService');
      throw new HttpException('设置配置信息错误！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 设置公告配置信息 */
  async queryNoticeConfig(body: QueryConfigDto) {
    const keys = body.keys.filter(key => !isRetiredWechatConfig(key));
    if (!keys.length) return {};
    const data = await this.noticeEntity.find({ where: { configKey: In(keys) } });
    return data.reduce((prev, cur) => {
      if (cur.configKey && !isRetiredWechatConfig(cur.configKey)) prev[cur.configKey] = cur.configVal;
      return prev;
    }, {});
  }
}
