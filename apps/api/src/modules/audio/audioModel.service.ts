import { assertPlatformToolAllowed } from '../auth/km-billing';
import { approvedCredentialTarget } from '@/common/utils/approvedCredentialTarget';
import { privateAudioLink, readPrivateAudio, recordingFormat, removePrivateAudio, savePrivateAudio } from './privateMedia';
import { HttpException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Raw, Repository } from 'typeorm';
import { createHash } from 'crypto';
import axios from 'axios';
import { Request } from 'express';
import { AudioMode, AudioModelEntity } from './audioModel.entity';
import { AudioGenerationEntity } from './audioGeneration.entity';
import { AudioVoiceEntity } from './audioVoice.entity';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { UploadService } from '../upload/upload.service';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { AudioProviderClient, AudioProviderCredential, AudioProviderResult, audioContentType, parseAudioData, pcmToWav, publicAudioUrl, stripAudioBytes, normalizeAudioBody, mimoVoiceSample } from './audioProvider.client';
import { createPublicOnlyAgents } from '@/common/utils/publicHttpTarget';
import { getAudioModelDescriptor } from './audioModelCatalog';
import { AudioSettlementService } from './audioSettlement.service';
import { kmConnection, kmContext } from '../auth/km-models';
import { kmAudioCatalog, kmVoiceInput, kmVoiceSample, kmSpeechInput, kmSpeechResult, kmTranscriptionInput } from './km-audio';

const MODES: AudioMode[] = ['tts', 'asr', 'voice_clone', 'voice_design', 'audio_chat'];
const PROTOCOLS = ['mimo_chat_tts', 'mimo_chat_asr', 'dashscope_synthesizer', 'dashscope_qwen_http', 'dashscope_minimax', 'dashscope_inference_ws', 'dashscope_tts_realtime', 'dashscope_voice_customization', 'dashscope_omni_realtime', 'openai_speech', 'openai_transcription', 'dashscope_asr_async', 'openai_audio_chat'];
const defined = (value: any) => value !== undefined && value !== null && value !== '';

@Injectable()
export class AudioModelService {
  private readonly provider = new AudioProviderClient();
  private readonly refreshes = new Map<number, Promise<AudioGenerationEntity>>();
  constructor(
    @InjectRepository(AudioModelEntity) private readonly repo: Repository<AudioModelEntity>,
    @InjectRepository(AudioGenerationEntity) private readonly generationRepo: Repository<AudioGenerationEntity>,
    private readonly globalConfigService: GlobalConfigService,
    private readonly uploadService: UploadService,
    private readonly userBalanceService: UserBalanceService,
    @Optional() @InjectRepository(AudioVoiceEntity) private readonly voiceRepo?: Repository<AudioVoiceEntity>,
    @Optional() private readonly settlement?: AudioSettlementService,
  ) { this.settlement = settlement || new AudioSettlementService(generationRepo); }

