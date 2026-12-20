import { kmContext } from '../auth/km-models';
import { HttpException, HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, Repository } from 'typeorm';
import { ModelsEntity } from './models.entity';
import { SetModelDto } from './dto/setModel.dto';
import { QueryModelDto } from './dto/queryModel.dto';
import { ModelsMapCn } from '@/common/constants/status.constant';
import { getAccessToken } from '../chatgpt/baidu';
import { getRandomItemFromArray, hideString } from '@/common/utils';
import { ModelCategoryService } from '@/modules/model_category/category.service';
import { ModelsellExecutionContext } from '../modelsell/modelsell-context';
import { ModelDisplayConfigService } from '../modelDisplayConfig/modelDisplayConfig.service';

@Injectable()
export class ModelsService {
  constructor(
    @InjectRepository(ModelsEntity)
    private readonly modelsEntity: Repository<ModelsEntity>,
    private readonly modelCategoryService: ModelCategoryService,
    private readonly modelsellContext: ModelsellExecutionContext,
    private readonly modelDisplayConfigService: ModelDisplayConfigService,
  ) {}

  private modelTypes = [];
  private modelMaps = {};
  private keyList = {};

  private keyPoolMap = {}; // 记录每个模型的所有key 并且记录顺序
  private keyPoolIndexMap = {}; // 记录每个模型的当前调用的下标

  async onModuleInit() {
    await this.initCalcKey();
    this.refreshBaiduAccesstoken();
  }

  /* 初始化整理所有key 进行分类并且默认一个初始模型配置 默认是配置的第一个分类的第一个key为准 */
  async initCalcKey() {
    this.keyPoolMap = {};
    this.keyPoolIndexMap = {};
    this.keyList = {};
    this.modelMaps = {};
    this.modelTypes = [];
    const allKeys = await this.modelsEntity.find({ where: { status: true } });
    const keyTypes = allKeys.reduce((pre: any, cur) => {
      if (!pre[cur.keyType]) {
        pre[cur.keyType] = [cur];
      } else {
        pre[cur.keyType].push(cur);
      }
      return pre;
    }, {});
    this.modelTypes = Object.keys(keyTypes).map((keyType) => {
      return { label: ModelsMapCn[keyType], val: keyType };
    });
    this.modelMaps = keyTypes;
    this.keyList = {};
    allKeys.forEach((keyDetail) => {
      const { keyType, model, keyWeight } = keyDetail;
      if (!this.keyPoolMap[model]) this.keyPoolMap[model] = [];
      for (let index = 0; index < keyWeight; index++) {
        this.keyPoolMap[model].push(keyDetail);
      }
      if (!this.keyPoolIndexMap[model]) this.keyPoolIndexMap[model] = 0;
      if (!this.keyList[keyType]) this.keyList[keyType] = {};
      if (!this.keyList[keyType][model]) this.keyList[keyType][model] = [];
      this.keyList[keyType][model].push(keyDetail);
    });
  }

  /* lock key 自动锁定key */
  async lockKey(keyId, remark, keyStatus = -1) {
    if (this.modelsellContext.current()) return;
    const res = await this.modelsEntity.update({ id: keyId }, { status: false, keyStatus, remark });
    Logger.error(`key: ${keyId} 欠费或被官方封禁导致不可用，已被系统自动锁定`);
    this.initCalcKey();
  }

  /* 获取本次调用key的详细信息 */
  async getCurrentModelKeyInfo(model) {
    if (!this.keyPoolMap[model]) {
      throw new HttpException('当前调用模型已经被移除、请重新选择模型！', HttpStatus.BAD_REQUEST);
    }
    /* 调用下标+1 */
    this.keyPoolIndexMap[model]++;
    /* 判断下标超出边界没有 */
    const index = this.keyPoolIndexMap[model];
    if (index >= this.keyPoolMap[model].length) this.keyPoolIndexMap[model] = 0;
    const key = this.keyPoolMap[model][this.keyPoolIndexMap[model]];
    return this.withModelsellCredential(key);
  }

  async findDefaultModelDeduction() {
    if (kmContext.getStore()) return null;
    return this.modelsEntity.findOne({
      where: { defaultKey: '1' },
      select: { deduct: true, deductType: true },
    });
  }

