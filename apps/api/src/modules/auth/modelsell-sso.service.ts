import { DEFAULT_SITE_NAME } from '@/common/constants/site.constant';
import { approvedCredentialTarget } from '@/common/utils/approvedCredentialTarget';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import axios from 'axios';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { IsNull, LessThan, Repository } from 'typeorm';
import { DEFAULT_AVATAR, UserStatusEnum } from '@/common/constants/user.constant';
import { createRandomCode, getClientIp } from '@/common/utils';
import { ModelsellCredentialService } from '../modelsell/modelsell-credential.service';
import { decryptModelsellApiKey, encryptModelsellApiKey } from '../modelsell/modelsell-crypto';
import { RedisCacheService } from '../redisCache/redisCache.service';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { UserEntity } from '../user/user.entity';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import { ModelsellIdentityEntity } from './modelsell-identity.entity';
import { NewApiProxySite, normalizeProxySiteOrigin, parseNewApiProxySites, proxySiteOriginsMatch } from './new-api-proxy-sites';
import { ModelsellSsoStateEntity } from './modelsell-sso-state.entity';

type ModelsellExchangeClaim = {
  sub: string | number;
  username?: string;
  display_name?: string;
  email?: string;
  email_verified?: boolean;
  api_key?: string;
  management_token?: string;
  workspace_id?: number;
};

type PendingModelsellConsent = {
  claim: ModelsellExchangeClaim;
  issuerOrigin: string;
  credentialOrigin: string;
  mergeByVerifiedEmail: boolean;
  redirect: string;
};

// This path belongs to the external new-api protocol, independent of our product name.
const NEW_API_SSO_PATH = '/api/integrations/openmosaic';
const CONSENT_TTL_SECONDS = 5 * 60;

@Injectable()
export class ModelsellSsoService {
  constructor(
    @InjectRepository(ModelsellSsoStateEntity)
    private readonly stateRepo: Repository<ModelsellSsoStateEntity>,
    @InjectRepository(ModelsellIdentityEntity)
    private readonly identityRepo: Repository<ModelsellIdentityEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly credentialService: ModelsellCredentialService,
    private readonly jwtService: JwtService,
    private readonly redisCacheService: RedisCacheService,
    private readonly userBalanceService: UserBalanceService,
    private readonly globalConfigService: GlobalConfigService,
  ) {}

  canonicalStartRedirect(requestHost: string | undefined, redirectInput?: string): string | null {
    const callback = new URL(this.normalizeCallbackURL(this.requiredEnv('MODELSELL_SSO_CALLBACK_URL')));
    if (String(requestHost || '').toLowerCase() === callback.host.toLowerCase()) return null;
    // Establish the host-only binding cookie on the configured callback origin.
    // Alias domains cannot send that cookie back across registrable domains.
    const start = new URL('/api/auth/modelsell/start', callback.origin);
    start.searchParams.set('redirect', this.safeRedirectPath(redirectInput));
    return start.toString();
  }

  async start(redirectInput?: string): Promise<{ authorizeUrl: string; browserBinding: string }> {
    const baseUrl = this.requiredEnv('MODELSELL_SSO_BASE_URL').replace(/\/$/, '');
    const callbackUrl = this.requiredEnv('MODELSELL_SSO_CALLBACK_URL');
    const state = randomBytes(32).toString('base64url');
    await this.stateRepo.delete({ expiresAt: LessThan(new Date()) });
    const stateRecord = this.stateRepo.create({
      stateHash: this.hash('turnstile:' + state),
      redirectPath: this.safeRedirectPath(redirectInput),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      consumedAt: null,
    });
    await this.stateRepo.save(stateRecord);

    const authorizeUrl = new URL(`${baseUrl}${NEW_API_SSO_PATH}/authorize`);
    authorizeUrl.searchParams.set('redirect_uri', callbackUrl);
    authorizeUrl.searchParams.set('state', state);
    return { authorizeUrl: authorizeUrl.toString(), browserBinding: state };
  }