  private mode(value: any): AudioMode {
    if (!MODES.includes(value)) throw new HttpException('音频模式参数错误', HttpStatus.BAD_REQUEST);
    return value;
  }
  private bool(value: any, fallback = true) {
    if (value === undefined || value === null || value === '') return fallback ? 1 : 0;
    return value === true || value === 1 || value === '1' ? 1 : 0;
  }
  private capabilities(value: any) {
    const raw = value && typeof value === 'object' ? value : {};
    // Preserve provider-specific descriptors, including explicit false/0 and nested JSON controls.
    const caps = JSON.parse(JSON.stringify(raw));
    for (const key of ['languages', 'voices', 'outputFormats', 'inputFormats', 'controls', 'targetModels', 'voiceManagement']) if (raw[key] !== undefined) caps[key] = Array.isArray(raw[key]) ? raw[key].map(String).filter(Boolean) : [];
    if (caps.protocol && !PROTOCOLS.includes(caps.protocol)) throw new HttpException('音频协议参数错误', HttpStatus.BAD_REQUEST);
    return caps;
  }
  private described(model: any) {
    const descriptor: any = getAudioModelDescriptor(model.model, model.mode);
    return { ...model, capabilities: { ...(descriptor?.capabilities || {}), ...(model.capabilities || {}), ...(descriptor?.protocol ? { protocol: descriptor.protocol } : {}) } };
  }
  async list(mode?: string, admin = false) {
    const where: any = {};
    if (mode) where.mode = this.mode(mode);
    const scope = !admin && kmContext.getStore();
    if (scope && mode && mode !== 'tts' && mode !== 'asr' && mode !== 'voice_clone') return [];
    if (!admin && !scope) where.visible = 1;
    const rows = await this.repo.find({ where, order: { mode: 'ASC', sort: 'ASC', id: 'ASC' } });
    if (scope) return kmAudioCatalog(scope, rows, mode);
    return rows.map(model => ({ ...this.described(model), ...(!admin ? { price: Math.ceil(this.validatePrice(model.price)) } : {}) }));
  }
  private validatePrice(value: any) {
    const price = Number(value || 0);
    if (!Number.isFinite(price) || price < 0) throw new HttpException('音频价格必须为非负数', HttpStatus.BAD_REQUEST);
    return price;
  }
  async create(body: any) {
    const mode = this.mode(body.mode), model = String(body.model || '').trim(), displayName = String(body.displayName || '').trim();
    if (!model || !displayName || model.length > 128 || displayName.length > 128) throw new HttpException('模型标识和展示名称不能为空且不超过 128 字符', HttpStatus.BAD_REQUEST);
    if (await this.repo.findOne({ where: { mode, model } })) throw new HttpException('该模式下模型已存在', HttpStatus.BAD_REQUEST);
    return this.repo.save({ mode, model, displayName, provider: String(body.provider || '').trim(), icon: body.icon || '', description: body.description || '', price: this.validatePrice(body.price), sort: Number(body.sort || 0), visible: this.bool(body.visible), enabled: this.bool(body.enabled), disabledReason: body.disabledReason || '', capabilities: this.capabilities(body.capabilities) });
  }
  async update(body: any) {
    const id = Number(body.id), current = await this.repo.findOne({ where: { id } });
    if (!current) throw new HttpException('音频模型不存在', HttpStatus.NOT_FOUND);
    const mode = this.mode(body.mode || current.mode), model = String(body.model || current.model).trim(), displayName = String(body.displayName || current.displayName).trim();
    const duplicate = await this.repo.findOne({ where: { mode, model } });
    if (duplicate && duplicate.id !== id) throw new HttpException('该模式下模型已存在', HttpStatus.BAD_REQUEST);
    await this.repo.update(id, { mode, model, displayName, provider: String(body.provider ?? current.provider).trim(), icon: body.icon ?? current.icon, description: body.description ?? current.description, price: this.validatePrice(body.price ?? current.price), sort: Number(body.sort ?? current.sort), visible: this.bool(body.visible, !!current.visible), enabled: this.bool(body.enabled, !!current.enabled), disabledReason: body.disabledReason ?? current.disabledReason, capabilities: this.capabilities(body.capabilities ?? current.capabilities) } as any);
    return this.repo.findOne({ where: { id } });
  }
  async remove(id: number) { return this.repo.delete(id); }
  private cleanGeneration(row: any) {
    if (!row) return row;
    const { credentialScope, billing, charged, billingRelatedId, refundPending, refunded, refundedAt, ...requestMetadata } = row.requestMetadata || {};
    return { ...row, requestMetadata };
  }
  async generations(req: Request, page = 1, size = 20, mode?: string) {
    const historyMode = defined(mode) ? (mode === 'recording' || mode === 'music' ? mode : this.mode(mode)) : In([...MODES, 'recording' as const]);
    const take = Math.min(50, Math.max(1, Number(size) || 20));
    const [rows, count] = await this.generationRepo.findAndCount({ where: { userId: Number(req.user.id), mode: historyMode }, order: { id: 'DESC' }, skip: (Math.max(1, Number(page) || 1) - 1) * take, take });
    return { rows: rows.map(row => this.cleanGeneration(row)), count };
  }
  async deleteGeneration(req: Request, id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpException('音频记录参数错误', HttpStatus.BAD_REQUEST);
    const userId = Number(req.user.id);
    const row = await this.generationRepo.findOne({ where: { id, userId } });
    if (!row) throw new HttpException('音频记录不存在或无权删除', HttpStatus.NOT_FOUND);
    if (row.status === 1 || row.requestMetadata?.refundPending === true) throw new HttpException('任务仍在处理或退款尚未完成，请结算后再删除', HttpStatus.CONFLICT);
    // Keep this condition in the DELETE as well: a concurrent state/settlement change must not remove the refund anchor.
    const result = await this.generationRepo.delete({ id, userId, status: In([2, 3]), requestMetadata: Raw(alias => `(${alias} IS NULL OR JSON_EXTRACT(${alias}, '$.refundPending') IS NULL OR JSON_UNQUOTE(JSON_EXTRACT(${alias}, '$.refundPending')) <> 'true')`) } as any);
    if (!result.affected) throw new HttpException('音频记录不存在或无权删除', HttpStatus.NOT_FOUND);
    if (row.mode === 'recording' && row.audioUrl && !await this.voiceRepo.existsBy({ userId, sampleUrl: row.audioUrl })) {
      await removePrivateAudio(row.audioUrl, userId);
    }
    return '音频记录删除成功';
  }
  private async availableModel(modelName: any, mode: AudioMode) {
    if (kmContext.getStore() && (mode === 'tts' || mode === 'asr' || mode === 'voice_clone')) {
      const model = (await this.list(mode)).find(item => item.mode === mode && item.model === modelName);
      if (!model) throw new HttpException('当前组织未授权该音频模型或模型已禁用', HttpStatus.BAD_REQUEST);
      return model;
    }
    const model = await this.repo.findOne({ where: { mode, model: String(modelName || '').trim(), visible: 1, enabled: 1 } });
    if (!model) throw new HttpException(`当前 ${mode === 'tts' ? 'TTS' : mode === 'asr' ? '语音识别' : '音频'} 模型不存在或已禁用`, HttpStatus.BAD_REQUEST);
    return this.described(model);
  }
  async resolveProviderCredential(req: Request, model?: any): Promise<AudioProviderCredential> {
    if (model?.mode === 'tts' || model?.mode === 'asr' || model?.billingSource === 'ai_paas') {
      const scope = kmContext.getStore();
      if (scope) {
        const { baseUrl, apiKey } = await kmConnection(scope, Number(req.user.id), 'audio', model.model);
        return { baseUrl, apiKey, scope: `km:${scope.owner}`, km: true };
      }
      if ((req.user as any).km) throw new HttpException('请重新登录', HttpStatus.UNAUTHORIZED);
    }
    const modelsell = (req as any).modelsellCredential;
    if (modelsell) return { baseUrl: approvedCredentialTarget(modelsell.baseUrl, 'modelsell'), apiKey: modelsell.apiKey, scope: `modelsell:${modelsell.credentialId || req.user.id}:${createHash('sha256').update(`${modelsell.apiKey}:${modelsell.baseUrl}`).digest('hex').slice(0, 16)}` };
    const mimo = model?.model?.startsWith('mimo-');
    const keys = mimo ? ['mimoApiKey', 'mimoApiBaseUrl'] : ['audioApiKey', 'audioApiBaseUrl'];
    let config: any = await this.globalConfigService.getConfigs(keys);
    if (mimo && !config?.mimoApiKey) config = { ...config, ...(await this.globalConfigService.getConfigs(['audioApiKey', 'audioApiBaseUrl'])) };
    const legacyMiMo = Boolean(mimo && config?.mimoApiKey);
    const apiKey = legacyMiMo ? config.mimoApiKey : config?.audioApiKey;
    const baseUrl = legacyMiMo ? config.mimoApiBaseUrl || 'https://api.xiaomimimo.com' : config?.audioApiBaseUrl || 'https://www.modelsell.cc';
    if (!apiKey) throw new HttpException('请先配置自有 API Key，或由管理员配置音频 API 通道', HttpStatus.BAD_REQUEST);
    return { apiKey: String(apiKey), baseUrl: approvedCredentialTarget(String(baseUrl), legacyMiMo ? 'mimo' : 'audio'), legacyMiMo, scope: `platform:${createHash('sha256').update(`${baseUrl}:${apiKey}`).digest('hex').slice(0, 24)}` };
  }
  private validateBody(model: any, body: any) {
    const caps = model.capabilities || {};
    // Older clients may send a saved speed even for fixed-speed Seed voices.
    if (model.mode === 'tts' && (model.model === 'seed-tts-1.0' || model.model === 'seed-audio-1.0')) {
      body = { ...body };
      delete body.speed;
    }
    const normalized: any = { ...normalizeAudioBody(body), text: String(body.text || body.previewText || '').trim() };
    if (!defined(body.sampleRate) && caps.defaultSampleRate && caps.controls?.includes('sampleRate')) normalized.sampleRate = caps.defaultSampleRate;
    const textRequired = !['asr', 'audio_chat'].includes(model.mode) && !(model.model.endsWith('-voicedesign') && body.optimizeTextPreview === true);
    if (textRequired && !normalized.text && !['voice_clone', 'voice_design'].includes(model.mode)) throw new HttpException('合成文本不能为空', HttpStatus.BAD_REQUEST);
    const maxLength = Number(caps.maxTextLength || (model.model.startsWith('mimo-') ? 2000 : 20000));
    if (caps.textLimitUnit !== 'tokens' && normalized.text.length > maxLength) throw new HttpException(`合成文本不能超过 ${maxLength} 个字符`, HttpStatus.BAD_REQUEST);
    if (caps.textLimitUnit === 'tokens' && normalized.text.length > 10000) throw new HttpException('合成文本过长，请按供应商 Token 上限缩短文本', HttpStatus.BAD_REQUEST);
    for (const key of ['instruction', 'description', 'referenceText', 'prompt']) if (String(body[key] || '').length > 20000) throw new HttpException('音频描述或提示词过长', HttpStatus.BAD_REQUEST);
    if (body.format && caps.outputFormats?.length && !caps.outputFormats.includes(body.format)) throw new HttpException('当前模型不支持该输出格式', HttpStatus.BAD_REQUEST);
    if (body.language && caps.languages?.length && !caps.languages.includes(body.language)) throw new HttpException('当前模型不支持该语言', HttpStatus.BAD_REQUEST);
    if (defined(body.sampleRate) && caps.sampleRates?.length && !caps.sampleRates.includes(Number(body.sampleRate))) throw new HttpException('当前模型不支持该采样率', HttpStatus.BAD_REQUEST);
    const format = normalized.format || caps.defaultFormat || caps.outputFormats?.[0] || 'wav';
    const transport = caps.transport === 'websocket' || normalized.streamMode === 'websocket' || normalized.stream === 'websocket' ? 'websocket' : 'http';
    const sampleRate = Number(normalized.sampleRate);
    for (const allowed of [caps.formatSampleRates?.[format], caps.transportSampleRates?.[transport]]) {
      if (Number.isFinite(sampleRate) && allowed?.length && !allowed.includes(sampleRate)) throw new HttpException('当前格式或音频通道不支持该采样率', HttpStatus.BAD_REQUEST);
    }
    if (defined(body.bitRate) && ((['dashscope_synthesizer', 'dashscope_inference_ws'].includes(caps.protocol) && !caps.controls?.includes('bitRate')) || (caps.bitRateFormats?.[transport] && !caps.bitRateFormats[transport].includes(format)))) throw new HttpException('当前格式或音频通道不支持设置码率', HttpStatus.BAD_REQUEST);
    // The descriptor lists verified examples, not every supplier system/custom voice.
    if (body.voice && String(body.voice).length > 256) throw new HttpException('音色标识过长', HttpStatus.BAD_REQUEST);
    for (const [key, option] of Object.entries(caps.options || {}) as any) {
      if (!defined(body[key])) continue;
      if (option.type === 'number') { const value = Number(body[key]); if (!Number.isFinite(value) || (defined(option.min) && value < option.min) || (defined(option.max) && value > option.max)) throw new HttpException(`${option.label || key} 超出允许范围`, HttpStatus.BAD_REQUEST); normalized[key] = value; }
      if (option.type === 'boolean' && typeof body[key] !== 'boolean') throw new HttpException(`${option.label || key} 必须为布尔值`, HttpStatus.BAD_REQUEST);
      if (option.type === 'json') { if (typeof body[key] === 'string') { try { normalized[key] = JSON.parse(body[key]); } catch { throw new HttpException(`${option.label || key} 不是有效 JSON`, HttpStatus.BAD_REQUEST); } } }
      if (option.values?.length && !option.values.includes(normalized[key])) throw new HttpException(`${option.label || key} 参数错误`, HttpStatus.BAD_REQUEST);
    }
    return normalized;
  }
  private async reference(body: any, model: any) {
    const caps = model.capabilities || {};
    if (body.referenceAudioData) body.referenceAudio = parseAudioData(body.referenceAudioData, caps.inputFormats || [], Number(caps.maxUploadMB || 35));
    if (body.referenceAudioUrl) body.referenceAudioUrl = await publicAudioUrl(body.referenceAudioUrl);
    if (model.model === 'mimo-v2.5-tts-voiceclone' && body.referenceAudio) mimoVoiceSample(body.referenceAudio);
    return body;
  }
  private safeRequest(body: any, credential: AudioProviderCredential, model: any) {
    const safe: any = {};
    for (const [key, value] of Object.entries(body)) if (!['audioData', 'referenceAudioData', 'audio', 'referenceAudio', 'model', 'apiKey', 'token', 'password', 'authorization'].includes(key) && defined(value)) safe[key] = value;
    // Freeze the display name with the result, independently of subsequent catalog changes.
    const systemLabel = model.mode === 'tts' && model.capabilities?.voiceLabels?.[body.voice];
    if (typeof systemLabel === 'string') safe.voiceLabel = systemLabel;
    if (body.audio) safe.inputAudio = { format: body.audio.format, bytes: body.audio.buffer.length };
    if (body.referenceAudio) safe.referenceAudio = { format: body.referenceAudio.format, bytes: body.referenceAudio.buffer.length };
    return { ...safe, credentialScope: credential.scope, protocol: model.capabilities?.protocol };
  }
  private errorMessage(error: any) { return String(error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || '音频操作失败').replace(/Bearer\s+[^\s]+/gi, 'Bearer [redacted]').slice(0, 1000); }
  private async execute(req: Request, model: any, body: any, credential: AudioProviderCredential, action: (generation: AudioGenerationEntity) => Promise<AudioProviderResult>) {
    const userId = Number(req.user.id), externalBilling = credential.km || (req as any).modelsellCredential;
    const integralType = externalBilling ? 'mjDraw' : (await this.globalConfigService.getConfigs(['audio_integral_type'])) || 'mjDraw';
    // Balance buckets and consumption ledgers store integer credits. Use the same integer for validation and deduction.
    const price = credential.km ? 0 : Math.ceil(this.validatePrice(model.price));
    if (!externalBilling) await this.userBalanceService.validateBalanceForUser(userId, integralType, price);
    const requestMetadata = { ...this.safeRequest(body, credential, model), ...(credential.km ? { billingSource: 'ai_paas' } : {}), price, integralType, charged: false, billingRelatedId: '', refundPending: false };
    const generation = await this.generationRepo.save({ userId, mode: model.mode, model: model.model, text: body.text || body.prompt || body.description || '', voice: body.voice || body.language || '', format: body.format || model.capabilities?.defaultFormat || body.audio?.format || 'wav', status: 1, requestMetadata });
    const relatedId = `audio_${generation.id}`; let deducted = false;
    requestMetadata.billingRelatedId = relatedId;
    try {
      await this.generationRepo.update(generation.id, { requestMetadata });
      if (price > 0 && !externalBilling) { await this.settlement.charge(generation.id); deducted = true; }
      requestMetadata.charged = deducted;
      if (!deducted) await this.generationRepo.update(generation.id, { requestMetadata });
      const result = await action(generation);
      if (result.pending) {
        const updated = await this.generationRepo.update({ id: generation.id, status: 1 }, { upstreamId: result.upstreamId, usage: result.usage || null, resultMetadata: result.metadata || null, requestMetadata });
        if (!updated.affected) throw new HttpException('音频任务已中断或结算，请刷新记录查看结果', HttpStatus.CONFLICT);
      }
      else await this.persistResult(generation, result);
      return this.cleanGeneration(await this.generationRepo.findOne({ where: { id: generation.id } }));
    } catch (error: any) {
      const message = credential.km && ['ECONNABORTED', 'ETIMEDOUT'].includes(error?.code)
        ? '音频请求超时，处理结果未知。请先核对用量，避免重复扣费。'
        : this.errorMessage(error).split(credential.apiKey).join('[redacted]');
      const failed = await this.generationRepo.update({ id: generation.id, status: 1 }, { status: 3, errorMessage: message, requestMetadata: { ...requestMetadata, charged: deducted, refundPending: deducted } });
      if (deducted && failed.affected) { try { await this.settlement.refundFailed(generation.id); } catch { /* Persisted refundPending is retried transactionally by AudioSettlementService. */ } }
      const upstreamStatus = Number(error?.response?.status || error?.status);
      throw new HttpException(message, upstreamStatus >= 400 && upstreamStatus <= 599 ? upstreamStatus : HttpStatus.BAD_REQUEST);
    }
  }
  private async persistResult(generation: any, result: AudioProviderResult) {
    let audio = result.audio, format = result.format || generation.format || 'wav';
    if (result.audioUrl && !audio) {
      const url = await publicAudioUrl(result.audioUrl);
      const response = await axios.get(url, { ...createPublicOnlyAgents(), proxy: false, responseType: 'arraybuffer', timeout: 60000, maxRedirects: 0, maxContentLength: 80 * 1024 * 1024 });
      audio = Buffer.from(response.data);
      const mime = String(response.headers?.['content-type'] || '').split(';')[0];
      const extension = new URL(url).pathname.match(/\.(wav|mp3|pcm|opus|flac|ogg)$/i)?.[1]?.toLowerCase();
      if (mime === 'audio/wav' || mime === 'audio/x-wav') format = 'wav'; else if (mime === 'audio/mpeg') format = 'mp3'; else if (extension) format = extension;
    }
    const metadata: any = { ...(result.metadata || {}) };
    let audioUrl: string;
    if (audio) {
      if (!audio.length) throw new Error('供应商返回的音频数据为空');
      if (['pcm', 'pcm16'].includes(format)) { metadata.originalFormat = format; metadata.sampleRate = metadata.sampleRate || generation.requestMetadata?.sampleRate || 24000; audio = pcmToWav(audio, metadata.sampleRate); format = 'wav'; }
      audioUrl = (await this.uploadService.uploadBufferByConfiguredStorage({ ownerId: Number(generation.userId), filename: `audio-${generation.id}.${format}`, buffer: audio, dir: 'audio', contentType: audioContentType(format) })).url;
    }
    if (!audioUrl && !result.text && !metadata.voiceId && !metadata.voice) throw new Error('供应商未返回音频或文本结果');
    const updated = await this.generationRepo.update({ id: generation.id, status: 1 }, { ...(audioUrl ? { audioUrl, format } : {}), ...(result.text ? { text: result.text } : {}), upstreamId: result.upstreamId || null, usage: result.usage || null, resultMetadata: stripAudioBytes(metadata), status: 2, errorMessage: null } as any);
    if (!updated.affected) throw new HttpException('音频任务已中断或结算，请刷新记录查看结果', HttpStatus.CONFLICT);
    return audioUrl;
  }
  async generate(req: Request, rawBody: any) {
    const mode: AudioMode = rawBody.mode && ['voice_clone', 'voice_design'].includes(rawBody.mode) ? rawBody.mode : 'tts';
    const kmVoice = kmContext.getStore() && mode === 'voice_clone' && rawBody.model === 'seed-audio-1.0';
    if (mode !== 'tts' && !kmVoice) assertPlatformToolAllowed(req);
    const model = await this.availableModel(rawBody.model, mode);
    if (kmVoice || (mode === 'tts' && kmContext.getStore())) {
      if (kmVoice && defined(rawBody.voicePresetId)) {
        if (rawBody.referenceAudioData || rawBody.referenceAudioUrl) throw new HttpException('请只选择一个音色样本', HttpStatus.BAD_REQUEST);
        const preset = await this.referenceVoice(req, rawBody.voicePresetId);
        const bytes = await readPrivateAudio(preset.sampleUrl, Number(req.user.id));
        rawBody = { text: rawBody.text, referenceAudioName: preset.name, referenceAudioData: 'data:audio/wav;base64,' + bytes.toString('base64') };
      }
      const body = this.validateBody(model, kmVoice ? kmVoiceInput(rawBody) : kmSpeechInput(rawBody, model.capabilities));
      const credential = await this.resolveProviderCredential(req, model);
      return this.execute(req, model, body, credential, async () => kmSpeechResult(await this.provider.synthesize(model, body, credential)));
    }
    let body = await this.reference(this.validateBody(model, rawBody), model);
    const credential = await this.resolveProviderCredential(req, model);
    if (rawBody.voicePresetId) {
      const preset = await this.voiceRepo.findOne({ where: { id: Number(rawBody.voicePresetId), creationVerified: true, userId: Number(req.user.id), credentialScope: credential.scope } });
      if (!preset || preset.targetModel !== model.model) throw new HttpException('该音色不属于当前账号、通道或模型', HttpStatus.BAD_REQUEST);
      if (preset.upstreamVoiceId) body.voice = preset.upstreamVoiceId;
      else if (preset.referenceAudioUrl) body.referenceAudioUrl = preset.referenceAudioUrl;
      else body.description = preset.description;
    }
    if (!rawBody.voicePresetId && body.voice && !model.capabilities.voices?.includes(body.voice)) {
      const owned = await this.voiceRepo?.findOne({ where: { userId: Number(req.user.id), credentialScope: credential.scope,
        targetModel: model.model, upstreamVoiceId: String(body.voice), creationVerified: true } });
      if (!owned) throw new HttpException('请选择公开系统音色或自己的专属音色', HttpStatus.BAD_REQUEST);
    }
    if (model.capabilities.requireCustomVoice && !body.voice) throw new HttpException('请先创建或选择绑定当前模型的专属音色', HttpStatus.BAD_REQUEST);
    if (model.model.endsWith('-voiceclone')) {
      if (!body.referenceAudio && body.referenceAudioUrl) body.referenceAudio = await this.loadReference(privateAudioLink(body.referenceAudioUrl, Number(req.user.id), true), model);
      if (!body.referenceAudio) throw new HttpException('音色克隆需要上传参考音频', HttpStatus.BAD_REQUEST);
      mimoVoiceSample(body.referenceAudio);
    }
    return this.execute(req, model, body, credential, () => this.provider.synthesize(model, body, credential));
  }
  private async loadReference(url: string, model: any) {
    const maxMB = Number(model.capabilities?.maxUploadMB || 35);
    const response = await axios.get(await publicAudioUrl(url), { ...createPublicOnlyAgents(), proxy: false, responseType: 'arraybuffer', timeout: 30000, maxRedirects: 0, maxContentLength: maxMB * 1024 * 1024 });
    const mime = String(response.headers?.['content-type'] || 'audio/wav').split(';')[0];
    return parseAudioData(`data:${mime};base64,${Buffer.from(response.data).toString('base64')}`, model.capabilities?.inputFormats || [], maxMB);
  }
  async transcribe(req: Request, rawBody: any) {
    const model = await this.availableModel(rawBody.model, 'asr');
    if (kmContext.getStore()) {
      const body = kmTranscriptionInput(rawBody);
      const credential = await this.resolveProviderCredential(req, model);
      return this.execute(req, model, body, credential, () => this.provider.transcribe(model, body, credential));
    }
    const body = this.validateBody(model, rawBody);
    if (body.audioData) body.audio = parseAudioData(body.audioData, model.capabilities?.inputFormats || ['mp3', 'wav'], Number(model.capabilities?.maxUploadMB || 35));
    if (body.audioUrl) body.audioUrl = await publicAudioUrl(body.audioUrl);
    if (!body.audio && !body.audioUrl) throw new HttpException('请上传待识别音频或填写音频链接', HttpStatus.BAD_REQUEST);
    if (model.capabilities?.protocol !== 'dashscope_asr_async' && !body.audio) body.audio = await this.loadReference(body.audioUrl, model);
    if (model.capabilities?.protocol === 'dashscope_asr_async' && !body.audioUrl) body.audioUrl = (await this.uploadService.uploadBufferByConfiguredStorage({ ownerId: Number(req.user.id), filename: `asr-${Date.now()}.${body.audio.format}`, buffer: body.audio.buffer, dir: 'audio', contentType: body.audio.mimeType })).url;
    const credential = await this.resolveProviderCredential(req, model);
    return this.execute(req, model, body, credential, () => this.provider.transcribe(model, { ...body, audioUrl: body.audioUrl ? privateAudioLink(body.audioUrl, Number(req.user.id), true) : undefined }, credential));
  }
  async chat(req: Request, rawBody: any) {
    assertPlatformToolAllowed(req);
    const model = await this.availableModel(rawBody.model, 'audio_chat');
    const body = this.validateBody(model, rawBody);
    if (body.audioData) body.audio = parseAudioData(body.audioData, model.capabilities?.inputFormats || ['pcm', 'pcm16']);
    if (body.audioUrl) body.audio = await this.loadReference(body.audioUrl, model);
    if (!body.audio && !body.prompt) throw new HttpException('请提供音频或对话内容', HttpStatus.BAD_REQUEST);
    const credential = await this.resolveProviderCredential(req, model);
    return this.execute(req, model, body, credential, () => this.provider.chat(model, body, credential));
  }
  private voiceSummary(voice: any) {
    if (!voice) return null;
    const { userId, credentialScope, creationVerified, referenceAudioUrl, ...rest } = voice;
    return { ...rest, reusable: !!voice.upstreamVoiceId, localPreset: !voice.upstreamVoiceId };
  }
  private referenceOwner(req: Request) {
    const userId = Number(req.user.id);
    if (kmContext.getStore()?.owner !== userId || !this.voiceRepo) throw new HttpException('请重新登录 KM', HttpStatus.FORBIDDEN);
    return { userId, credentialScope: `km:${userId}`, creationVerified: true, mode: 'voice_clone', serviceModel: 'seed-audio-1.0' };
  }