  /* 通过现有配置的key和分类给到默认的配置信息 默认给到第一个分类的第一个key的配置 */
  async getBaseConfig(appId?: number): Promise<any> {
    const chatCatalog = await this.modelDisplayConfigService.clientList('chat');
    if (chatCatalog.length) {
      const first = chatCatalog[0];
      const capabilities = first.capabilities || {};
      return {
        modelTypeInfo: { label: kmContext.getStore() ? 'AI-PaaS' : '用户自定义 API', val: '1' },
        modelInfo: {
          keyType: '1',
          modelName: first.displayName,
          model: first.model,
          maxModelTokens: Number(capabilities.maxModelTokens || 128000),
          maxResponseTokens: Number(capabilities.maxResponseTokens || 4096),
          systemMessage: '',
          deductType: 'model3',
          deduct: 0,
          maxRounds: Number(capabilities.maxRounds || 12),
          rounds: Math.min(8, Number(capabilities.maxRounds || 12)),
          deductToken: 1000,
          isMultimodal: Boolean(capabilities.isMultimodal),
        },
      };
    }
    if (kmContext.getStore()) throw new HttpException('当前组织没有可用的对话模型', HttpStatus.FORBIDDEN);
    if (!this.modelTypes.length || !Object.keys(this.modelMaps).length) return;
    /* 有appid只可以使用openai 的 模型 */
    const modelTypeInfo = appId ? this.modelTypes.find((item) => Number(item.val) === 1) : this.modelTypes[0];

    // 是否有默认的配置项
    let defaultModel: ModelsEntity;
    Object.values(this.modelMaps).forEach((item: ModelsEntity[]) => {
      item.forEach((model) => {
        if (model.defaultKey == '1') {
          defaultModel = model;
          // 暂停
          return;
        }
      });
      if (defaultModel) {
        return;
      }
    });

    // TODO 第0个会有问题  先添加的4默认就是模型4了  后面优化下
    if (!modelTypeInfo) return;
    const { keyType, modelName, model, maxModelTokens, maxResponseTokens, deductType, deduct, maxRounds, deductToken } = defaultModel
      ? defaultModel
      : this.modelMaps[modelTypeInfo.val][0]; // 取到第一个默认的配置项信息
    return {
      modelTypeInfo,
      modelInfo: {
        keyType,
        modelName,
        model,
        maxModelTokens,
        maxResponseTokens,
        topN: 0.8,
        systemMessage: '',
        deductType,
        deduct,
        maxRounds,
        rounds: 8,
        deductToken,
      },
    };
  }

  private withMaskedSecrets(model: ModelsEntity) {
    return { ...model, key: model.key ? '••••••••' : '', secret: model.secret ? '••••••••' : '', accessToken: '' };
  }

  async setModel(params: SetModelDto) {
    params = { ...params };
    delete (params as any).accessToken;
    const { id, defaultKey } = params;
    const masked = (value: any) => value === '••••••••' || (Array.isArray(value) && value.length === 1 && value[0] === '••••••••');
    if (id) {
      if (masked(params.key)) delete params.key;
      if (Array.isArray(params.key)) {
        if (params.key.length !== 1) throw new HttpException('请为该模型提供一个凭据', HttpStatus.BAD_REQUEST);
        (params as any).key = params.key[0];
      }
      if (masked(params.secret)) delete params.secret;
      const previous = await this.modelsEntity.findOne({ where: { id } });
      if (!previous) throw new HttpException('模型不存在', HttpStatus.NOT_FOUND);
      if (params.proxyUrl !== undefined && (previous.proxyUrl || '') !== (params.proxyUrl || '') &&
          ((!params.key && previous.key) || (!params.secret && previous.secret))) {
        throw new HttpException('更换上游地址需重新提供该地址的凭据', HttpStatus.BAD_REQUEST);
      }
    } else if (masked(params.key) || masked(params.secret)) {
      throw new HttpException('请提供新凭据', HttpStatus.BAD_REQUEST);
    }
    params.status && (params.keyStatus = 1);
    if (params.isMultimodal && params.isArbitraryMultimodal) {
      throw new HttpException('多模态和任意多模态不能同时设置！', HttpStatus.BAD_REQUEST);
    }
    if (defaultKey == '1') {
      await this.modelsEntity.update({ defaultKey: '1' }, { defaultKey: '0' });
    }
    if (id) {
      const res = await this.modelsEntity.update({ id }, params as any);
      await this.initCalcKey();
      return res.affected > 0;
    }

    const { keyType, key } = params;
    if (keyType !== 1) {
      const res = await this.modelsEntity.save(params as any);
      await this.initCalcKey();
      if (keyType === 2) {
        // 百度模型需要刷新 access token。
        this.refreshBaiduAccesstoken();
      }
      return this.withMaskedSecrets(res);
    }

    const data = (key as string[]).map((item) => ({ ...params, key: item }));
    const res = await this.modelsEntity.save(data as any);
    await this.initCalcKey();
    return (res as any[]).map(model => this.withMaskedSecrets(model));
  }

  async delModel({ id }) {
    if (!id) {
      throw new HttpException('缺失必要参数！', HttpStatus.BAD_REQUEST);
    }
    const m = await this.modelsEntity.findOne({ where: { id } });
    if (!m) {
      throw new HttpException('当前账号不存在！', HttpStatus.BAD_REQUEST);
    }
    const res = await this.modelsEntity.delete({ id });
    await this.initCalcKey();
    return res;
  }

