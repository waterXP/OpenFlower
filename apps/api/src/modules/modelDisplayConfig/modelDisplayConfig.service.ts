import { kmCapabilities, kmDefinitionForModel } from './km';
import { kmCatalog, kmContext, kmProfile } from '../auth/km-models';
import { warmKmChatGateways } from '../chatgpt/km-chat-transport';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModelDisplayConfigEntity, ModelDisplayScene } from './modelDisplayConfig.entity';
import { normalizeSeedanceCapabilities } from '../lumaVideo/common/seedanceCapabilities';

const SCENES = ['chat', 'image', 'video'];
const LOBE_ICON_IDENTIFIER = /^[A-Z][A-Za-z0-9]*(?:\.(?:Color|Mono|Text|TextCn|BrandColor))?$/;

@Injectable()
export class ModelDisplayConfigService {
  constructor(
    @InjectRepository(ModelDisplayConfigEntity)
    private readonly modelDisplayConfigRepo: Repository<ModelDisplayConfigEntity>,
  ) {}

  private normalizeScene(scene: any): ModelDisplayScene {
    if (!SCENES.includes(String(scene))) {
      throw new HttpException('scene参数错误', HttpStatus.BAD_REQUEST);
    }
    return scene as ModelDisplayScene;
  }

  private normalizeBoolean(v: any, fallback = true) {
    if (v === undefined || v === null || v === '') return fallback ? 1 : 0;
    return v === true || v === 1 || v === '1' ? 1 : 0;
  }

  private normalizeIcon(_scene: ModelDisplayScene, icon: any) {
    const value = String(icon || '').trim();
    if (value && !LOBE_ICON_IDENTIFIER.test(value)) {
      throw new HttpException('图标必须使用LobeHub标识，例如 ByteDance.Color', HttpStatus.BAD_REQUEST);
    }
    return value;
  }