  async exchange(codeInput: string, stateInput: string, browserBindingInput: string, sessionToken?: string) {
    const code = String(codeInput || '').trim();
    const state = String(stateInput || '').trim();
    const browserBinding = String(browserBindingInput || '').trim();
    if (!code || !state || !browserBinding || this.hash(state) !== this.hash(browserBinding)) {
      throw new HttpException('本站点登录参数不完整或浏览器绑定无效', HttpStatus.BAD_REQUEST);
    }

    const stateRecord = await this.consumeState(state);
    const issuerOrigin = new URL(this.requiredEnv('MODELSELL_SSO_BASE_URL')).origin;
    const claim = await this.exchangeWithNewApi(code, {
      name: '本站点',
      origin: issuerOrigin,
      authorizationCode: this.requiredEnv('MODELSELL_SSO_CLIENT_SECRET'),
    });
    const modelsellUserId = String(claim.sub || '').trim();
    const apiKey = String(claim.api_key || '').trim();
    if (!modelsellUserId || !apiKey) throw new HttpException('本站点登录响应不完整', HttpStatus.BAD_GATEWAY);

    return this.resumeOrPrepareConsent({
      claim: { ...claim, sub: modelsellUserId, api_key: apiKey },
      issuerOrigin,
      credentialOrigin: issuerOrigin,
      mergeByVerifiedEmail: true,
      redirect: stateRecord.redirectPath,
    }, sessionToken);
  }

  async exchangeEmbedded(codeInput: string, siteOriginInput: string, redirectInput?: string, callbackUrlInput?: string, sessionToken?: string) {
    const code = String(codeInput || '').trim();
    const siteOrigin = normalizeProxySiteOrigin(siteOriginInput);
    if (!code || !siteOrigin) throw new HttpException('代理站点登录参数不完整', HttpStatus.BAD_REQUEST);
    const callbackUrl = this.resolveEmbeddedCallbackURL(callbackUrlInput);

    const primarySite = this.getPrimarySite();
    const proxySites = await this.getProxySites();
    const sites = primarySite ? [primarySite, ...proxySites.filter((item) => item.origin !== primarySite.origin)] : proxySites;
    const site = sites.find((item) => item.origin === siteOrigin) || sites.find((item) => proxySiteOriginsMatch(item.origin, siteOrigin));
    const resolved = site
      ? { issuerOrigin: site.origin, claim: await this.exchangeWithNewApi(code, site, siteOrigin, siteOrigin, callbackUrl) }
      : await this.exchangeWithAuthorizedMainSite(code, siteOrigin, sites, callbackUrl);
    if (!resolved) throw new HttpException(`该 new-api 站点未获得 ${DEFAULT_SITE_NAME} 授权`, HttpStatus.FORBIDDEN);

    const claim = resolved.claim;
    const externalUserId = String(claim.sub || '').trim();
    const apiKey = String(claim.api_key || '').trim();
    if (!externalUserId || !apiKey) throw new HttpException('new-api 登录响应不完整', HttpStatus.BAD_GATEWAY);

    return this.resumeOrPrepareConsent({
      claim: { ...claim, sub: externalUserId, api_key: apiKey },
      issuerOrigin: resolved.issuerOrigin,
      credentialOrigin: siteOrigin,
      mergeByVerifiedEmail: false,
      redirect: this.safeRedirectPath(redirectInput || '/image'),
    }, sessionToken);
  }

  private async resumeOrPrepareConsent(pending: PendingModelsellConsent, sessionToken?: string) {
    if (sessionToken) {
      let payload: { id?: unknown; loginSource?: unknown; exp?: unknown; role?: unknown; sv?: unknown };
      try {
        payload = this.jwtService.verify(sessionToken);
      } catch {
        // An expired or invalid session needs a new explicit authorization.
      }
      if (payload?.loginSource === 'authorized_site'
        && typeof payload.id === 'number' && Number.isInteger(payload.id) && payload.id > 0
        && typeof payload.exp === 'number' && payload.exp > Date.now() / 1000) {
        const activeToken = await this.redisCacheService.getClient().get(`token:${payload.id}`);
        if (activeToken === sessionToken) {
          const identity = await this.identityRepo.findOne({ where: {
            userId: payload.id,
            issuerOrigin: pending.issuerOrigin,
            modelsellUserId: this.scopedExternalUserId(pending.issuerOrigin, String(pending.claim.sub)),
          } });
          if (identity) {
            const user = await this.userRepo.findOne({ where: { id: identity.userId } });
            if (!user || user.status !== UserStatusEnum.ACTIVE || (user.sessionVersion || 0) !== Number(payload.sv || 0) || user.role !== payload.role) {
              throw new HttpException(`${DEFAULT_SITE_NAME} 账号当前不可用`, HttpStatus.FORBIDDEN);
            }
            // A workspace management grant is new authority. Existing model-key
            // consent must never silently grow into key-management consent.
            if (pending.claim.management_token && !(await this.credentialService.hasSsoManagementGrant(user.id, pending.claim.management_token, pending.claim.workspace_id))) return this.prepareConsent(pending);
            // The provider can rotate its managed key during handoff. Keep it in sync
            // without extending or replacing the existing OpenFlower session.
            await this.syncConsentCredential(user.id, pending);
            return { consentRequired: false as const, token: sessionToken, redirect: pending.redirect };
          }
        }
      }
    }
    return this.prepareConsent(pending);
  }