  async queryModels(req, params: QueryModelDto) {

    const { keyType, key, status, model, page = 1, size = 10 } = params;
    // const where: any = {};
    // keyType && (where.keyType = keyType);
    // model && (where.model = model);
    // status && (where.status = Number(status) === 1 ? true : false);
    // key && (where.key = Like(`%${key}%`));

    const queryBuilder = this.modelsEntity.createQueryBuilder('models');

    keyType && queryBuilder.andWhere('models.keyType = :keyType', { keyType });
    model && queryBuilder.andWhere('models.model = :model', { model });
    status && queryBuilder.andWhere('models.status = :status', { status: Number(status) === 1 ? true : false });
    const [rows, count] = await queryBuilder
      .take(size)
      .skip((page - 1) * size)
      .getManyAndCount();

    // const [rows, count] = await this.modelsEntity.findAndCount({
    //   where: where,
    //   skip: (page - 1) * size,
    //   take: size,
    // });
    return { rows: rows.map(row => this.withMaskedSecrets(row)), count };
  }

  /* 客户端查询到的所有的配置的模型类别 以及类别下自定义的多少中文模型名称 */
  async modelsList() {
    const chatCatalog = await this.modelDisplayConfigService.clientList('chat');
    const km = kmContext.getStore();
    if (chatCatalog.length || km) {
      const category = km ? [{ id: 1, name: 'AI-PaaS', icon: '' }] : await this.modelCategoryService.findAll();
      const categoryIcons = new Map(category.map((item) => [Number(item.id), item.icon] as const));
      return {
        modelTypeList: [{ label: kmContext.getStore() ? 'AI-PaaS' : '用户自定义 API', val: '1' }],
        modelMaps: {
          '1': chatCatalog.map((item) => {
            const capabilities = item.capabilities || {};
            const hasPlatformKey = Boolean(km || this.keyPoolMap[item.model]?.length);
            const modelNameKey = String(item.model || '').toLowerCase();
            const inferredReasoning = /claude|anthropic/.test(modelNameKey)
              ? { supportsReasoning: true, reasoningType: 'thinking', reasoningLabel: '扩展思考' }
              : /gemini/.test(modelNameKey)
                ? { supportsReasoning: true, reasoningType: 'thinking_config', reasoningLabel: '思考过程' }
                : /gpt-?5|o[134](?:-|$)/.test(modelNameKey)
                  ? { supportsReasoning: true, reasoningType: 'reasoning_effort', reasoningLabel: '推理过程' }
                  : { supportsReasoning: false, reasoningType: 'none', reasoningLabel: '' };
            return {
              modelName: item.displayName,
              model: item.model,
              deduct: 0,
              deductType: 'model3',
              maxRounds: Number(capabilities.maxRounds || 12),
              isMultimodal: Boolean(capabilities.isMultimodal),
              isArbitraryMultimodal: Boolean(capabilities.isArbitraryMultimodal),
              category_id: km ? 1 : item.categoryId,
              icon: item.icon || categoryIcons.get(Number(item.categoryId)) || '',
              order: 100000 - Number(item.sort || 0),
              desc: item.description,
              maxModelTokens: Number(capabilities.maxModelTokens || 128000),
              maxResponseTokens: Number(capabilities.maxResponseTokens || 4096),
              isShow: '1',
              deductToken: 1000,
              supportsTools: Boolean(capabilities.supportsTools),
              supportsReasoning: capabilities.supportsReasoning !== undefined ? Boolean(capabilities.supportsReasoning) : inferredReasoning.supportsReasoning,
              reasoningType: capabilities.reasoningType || inferredReasoning.reasoningType,
              reasoningEfforts: capabilities.reasoningEfforts || [],
              thinkingBudgets: capabilities.thinkingBudgets || [],
              reasoningLabel: capabilities.reasoningLabel || inferredReasoning.reasoningLabel,
              billingSource: km ? 'ai_paas' : hasPlatformKey ? 'platform_or_custom_api' : 'user_custom_api',
              requiresCustomCredential: !hasPlatformKey,
            };
          }),
        },
        modelCategory: category,
      };
    }
    const cloneModelMaps = JSON.parse(JSON.stringify(this.modelMaps)) as any[];
    // console.log('cloneModelMaps', cloneModelMaps);
    // Object.keys(cloneModelMaps).forEach(async (key) => {
    //   cloneModelMaps[key] = Array.from(
    //     cloneModelMaps[key]
    //       .map(async (t) => {
    //         const { modelName, model, deduct, deductType, maxRounds, isMultimodal, category_id, icon } = t;
    //         return { modelName, model, deduct, deductType, maxRounds, isMultimodal, category_id, icon };
    //       })
    //       .reduce((map, obj) => map.set(obj.modelName, obj), new Map())
    //       .values(),
    //   );
    // });
    Object.keys(cloneModelMaps).forEach(async (key) => {
      // 注意这里我们添加了async关键字
      const promises = cloneModelMaps[key].map(async (t) => {
        const {
          modelName,
          model,
          deduct,
          deductType,
          maxRounds,
          isMultimodal,
          category_id,
          icon,
          order,
          desc,
          maxModelTokens,
          maxResponseTokens,
          isArbitraryMultimodal,
          isShow,
          deductToken,
        } = t;
        return {
          modelName,
          model,
          deduct,
          deductType,
          maxRounds,
          isMultimodal,
          category_id,
          icon,
          order,
          desc,
          maxModelTokens,
          maxResponseTokens,
          isArbitraryMultimodal,
          isShow,
          deductToken,
        };
      });

      // 使用Promise.all等待所有promise完成
      const results = await Promise.all(promises);
      // 聚合同名模型，选择排序值最大的一条，补充描述/图标
      const agg = new Map<string, any>();
      for (const obj of results) {
        const key = obj.modelName;
        const curOrder = Number(obj.order || 0);
        if (!agg.has(key)) {
          agg.set(key, { ...obj, order: curOrder });
          continue;
        }
        const prev = agg.get(key);
        const prevOrder = Number(prev.order || 0);
        if (curOrder > prevOrder) {
          agg.set(key, { ...prev, ...obj, order: curOrder, desc: obj.desc ?? prev.desc, icon: obj.icon ?? prev.icon });
        } else {
          // 保留较大排序值，补充缺失字段
          prev.desc = prev.desc ?? obj.desc;
          prev.icon = prev.icon ?? obj.icon;
          agg.set(key, prev);
        }
      }
      const arr = Array.from(agg.values());

      cloneModelMaps[key] = arr
        .filter((item) => (item as any).isShow == '1')
        .sort((a, b) => Number((b as any).order || 0) - Number((a as any).order || 0));
    });
    // return Logger.log('cloneModelMaps', cloneModelMaps);
    const category = await this.modelCategoryService.findAll();
    return {
      modelTypeList: this.modelTypes,
      modelMaps: cloneModelMaps,
      modelCategory: category,
    };
  }