  private normalizePositiveInt(value: any, fallback: number) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
  }

  private normalizeCapabilities(scene: ModelDisplayScene, capabilities: any, model = '') {
    const raw = capabilities && typeof capabilities === 'object' ? capabilities : {};
    if (raw.channel === 'km') {
      // Do not let generic Seedance defaults turn an explicit zero back into the channel limit.
      const preset = kmDefinitionForModel(scene, model);
      if (preset) return kmCapabilities(preset, raw);
    }
    if (scene === 'chat') {
      return {
        maxModelTokens: this.normalizePositiveInt(raw.maxModelTokens, 128000),
        maxResponseTokens: this.normalizePositiveInt(raw.maxResponseTokens, 4096),
        maxRounds: this.normalizePositiveInt(raw.maxRounds, 12),
        isMultimodal: !!raw.isMultimodal,
        isArbitraryMultimodal: !!raw.isArbitraryMultimodal,
        supportsTools: !!raw.supportsTools,
        supportsReasoning: !!raw.supportsReasoning,
        reasoningType: ['reasoning_effort', 'thinking', 'thinking_config', 'none'].includes(raw.reasoningType)
          ? raw.reasoningType
          : 'none',
        reasoningEfforts: Array.isArray(raw.reasoningEfforts) ? raw.reasoningEfforts.map(String).filter(Boolean) : ['low', 'medium', 'high'],
        thinkingBudgets: Array.isArray(raw.thinkingBudgets)
          ? raw.thinkingBudgets.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
          : [1024, 4096, 8192],
        reasoningLabel: String(raw.reasoningLabel || '').trim(),
      };
    }
    if (scene === 'image') {
      return {
        ratios: Array.isArray(raw.ratios) ? raw.ratios : [],
        sizes: Array.isArray(raw.sizes) ? raw.sizes : [],
        maxRefImages: Number(raw.maxRefImages || 0),
        supportsStyleRef: !!raw.supportsStyleRef,
        supportsCharacterRef: !!raw.supportsCharacterRef,
        supportsOmniRef: !!raw.supportsOmniRef,
        supportsFocusEdit: raw.supportsFocusEdit !== false,
        supportsInpaint: raw.supportsInpaint !== false,
        supportsInteractiveEdit: !!raw.supportsInteractiveEdit,
        supportsNegativePrompt: !!raw.supportsNegativePrompt,
        supportsPromptExpansion: !!raw.supportsPromptExpansion,
        supportsLayerDecomposition: !!raw.supportsLayerDecomposition,
        supportsTransparentBackground: !!raw.supportsTransparentBackground,
        supportsWatermark: !!raw.supportsWatermark,
        outputFormats: Array.isArray(raw.outputFormats) ? raw.outputFormats.filter((value) => ['png', 'jpeg', 'webp', 'gif', 'svg'].includes(value)) : [],
        qualities: Array.isArray(raw.qualities) ? raw.qualities.filter((value) => ['auto', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value)) : [],
        complexities: Array.isArray(raw.complexities) ? raw.complexities.filter((value) => ['low', 'medium', 'high'].includes(value)) : [],
        backgrounds: Array.isArray(raw.backgrounds) ? raw.backgrounds.filter((value) => ['auto', 'opaque', 'transparent'].includes(value)) : [],
        moderationLevels: Array.isArray(raw.moderationLevels) ? raw.moderationLevels.filter((value) => ['auto', 'low'].includes(value)) : [],
        supportsCustomSize: !!raw.supportsCustomSize,
        supportsOutputCompression: !!raw.supportsOutputCompression,
        supportsAnimation: !!raw.supportsAnimation,
        supportsSvg: !!raw.supportsSvg,
        supportsMarkup: !!raw.supportsMarkup,
        supportsMask: !!raw.supportsMask,
        supportsStreaming: !!raw.supportsStreaming,
        maxOutputImages: this.normalizePositiveInt(raw.maxOutputImages, 1),
        maxPartialImages: Number.isInteger(raw.maxPartialImages) && raw.maxPartialImages >= 0 && raw.maxPartialImages <= 3 ? raw.maxPartialImages : 0,
        promptOptimizationModes: Array.isArray(raw.promptOptimizationModes) ? raw.promptOptimizationModes.filter((value) => ['standard', 'fast'].includes(value)) : [],
        hideRatio: !!raw.hideRatio,
        hideSize: !!raw.hideSize,
      };
    }
    return normalizeSeedanceCapabilities(model, {
      inputSchema: raw.inputSchema === 'generic-video' ? 'generic-video' : 'legacy',
      runtimeMode: String(raw.runtimeMode || 'lumaOther'),
      runtimeModel: String(raw.runtimeModel || ''),
      ratios: Array.isArray(raw.ratios) ? raw.ratios : [],
      durations: Array.isArray(raw.durations) ? raw.durations.map((n) => Number(n)).filter((n) => !Number.isNaN(n)) : [],
      resolutions: Array.isArray(raw.resolutions) ? raw.resolutions : [],
      presets: Array.isArray(raw.presets) ? raw.presets : [],
      supportsHeadImage: !!raw.supportsHeadImage,
      supportsTailImage: !!raw.supportsTailImage,
      supportsRefImages: !!raw.supportsRefImages,
      maxRefImages: Number(raw.maxRefImages || 0),
      supportsRefVideo: !!raw.supportsRefVideo,
      maxRefVideos: Number(raw.maxRefVideos || 0),
      supportsAudio: !!raw.supportsAudio,
      maxRefAudios: Number(raw.maxRefAudios || 0),
      supportsGenerateAudio: !!raw.supportsGenerateAudio,
      supportsWatermark: !!raw.supportsWatermark,
      taskTypes: Array.isArray(raw.taskTypes) ? raw.taskTypes.filter((value) => ['auto', 'reference', 'edit', 'extend'].includes(value)) : [],
      supportsAutomaticDuration: !!raw.supportsAutomaticDuration,
      outputFormats: Array.isArray(raw.outputFormats) ? raw.outputFormats.filter((value) => ['mp4', 'mov'].includes(value)) : [],
      supportsReturnLastFrame: !!raw.supportsReturnLastFrame,
      supportsWebSearch: !!raw.supportsWebSearch,
      supportsAudioOnly: !!raw.supportsAudioOnly,
      supportsDraft: !!raw.supportsDraft,
    });
  }

  async adminList(scene?: string) {
    const where: any = {};
    if (scene) where.scene = this.normalizeScene(scene);
    return this.modelDisplayConfigRepo.find({
      where,
      order: { scene: 'ASC', sort: 'ASC', id: 'ASC' },
    });
  }

  async clientList(scene: string) {
    const normalizedScene = this.normalizeScene(scene);
    const scope = kmContext.getStore();
    if (scope) {
      const profile = await kmProfile(scope);
      const overrides = await this.modelDisplayConfigRepo.find({ where: { scene: normalizedScene } });
      const catalog = kmCatalog(normalizedScene, profile.models, overrides, profile.hasModelPreferences);
      if (normalizedScene === 'chat') warmKmChatGateways(profile.models, new Set(catalog.map(item => item.model)));
      return catalog;
    }
    const rows = await this.modelDisplayConfigRepo.find({
      where: { scene: normalizedScene, visible: 1, enabled: 1 },
      order: { sort: 'ASC', id: 'ASC' },
    });
    return rows.map(row => normalizedScene === 'video' && row.capabilities?.channel !== 'km'
      ? { ...row, capabilities: normalizeSeedanceCapabilities(row.model, row.capabilities) }
      : row);
  }

  async create(body: any) {
    const scene = this.normalizeScene(body.scene);
    if (!body.model || !body.displayName) {
      throw new HttpException('model和displayName不能为空', HttpStatus.BAD_REQUEST);
    }
    if (scene === 'chat' && !body.categoryId) {
      throw new HttpException('对话模型必须选择分类', HttpStatus.BAD_REQUEST);
    }
    const exists = await this.modelDisplayConfigRepo.findOne({ where: { scene, model: String(body.model) } });
    if (exists) throw new HttpException('该场景下模型已存在', HttpStatus.BAD_REQUEST);
    return this.modelDisplayConfigRepo.save({
      scene,
      categoryId: scene === 'chat' && body.categoryId ? Number(body.categoryId) : null,
      model: String(body.model).trim(),
      displayName: String(body.displayName).trim(),
      icon: this.normalizeIcon(scene, body.icon),
      description: body.description || '',
      sort: Number(body.sort || 0),
      visible: this.normalizeBoolean(body.visible),
      enabled: this.normalizeBoolean(body.enabled),
      disabledReason: body.disabledReason || '',
      capabilities: this.normalizeCapabilities(scene, body.capabilities, String(body.model).trim()) as any,
    });
  }

  async update(body: any) {
    if (!body.id) throw new HttpException('id不能为空', HttpStatus.BAD_REQUEST);
    const current = await this.modelDisplayConfigRepo.findOne({ where: { id: Number(body.id) } });
    if (!current) throw new HttpException('模型配置不存在', HttpStatus.BAD_REQUEST);
    const scene = this.normalizeScene(body.scene || current.scene);
    const model = String(body.model || current.model).trim();
    if (!model || !body.displayName) throw new HttpException('model和displayName不能为空', HttpStatus.BAD_REQUEST);
    if (scene === 'chat' && !body.categoryId) throw new HttpException('对话模型必须选择分类', HttpStatus.BAD_REQUEST);
    const duplicate = await this.modelDisplayConfigRepo.findOne({ where: { scene, model } });
    if (duplicate && duplicate.id !== current.id) throw new HttpException('该场景下模型已存在', HttpStatus.BAD_REQUEST);
    const payload: any = {
      scene,
      categoryId: scene === 'chat' && body.categoryId ? Number(body.categoryId) : null,
      model,
      displayName: String(body.displayName).trim(),
      icon: this.normalizeIcon(scene, body.icon),
      description: body.description || '',
      sort: Number(body.sort || 0),
      visible: this.normalizeBoolean(body.visible),
      enabled: this.normalizeBoolean(body.enabled),
      disabledReason: body.disabledReason || '',
      capabilities: this.normalizeCapabilities(scene, body.capabilities, model),
    };
    await this.modelDisplayConfigRepo.update(current.id, payload);
    return this.modelDisplayConfigRepo.findOne({ where: { id: current.id } });
  }

  async delete(id: number) {
    return this.modelDisplayConfigRepo.delete(id);
  }

  async assertModelEnabled(scene: ModelDisplayScene, model: string) {
    const key = String(model || '').trim();
    if (kmContext.getStore()) {
      const row = await this.findEnabledModel(scene, key);
      if (!row) throw new HttpException('当前组织无法使用该模型，请重新选择', HttpStatus.FORBIDDEN);
      return row;
    }
    if (!key) return;
    const row = await this.modelDisplayConfigRepo.findOne({ where: { scene, model: key } });
    if (!row) return;
    if (Number(row.enabled) !== 1) {
      throw new HttpException(row.disabledReason || '当前模型已下架，无法发起新的生成任务', HttpStatus.BAD_REQUEST);
    }
  }

  async findEnabledModel(scene: ModelDisplayScene, model: string) {
    const key = String(model || '').trim();
    if (!key) return null;
    if (kmContext.getStore()) return (await this.clientList(scene)).find(row => row.model === key) || null;
    const row = await this.modelDisplayConfigRepo.findOne({ where: { scene, model: key } });
    if (!row || Number(row.visible) !== 1 || Number(row.enabled) !== 1) return null;
    return row;
  }
}
