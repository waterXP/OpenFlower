import { assertPlatformToolAllowed } from '../auth/km-billing';
import { kmConnection, kmContext } from '../auth/km-models';
import { UploadService } from './../upload/upload.service';
import { UserService } from './../user/user.service';
import { ConfigService } from '@nestjs/config';
import { HttpException, HttpStatus, Injectable, OnModuleInit, Logger } from '@nestjs/common';
import type { ChatGPTAPIOptions, ChatMessage, SendMessageOptions } from 'chatgpt-nine-ai';
import * as crypto from 'crypto';
import { Request, Response } from 'express';
import { OpenAiErrorCodeMessage } from '@/common/constants/errorMessage.constant';
import {
  buildMultimodalContentBlock,
  compileNetwork,
  getClientIp,
  getFileType,
  hideString,
  importDynamic,
  maskEmail,
  removeSpecialCharacters,
  selectKeyWithWeight,
} from '@/common/utils';
import axios from 'axios';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { DeductionKey } from '@/common/constants/balance.constant';
import { ChatLogService } from '../chatLog/chatLog.service';
import { ChatDrawDto } from './dto/chatDraw.dto';
import * as uuid from 'uuid';
import { ConfigEntity } from '../globalConfig/config.entity';
import { In, Like, MoreThan, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { BadwordsService } from '../badwords/badwords.service';
import { AutoreplyService } from '../autoreply/autoreply.service';
import { GptKeysEntity } from './gptKeys.entity';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { FanyiService } from '../fanyi/fanyi.service';
import * as dayjs from 'dayjs';
import { AppEntity } from '../app/app.entity';
import { ChatGroupService } from '../chatGroup/chatGroup.service';
import { ModelsService } from '../models/models.service';
import { sendMessageFromBaidu } from './baidu';
import { addOneIfOdd, unifiedFormattingResponse } from './helper';
import { ConversationStore, ConversationStoreInterface, MessageInfo } from './store';
import { sendMessageFromZhipu } from './zhipu';
import { getTokenCount, sendMessageFromOpenAi } from './openai';
import { runNativeChat } from './native';
import { ChatBoxTypeEntity } from './chatBoxType.entity';
import { ChatBoxEntity } from './chatBox.entity';
import { ChatPreEntity } from './chatPre.entity';
import { ChatPreTypeEntity } from './chatPreType.entity';
import { AppService } from '@/modules/app/app.service';
import { isUndefined } from '@nestjs/common/utils/shared.utils';
import type { ModelsEntity } from '../models/models.entity';
import { RedisCacheService } from '../redisCache/redisCache.service';
import { baseRequest } from '@/common/utils/baseRequest';
import WishUtils from '@/common/utils/wishUtils';
import { CanvasEntity } from '../canvas/canvas.entity';
import { CanvasService } from '../canvas/canvas.service';
import { resolveMediaPayer } from '../team/mediaPayer';
import { TeamService } from '../team/team.service';
import { CustomChatCredentialService } from '../customChatCredential/customChatCredential.service';
import { ModelDisplayConfigService } from '../modelDisplayConfig/modelDisplayConfig.service';
import { ModelsellCredentialService } from '../modelsell/modelsell-credential.service';

interface Key {
  id: number;
  key: string;
  weight: number;
  model: string;
  maxModelTokens: number;
  maxResponseTokens: number;
  openaiProxyUrl: string;
  openaiTimeoutMs: number;
}

@Injectable()
export class ChatgptService implements OnModuleInit {
  constructor(
    @InjectRepository(GptKeysEntity)
    private readonly gptKeysEntity: Repository<GptKeysEntity>,
    @InjectRepository(ConfigEntity)
    private readonly configEntity: Repository<ConfigEntity>,
    @InjectRepository(ChatBoxTypeEntity)
    private readonly chatBoxTypeEntity: Repository<ChatBoxTypeEntity>,
    @InjectRepository(ChatBoxEntity)
    private readonly chatBoxEntity: Repository<ChatBoxEntity>,
    @InjectRepository(AppEntity)
    private readonly appEntity: Repository<AppEntity>,
    @InjectRepository(ChatPreTypeEntity)
    private readonly chatPreTypeEntity: Repository<ChatPreTypeEntity>,
    @InjectRepository(ChatPreEntity)
    private readonly chatPreEntity: Repository<ChatPreEntity>,
    private readonly configService: ConfigService,
    private readonly userBalanceService: UserBalanceService,
    private readonly chatLogService: ChatLogService,
    private readonly userService: UserService,
    private readonly uploadService: UploadService,
    private readonly badwordsService: BadwordsService,
    private readonly autoreplyService: AutoreplyService,
    private readonly globalConfigService: GlobalConfigService,
    private readonly fanyiService: FanyiService,
    private readonly chatGroupService: ChatGroupService,
    private readonly modelsService: ModelsService,
    private readonly RedisCacheService: RedisCacheService,
    @InjectRepository(CanvasEntity)
    private readonly canvasRepo: Repository<CanvasEntity>,
    private readonly teamService: TeamService,
    private readonly customChatCredentialService: CustomChatCredentialService,
    private readonly modelDisplayConfigService: ModelDisplayConfigService,
    private readonly modelsellCredentialService: ModelsellCredentialService,
    private readonly canvasAccess: CanvasService,
  ) {}

  private api;
  private conversationStore: ConversationStoreInterface = null; // redis存储
  private whiteListUser: number[] = [];
  private keyPool: {
    list3: Key[];
    list4: Key[];
  } = {
    list3: [],
    list4: [],
  };

  async onModuleInit() {
    let chatgpt = await importDynamic('chatgpt-nine-ai');
    let KeyvRedis = await importDynamic('@keyv/redis');
    let Keyv = await importDynamic('keyv');
    chatgpt = chatgpt?.default ? chatgpt.default : chatgpt;
    KeyvRedis = KeyvRedis?.default ? KeyvRedis.default : KeyvRedis;
    Keyv = Keyv?.default ? Keyv.default : Keyv;
    const { ChatGPTAPI, ChatGPTError, ChatGPTUnofficialProxyAPI } = chatgpt;
    const store = new KeyvRedis(this.configService.getOrThrow('redis'));
    /* 第三方 ChatGPT 客户端使用的消息存储 */
    const messageStore = new Keyv({ store, namespace: 'rocketai-chatlog' });
    this.conversationStore = new ConversationStore({ store: messageStore, namespace: 'chat' });
  }

  /* 整理请求的所有入参 */
  async getRequestParams(inputOpt, systemMessage, currentRequestModelKey, modelInfo = null) {
    if (!modelInfo) {
      modelInfo = (await this.modelsService.getBaseConfig())?.modelInfo;
    }
    const { timeout = 60 } = currentRequestModelKey;
    const { topN: temperature, model } = modelInfo;
    const { parentMessageId = 0, thinkingEnabled, reasoningEffort, thinkingBudget } = inputOpt || {};
    /* 根据用户区分不同模型使用不同的key */
    const timeoutMs = timeout * 1000 || (await this.globalConfigService.getConfigs(['openaiTimeoutMs'])) || 100 * 1000;
    const options: any = {
      parentMessageId,
      timeoutMs: +timeoutMs,
      completionParams: {
        model,
        temperature: temperature, // 温度 使用什么采样温度，介于 0 和 2 之间。较高的值（如 0.8）将使输出更加随机，而较低的值（如 0.2）将使输出更加集中和确定
      },
    };
    if (thinkingEnabled !== undefined) options.thinkingEnabled = Boolean(thinkingEnabled);
    if (reasoningEffort) options.reasoningEffort = String(reasoningEffort);
    if (thinkingBudget) options.thinkingBudget = Number(thinkingBudget);
    systemMessage && (options.systemMessage = systemMessage);
    return options;
  }

  private getPromptOptimizeSystemMessage(scene: 'text' | 'image' | 'video') {
    const baseRules = `通用要求：
1. 必须保留用户原意，不编造品牌、人物、地点、事实或用户没有提供的关键设定。
2. 只输出优化后的提示词正文，不要解释、不要标题、不要 Markdown 包裹。
3. 输出中文为主，可以保留必要的英文专业术语。
4. 内容要可直接复制到生成模型中使用。
5. 如果原文出现 {{REF_N}} 形式的引用占位符，必须原样保留，不要修改、删除、翻译或解释。`;

    if (scene === 'image') {
      return `你是资深 AI 图片生成提示词优化专家。请将用户的原始提示词优化为更适合图片生成模型的高质量提示词。
优化重点：主体、构图、场景、光线、色彩、材质、风格、画幅、文字渲染要求、参考图/编辑时的保留约束。
如果用户提到需要图片中的文字，必须用引号保留原文，并要求文字清晰可读。
避免空泛词堆叠，例如“超高清、杰作、震撼”等，改成具体可见的视觉细节。
${baseRules}`;
    }

    if (scene === 'video') {
      return `你是资深 AI 视频生成提示词优化专家。请将用户的原始提示词优化为更适合视频生成模型的高质量提示词。
优化重点：主体、动作、场景、镜头运动、景别、光线、节奏、持续时间感、结尾画面。
把抽象情绪转成可见的身体动作、环境压力和声音/视觉锚点，例如手指收紧、雨打窗面、冷色灯光、呼吸停顿。
每个提示词应有明确开始动作和结束画面，避免把过多剧情塞进一次生成。
${baseRules}`;
    }

    return `你是资深 AI 提示词优化专家。请将用户的原始提示词优化为更清晰、结构化、可执行的通用文本模型提示词。
优化重点：角色、目标、背景、任务步骤、输入约束、输出格式、质量标准和边界条件。
不要改变任务目标，不要引入用户没有要求的复杂流程。
${baseRules}`;
  }

  private getPromptOptimizeSceneName(scene: 'text' | 'image' | 'video') {
    return scene === 'image' ? '图片' : scene === 'video' ? '视频' : '文本';
  }

  private cleanOptimizedPrompt(text: string) {
    return String(text || '')
      .trim()
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/^<think>[\s\S]*$/i, '')
      .trim()
      .replace(/^```(?:\w+)?\s*/i, '')
      .replace(/```$/i, '')
      .replace(/^优化后的提示词[:：]\s*/i, '')
      .trim();
  }

  private async resolveChatCanvasContext(req: Request, requestedCanvas?: unknown) {
    const canvasId = String(requestedCanvas || req.query?.canvasId || req.headers?.['canvas-id'] || req.headers?.['x-canvas-id'] || '').trim();
    const { payer, canvasName } = await resolveMediaPayer(Number(req.user.id), canvasId, this.canvasRepo, this.teamService, this.canvasAccess);
    return { payerUserId: payer, canvasInfo: canvasId ? { canvasId, canvasName } : null };
  }

  async promptOptimize(body: { prompt: string; scene: 'text' | 'image' | 'video'; canvasId?: string; model?: string }, req: Request) {
    const prompt = String(body?.prompt || '').trim();
    const scene = body?.scene;
    if (!prompt) {
      throw new HttpException('提示词不能为空！', HttpStatus.BAD_REQUEST);
    }
    if (!['text', 'image', 'video'].includes(scene)) {
      throw new HttpException('scene 仅支持 text、image、video', HttpStatus.BAD_REQUEST);
    }

    const configuredModels = await this.modelDisplayConfigService.clientList('chat');
    const requestedModel = String(body?.model || '').trim();
    let model = requestedModel && configuredModels.some((item) => item.model === requestedModel)
      ? requestedModel
      : configuredModels[0]?.model;
    if (kmContext.getStore() && (!model || (requestedModel && requestedModel !== model))) {
      throw new HttpException('请先选择当前组织可用的对话模型', HttpStatus.BAD_REQUEST);
    }
    if (!model) {
      const preferred = await this.modelsService.findOne({ model: 'gpt5.4' });
      model = preferred?.model || (await this.modelsService.getBaseConfig())?.modelInfo?.model;
    }
    if (!model) throw new HttpException('请先在后台配置对话模型', HttpStatus.BAD_REQUEST);

    const { payerUserId, canvasInfo } = await this.resolveChatCanvasContext(req, body?.canvasId);

    const customCredential = kmContext.getStore() || await this.customChatCredentialService.resolveEnabled(payerUserId);
    const modelsellCredential = customCredential ? null : await this.modelsellCredentialService.resolveEnabled(payerUserId);
    if (!customCredential && !modelsellCredential) await this.userBalanceService.validateBalanceForUser(payerUserId, 'mjDraw', 1);

    let optimizedPrompt = '';
    const systemMessage = this.getPromptOptimizeSystemMessage(scene);
    const response: any = await this.chatProcess(
      {
        prompt,
        model,
        canvasId: body?.canvasId,
        systemMessage,
        options: {
          model,
          temperature: 0.4,
        },
      },
      req,
      undefined,
      (text) => {
        optimizedPrompt = String(text || '');
      },
      {
        axiosData: { canvasId: body?.canvasId },
        feeDeduction: false,
      },
    );

    optimizedPrompt = this.cleanOptimizedPrompt(optimizedPrompt || response?.text || response?.result || '');
    if (!optimizedPrompt) {
      throw new HttpException('提示词优化失败，请稍后重试', HttpStatus.BAD_REQUEST);
    }

    if (!customCredential && !modelsellCredential) {
      const sceneName = this.getPromptOptimizeSceneName(scene);
      await this.userBalanceService.deductFromBalance(payerUserId, 'mjDraw', 1, 0, {
        operatorId: req.user.id,
        details: {
          ...(canvasInfo || {}),
          model,
          logType: 'PROMPT_OPTIMIZE',
          remark: canvasInfo ? `【画布:${canvasInfo.canvasName || '未命名'}】提示词优化 - ${sceneName}` : `【提示词优化】${sceneName}`,
        },
      });
    }
    return { optimizedPrompt };
  }

  async chatSyncFree(prompt: string) {
    const currentRequestModelKey = await this.modelsService.getRandomDrawKey();
    const systemMessage = await this.globalConfigService.getConfigs(['systemPreMessage']);
    const { maxModelTokens = 8000, maxResponseTokens = 4096, key, model } = currentRequestModelKey;
    const proxyUrl = await this.getModelProxyUrl(currentRequestModelKey);
    const { context: messagesHistory } = await this.conversationStore.buildMessageFromParentMessageId(prompt, { parentMessageId: '', systemMessage });
    try {
      const response: any = await sendMessageFromOpenAi(messagesHistory, {
        apiKey: removeSpecialCharacters(key),
        model,
        proxyUrl: proxyUrl,
        onProgress: null,
      });
      return response?.text;
    } catch (error) {
      Logger.error(`chatSyncFree error: ${error.message || JSON.stringify(error)}`, 'ChatgptService chatSyncFree');
    }
  }

  /* 有res流回复 没有同步回复 */
  async chatProcess(
    body: any,
    req: Request,
    res?: Response | undefined,
    onMessage?: (text: string) => Promise<any> | void,
    arguParams: {
      axiosData?: any;
      feeDeduction?: boolean;
      wishCustomSystemMessage?: string;
      hideResAxun?: boolean;
      /** Original upload URLs when the server inlines local images for the provider. */
      logFileUrls?: string[];
    } = {
      axiosData: {},
      feeDeduction: true,
      hideResAxun: false,
    },
  ) {
    const startedAt = Date.now();
    const { hideResAxun } = arguParams;
    let { prompt, model, wishCustomSystemMessage, references } = body;
    if (!prompt) {
      throw new HttpException('请输入对话内容', HttpStatus.BAD_GATEWAY);
    }
    let refsContent = '';
    let storedReferences: any[] = [];
    if (references && references.length > 0) {
      references.forEach((ref) => {
        refsContent += `\n\n【引用内容：${ref.label}】\n${ref.content}`;
      });
      storedReferences = references.map((ref) => ({
        label: ref.label,
        type: ref.type,
        id: ref.id,
      }));
    }
    const actualPrompt = refsContent ? refsContent + '\n' + prompt : prompt;

    const { payerUserId: requestPayerUserId, canvasInfo: requestCanvasInfo } = await this.resolveChatCanvasContext(req, body?.canvasId || arguParams.axiosData?.canvasId);
    const km = kmContext.getStore();
    if (!km) await this.userBalanceService.prepareBillingOwner(requestPayerUserId);
    if (km && !model) model = body.options?.model;

    const configuredChatModels = await this.modelDisplayConfigService.clientList('chat');
    const catalogReadyAt = Date.now();
    if (!model) model = configuredChatModels[0]?.model || (await this.modelsService.getBaseConfig())?.modelInfo?.model;
    if (!model) throw new HttpException('请先在后台配置对话模型', HttpStatus.BAD_REQUEST);

    if (km && !configuredChatModels.some(item => item.model === model)) {
      throw new HttpException('所选模型不在当前组织的可用目录中', HttpStatus.FORBIDDEN);
    }
    const customChatCredential = km ? await kmConnection(km, requestPayerUserId, 'chat', model)
      : await this.customChatCredentialService.resolveEnabled(requestPayerUserId);
    const modelsellCredential = customChatCredential ? null : await this.modelsellCredentialService.resolveEnabled(requestPayerUserId);
    const userCredential = customChatCredential || modelsellCredential;
    const credentialsReadyAt = Date.now();
    const catalogModel = configuredChatModels.find((item) => item.model === model) || null;
    if (configuredChatModels.length && !catalogModel) {
      throw new HttpException('当前对话模型未配置或已下架', HttpStatus.BAD_REQUEST);
    }
    const customCapabilities = catalogModel?.capabilities || {};
    const skipPlatformBilling = Boolean(userCredential);
    const BodyIsGpts = !userCredential && (model as string).includes('gpt-4-gizmo');

    const o = {} as any;

    // 覆盖
    // 如果是gpts模型
    if (BodyIsGpts) {
      const gptsInfo = await this.modelsService.findOne({
        model: 'gpt-4-gizmo',
      });
      o.keyType = gptsInfo.keyType;
      o.deductType = gptsInfo.deductType;
      o.deduct = gptsInfo.deduct;
      o.modelKey = gptsInfo.key;
      o.maxModelTokens = gptsInfo.maxModelTokens;
      o.maxResponseTokens = gptsInfo.maxResponseTokens;
      o.hourLimit = gptsInfo.hourLimit;
      o.maxRounds = gptsInfo.maxRounds;
      o.proxyUrl = gptsInfo.proxyUrl;
      o.deductToken = gptsInfo.deductToken;
    } else if (userCredential) {
      o.keyType = 1;
      o.deductType = 'model3';
      o.deduct = 0;
      o.modelKey = userCredential.apiKey;
      o.maxModelTokens = Number(customCapabilities.maxModelTokens || 128000);
      o.maxResponseTokens = Number(customCapabilities.maxResponseTokens || 4096);
      o.hourLimit = 0;
      o.maxRounds = Number(customCapabilities.maxRounds || 12);
      o.proxyUrl = userCredential.baseUrl;
      o.deductToken = 1000;
    } else {
      const bodyModelInfo = await this.modelsService.findOne({ model });
      if (!bodyModelInfo) {
        throw new HttpException('当前模型需要先配置用户自定义 API 和 Key', HttpStatus.BAD_REQUEST);
      }
      o.keyType = bodyModelInfo.keyType;
      o.deductType = bodyModelInfo.deductType;
      o.deduct = bodyModelInfo.deduct;
      o.modelKey = bodyModelInfo.key;
      o.maxModelTokens = bodyModelInfo.maxModelTokens;
      o.maxResponseTokens = bodyModelInfo.maxResponseTokens;
      o.hourLimit = bodyModelInfo.hourLimit;
      o.maxRounds = bodyModelInfo.maxRounds;
      o.proxyUrl = bodyModelInfo.proxyUrl;
      o.deductToken = bodyModelInfo.deductToken;
    }

    // 重新赋值
    const {
      // 类型 1: openai 2: 文心一言  3:清华智谱
      keyType,
      // 扣费类型
      deductType,
      // 扣费数量
      deduct,
      // 模型的key
      modelKey,
      // 模型的最大token
      maxModelTokens,
      // 模型的最大回复token
      maxResponseTokens,
      // 限制用户上下文最大次数
      hourLimit,
      // 最大轮次
      maxRounds,
      // 代理地址
      proxyUrl,
      // 扣费tokens单位
      deductToken,
    } = o;

    //旧代码使用 别名
    const maxToken = maxModelTokens;
    const maxTokenRes = maxResponseTokens;

    // --------------------------------------------------------------------------------------------
    try {
      const abortController = req.abortController;
      const { options = {}, appId, cusromPrompt, systemMessage = '' } = body;
      /* 不同场景会变更其信息 */
      let setSystemMessage = systemMessage;
      const { parentMessageId } = options;
      const { groupId, usingNetwork, enableTools, thinkingEnabled, reasoningEffort, thinkingBudget } = options as any;
      /* 获取当前对话组的详细配置信息 */
      const history = this.conversationStore.forConversation(Number(req.user.id), groupId);
      const groupInfo = await this.chatGroupService.getGroupInfoFromId(groupId, req.user.id);
      /* 当前对话组关于对话的配置信息 */
      const groupConfig = groupInfo?.config ? JSON.parse(groupInfo.config) : await this.modelsService.getBaseConfig();
      // 群组信息的配置
      const {
        // 使用什么采样温度，介于 0 和 2 之间。较高的值（如 0.8）将使输出更加随机，而较低的值（如 0.2）将使输出更加集中和确定。 我们通常建议改变这个或top_p但不是两者。
        topN: temperature,
        // 自定义系统预设
        systemMessage: customSystemMessage,
        //百度用得到的参数 其他类型用不到
        rounds,
      } = groupConfig.modelInfo;

      /* 获取到本次需要调用的key */
      let currentRequestModelKey: any;
      if (userCredential) {
        currentRequestModelKey = {
          id: null,
          key: userCredential.apiKey,
          accessToken: null,
          proxyUrl: userCredential.baseUrl,
          model,
          maxModelTokens,
          maxResponseTokens,
        };
      } else if (!cusromPrompt && !BodyIsGpts) {
        currentRequestModelKey = await this.modelsService.getCurrentModelKeyInfo(model);
      } else {
        currentRequestModelKey = await this.modelsService.getRandomDrawKey();
      }
      if (!currentRequestModelKey) {
        throw new HttpException('当前流程所需要的模型已被管理员下架、请联系管理员上架专属模型！', HttpStatus.BAD_REQUEST);
      }

      // 记录使用的key和消费的token
      const { id: keyId, accessToken } = currentRequestModelKey || {};
      /* 用户状态检测 */
      await this.userService.checkUserStatus(req.user);
      // Logger.debug(arguParams.feeDeduction, 'ChatgptService');
      if (arguParams.feeDeduction !== false && !skipPlatformBilling) {
        /* 用户余额检测（团队共享时按团队所有者检测） */
        await this.userBalanceService.validateBalanceForUser(requestPayerUserId, deductType, deduct);
      } else {
        Logger.debug(`用户不扣费`, 'ChatgptService');
      }

      if (!hideResAxun && res) {
        res.setHeader('Content-type', 'application/octet-stream; charset=utf-8');
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('Cache-Control', 'no-store');
      }
      /* 敏感词检测 */
      await this.badwordsService.checkBadWords(prompt, req.user.id);
      Logger.debug(`当前用户检测无问题!`, 'ChatgptService');

      /* 自动回复 */
      const autoReplyRes = await this.autoreplyService.checkAutoReply(prompt);
      if (autoReplyRes && res) {
        const msg = { message: autoReplyRes, code: 500 };
        res.write(JSON.stringify(msg));
        Logger.debug('chatProcess autoReplyRes 对话结束', 'ChatgptService');
        return !hideResAxun && res.end();
      }

      /* 系统提示词优先级：body.systemMessage > app.preset > groupConfig.systemMessage > global systemPreMessage */
      if (systemMessage) {
        setSystemMessage = systemMessage;
      } else if (appId) {
        const appInfo = await this.appEntity.findOne({ where: { id: appId, status: In([1, 3, 4, 5]) } });
        if (!appInfo) {
          throw new HttpException('你当前使用的应用已被下架、请删除当前对话开启新的对话吧！', HttpStatus.BAD_REQUEST);
        }
        if (appInfo.preset) setSystemMessage = appInfo.preset;
      } else if (customSystemMessage) {
        setSystemMessage = customSystemMessage;
      } else {
        const currentDate = new Date().toISOString().split('T')[0];
        const systemPreMessage = await this.globalConfigService.getConfigs(['systemPreMessage']);
        setSystemMessage = (systemPreMessage || '') + `\n Current date: ${currentDate}`;
      }
      let netWorkPrompt = '';
      /* 使用联网模式 */
      if (usingNetwork) {
        netWorkPrompt = await compileNetwork(prompt);
        if (refsContent) {
          netWorkPrompt += refsContent;
        }
        if (!systemMessage) {
          const currentDate = new Date().toISOString().split('T')[0];
          const systemPreMessage = await this.globalConfigService.getConfigs(['systemPreMessage']);
          setSystemMessage = (systemPreMessage || '') + `\n Current date: ${currentDate}`;
        }
      }

      /* 整理本次请求全部数据 */
      const mergedOptions: any = await this.getRequestParams(options, setSystemMessage, currentRequestModelKey, groupConfig.modelInfo);

      const { key } = currentRequestModelKey;

      res && res.status(200);
      let response = null;
      let othersInfo = null;

      /**
       * @description:获取文件类型
       */
      const fileUrls = Array.isArray(body.file_url) ? body.file_url.filter(Boolean) : body.file_url ? [body.file_url] : [];
      // fileContent is one LONGTEXT column. mysql2 expands a raw array into separate SQL values.
      const logUrls = arguParams.logFileUrls ?? fileUrls;
      const fileContent = logUrls.length > 1 ? JSON.stringify(logUrls) : logUrls[0];
      let fileType: undefined | string = undefined;
      const multimodalBlocks = fileUrls.map((url) => buildMultimodalContentBlock(url)).filter((block) => Boolean(block));
      if (fileUrls.length) {
        // 是否是base64
        fileType = getFileType(fileUrls[0]);
      }
      // Logger.debug(`文件类型type: ${fileType}`, 'ChatgptService');

      try {
        if (res || onMessage) {
          let lastChat: ChatMessage | null = null;
          let isSuccess = false;

          /* 如果客户端终止请求、我们只存入终止前获取的内容、并且终止此次请求 拿到最后一次数据 虚构一个结构用户后续信息存入 */
          res &&
            res.on('close', async () => {
              if (isSuccess) return;
              abortController.abort();
              const prompt_tokens = (await getTokenCount(prompt)) || 0;
              const completion_tokens = (await getTokenCount(lastChat?.text)) || 0;
              const total_tokens = prompt_tokens + completion_tokens;

              // TODO  待优化
              /* 日志记录  */
              const curIp = getClientIp(req);
              const o: any = {
                appId,
                curIp,
                userId: req.user.id,
                type: DeductionKey.CHAT_TYPE,
                prompt: prompt && prompt.length > 2000 ? prompt.substring(0, 2000) + '...' : prompt,
                answer: '',
                promptTokens: prompt_tokens,
                completionTokens: 0,
                totalTokens: prompt_tokens,
                model,
                role: 'user',
                groupId,
                requestOptions: JSON.stringify({
                  options: null,
                  prompt: prompt && prompt.length > 2000 ? prompt.substring(0, 2000) + '...' : prompt,
                  references: storedReferences,
                }),
              };
              if (fileType) {
                o.fileType = fileType;
                o.fileContent = fileContent;
              }
              /* 用户询问 */
              await this.chatLogService.saveChatLog(o);

              // gpt回答
              await this.chatLogService.saveChatLog({
                appId,
                curIp,
                userId: req.user.id,
                type: DeductionKey.CHAT_TYPE,
                prompt: prompt && prompt.length > 2000 ? prompt.substring(0, 2000) + '...' : prompt,
                answer: lastChat?.text,
                promptTokens: prompt_tokens,
                completionTokens: completion_tokens,
                totalTokens: total_tokens,
                model,
                role: 'assistant',
                groupId,
                requestOptions: JSON.stringify({
                  options: {
                    model,
                    temperature,
                  },
                  prompt: prompt && prompt.length > 2000 ? prompt.substring(0, 2000) + '...' : prompt,
                }),
                conversationOptions: JSON.stringify({
                  conversationId: lastChat?.conversationId,
                  model,
                  parentMessageId: lastChat?.id,
                  temperature,
                }),
              });
              if (arguParams.feeDeduction !== false && !skipPlatformBilling) {
                /* 当用户回答一般停止时 也需要扣费 */
                const tokenFrequency = WishUtils.getThousand(total_tokens, deductToken);
                const modelDeduct = tokenFrequency * deduct;
                await this.userBalanceService.deductFromBalance(requestPayerUserId, deductType, modelDeduct, total_tokens, {
                  operatorId: req.user.id,
                  details: requestCanvasInfo ? { ...requestCanvasInfo, model } : { model },
                });
              } else {
                Logger.debug(`用户终止请求不扣费`, 'ChatgptService');
              }
            });

          /* openAi */
          if (Number(keyType) === 1) {
            const { parentMessageId, completionParams, systemMessage } = mergedOptions;
            const { temperature } = completionParams;

            const historyStartedAt = Date.now();
            let conversationStoreData: any = {};
            try {
              conversationStoreData = await history.buildMessageFromParentMessageId(
                usingNetwork ? netWorkPrompt : actualPrompt,
                {
                  parentMessageId,
                  systemMessage,
                  maxModelToken: maxModelTokens,
                  maxResponseTokens: maxResponseTokens,
                  maxRounds,
                },
                !!onMessage,
              );
            } catch (error) {
              Logger.error(`conversationStoreData error: ${error.message || error}`, 'ChatgptService');
            }

            const { context: messagesHistory } = conversationStoreData;
            // 小时
            // const currentHour = dayjs().hour();
            // const currentHourModelKey = `${currentHour}:${model}`;
            // const redisCurrentHour = await this.RedisCacheService.wishGet<string>(currentHourModelKey);
            // if (hourLimit != 0) {
            //   if (redisCurrentHour) {
            //     const currentHourModelValue = Number(redisCurrentHour);
            //     if (currentHourModelValue >= hourLimit) {
            //       // throw new HttpException(hourLimitMessage, HttpStatus.BAD_REQUEST);
            //       return res.write(JSON.stringify({ message: hourLimitMessage, code: 500 }));
            //     } else {
            //       await this.RedisCacheService.wishSet(currentHourModelKey, `${currentHourModelValue + 1}`, 60 * 60);
            //     }
            //   } else {
            //     await this.RedisCacheService.wishSet(currentHourModelKey, '1', 60 * 60);
            //   }
            // }

            // 天
            if (hourLimit != 0) {
              const currentDayTime = new Date().toLocaleDateString();
              const currentDayTimeModelKey = `${currentDayTime}:${model}:${req.user.id}`;
              const redisCurrentDayTimeRedisData = await this.RedisCacheService.wishGet<string>(currentDayTimeModelKey);
              if (redisCurrentDayTimeRedisData) {
                const currentDayTimeModelValue = Number(redisCurrentDayTimeRedisData);
                if (currentDayTimeModelValue >= hourLimit) {
                  // throw new HttpException(hourLimitMessage, HttpStatus.BAD_REQUEST);
                  return res.write(
                    JSON.stringify({
                      message: '您当前模型已超过24小时使用限制',
                      code: 500,
                    }),
                  );
                } else {
                  await this.RedisCacheService.wishSet(currentDayTimeModelKey, `${currentDayTimeModelValue + 1}`, 60 * 60 * 24);
                }
              } else {
                await this.RedisCacheService.wishSet(currentDayTimeModelKey, '1', 60 * 60 * 24);
              }
            }

            /**
             * @description:图片处理
             */
            const lastIndex = messagesHistory.length - 1;
            const baseText = messagesHistory[lastIndex].content;
            /**
             * @description:统一处理返回数据
             */
            if (fileType && multimodalBlocks.length) {
              const isGemini = typeof model === 'string' && /gemini/i.test(model);
              if (isGemini) {
                const baseTextValue = Array.isArray(baseText) ? baseText.map((b: any) => (b?.type === 'text' ? b?.text : '')).join('') : baseText;
                messagesHistory[lastIndex].content = [
                  {
                    type: 'text',
                    text: baseTextValue || '',
                  },
                  ...multimodalBlocks,
                ];
              } else {
                const supportedBlocks = multimodalBlocks.filter((block: any) => block?.type === 'image');
                const unsupportedUrls = multimodalBlocks
                  .filter((block: any) => block?.type !== 'image')
                  .map((block: any) => block?.url || block?.fileId || block?.name)
                  .filter(Boolean);
                const text = unsupportedUrls.length > 0 ? `${baseText}\n\n[附件]\n${unsupportedUrls.join('\n')}` : baseText;
                messagesHistory[lastIndex].content = [
                  {
                    type: 'text',
                    text,
                  },
                  ...supportedBlocks,
                ];
              }
            }
            if (wishCustomSystemMessage) {
              if (messagesHistory.length > 1) {
                messagesHistory[lastIndex].content = wishCustomSystemMessage;
                messagesHistory[lastIndex].role = 'assistant';
              } else {
                messagesHistory[lastIndex].content = wishCustomSystemMessage;
                messagesHistory[lastIndex].role = 'assistant';
              }
            }

            let sentReasoning = false;
            let sentText = false;
            const enableNativeTools = Boolean(enableTools) && (!km || customCapabilities.supportsTools !== false);
            Logger.debug(
              `chat setup model=${model} catalogMs=${catalogReadyAt - startedAt} credentialsMs=${credentialsReadyAt - catalogReadyAt} ` +
              `checksMs=${historyStartedAt - credentialsReadyAt} contextMs=${Date.now() - historyStartedAt}`,
              'ChatgptService',
            );
            const lcRes = await runNativeChat({
              km: Boolean(km),
              messages: messagesHistory,
              apiKey: modelKey,
              model,
              temperature,
              proxyUrl,
              enableTools: enableNativeTools,
              thinkingEnabled: Boolean(thinkingEnabled) && (!km || customCapabilities.supportsReasoning !== false),
              reasoningEffort: km && customCapabilities.reasoningEfforts?.length && !customCapabilities.reasoningEfforts.includes(reasoningEffort)
                ? customCapabilities.reasoningEfforts[0] : reasoningEffort,
              thinkingBudget,
              onProgress: (progress) => {
                const streamChunk = {
                  id: progress.id || this.conversationStore.getUuid(),
                  text: progress.text || '',
                  reasoningContent: progress.reasoningContent,
                  reasoning_content: progress.reasoningContent,
                  isFinish: Boolean(progress.isFinish),
                };
                if (res) {
                  res.write(`${JSON.stringify(streamChunk)}\n`);
                  // Brotli/gzip otherwise buffer small updates until well into the answer.
                  (res as Response & { flush?: () => void }).flush?.();
                  if (!sentReasoning && progress.reasoningContent) {
                    sentReasoning = true;
                    Logger.debug(`first reasoning model=${model} elapsedMs=${Date.now() - startedAt}`, 'ChatgptService');
                  }
                  if (!sentText && progress.text) {
                    sentText = true;
                    Logger.debug(`first text model=${model} elapsedMs=${Date.now() - startedAt}`, 'ChatgptService');
                  }
                }
                lastChat = streamChunk as any;
              },
              restrictToPublicUrl: skipPlatformBilling,
            });
            const chunk = {
              id: lcRes.id || this.conversationStore.getUuid(),
              text: lcRes.text,
              tool_calls: lcRes.tool_calls,
              reasoningContent: lcRes.reasoningContent,
              usage: lcRes.usage,
            };
            res && res.write(JSON.stringify(chunk));
            lastChat = chunk as any;
            response = {
              id: chunk.id,
              text: lcRes.text,
              reasoningContent: lcRes.reasoningContent,
              tool_calls: lcRes.tool_calls,
              detail: {
                model,
                parentMessageId,
                usage: lcRes.usage,
              },
            };
            isSuccess = true;
          }

          /* 百度文心 */
          if (Number(keyType) === 2) {
            let firstChunk = true;
            const { context: messagesHistory } = await history.buildMessageFromParentMessageId(usingNetwork ? netWorkPrompt : actualPrompt, {
              parentMessageId,
              maxRounds: addOneIfOdd(rounds),
            });
            response = await sendMessageFromBaidu(usingNetwork ? netWorkPrompt : messagesHistory, {
              temperature,
              accessToken,
              model,
              onProgress: (data) => {
                res && res.write(firstChunk ? JSON.stringify(data) : `\n${JSON.stringify(data)}`);
                firstChunk = false;
                lastChat = data;
              },
            });
            isSuccess = true;
          }

          /* 清华智谱 */
          if (Number(keyType) === 3) {
            let firstChunk = true;
            const { context: messagesHistory } = await history.buildMessageFromParentMessageId(usingNetwork ? netWorkPrompt : actualPrompt, {
              parentMessageId,
              maxRounds: addOneIfOdd(rounds),
            });
            response = await sendMessageFromZhipu(usingNetwork ? netWorkPrompt : messagesHistory, {
              temperature,
              key,
              model,
              onProgress: (data) => {
                res && res.write(firstChunk ? JSON.stringify(data) : `\n${JSON.stringify(data)}`);
                firstChunk = false;
                lastChat = data;
              },
            });
            isSuccess = true;
          }

          /* 分别将本次用户输入的 和 机器人返回的分两次存入到 store */
          const userMessageData: MessageInfo = {
            id: this.conversationStore.getUuid(),
            text: actualPrompt,
            role: 'user',
            name: undefined,
            usage: null,
            parentMessageId: parentMessageId,
            conversationId: response?.conversationId,
          };

          othersInfo = { model, parentMessageId };

          await history.setData(userMessageData);

          const assistantMessageData: MessageInfo = {
            id: response.id,
            text: response.text,
            role: 'assistant',
            name: undefined,
            usage: response.usage,
            parentMessageId: userMessageData.id,
            conversationId: response?.conversationId,
            reasoningContent: response?.reasoningContent,
          };

          await history.setData(assistantMessageData);

          othersInfo = { model, parentMessageId: userMessageData.id };
          /* 回答完毕 */
        } else {
          const { proxyResUrl } = await this.formatModelToken(currentRequestModelKey);
          const { parentMessageId, completionParams, systemMessage } = mergedOptions;
          const { model, temperature } = completionParams;
          const { context: messagesHistory } = await history.buildMessageFromParentMessageId(usingNetwork ? netWorkPrompt : actualPrompt, {
            parentMessageId,
            systemMessage,
            maxRounds: addOneIfOdd(rounds),
          });
          if (km) {
            const result = await runNativeChat({ km: true, messages: messagesHistory, model: currentRequestModelKey.model,
              apiKey: modelKey, proxyUrl: proxyResUrl, temperature, restrictToPublicUrl: true });
            response = { ...result, detail: { model: currentRequestModelKey.model, parentMessageId, usage: result.usage } };
          } else response = await sendMessageFromOpenAi(messagesHistory, {
            apiKey: modelKey,
            model,
            temperature,
            proxyUrl: proxyResUrl,
            onProgress: null,
            restrictToPublicUrl: skipPlatformBilling,
          });
        }

        /* 统一最终输出格式 */
        const formatResponse = await unifiedFormattingResponse(keyType, response, othersInfo);
        const { prompt_tokens = 0, completion_tokens = 0, total_tokens = 0 } = formatResponse.usage;

        Logger.debug(`deductType ${deductType} deduct ${deduct}  total_tokens ${total_tokens}`, 'ChatgptService');

        if (arguParams.feeDeduction !== false && !skipPlatformBilling) {
          const tokenFrequency = WishUtils.getThousand(total_tokens, deductToken);
          // 扣费金额
          const modelDeduct = tokenFrequency * deduct;
          await this.userBalanceService.deductFromBalance(requestPayerUserId, deductType, `${modelDeduct}`, total_tokens, {
            operatorId: req.user.id,
            details: requestCanvasInfo ? { ...requestCanvasInfo, model } : { model },
          });
          /* 记录key的使用次数 和使用token */
          await this.modelsService.saveUseLog(keyId, total_tokens);
        } else {
          Logger.debug(`用户终止请求不扣费`, 'ChatgptService');
        }

        const curIp = getClientIp(req);

        /* 用户询问 */
        const o: any = {
          appId,
          curIp,
          userId: req.user.id,
          type: DeductionKey.CHAT_TYPE,
          prompt: prompt && prompt.length > 2000 ? prompt.substring(0, 2000) + '...' : prompt,
          answer: '',
          promptTokens: prompt_tokens,
          completionTokens: 0,
          totalTokens: total_tokens,
          model: formatResponse.model,
          role: 'user',
          groupId,
          requestOptions: JSON.stringify({
            options: null,
            prompt: prompt && prompt.length > 2000 ? prompt.substring(0, 2000) + '...' : prompt,
            references: storedReferences,
          }),
        };
        if (fileType) {
          o.fileType = fileType;
          o.fileContent = fileContent;
        }
        await this.chatLogService.saveChatLog(o);

        // gpt回答
        await this.chatLogService.saveChatLog({
          appId,
          curIp,
          userId: req.user.id,
          type: DeductionKey.CHAT_TYPE,
          prompt: prompt && prompt.length > 2000 ? prompt.substring(0, 2000) + '...' : prompt,
          answer: formatResponse?.text,
          promptTokens: prompt_tokens,
          completionTokens: completion_tokens,
          totalTokens: total_tokens,
          model: model,
          role: 'assistant',
          groupId,
          requestOptions: JSON.stringify({
            options: {
              model: model,
              temperature,
              reasoningContent: formatResponse?.reasoningContent,
            },
            prompt: prompt && prompt.length > 2000 ? prompt.substring(0, 2000) + '...' : prompt,
            reasoningContent: formatResponse?.reasoningContent,
          }),
          conversationOptions: JSON.stringify({
            conversationId: response.conversationId,
            model: model,
            parentMessageId: response.id,
            temperature,
          }),
        });

        // Logger.debug(
        //   `本次调用: ${req.user.id} model: ${model} key -> ${key}, 模型名称: ${modelName}, 最大回复token: ${maxResponseTokens}`,
        //   'ChatgptService',
        // );

        const userBalance = await this.userBalanceService.queryUserBalance(req.user.id);
        response.userBanance = { ...userBalance };
        response.result && (response.result = '');
        response.is_end = true; //本次才是表示真的结束
        if (onMessage) {
          return response;
        }
        if (res) {
          return res.write(`\n${JSON.stringify(response)}`);
        } else {
          return response.text;
        }
      } catch (error) {
        const code = error?.response?.status || 400;
        const status = error?.response?.status || error?.statusCode || 400;
        if (km && response && status !== 402) {
          Logger.warn('Chat reply processing failed after model completion', 'ChatgptService');
          const message = '模型已返回结果，但处理回复时出错，请先检查对话记录';
          if (res) return res.write(JSON.stringify({ message, code: HttpStatus.INTERNAL_SERVER_ERROR }));
          throw new HttpException(message, HttpStatus.INTERNAL_SERVER_ERROR);
        }
        Logger.warn(`Chat completion failed (HTTP ${status})`, 'ChatgptService');

        if (km) {
          const message = status === 402 ? '额度不足，请检查剩余额度' : 'AI-PaaS 对话调用失败，请检查模型权限或稍后重试';
          if (res) return res.write(JSON.stringify({ message, code: status }));
          throw new HttpException(message, status === 402 ? 402 : 502);
        }
        // 400错误
        if (error.status && error.status === 402) {
          const errMsg = { message: `Catch Error ${error.message}`, code: 402 };
          if (res) {
            return res.write(JSON.stringify(errMsg));
          } else {
            throw new HttpException(error.message, HttpStatus.PAYMENT_REQUIRED);
          }
        }

        // 500错误
        if (!status) {
          if (res) {
            return res.write(JSON.stringify({ message: error.message, code: 500 }));
          } else {
            throw new HttpException(error.message, HttpStatus.BAD_REQUEST);
          }
        }

        let message = OpenAiErrorCodeMessage[status] ? OpenAiErrorCodeMessage[status] : '服务异常、请重新试试吧！！！';

        if (!skipPlatformBilling && error?.message.includes('The OpenAI account associated with this API key has been deactivated.') && Number(keyType) === 1) {
          await this.modelsService.lockKey(keyId, '当前模型key已被封禁、已冻结当前调用Key、尝试重新对话试试吧！', -1);
          message = '当前模型key已被封禁';
        }

        if (!skipPlatformBilling && error?.statusCode === 429 && error.message.includes('billing') && Number(keyType) === 1) {
          await this.modelsService.lockKey(keyId, '当前模型key余额已耗尽、已冻结当前调用Key、尝试重新对话试试吧！', -3);
          message = '当前模型key余额已耗尽';
        }

        if (error?.statusCode === 429 && error?.statusText === 'Too Many Requests') {
          message = '当前模型调用过于频繁、请重新试试吧！';
        }

        /* 提供了错误的秘钥 */
        if (!skipPlatformBilling && error?.statusCode === 401 && error.message.includes('Incorrect API key provided') && Number(keyType) === 1) {
          await this.modelsService.lockKey(keyId, '提供了错误的模型秘钥', -2);
          message = '提供了错误的模型秘钥、已冻结当前调用Key、请重新尝试对话！';
        }

        /* 模型有问题 */
        if (!skipPlatformBilling && error?.statusCode === 404 && error.message.includes('This is not a chat model and thus not supported') && Number(keyType) === 1) {
          await this.modelsService.lockKey(keyId, '当前模型不是聊天模型', -4);
          message = '当前模型不是聊天模型、已冻结当前调用Key、请重新尝试对话！';
        }

        /* 防止因为key的原因直接导致客户端以为token过期退出  401只给用于鉴权token中 */
        const errMsg = { message: message || 'Please check the back-end console', code: code === 401 ? 400 : code || 500 };

        if (res) {
          return res.write(JSON.stringify(errMsg));
        } else {
          throw new HttpException(errMsg.message, HttpStatus.BAD_REQUEST);
        }
      } finally {
        Logger.error('chatProcess finally 对话结束', 'ChatgptService');
        if (res && res.end && !hideResAxun) {
          res.end();
          Logger.debug('chatProcess finally res.end() 对话结束', 'ChatgptService');
        }
      }
    } catch (error) {
      const errMsg = `${error.message || error}`;
      Logger.error(`chatProcess error:${errMsg}`, 'ChatgptService');
      throw new HttpException(errMsg, HttpStatus.BAD_REQUEST);
    }
  }

  async draw(body: ChatDrawDto, req: Request) {
    assertPlatformToolAllowed(req);
    /* 敏感词检测 */
    await this.badwordsService.checkBadWords(body.prompt, req.user.id);
    await this.userService.checkUserStatus(req.user);
    // TODO 目前仅支持一张才这样计算
    const money = body?.quality === 'hd' ? 4 : 2;
    await this.userBalanceService.validateBalance(req, 'mjDraw', money);
    let images = [];
    /* 从3的卡池随机拿一个key */
    const detailKeyInfo = await this.modelsService.getRandomDrawKey();
    const keyId = detailKeyInfo?.id;
    const { key, proxyResUrl } = await this.formatModelToken(detailKeyInfo);
    try {
      const api = `${proxyResUrl}/v1/images/generations`;
      const params = { ...body, model: 'dall-e-3' };
      const res = await axios.post(api, { ...params, response_format: 'b64_json' }, { headers: { Authorization: `Bearer ${key}` } });
      images = res.data.data;
      const task = [];
      for (const item of images) {
        const filename = uuid.v4().slice(0, 10) + '.png';
        const buffer = Buffer.from(item.b64_json, 'base64');
        task.push(this.uploadService.uploadFile({ filename, buffer }));
      }
      const urls = await Promise.all(task);
      /* 绘制openai的dall-e2绘画也扣除的是绘画积分次数 */
      await this.userBalanceService.deductFromBalance(req.user.id, 'mjDraw', params?.quality === 'standard' ? 2 : 4, money, {
        operatorId: req.user.id,
        details: { model: 'dall-e-3' },
      });
      const curIp = getClientIp(req);
      const taskLog = [];
      const cosType = await this.uploadService.getUploadType();
      const [width, height] = body.size.split('x');
      urls.forEach((url) => {
        taskLog.push(
          this.chatLogService.saveChatLog({
            curIp,
            userId: req.user.id,
            type: DeductionKey.PAINT_TYPE,
            prompt: body.prompt,
            answer: url,
            fileInfo: JSON.stringify({
              cosType,
              width,
              height,
              cosUrl: url,
            }),
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            model: 'dall-e-3',
          }),
        );
      });
      await Promise.all(taskLog);
      return urls;
    } catch (error) {
      const status = error?.response?.status || 500;
      Logger.warn(`Image generation failed (HTTP ${status})`, 'DrawService');
      const message = String(error?.response?.data?.error?.message || '');
      if (status === 429) {
        throw new HttpException('当前请求已过载、请稍等会儿再试试吧！', HttpStatus.BAD_REQUEST);
      }
      if (status === 400 && message.includes('This request has been blocked by our content filters')) {
        throw new HttpException('您的请求已被系统拒绝。您的提示可能存在一些非法的文本。', HttpStatus.BAD_REQUEST);
      }
      if (status === 400 && message.includes('Billing hard limit has been reached')) {
        await this.modelsService.lockKey(keyId, '当前模型key已被封禁、已冻结当前调用Key、尝试重新对话试试吧！', -1);
        throw new HttpException('当前Key余额已不足、请重新再试一次吧！', HttpStatus.BAD_REQUEST);
      }
      if (status === 500) {
        throw new HttpException('绘制图片失败，请检查你的提示词是否有非法描述！', HttpStatus.BAD_REQUEST);
      }
      if (status === 401) {
        throw new HttpException('绘制图片失败，此次绘画被拒绝了！', HttpStatus.BAD_REQUEST);
      }
      throw new HttpException('绘制图片失败，请稍后试试吧！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 当前所有key的列表 */
  async getAllKeyList() {
    const list = await this.gptKeysEntity.find({
      where: { status: 1 },
      select: { id: true, key: true, weight: true, model: true, maxModelTokens: true, maxResponseTokens: true, openaiProxyUrl: true, openaiTimeoutMs: true },
    });
    const list3 = list.filter((t) => t.model.includes('gpt-3'));
    const list4 = list.filter((t) => t.model.includes('gpt-4'));
    this.keyPool = {
      list3,
      list4,
    };
  }

  /* 拿到代理地址 */
  async getModelProxyUrl(modelKey) {
    const openaiBaseUrl = await this.globalConfigService.getConfigs(['openaiBaseUrl']);
    return modelKey?.proxyUrl || openaiBaseUrl || 'https://api.openai.com';
  }

  /* TODO 区分整理不同默认的token数量管理 */
  async formatModelToken(detailKeyInfo) {
    /* global config */
    const {
      openaiModel3MaxTokens = 0,
      openaiModel3MaxTokensRes = 0,
      openaiModel3MaxTokens16k = 0,
      openaiModel3MaxTokens16kRes = 0,
      openaiModel4MaxTokens = 0,
      openaiModel4MaxTokensRes = 0,
      openaiModel4MaxTokens32k = 0,
      openaiModel4MaxTokens32kRes = 0,
      openaiBaseUrl = '',
    } = await this.globalConfigService.getConfigs([
      'openaiModel3MaxTokens',
      'openaiModel3MaxTokensRes',
      'openaiModel3MaxTokens16k',
      'openaiModel3MaxTokens16kRes',
      'openaiModel4MaxTokens',
      'openaiModel4MaxTokensRes',
      'openaiModel4MaxTokens32k',
      'openaiModel4MaxTokens32kRes',
      'openaiBaseUrl',
    ]);

    let maxToken = null;
    let maxTokenRes = null;
    let proxyResUrl = null;
    let { model, maxModelTokens = 0, maxResponseTokens = 0, proxyUrl = '', key } = detailKeyInfo;

    if (model.toLowerCase().includes('gpt-4')) {
      maxModelTokens >= 8192 && (maxModelTokens = 8192);
      maxTokenRes >= 4096 && (maxModelTokens = 4096);
      maxToken = maxModelTokens || openaiModel4MaxTokens || 8192;
      maxTokenRes = maxResponseTokens || openaiModel4MaxTokensRes || 4096;

      if (model.toLowerCase().includes('32k')) {
        maxModelTokens >= 32768 && (maxModelTokens = 32768);
        maxTokenRes >= 16384 && (maxModelTokens = 16384);
        maxToken = maxModelTokens || openaiModel4MaxTokens32k || 32768;
        maxTokenRes = maxResponseTokens || openaiModel4MaxTokens32kRes || 16384;
      }

      if (model.toLowerCase().includes('1106')) {
        maxModelTokens >= 16380 && (maxModelTokens = 16380);
        maxTokenRes >= 4096 && (maxModelTokens = 4096);
        maxToken = maxModelTokens || 16380;
        maxTokenRes = maxResponseTokens || 4096;
      }
    }
    if (model.toLowerCase().includes('gpt-3')) {
      maxModelTokens >= 4096 && (maxModelTokens = 4096);
      maxTokenRes >= 2000 && (maxModelTokens = 2000);
      maxToken = maxModelTokens || openaiModel3MaxTokens || 4096;
      maxTokenRes = maxResponseTokens || openaiModel3MaxTokensRes || 2000;

      if (model.toLowerCase().includes('16k')) {
        maxModelTokens >= 16384 && (maxModelTokens = 16384);
        maxTokenRes >= 8192 && (maxModelTokens = 8192);
        maxToken = maxModelTokens || openaiModel3MaxTokens16k || 16384;
        maxTokenRes = maxResponseTokens || openaiModel3MaxTokens16kRes || 8192;
      }

      if (model.toLowerCase().includes('1106')) {
        maxModelTokens >= 16384 && (maxModelTokens = 16384);
        maxTokenRes >= 4096 && (maxModelTokens = 4096);
        maxToken = maxModelTokens || 16384;
        maxTokenRes = maxResponseTokens || 4096;
      }
    }

    proxyResUrl = proxyUrl || openaiBaseUrl || 'https://api.openai.com';
    if (maxTokenRes >= maxToken) {
      maxTokenRes = Math.floor(maxToken / 2);
    }
    return {
      key,
      maxToken,
      maxTokenRes,
      proxyResUrl,
    };
  }

  async setChatBoxType(req: Request, body) {
    try {
      const { name, icon, order, id, status } = body;
      if (id) {
        return await this.chatBoxTypeEntity.update({ id }, { name, icon, order, status });
      } else {
        return await this.chatBoxTypeEntity.save({ name, icon, order, status });
      }
    } catch (error) {
      Logger.error(`setChatBoxType error: ${error.message || error}`, 'ChatBoxService');
    }
  }

  async delChatBoxType(req: Request, body) {
    const { id } = body;
    if (!id) {
      throw new HttpException('非法操作！', HttpStatus.BAD_REQUEST);
    }
    const count = await this.chatBoxEntity.count({ where: { typeId: id } });
    if (count) {
      throw new HttpException('当前分类下有未处理数据不可移除！', HttpStatus.BAD_REQUEST);
    }
    return await this.chatBoxTypeEntity.delete({ id });
  }

  async queryChatBoxType() {
    return await this.chatBoxTypeEntity.find({
      order: { order: 'DESC' },
    });
  }

  async setChatBox(req: Request, body) {
    const { title, prompt, appId, order, status, typeId, id, url } = body;
    if (!typeId) {
      throw new HttpException('缺失必要参数！', HttpStatus.BAD_REQUEST);
    }
    try {
      const params: any = { title, order, status, typeId, url };
      params.appId = appId || 0;
      params.prompt = prompt || '';
      if (id) {
        return await this.chatBoxEntity.update({ id }, params);
      } else {
        return await this.chatBoxEntity.save(params);
      }
    } catch (error) {
      Logger.error(`setChatBox error: ${error.message || error}`, 'ChatBoxService setChatBox');
    }
  }

  async delChatBox(req: Request, body) {
    const { id } = body;
    if (!id) {
      throw new HttpException('非法操作！', HttpStatus.BAD_REQUEST);
    }
    return await this.chatBoxEntity.delete({ id });
  }

  async queryChatBox() {
    const data = await this.chatBoxEntity.find({
      order: { order: 'DESC' },
    });
    const typeIds = [...new Set(data.map((t) => t.typeId))];
    const appIds = [...new Set(data.map((t) => t.appId))];
    const typeRes = await this.chatBoxTypeEntity.find({ where: { id: In(typeIds) } });
    const appRes = await this.appEntity.find({ where: { id: In(appIds) } });
    return data.map((item: any) => {
      const { typeId, appId } = item;
      item.typeInfo = typeRes.find((t) => t.id === typeId);
      item.appInfo = appRes.find((t) => t.id === appId);
      return item;
    });
  }

  async queryChatBoxFrontend() {
    const typeRes = await this.chatBoxTypeEntity.find({ order: { order: 'DESC' }, where: { status: true } });
    const boxinfos = await this.chatBoxEntity.find({ where: { status: true } });
    const appIds = [...new Set(boxinfos.map((t) => t.appId))];
    const appInfos = await this.appEntity.find({ where: { id: In(appIds) } });
    boxinfos.forEach((item: any) => {
      const app = appInfos.find((k) => k.id === item.appId);
      item.coverImg = app?.coverImg;
      return item;
    });
    return typeRes.map((t: any) => {
      t.childList = boxinfos.filter((box) => box.typeId === t.id && box.status);
      return t;
    });
  }

  async setChatPreType(req: Request, body) {
    try {
      const { name, icon, order, id, status } = body;
      if (id) {
        return await this.chatPreTypeEntity.update({ id }, { name, icon, order, status });
      } else {
        return await this.chatPreTypeEntity.save({ name, icon, order, status });
      }
    } catch (error) {
      Logger.error(`setChatPreType error: ${error.message || error}`, 'ChatBoxService setChatPreType');
    }
  }

  async delChatPreType(req: Request, body) {
    const { id } = body;
    if (!id) {
      throw new HttpException('非法操作！', HttpStatus.BAD_REQUEST);
    }
    const count = await this.chatBoxEntity.count({ where: { typeId: id } });
    if (count) {
      throw new HttpException('当前分类下有未处理数据不可移除！', HttpStatus.BAD_REQUEST);
    }
    return await this.chatPreTypeEntity.delete({ id });
  }

  async queryChatPreType() {
    return await this.chatPreTypeEntity.find({
      order: { order: 'DESC' },
    });
  }

  async setChatPre(req: Request, body) {
    const { title, prompt, appId, order, status, typeId, id, url } = body;
    if (!typeId) {
      throw new HttpException('缺失必要参数！', HttpStatus.BAD_REQUEST);
    }
    try {
      const params: any = { title, prompt, order, status, typeId, url };
      if (id) {
        return await this.chatPreEntity.update({ id }, params);
      } else {
        return await this.chatPreEntity.save(params);
      }
    } catch (error) {
      Logger.error(`setChatPre error: ${error.message || error}`, 'ChatBoxService setChatPre');
    }
  }

  async delChatPre(req: Request, body) {
    const { id } = body;
    if (!id) {
      throw new HttpException('非法操作！', HttpStatus.BAD_REQUEST);
    }
    return await this.chatPreEntity.delete({ id });
  }

  async queryChatPre() {
    const data = await this.chatPreEntity.find({
      order: { order: 'DESC' },
    });
    const typeIds = [...new Set(data.map((t) => t.typeId))];
    const typeRes = await this.chatPreTypeEntity.find({ where: { id: In(typeIds) } });
    return data.map((item: any) => {
      const { typeId, appId } = item;
      item.typeInfo = typeRes.find((t) => t.id === typeId);
      return item;
    });
  }

  async queryChatPreList() {
    const typeRes = await this.chatPreTypeEntity.find({ order: { order: 'DESC' }, where: { status: true } });
    const chatPreData = await this.chatPreEntity.find({ where: { status: true } });
    return typeRes.map((t: any) => {
      t.childList = chatPreData.filter((box) => box.typeId === t.id && box.status);
      return t;
    });
  }

  async gptsSearch(req: Request, params) {
    interface OriginalData {
      id: string;
      title: string;
      link: string;
      description: string;
      favicon: string;
    }
    interface NowData {
      id: string;
      gid: string;
      name: string;
      logo: string;
      info: string;
      author_id: string;
      author_name: string;
      use_cnt: string;
      bad: string;
      type: string;
    }
    let data: OriginalData[] = [];
    let nowData: NowData[] = [];
    if (true) {
      const { keyword, pageIndex } = params;
      if (!pageIndex && !keyword) {
        const resp = await baseRequest<{
          gpts: NowData[];
        }>({
          url: `https://gpts.ddaiai.com/open/gpts`,
        });
        // return resp.gpts;
        nowData = resp.gpts;
      }
      if (params.keyword) {
        const resp = await baseRequest<{
          data: {
            list: NowData[];
          };
        }>({
          url: `https://gpts.ddaiai.com/open/gptsapi/search?q=${params.keyword}`,
        });
        // return resp.data.list;
        nowData = resp.data.list;
      } else {
        const resp = await baseRequest<{
          gpts: NowData[];
        }>({
          url: `https://gpts.ddaiai.com/open/gptsapi/list/${pageIndex}`,
        });
        // return resp.gpts;
        nowData = resp.gpts;
      }
      if (nowData.length) {
        data = nowData.map((item) => {
          return {
            id: item.gid,
            title: item.name,
            link: '',
            description: item.info,
            favicon: item.logo,
          };
        });
      }
      if (data.length) {
        return {
          data: data.map((item) => {
            return {
              ...item,
              id: item.id.replace('gpt-4-gizmo-', ''),
            };
          }),
        };
      }
    }
    const apiKey = await this.globalConfigService.getConfigs(['gptsKey']);
    let url = await this.globalConfigService.getConfigs(['gptsRealyAddress']);
    url = `${url}/v1/gpts/search?search=${params.keyword}`;
    return fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    })
      .then((response) => response.text())
      .then(async (result) => {
        const gpts = JSON.parse(result);
        return gpts;
      })
      .catch((error) => {
        throw new HttpException(error, HttpStatus.BAD_REQUEST);
      });
  }
  /* 通过模型拿到当前模型支持的最大上下文 */
  async getMaxTokenFromModelWithOpenAi(model: string, maxModelToken, maxResToken) {
    let maxToken = 4096;
    let maxRes = 2048;

    if (model.toLowerCase().includes('gpt-4')) {
      /* 普通的4 是8196最大token  32k为32768 */
      maxToken = maxModelToken >= 8196 ? 8196 : maxModelToken;
      maxRes = maxResToken >= 4096 ? 4096 : maxResToken;

      /* 32k模型最大回复 */
      if (model.toLowerCase().includes('32k')) {
        maxToken = maxModelToken >= 32768 ? 32768 : maxModelToken;
        maxRes = maxResToken >= 16000 ? 16000 : maxResToken;
      }

      /* gpt4 1106 或者 preview  最大 128k  回复最大 4096 */
      if (model.toLowerCase().includes('gpt-4-1106') || model.toLowerCase().includes('gpt-4-vision-preview')) {
        maxToken = maxModelToken >= 128000 ? 128000 : maxModelToken;
        maxRes = maxResToken >= 4096 ? 4096 : maxResToken;
      }
    }

    /* 3的模型 */
    if (model.toLowerCase().includes('gpt-3')) {
      /* 普通的模型 最大上下文4096   */
      maxToken = maxModelToken >= 4096 ? 4096 : maxModelToken;
      maxRes = maxResToken >= 2048 ? 2048 : maxResToken;

      if (model.toLowerCase().includes('16k')) {
        maxToken = maxModelToken >= 16384 ? 16384 : maxModelToken;
        maxRes = maxResToken >= 8000 ? 8000 : maxResToken;
      }

      if (model.toLowerCase().includes('1106')) {
        maxToken = maxModelToken >= 16384 ? 16384 : maxModelToken;
        maxRes = maxResToken >= 8000 ? 8000 : maxResToken;
      }
    }

    return {
      maxToken,
      maxRes,
    };
  }

  getImageFormat(base64String) {
    // 截取 base64 字符串的前面一部分，通常是包含图像格式信息的部分
    const header = base64String.slice(0, 30);

    // 根据常见的图像格式的头部信息来匹配格式
    if (header.includes('data:image/jpeg;base64')) {
      return 'jpeg';
    } else if (header.includes('data:image/png;base64')) {
      return 'png';
    } else if (header.includes('data:image/gif;base64')) {
      return 'gif';
    } else if (header.includes('data:image/webp;base64')) {
      return 'webp';
    } else {
      // 如果无法识别图像格式，返回 null
      return null;
    }
  }

  async chatFanyi(
    {
      text,
      toLanguage = '英语',
    }: {
      text: string;
      // 翻译到的语言
      toLanguage: string;
    },
    req: any,
    res: any,
  ) {
    const fanyiMode = (await this.globalConfigService.getConfigs(['fanyiMode'])) as 'baidu' | 'chatgpt';
    // Logger.debug(`[SearchService text]: ${text} fanyiMode: ${fanyiMode}`, 'SearchService');
    switch (fanyiMode) {
      default:
      case 'baidu':
        const data = await this.convertToEnglish(text);
        res.write(data);
        res.end();
        return;
      case 'chatgpt':
        // const Prompt = `我希望你能担任${toLanguage}翻译、拼写校对和修辞改进的角色。我会用任何语言和你交流，你会识别语言，将其翻译并用更为优美和精炼的${toLanguage}回答我。请将我简单的词汇和句子替换成更为优美和高雅的表达方式，确保意思不变，但使其更具文学性。请仅回答更正和改进的部分，不要写解释。我的第一句话是“${text}”，请翻译它。`;
        const Prompt = `把“${text}”翻译成${toLanguage}，仅做翻译，不做解释。`;
        const defaultModel = await this.modelsService.findOne({
          defaultKey: '1',
        });
        if (!defaultModel) {
          throw new HttpException('默认模型不存在', HttpStatus.BAD_REQUEST);
        }
        let chatText = '测试';
        try {
          chatText = '';
          await this.chatProcess(
            {
              prompt: Prompt,
              model: defaultModel.model,
              options: {
                model: defaultModel.model,
                usingNetwork: true,
              },
            },
            req,
            undefined,
            (chat) => {
              chatText = chat;
              // Logger.debug(`[SearchService text]: ${chat}`);
            },
          );
        } catch (error) {}
        res.write(chatText);
        res.end();
        return;
    }
  }
  async convertToEnglish(text: string) {
    if (!text) throw new HttpException(`请输入要翻译的内容!`, HttpStatus.BAD_REQUEST);
    const { baiduFanyiAppId, baiduFanyiSecret } = await this.globalConfigService.getConfigs(['baiduFanyiAppId', 'baiduFanyiSecret']);
    if (!baiduFanyiAppId || !baiduFanyiSecret) {
      throw new HttpException(`当前管理员还未开放翻译服务、请联系管理员开通吧!`, HttpStatus.BAD_REQUEST);
    }
    const salt = Date.now().toString();
    const sign = crypto
      .createHash('md5')
      .update(baiduFanyiAppId + text + salt + baiduFanyiSecret)
      .digest('hex');
    const url = 'https://fanyi-api.baidu.com/api/trans/vip/translate';
    const params = {
      q: text.toString(),
      from: 'auto',
      to: 'en',
      appid: baiduFanyiAppId,
      salt,
      sign,
    };
    const res = await axios.post(url, params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 1000 * 3,
    });

    const { from, to, trans_result, error_code, error_msg } = res.data;
    if (error_code) {
      Logger.error(`翻译失败[${error_code}][${error_msg}]!`);
      throw new HttpException(`翻译失败[${error_code}][${error_msg}]!`, HttpStatus.BAD_REQUEST);
    }
    if (!trans_result || !trans_result.length) {
      Logger.error(`翻译失败[${error_code}][${error_msg}]!`);
      throw new HttpException(`翻译失败[${error_code}][${error_msg}]!`, HttpStatus.BAD_REQUEST);
    } else {
    }
    return trans_result[0].dst;
  }
}
