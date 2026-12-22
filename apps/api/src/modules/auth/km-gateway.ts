import { parseCorsOrigins } from '@/config/runtime-security';
import { prepareLoopback } from './km-loopback';
import { BadGatewayException, BadRequestException, ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { decryptModelsellApiKey, encryptModelsellApiKey } from '../modelsell/modelsell-crypto';
import type { RedisCacheService } from '../redisCache/redisCache.service';

type Cache = ReturnType<RedisCacheService['getClient']>;
const text = (...values: unknown[]) =>
  values.map((v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')).find(Boolean) || '';
const key = () => randomBytes(32).toString('hex');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const DEFAULT_KM_API_BASE_URL = 'https://aipaas.forwe.store/aipaas';
const base = () => (process.env.KM_API_BASE_URL?.trim() || DEFAULT_KM_API_BASE_URL).replace(/\/+$/, '');
const blocked = new Set(['veo-3.1-generate-preview', 'veo-3.1-fast-generate-preview', 'veo_3_1', 'veo_3_1-fast']);

function dingtalkCallback(origin?: string) {
  const registered = process.env.KM_DINGTALK_REDIRECT_URI?.trim();
  if (registered) return registered;
  // Only allow a configured loopback alias for the test server's SSH tunnel.
  const tunnel = process.env.NODE_ENV === 'test' && origin &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) && parseCorsOrigins().includes(origin);
  const home = tunnel ? origin : process.env.CLIENT_HOME_PATH?.trim();
  if (!home || !URL.canParse(home)) return '';
  const url = new URL(home);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
  return url.origin + '/auth/dingtalk/callback';
}

export function kmConfig() {
  return {
    enabled: Boolean(base()),
    dingtalk: Boolean(base() && process.env.KM_DINGTALK_CLIENT_ID?.trim() && dingtalkCallback()),
    register: process.env.KM_REGISTER_URL || '',
    reset: process.env.KM_RESET_URL || '',
  };
}

export function normalizeModels(rows: any[]) {
  const models = new Map<string, { id: string; name: string; type: string; systemCode: string }>();
  for (const row of rows) {
    const id = text(row?.modelKey, row?.modelCode, row?.modelName);
    const systemCode = text(row?.primarySystemCode).toLowerCase();
    if (
      !id ||
      blocked.has(id.toLowerCase()) ||
      !['model-info', 'model-api'].includes(systemCode) ||
      [false, 0, '0', 'false'].includes(row.enabled) ||
      /^(inactive|disabled)$/i.test(text(row.status)) ||
      /^invalid$/i.test(text(row.availabilityStatus))
    )
      continue;
    const codes = [row.modelType, ...(Array.isArray(row.categoryList) ? row.categoryList.map((c) => c?.categoryCode) : [])];
    for (const code of codes) {
      const type = text(code)
        .toLowerCase()
        .replace(/[-_]generation$/, '')
        .replace(/^text$/, 'chat')
        .replace(/^(tts|text[-_]to[-_]speech)$/, 'speech');
      if (['image', 'video', 'chat', 'audio', 'speech'].includes(type)) {
        models.set(type + ':' + id, { id, name: text(row.modelName, id), type, systemCode });
      }
    }
  }
  return [...models.values()];
}

type Profile = ReturnType<typeof profile>;
function profile(data: any) {
  return {
    userId: text(data.id, data.userId),
    accountId: text(data.accountId),
    corpId: text(data.currentOrgId, data.corpId, data.teamId),
    corpName: text(data.corpName),
    displayName: text(data.displayName, data.name, data.nickname, data.username),
    mobile: text(data.mobile, data.phone, data.mobilePhone),
    email: text(data.email),
  };
}
type Pending = { issuer: string; access: string; user: Profile; organizations: { corpId: string; corpName: string }[] };
type Session = { issuer: string; access: string; user: Profile; models: ReturnType<typeof normalizeModels>; checked: number; unavailable: boolean };

// Apply the saved order to the current grants, never to the shared upstream cache.
function selectModels(subject: string, catalog: Session['models']) {
  const raw = process.env.KM_MODEL_PREFERENCES?.trim();
  const defaults = { models: catalog, hasModelPreferences: false };
  if (!raw) return defaults;
  let profiles: Record<string, Record<string, unknown>>;
  try {
    profiles = JSON.parse(raw);
  } catch {
    throw new ServiceUnavailableException('KM 模型偏好配置无效');
  }
  if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles)) {
    throw new ServiceUnavailableException('KM 模型偏好配置无效');
  }
  const saved = profiles[subject];
  if (saved === undefined) return defaults;
  const byId = new Map(catalog.map(entry => [entry.type + ':' + entry.id, entry]));
  const models: Session['models'] = [];
  for (const type of ['chat', 'image', 'video']) {
    const ids = saved?.[type];
    if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && id.trim())) {
      throw new ServiceUnavailableException('KM 模型偏好配置无效');
    }
    for (const id of new Set(ids)) {
      const entry = byId.get(type + ':' + id);
      if (entry) models.push(entry);
    }
  }
  // Existing preference snapshots only cover chat, image and video.
  const audio = catalog.filter(entry => entry.type === 'audio' || entry.type === 'speech');
  if (saved.audio === undefined) models.push(...audio);
  else {
    if (!Array.isArray(saved.audio) || !saved.audio.every(id => typeof id === 'string' && id.trim())) {
      throw new ServiceUnavailableException('KM 音频模型偏好配置无效');
    }
    for (const id of new Set(saved.audio)) {
      const entry = audio.find(item => item.id === id);
      if (entry) models.push(entry);
    }
  }
  return { models, hasModelPreferences: true };
}