  private async referenceVoice(req: Request, id: number) {
    if (!Number.isSafeInteger(id) || id < 1) throw new HttpException('音色参数错误', HttpStatus.BAD_REQUEST);
    const voice = await this.voiceRepo.findOne({ where: { ...this.referenceOwner(req), id } });
    if (!voice?.sampleUrl || voice.upstreamVoiceId) throw new HttpException('音色已删除或不属于当前账号', HttpStatus.NOT_FOUND);
    return voice;
  }

  async saveRecording(req: Request, file: Express.Multer.File, body: any): Promise<AudioGenerationEntity> {
    const { userId } = this.referenceOwner(req);
    const source = body?.source;
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!['microphone', 'upload'].includes(source) || !name || name.length > 255 || name.startsWith('private-audio:')) {
      throw new HttpException('录音来源或名称无效', HttpStatus.BAD_REQUEST);
    }
    const format = recordingFormat(file?.buffer);
    const { url } = await savePrivateAudio(userId, 'original.' + format, file.buffer);
    try {
      const row = await this.generationRepo.save({
        userId, mode: 'recording', model: source, text: name, format, audioUrl: url, status: 2,
      });
      return this.cleanGeneration(row);
    } catch (error) {
      await removePrivateAudio(url, userId);
      throw error;
    }
  }

  async saveReferenceVoice(req: Request, body: any) {
    const owner = this.referenceOwner(req);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 40) throw new HttpException('音色名称需为 1–40 个字符', HttpStatus.BAD_REQUEST);
    const model = await this.availableModel(owner.serviceModel, 'voice_clone');
    const sample = kmVoiceSample(body.referenceAudioData);
    const { url } = await savePrivateAudio(owner.userId, 'reference.wav', sample.buffer);
    try {
      const voice = await this.voiceRepo.save({ ...owner, name, targetModel: model.model, provider: model.provider, sampleUrl: url, metadata: { preset: true } });
      return this.voiceSummary(voice);
    } catch (error) {
      await removePrivateAudio(url, owner.userId);
      throw error;
    }
  }

  async voices(req: Request) {
    if (!this.voiceRepo) return [];
    if (kmContext.getStore()) {
      const rows = await this.voiceRepo.find({ where: this.referenceOwner(req), order: { id: 'DESC' } });
      return rows.map(voice => this.voiceSummary(voice));
    }
    const scopes = new Set<string>();
    for (const model of [undefined, { model: 'mimo-v2.5-tts' }]) {
      try { scopes.add((await this.resolveProviderCredential(req, model)).scope); } catch {}
      if ((req as any).modelsellCredential) break;
    }
    if (!scopes.size) return [];
    return (await this.voiceRepo.find({ where: [...scopes].map(credentialScope => ({ userId: Number(req.user.id), credentialScope, creationVerified: true })), order: { id: 'DESC' } })).map(voice => this.voiceSummary(voice));
  }
  async createVoice(req: Request, rawBody: any) {
    assertPlatformToolAllowed(req);
    const mode = this.mode(rawBody.mode);
    if (!['voice_clone', 'voice_design'].includes(mode)) throw new HttpException('请选择声音复刻或音色设计', HttpStatus.BAD_REQUEST);
    const model = await this.availableModel(rawBody.model, mode);
    const body = await this.reference(this.validateBody(model, rawBody), model);
    const credential = await this.resolveProviderCredential(req, model);
    const isMiMo = model.model.startsWith('mimo-');
    if (body.voicePresetId && isMiMo) {
      const preset = await this.voiceRepo.findOne({ where: { id: Number(body.voicePresetId), creationVerified: true, userId: Number(req.user.id), credentialScope: credential.scope } });
      if (!preset || preset.targetModel !== model.model || preset.mode !== mode) throw new HttpException('该音色预设不属于当前账号、通道或模型', HttpStatus.BAD_REQUEST);
      const generation = await this.generate(req, { ...body, mode, voicePresetId: preset.id, text: body.previewText || body.text });
      return { voice: this.voiceSummary(preset), generation };
    }
    body.name = String(body.name || body.voiceName || body.preferredName || body.preferred_name || 'studio_reader').trim();
    body.preferredName = body.preferredName || body.preferred_name || body.name;
    if (!body.name || body.name.length > 256) throw new HttpException('音色名称不能为空且不超过 256 字符', HttpStatus.BAD_REQUEST);
    if (!isMiMo) {
      if (!body.targetModel) throw new HttpException('请选择该音色绑定的目标合成模型', HttpStatus.BAD_REQUEST);
      if (model.capabilities.targetModels?.length && !model.capabilities.targetModels.includes(body.targetModel)) throw new HttpException('不支持该目标合成模型', HttpStatus.BAD_REQUEST);
      if (model.model === 'voice-enrollment') { body.prefix = body.prefix || body.name; if (!/^[A-Za-z0-9]{1,10}$/.test(body.prefix)) throw new HttpException('音色前缀仅支持 1–10 位英文字母或数字', HttpStatus.BAD_REQUEST); }
      if (model.model.startsWith('qwen-voice-') && !/^[A-Za-z0-9_]{1,16}$/.test(body.preferredName)) throw new HttpException('音色标识仅支持 1–16 位英文字母、数字或下划线', HttpStatus.BAD_REQUEST);
      if (model.capabilities.protocol === 'dashscope_minimax' && !/^[A-Za-z][A-Za-z0-9_-]{6,254}[A-Za-z0-9]$/.test(body.preferredName)) throw new HttpException('MiniMax 音色标识须以字母开头、以字母或数字结尾，长度 8–256 位', HttpStatus.BAD_REQUEST);
    } else body.targetModel = model.model;
    if (mode === 'voice_clone' && !body.referenceAudio && !body.referenceAudioUrl) throw new HttpException('音色克隆需要上传参考音频', HttpStatus.BAD_REQUEST);
    if (mode === 'voice_design' && !body.description) throw new HttpException('请输入目标音色描述', HttpStatus.BAD_REQUEST);
    if (isMiMo && !body.text && !body.previewText && body.optimizeTextPreview !== true) throw new HttpException('请输入试听文本', HttpStatus.BAD_REQUEST);
    if (body.referenceAudio && model.model !== 'qwen-voice-enrollment') body.referenceAudioUrl = (await this.uploadService.uploadBufferByConfiguredStorage({ ownerId: Number(req.user.id), filename: `voice-sample-${Date.now()}.${body.referenceAudio.format}`, buffer: body.referenceAudio.buffer, dir: 'audio', contentType: body.referenceAudio.mimeType })).url;
    if (isMiMo && !body.referenceAudio && body.referenceAudioUrl) body.referenceAudio = await this.loadReference(privateAudioLink(body.referenceAudioUrl, Number(req.user.id), true), model);
    if (model.model === 'mimo-v2.5-tts-voiceclone') mimoVoiceSample(body.referenceAudio);
    let createdVoiceId: string;
    const generation = await this.execute(req, model, body, credential, async () => {
      const result = await this.provider.createVoice(model, { ...body, referenceAudioUrl: body.referenceAudioUrl ? privateAudioLink(body.referenceAudioUrl, Number(req.user.id), true) : undefined }, credential);
      if (!isMiMo && !result.voiceId) throw new Error('供应商未返回音色标识');
      createdVoiceId = result.voiceId;
      result.metadata = { ...(result.metadata || {}), voiceId: result.voiceId || null, voiceName: body.name, targetModel: body.targetModel, reusable: !isMiMo };
      return result;
    });
    let savedVoice: any;
    // Publish the inventory entry only after audio/history persistence succeeds.
    if (this.voiceRepo) {
      savedVoice = await this.voiceRepo.save({ creationVerified: true, userId: Number(req.user.id), credentialScope: credential.scope, mode, name: body.name, serviceModel: model.model, targetModel: body.targetModel, provider: model.provider, upstreamVoiceId: createdVoiceId || null, sampleUrl: generation.audioUrl || null, referenceAudioUrl: isMiMo ? body.referenceAudioUrl || null : null, description: body.description || null, language: body.language || null, metadata: { ...(generation.resultMetadata || {}), preset: isMiMo } });
      generation.resultMetadata = { ...generation.resultMetadata, localPresetId: isMiMo ? savedVoice.id : null };
      await this.generationRepo.update(generation.id, { resultMetadata: generation.resultMetadata });
    }
    return { voice: this.voiceSummary(savedVoice), generation };
  }
  async syncVoices(req: Request, body: any) {
    assertPlatformToolAllowed(req);
    const mode = this.mode(body.mode || 'voice_clone');
    const model = await this.availableModel(body.model, mode);
    if (!model.capabilities.voiceManagement?.includes('list')) throw new HttpException('当前模型不支持上游音色列表', HttpStatus.BAD_REQUEST);
    if (body.prefix && !/^[A-Za-z0-9]{1,10}$/.test(body.prefix)) throw new HttpException('音色前缀仅支持 1–10 位英文字母或数字', HttpStatus.BAD_REQUEST);
    const credential = await this.resolveProviderCredential(req, model);
    const result = await this.provider.listVoices(model, body, credential);
    const output = result.output || {};
    const upstreamRows = output.voice_list || output.voices || [];
    if (!Array.isArray(upstreamRows)) throw new HttpException('供应商音色列表格式异常', HttpStatus.BAD_GATEWAY);
    const rows: any[] = [];
    for (const item of upstreamRows) {
      const upstreamVoiceId = String(item.voice_id || item.voice || '');
      const targetModel = String(item.target_model || item.targetModel || '');
      if (!upstreamVoiceId || !targetModel || upstreamVoiceId.length > 256 || targetModel.length > 128) continue;
      if (model.capabilities.targetModels?.length && !model.capabilities.targetModels.includes(targetModel)) continue;
      const current = await this.voiceRepo.findOne({ where: { userId: Number(req.user.id), credentialScope: credential.scope, upstreamVoiceId } });
      // A shared provider catalog is not evidence that the caller created this voice.
      if (!current?.creationVerified) continue;
      const saved = await this.voiceRepo.save({ ...(current || {}), userId: Number(req.user.id), credentialScope: credential.scope, upstreamVoiceId, mode, serviceModel: model.model, targetModel, name: String(item.preferred_name || item.name || upstreamVoiceId).slice(0, 256), provider: model.provider, metadata: stripAudioBytes(item), language: item.language || null });
      rows.push(this.voiceSummary(saved));
    }
    return { voices: rows, usage: result.usage || null };
  }
  async deleteVoice(req: Request, id: number) {
    if (kmContext.getStore()) {
      const voice = await this.referenceVoice(req, id);
      const owner = this.referenceOwner(req);
      await this.voiceRepo.delete({ ...owner, id });
      // An imported legacy recording and its voice may still point to one private file.
      if (!await this.generationRepo.existsBy({ userId: owner.userId, mode: 'recording', audioUrl: voice.sampleUrl })) {
        await removePrivateAudio(voice.sampleUrl, owner.userId);
      }
      return '音色样本已删除';
    }
    if (!Number.isSafeInteger(id) || id <= 0 || !this.voiceRepo) throw new HttpException('音色参数错误', HttpStatus.BAD_REQUEST);
    const voice = await this.voiceRepo.findOne({ where: { id, creationVerified: true, userId: Number(req.user.id) } });
    if (!voice) throw new HttpException('音色不存在或不属于当前账号和通道', HttpStatus.NOT_FOUND);
    const credential = await this.resolveProviderCredential(req, { model: voice.serviceModel });
    const scope = credential.scope;
    if (voice.credentialScope !== scope) throw new HttpException('音色不属于当前音频通道', HttpStatus.NOT_FOUND);
    if (voice.upstreamVoiceId && !voice.serviceModel.startsWith('MiniMax/')) await this.provider.manageVoice(voice.serviceModel, 'delete', voice.upstreamVoiceId, credential);
    await this.voiceRepo.delete({ id, userId: Number(req.user.id), credentialScope: scope });
    return voice.serviceModel.startsWith('MiniMax/') ? '本地音色记录已移除；该上游不提供删除音色接口' : '音色已删除';
  }
  async queryVoice(req: Request, id: number) {
    if (kmContext.getStore()) return this.voiceSummary(await this.referenceVoice(req, id));
    if (!Number.isSafeInteger(id) || id <= 0 || !this.voiceRepo) throw new HttpException('音色参数错误', HttpStatus.BAD_REQUEST);
    const voice = await this.voiceRepo.findOne({ where: { id, creationVerified: true, userId: Number(req.user.id) } });
    if (!voice) throw new HttpException('音色不存在或不属于当前账号和通道', HttpStatus.NOT_FOUND);
    const credential = await this.resolveProviderCredential(req, { model: voice.serviceModel });
    if (voice.credentialScope !== credential.scope) throw new HttpException('音色不属于当前音频通道', HttpStatus.NOT_FOUND);
    if (voice.serviceModel !== 'voice-enrollment') return this.voiceSummary(voice);
    const result = await this.provider.manageVoice(voice.serviceModel, 'query', voice.upstreamVoiceId, credential);
    await this.voiceRepo.update(id, { metadata: stripAudioBytes(result.output || result) });
    return this.voiceSummary({ ...voice, metadata: stripAudioBytes(result.output || result) });
  }
  async updateVoice(req: Request, id: number, body: any) {
    assertPlatformToolAllowed(req);
    if (!Number.isSafeInteger(id) || id <= 0 || !this.voiceRepo) throw new HttpException('音色参数错误', HttpStatus.BAD_REQUEST);
    const voice = await this.voiceRepo.findOne({ where: { id, creationVerified: true, userId: Number(req.user.id) } });
    if (!voice) throw new HttpException('音色不存在或不属于当前账号和通道', HttpStatus.NOT_FOUND);
    if (voice.serviceModel !== 'voice-enrollment') throw new HttpException('当前音色服务不支持更新样本', HttpStatus.BAD_REQUEST);
    if (body.referenceAudioData) { const parsed = parseAudioData(body.referenceAudioData); body.referenceAudioUrl = (await this.uploadService.uploadBufferByConfiguredStorage({ ownerId: Number(req.user.id), filename: `voice-update-${id}.${parsed.format}`, buffer: parsed.buffer, dir: 'audio', contentType: parsed.mimeType })).url; }
    const url = await publicAudioUrl(privateAudioLink(body.referenceAudioUrl, Number(req.user.id), true));
    const credential = await this.resolveProviderCredential(req, { model: voice.serviceModel });
    if (voice.credentialScope !== credential.scope) throw new HttpException('音色不属于当前音频通道', HttpStatus.NOT_FOUND);
    const result = await this.provider.manageVoice(voice.serviceModel, 'update', voice.upstreamVoiceId, credential, { referenceAudioUrl: url });
    await this.voiceRepo.update(id, { metadata: stripAudioBytes(result.output || result) });
    return this.voiceSummary({ ...voice, metadata: stripAudioBytes(result.output || result) });
  }
  async generation(req: Request, id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpException('音频记录参数错误', HttpStatus.BAD_REQUEST);
    const row = await this.generationRepo.findOne({ where: { id, userId: Number(req.user.id) } });
    if (!row) throw new HttpException('音频记录不存在或无权访问', HttpStatus.NOT_FOUND);
    if (row.status !== 1 || row.requestMetadata?.protocol !== 'dashscope_asr_async' || !row.upstreamId) return this.cleanGeneration(row);
    if (!this.refreshes.has(id)) this.refreshes.set(id, this.refreshGeneration(req, row).finally(() => this.refreshes.delete(id)));
    return this.cleanGeneration(await this.refreshes.get(id));
  }
  private async refreshGeneration(req: Request, row: AudioGenerationEntity) {
    const credential = await this.resolveProviderCredential(req, { model: row.model });
    if (row.requestMetadata?.credentialScope !== credential.scope) throw new HttpException('请切回提交任务时使用的音频通道', HttpStatus.BAD_REQUEST);
    let terminalResult = false;
    try {
      const result = await this.provider.getTranscriptionTask(row.upstreamId, credential);
      if (result.pending) await this.generationRepo.update({ id: row.id, status: 1 }, { resultMetadata: result.metadata, usage: result.usage || row.usage });
      else { terminalResult = true; await this.persistResult(row, { ...result, upstreamId: row.upstreamId }); }
    } catch (error: any) {
      if (!error.terminal && !terminalResult) throw new HttpException(this.errorMessage(error), HttpStatus.BAD_GATEWAY);
      const failed = await this.generationRepo.update({ id: row.id, status: 1 }, { status: 3, errorMessage: this.errorMessage(error), requestMetadata: { ...row.requestMetadata, refundPending: !!row.requestMetadata?.charged } } as any);
      if (row.requestMetadata?.charged && failed.affected) { try { await this.settlement.refundFailed(row.id); } catch { /* Refund remains durable and retryable. */ } }
    }
    return this.generationRepo.findOne({ where: { id: row.id } });
  }
}