  /* 记录使用次数和使用的token数量 */
  async saveUseLog(id, useToken) {
    if (this.modelsellContext.current()) return;
    await this.modelsEntity
      .createQueryBuilder()
      .update(ModelsEntity)
      .set({ useCount: () => 'useCount + 1', useToken: () => `useToken + ${useToken}` })
      .where('id = :id', { id })
      .execute();
  }

  async refreshBaiduAccesstoken() {
    const allKeys = await this.modelsEntity.find({ where: { keyType: 2 } });
    const keysMap: any = {};
    allKeys.forEach((keyInfo) => {
      const { key, secret } = keyInfo;
      if (!keysMap.key) {
        keysMap[key] = [{ keyInfo }];
      } else {
        keysMap[key].push(keyInfo);
      }
    });
    Object.keys(keysMap).forEach(async (key) => {
      const { secret, id } = keysMap[key][0]['keyInfo'];
      const accessToken: any = await getAccessToken(key, secret);
      await this.modelsEntity.update({ key }, { accessToken });
    });

    setTimeout(() => {
      this.initCalcKey();
    }, 1000);
  }

  /* 获取一张绘画key */
  async getRandomDrawKey() {
    const drawkeys = await this.modelsEntity.find({ where: { isDraw: true, status: true } });
    if (!drawkeys.length) {
      throw new HttpException('当前未指定特殊模型KEY、前往后台模型池设置吧！', HttpStatus.BAD_REQUEST);
    }
    return this.withModelsellCredential(getRandomItemFromArray(drawkeys));
  }

  /* 获取所有key */
  async getAllKey() {
    return await this.modelsEntity.find();
  }

  async findOne(params: Partial<ModelsEntity>) {
    const { id, model, status } = params;
    const queryBuilder = this.modelsEntity.createQueryBuilder('models');
    id && queryBuilder.andWhere('models.id = :id', { id });
    model && queryBuilder.andWhere('models.model = :model', { model });
    status && queryBuilder.andWhere('models.status = :status', { status });
    return this.withModelsellCredential(await queryBuilder.getOne());
  }

  private withModelsellCredential<T extends ModelsEntity | null | undefined>(model: T): T {
    const credential = this.modelsellContext.current();
    if (!model || !credential) return model;
    return { ...model, keyType: 1, key: credential.apiKey, secret: '', accessToken: '', proxyUrl: credential.baseUrl } as T;
  }
}