  private async prepareConsent(pending: PendingModelsellConsent) {
    const consentToken = randomBytes(32).toString('base64url');
    // Keep the exchanged identity and API key on the server while the user decides.
    await this.redisCacheService.getClient().set(
      this.consentKey(consentToken),
      encryptModelsellApiKey(JSON.stringify(pending)),
      { EX: CONSENT_TTL_SECONDS },
    );
    return {
      consentRequired: true as const,
      consentToken,
      siteOrigin: pending.credentialOrigin,
      username: String(pending.claim.display_name || pending.claim.username || ''),
      email: String(pending.claim.email || ''),
      expiresIn: CONSENT_TTL_SECONDS,
      workspaceManagementRequired: Boolean(pending.claim.management_token),
    };
  }

  async confirmConsent(consentTokenInput: string, consent: unknown, req?: any) {
    const consentToken = String(consentTokenInput || '').trim();
    if (!/^[A-Za-z0-9_-]{43}$/.test(consentToken) || (consent !== true && consent !== false)) {
      throw new HttpException(`请明确同意或取消 ${DEFAULT_SITE_NAME} 联登授权`, HttpStatus.BAD_REQUEST);
    }
    // Read and delete atomically so approval, cancellation and retries cannot reuse a grant.
    const encrypted = await this.redisCacheService.getClient().eval(
      "local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]); end; return value",
      { keys: [this.consentKey(consentToken)], arguments: [] },
    );
    if (typeof encrypted !== 'string') {
      throw new HttpException('联登授权已失效，请返回发起站点重试', HttpStatus.BAD_REQUEST);
    }
    if (!consent) return { cancelled: true as const };

    const pending: PendingModelsellConsent = JSON.parse(decryptModelsellApiKey(encrypted));
    const user = await this.resolveUser(pending.claim, String(pending.claim.sub), pending.issuerOrigin, pending.mergeByVerifiedEmail, req);
    if (user.status !== UserStatusEnum.ACTIVE) throw new HttpException(`${DEFAULT_SITE_NAME} 账号当前不可用`, HttpStatus.FORBIDDEN);

    await this.syncConsentCredential(user.id, pending);
    if (req) await this.userRepo.update({ id: user.id }, { lastLoginIp: getClientIp(req) });

    const token = this.jwtService.sign({
      jti: randomUUID(),
      sv: user.sessionVersion || 0,
      username: user.username,
      id: user.id,
      email: user.email,
      role: user.role,
      client: user.client,
      loginSource: 'authorized_site',
    });
    await this.redisCacheService.saveToken(user.id, token);
    return { token, redirect: pending.redirect };
  }

  private syncConsentCredential(userId: number, pending: PendingModelsellConsent) {
    if (pending.claim.management_token) return this.credentialService.syncSsoManaged(userId, pending.claim.api_key, pending.credentialOrigin, { token: pending.claim.management_token, workspaceId: pending.claim.workspace_id });
    return this.credentialService.syncSsoManaged(userId, pending.claim.api_key, pending.credentialOrigin);
  }

  private consentKey(token: string): string {
    return `modelsell:sso:consent:turnstile:${this.hash(token)}`;
  }