async function request(path: string, access = '', corpId = '', body?: object) {
  const url = base();
  if (!url || !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(url)) throw new ServiceUnavailableException('统一认证地址未配置');
  try {
    const response = await fetch(url + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(access && { Authorization: 'Bearer ' + access }),
        ...(corpId && { corpId }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) throw new UnauthorizedException('登录已过期，请重新登录');
    const payload = await response.json();
    if (
      String(payload?.code) === '401' ||
      payload?.error?.code === 'auth_session_expired' ||
      (payload?.success === false && String(payload.code) === '1001')
    )
      throw new UnauthorizedException('账号验证失败，请重新登录');
    if (!response.ok || !payload || payload.success === false)
      throw new BadGatewayException(body ? '登录失败，请检查账号或重新扫码' : '统一平台请求失败');
    return payload;
  } catch (error) {
    if (error instanceof UnauthorizedException || error instanceof BadGatewayException) throw error;
    throw new BadGatewayException('统一平台暂不可用，请稍后重试');
  }
}

export class KmGateway {
  constructor(private cache: Cache) {}

  async start(origin?: string) {
    if (!kmConfig().dingtalk) throw new ServiceUnavailableException('未配置钉钉登录');
    const state = key(),
      proof = key();
    await prepareLoopback(state);
    await this.cache.set('km:state:' + state + ':' + digest(proof), '1', { EX: 300 });
    const params = new URLSearchParams({
      client_id: process.env.KM_DINGTALK_CLIENT_ID.trim(),
      redirect_uri: dingtalkCallback(origin),
      scope: 'openid corpid',
      prompt: 'consent',
      response_type: 'code',
      state,
    });
    return { url: 'https://login.dingtalk.com/oauth2/auth?' + params, proof, state };
  }

  async login(input: any): Promise<{ ticket: string; organizations: Pending['organizations']; preferred: string } | { session: Session }> {
    if (!base()) throw new ServiceUnavailableException('统一认证未启用');
    if (input?.ticket) {
      if (typeof input.ticket !== 'string' || !/^[a-f0-9]{64}$/.test(input.ticket)) throw new BadRequestException('无效的登录凭证');
      const raw = await this.cache.getDel('km:pending:' + input.ticket);
      if (typeof raw !== 'string') throw new BadRequestException('组织选择已过期，请重新登录');
      const pending: Pending = JSON.parse(decryptModelsellApiKey(raw));
      if (pending.issuer !== base()) throw new UnauthorizedException('认证平台已变更');
      pending.organizations = await this.organizations(pending.access);
      return this.select(pending, input.corpId);
    }
    let credentials: object;
    if (input?.code) {
      if (
        !kmConfig().dingtalk ||
        typeof input.code !== 'string' ||
        input.code.length > 2048 ||
        ![input.state, input.proof].every((v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)) ||
        !(await this.cache.getDel('km:state:' + input.state + ':' + digest(input.proof)))
      )
        throw new BadRequestException('扫码已失效，请重试');
      credentials = { source: 'dingding_scan', authCode: input.code };
    } else {
      if (
        typeof input?.mobile !== 'string' ||
        !/^1\d{10}$/.test(input.mobile) ||
        typeof input.password !== 'string' ||
        !input.password ||
        input.password.length > 512
      )
        throw new BadRequestException('请填写正确的手机号和密码');
      credentials = { source: 'mobile', mobile: input.mobile, password: input.password };
    }
    const result = await request('/user/login', '', '', credentials);
    const access = text(typeof result.data === 'string' ? result.data : result.data?.accessToken, result.accessToken);
    if (!access) throw new BadRequestException('账号或授权码无效');
    const user = await this.identity(access);
    if (input.code && user.corpId) return this.complete(access, user);
    const organizations = await this.organizations(access);
    const pending = { issuer: base(), access, user, organizations };
    if (organizations.length === 1) return this.select(pending, organizations[0].corpId);
    const ticket = key();
    await this.cache.set('km:pending:' + ticket, encryptModelsellApiKey(JSON.stringify(pending)), { EX: 180 });
    return { ticket, organizations, preferred: user.corpId };
  }

  private async organizations(access: string) {
    const { data } = await request('/api/kmClaw/corpUser/myCorps', access);
    if (!Array.isArray(data)) throw new BadGatewayException('组织列表格式异常');
    const organizations = data
      .map((c) => ({ corpId: text(c?.corpId), corpName: text(c?.corpName, c?.corpId) }))
      .filter((c, i, all) => c.corpId && all.findIndex((o) => o.corpId === c.corpId) === i);
    if (!organizations.length) throw new ForbiddenException('请先在统一平台加入组织');
    return organizations;
  }

  private async identity(access: string, corpId = '') {
    const payload = await request('/user/getUser', access, corpId);
    const user = profile(payload.data || payload);
    if (!user.userId || (corpId && corpId !== user.corpId)) throw new ForbiddenException('用户或组织信息不匹配');
    return user;
  }

  private async select(pending: Pending, corpId: string) {
    const org = pending.organizations.find((o) => o.corpId === corpId);
    if (!org) throw new ForbiddenException('无权访问该组织');
    const user = await this.identity(pending.access, corpId);
    // Some organizations assign separate user IDs to the same account.
    if (pending.user.accountId && user.accountId ? pending.user.accountId !== user.accountId : user.userId !== pending.user.userId)
      throw new ForbiddenException('登录身份不一致');
    user.corpName ||= org.corpName;
    return this.complete(pending.access, user);
  }

  private async complete(access: string, user: Profile) {
    let models: Session['models'] = [],
      unavailable = false;
    try {
      const payload = await request('/api/aiznt/manager/model/catalog/visible', access, user.corpId);
      if (payload.success !== true || !Array.isArray(payload.data?.modelList)) throw new Error();
      models = normalizeModels(payload.data.modelList);
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      unavailable = true;
    }
    return { session: { issuer: base(), access, user, models, unavailable, checked: Date.now() } };
  }

  subject(user: Profile) {
    return digest(JSON.stringify([base(), user.corpId, user.userId]));
  }

  async save(jti: string, session: Session) {
    await this.cache.set('km:session:' + jti, encryptModelsellApiKey(JSON.stringify(session)), { EX: 28800 });
  }

  // The login bearer is only for the account service, never for the model gateways.
  async modelKey(jti: string) {
    const raw = await this.cache.get('km:session:' + jti);
    if (typeof raw !== 'string') throw new UnauthorizedException('统一登录已过期');
    const session: Session = JSON.parse(decryptModelsellApiKey(raw));
    if (session.issuer !== base()) throw new UnauthorizedException('认证平台已变更');
    const payload = await request('/api/aiznt/list?pageNum=1&pageSize=10', session.access, session.user.corpId);
    const list = payload?.data?.list;
    const active = payload.success === true && String(payload.code) === '200' && Array.isArray(list)
      && list.find(item => Number(item?.status) === 1 && typeof item.apikey === 'string' && item.apikey.trim() && !item.apikey.includes('*'));
    if (!active) throw new ForbiddenException('当前组织没有可用的 API Key，请在 AI-PaaS 开通后重试');
    return active.apikey.trim();
  }

  async revoke(jti: string) {
    await this.cache.del('km:session:' + jti);
  }

  async read(jti: string) {
    try {
      return await this.loadSession(jti);
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) await this.revoke(jti);
      throw error;
    }
  }

  private async loadSession(jti: string) {
    const raw = await this.cache.get('km:session:' + jti);
    if (typeof raw !== 'string' || !base()) throw new UnauthorizedException('统一登录已过期，请重新登录');
    let session: Session = JSON.parse(decryptModelsellApiKey(raw));
    if (session.issuer !== base()) throw new UnauthorizedException('认证平台已变更');
    if (Date.now() - session.checked > (session.unavailable ? 15000 : 60000)) {
      const user = await this.identity(session.access, session.user.corpId);
      if (user.userId !== session.user.userId) throw new UnauthorizedException('登录身份已变更');
      user.corpName ||= session.user.corpName;
      session = (await this.complete(session.access, user)).session;
      await this.cache.set('km:session:' + jti, encryptModelsellApiKey(JSON.stringify(session)), { XX: true, KEEPTTL: true });
    }
    return { ...session.user, ...selectModels(this.subject(session.user), session.models), unavailable: session.unavailable };
  }
}