  private async consumeState(rawState: string): Promise<ModelsellSsoStateEntity> {
    const stateRecord = await this.stateRepo.findOne({ where: { stateHash: this.hash('turnstile:' + rawState) } });
    if (!stateRecord || stateRecord.consumedAt || new Date(stateRecord.expiresAt).getTime() <= Date.now()) {
      throw new HttpException('本站点登录状态无效或已过期', HttpStatus.BAD_REQUEST);
    }
    const consumedAt = new Date();
    const result = await this.stateRepo.update({ id: stateRecord.id, consumedAt: IsNull() as any }, { consumedAt });
    if (result.affected !== 1) throw new HttpException('本站点登录状态已被使用', HttpStatus.BAD_REQUEST);
    stateRecord.consumedAt = consumedAt;
    return stateRecord;
  }

  async getProxySites(): Promise<NewApiProxySite[]> {
    const raw = await this.globalConfigService.getConfigs(['newApiProxySites']);
    return parseNewApiProxySites(raw);
  }

  private getPrimarySite(): NewApiProxySite | null {
    const origin = normalizeProxySiteOrigin(process.env.MODELSELL_SSO_BASE_URL);
    const authorizationCode = String(process.env.MODELSELL_SSO_CLIENT_SECRET || '').trim();
    return origin && authorizationCode ? { name: '本站点', origin, authorizationCode } : null;
  }

  private async exchangeWithAuthorizedMainSite(
    code: string,
    siteOrigin: string,
    sites: NewApiProxySite[],
    callbackUrl: string,
  ): Promise<{ issuerOrigin: string; claim: ModelsellExchangeClaim } | null> {
    for (const site of sites) {
      try {
        const claim = await this.exchangeWithNewApi(code, site, siteOrigin, site.origin, callbackUrl);
        return { issuerOrigin: siteOrigin, claim };
      } catch {
        // Only the main new-api instance that issued the one-time code can consume it.
      }
    }
    return null;
  }

  private async exchangeWithNewApi(
    code: string,
    site: NewApiProxySite,
    siteOrigin?: string,
    endpointOrigin = site.origin,
    callbackUrl = this.requiredEnv('MODELSELL_SSO_CALLBACK_URL'),
  ): Promise<ModelsellExchangeClaim> {
    try {
      const response = await axios.post(
        `${approvedCredentialTarget(endpointOrigin, 'modelsell')}${NEW_API_SSO_PATH}/exchange`,
        {
          code,
          redirect_uri: callbackUrl,
          ...(siteOrigin ? { site_origin: siteOrigin } : {}),
        },
        { headers: { Authorization: `Bearer ${site.authorizationCode}` }, timeout: 10000, maxRedirects: 0 },
      );
      if (!response.data?.success || !response.data?.data) throw new Error(response.data?.message || '本站点登录交换失败');
      return response.data.data as ModelsellExchangeClaim;
    } catch (error) {
      const message = error?.response?.data?.message || error?.message || '本站点登录换票失败';
      throw new HttpException(message, error?.response?.status || HttpStatus.BAD_GATEWAY);
    }
  }

  private resolveEmbeddedCallbackURL(input?: string): string {
    const primary = this.normalizeCallbackURL(this.requiredEnv('MODELSELL_SSO_CALLBACK_URL'));
    const configured = String(process.env.MODELSELL_SSO_CALLBACK_URLS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => this.normalizeCallbackURL(value));
    const callbackUrl = this.normalizeCallbackURL(String(input || primary).trim());
    if (![primary, ...configured].includes(callbackUrl)) {
      throw new HttpException('AI 创作中心回调地址未获授权', HttpStatus.BAD_REQUEST);
    }
    return callbackUrl;
  }

  private normalizeCallbackURL(input: string): string {
    try {
      const url = new URL(input);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
      return `${url.origin}${url.pathname}`;
    } catch {
      throw new HttpException('AI 创作中心回调地址无效', HttpStatus.BAD_REQUEST);
    }
  }

  private async resolveUser(
    claim: ModelsellExchangeClaim,
    externalUserId: string,
    issuerOrigin: string,
    mergeByVerifiedEmail: boolean,
    req?: any,
  ): Promise<UserEntity> {
    const modelsellUserId = this.scopedExternalUserId(issuerOrigin, externalUserId);
    let binding = await this.identityRepo.findOne({ where: { modelsellUserId } });
    if (!binding && mergeByVerifiedEmail) {
      const legacyBinding = await this.identityRepo.findOne({ where: { modelsellUserId: externalUserId } });
      const claimEmail = String(claim.email || '')
        .trim()
        .toLowerCase();
      if (legacyBinding && claim.email_verified && claimEmail && legacyBinding.verifiedEmail === claimEmail) {
        legacyBinding.modelsellUserId = modelsellUserId;
        legacyBinding.issuerOrigin = issuerOrigin;
        binding = await this.identityRepo.save(legacyBinding);
      }
    }
    if (binding) {
      const boundUser = await this.userRepo.findOne({ where: { id: binding.userId } });
      if (!boundUser) throw new HttpException(`本站点绑定的 ${DEFAULT_SITE_NAME} 账号不存在`, HttpStatus.CONFLICT);
      return boundUser;
    }

    const email = String(claim.email || '')
      .trim()
      .toLowerCase();
    if (!claim.email_verified || !email) {
      throw new HttpException('本站点账号缺少已验证邮箱，无法首次绑定', HttpStatus.CONFLICT);
    }
    const accountEmail = mergeByVerifiedEmail ? email : this.scopedAccountEmail(issuerOrigin, externalUserId);
    let user = await this.userRepo.findOne({ where: { email: accountEmail } });
    if (!user && !mergeByVerifiedEmail) {
      // Preserve accounts created before the rename, including an interrupted first binding.
      const legacyEmail = accountEmail.replace('@openflower.local', '@openmosaic.local');
      user = await this.userRepo.findOne({ where: { email: legacyEmail } });
    }
    if (user) {
      if (mergeByVerifiedEmail && !user.emailVerifiedAt) throw new HttpException('请先登录原账号并验证本地邮箱，再关联站点身份', HttpStatus.CONFLICT);
      const conflictingBinding = await this.identityRepo.findOne({ where: { userId: user.id, issuerOrigin } });
      if (conflictingBinding && conflictingBinding.modelsellUserId !== modelsellUserId) {
        throw new HttpException('该邮箱已绑定其他站点账号', HttpStatus.CONFLICT);
      }
      if (user.status !== UserStatusEnum.ACTIVE) throw new HttpException(`${DEFAULT_SITE_NAME} 账号当前不可用`, HttpStatus.FORBIDDEN);
    } else {
      const username = this.createUsername(claim.display_name || claim.username);
      user = await this.userRepo.save(
        this.userRepo.create({
          username,
          email: accountEmail,
          emailVerifiedAt: mergeByVerifiedEmail ? new Date() : null,
          password: null,
          status: UserStatusEnum.ACTIVE,
          role: 'viewer',
          client: 'modelsell_sso',
          registerIp: req ? getClientIp(req) : '',
          avatar: DEFAULT_AVATAR,
        } as UserEntity),
      );
      try {
        await this.userBalanceService.addBalanceToNewUser(user.id, null);
      } catch (error) {
        await this.userRepo.delete({ id: user.id });
        throw error;
      }
    }

    await this.identityRepo.save(
      this.identityRepo.create({ userId: user.id, modelsellUserId, issuerOrigin, verifiedEmail: email } as ModelsellIdentityEntity),
    );
    return user;
  }

  private createUsername(preferred?: string): string {
    const cleaned = String(preferred || '')
      .replace(/[^\p{L}\p{N}_-]/gu, '')
      .slice(0, 12);
    return cleaned.length >= 2 ? cleaned : `MS${createRandomCode()}`.slice(0, 12);
  }

  private safeRedirectPath(input?: string): string {
    const value = String(input || '/home').trim();
    if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/home';
    return value;
  }

  private requiredEnv(name: string): string {
    const value = String(process.env[name] || '').trim();
    if (!value) throw new HttpException(`${name} is required`, HttpStatus.SERVICE_UNAVAILABLE);
    return value;
  }

  private scopedExternalUserId(issuerOrigin: string, externalUserId: string): string {
    return createHash('sha256').update(`${issuerOrigin}\0${externalUserId}`).digest('hex');
  }

  private scopedAccountEmail(issuerOrigin: string, externalUserId: string): string {
    const id = createHash('sha256').update(`${issuerOrigin}\0${externalUserId}\0email`).digest('hex').slice(0, 32);
    return `newapi-${id}@openflower.local`;
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}
