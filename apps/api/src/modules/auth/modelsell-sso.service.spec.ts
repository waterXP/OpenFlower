import { HttpException } from '@nestjs/common';
import axios from 'axios';
import { createHash } from 'crypto';
import { UserStatusEnum } from '@/common/constants/user.constant';
import { ModelsellSsoService } from './modelsell-sso.service';

describe('ModelsellSsoService', () => {
  let state: any;
  let identities: any[];
  let users: any[];
  let service: ModelsellSsoService;
  let credentialService: any;
  let jwtService: any;
  let userRepo: any;
  let userBalanceService: any;
  let redisClient: any;
  let pendingConsents: Map<string, { value: string; expiresAt: number }>;
  let activeTokens: Map<string, string>;

  async function approve(pendingPromise: ReturnType<ModelsellSsoService['exchange']>) {
    const pending = await pendingPromise;
    if (pending.consentRequired !== true) throw new Error('Expected a new consent request');
    const result = await service.confirmConsent(pending.consentToken, true);
    if (!('token' in result)) throw new Error('Expected an approved session');
    return result;
  }

  beforeEach(() => {
    process.env.MODELSELL_SSO_BASE_URL = 'https://modelsell.example';
    process.env.MODELSELL_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
    process.env.MODELSELL_SSO_CLIENT_SECRET = 'shared-secret';
    process.env.MODELSELL_SSO_CALLBACK_URL = 'https://openflower.example/auth/modelsell/callback';
    process.env.MODELSELL_SSO_CALLBACK_URLS = [
      'https://studio.zework.ai/auth/modelsell/callback',
      'https://studio.zework.cn/auth/modelsell/callback',
    ].join(',');
    state = null;
    identities = [];
    users = [{ id: 7, username: 'existing', email: 'verified@example.com', emailVerifiedAt: new Date(), status: UserStatusEnum.ACTIVE, role: 'viewer' }];
    const stateRepo: any = {
      create: jest.fn((value) => ({ id: 1, ...value })),
      save: jest.fn(async (value) => (state = value)),
      findOne: jest.fn(async ({ where }) => (state?.stateHash === where.stateHash ? state : null)),
      update: jest.fn(async (_where, value) => {
        state = { ...state, ...value };
        return { affected: 1 };
      }),
      delete: jest.fn(async () => ({ affected: 0 })),
    };
    const identityRepo: any = {
      findOne: jest.fn(async ({ where }) => identities.find(item => Object.entries(where).every(([key, value]) => item[key] === value)) || null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => {
        const existingIndex = identities.findIndex((item) => item.id === value.id)
        if (existingIndex >= 0) identities[existingIndex] = { ...identities[existingIndex], ...value }
        else identities.push({ id: identities.length + 1, ...value });
        return value;
      }),
    };
    userRepo = {
      findOne: jest.fn(async ({ where }) => users.find((item) => item.id === where.id || item.email === where.email) || null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => {
        const saved = { id: users.length + 20, role: 'viewer', status: UserStatusEnum.ACTIVE, ...value };
        users.push(saved);
        return saved;
      }),
      delete: jest.fn(async ({ id }) => {
        users = users.filter((item) => item.id !== id);
        return { affected: 1 };
      }),
    };
    credentialService = { syncSsoManaged: jest.fn(async () => ({ enabled: true })), hasSsoManagementGrant: jest.fn().mockResolvedValue(false) };
    jwtService = { sign: jest.fn(() => 'openflower-jwt'), verify: jest.fn() };
    userBalanceService = { addBalanceToNewUser: jest.fn() };
    pendingConsents = new Map();
    activeTokens = new Map();
    redisClient = {
      get: jest.fn(async key => activeTokens.get(key) || null),
      set: jest.fn(async (key, value, options) => {
        pendingConsents.set(key, { value, expiresAt: Date.now() + options.EX * 1000 });
      }),
      eval: jest.fn(async (_script, { keys }) => {
        const pending = pendingConsents.get(keys[0]);
        pendingConsents.delete(keys[0]);
        return pending && pending.expiresAt > Date.now() ? pending.value : null;
      }),
    };
    const globalConfigService = { getConfigs: jest.fn(async () => '[]') };
    service = new ModelsellSsoService(
      stateRepo,
      identityRepo,
      userRepo,
      credentialService,
      jwtService,
      { saveToken: jest.fn(async (id, token) => { activeTokens.set(`token:${id}`, token); }), getClient: () => redisClient } as any,
      userBalanceService as any,
      globalConfigService as any,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    delete process.env.MODELSELL_CREDENTIAL_ENCRYPTION_KEY;
    delete process.env.MODELSELL_SSO_BASE_URL;
    delete process.env.MODELSELL_SSO_CLIENT_SECRET;
    delete process.env.MODELSELL_SSO_CALLBACK_URL;
    delete process.env.MODELSELL_SSO_CALLBACK_URLS;
  });

  it('starts alias-domain sign-in on the callback origin before creating browser state', () => {
    const target = service.canonicalStartRedirect('alias.example', '/image?project=1');
    expect(target).toBe('https://openflower.example/api/auth/modelsell/start?redirect=%2Fimage%3Fproject%3D1');
    expect(state).toBeNull();
  });

  it('keeps the callback host and local development ports on the same origin', () => {
    expect(service.canonicalStartRedirect('OPENFLOWER.EXAMPLE', '/image')).toBeNull();
    process.env.MODELSELL_SSO_CALLBACK_URL = 'http://localhost:4102/auth/modelsell/callback';
    expect(service.canonicalStartRedirect('localhost:4102', '/image')).toBeNull();
    expect(service.canonicalStartRedirect('localhost:9522', '/image')).toBe('http://localhost:4102/api/auth/modelsell/start?redirect=%2Fimage');
  });

  it.each(['https://attacker.example', '//attacker.example', '/\\attacker.example'])('does not forward an unsafe alias login destination: %s', (redirect) => {
    const target = new URL(service.canonicalStartRedirect('attacker.example', redirect));
    expect(target.origin).toBe('https://openflower.example');
    expect(target.searchParams.get('redirect')).toBe('/home');
    expect(state).toBeNull();
  });

  it('reuses a legacy scoped account whose first identity binding was interrupted', async () => {
    const issuerOrigin = 'https://modelsell.example';
    const externalUserId = '99';
    const id = createHash('sha256').update(`${issuerOrigin}\0${externalUserId}\0email`).digest('hex').slice(0, 32);
    users.push({ id: 12, username: 'legacy', email: `newapi-${id}@openmosaic.local`, status: UserStatusEnum.ACTIVE, role: 'viewer' });
    const resolved = await (service as any).resolveUser(
      { sub: 99, email: 'verified@example.com', email_verified: true },
      externalUserId, issuerOrigin, false,
    );
    expect(resolved.id).toBe(12);
    expect(userRepo.save).not.toHaveBeenCalled();
    expect(userBalanceService.addBalanceToNewUser).not.toHaveBeenCalled();
    expect(identities).toContainEqual(expect.objectContaining({ userId: 12, issuerOrigin }));
  });

  describe.each(['callback', 'embedded'])('%s consent', (flow) => {
    async function prepare() {
      jest.spyOn(axios, 'post').mockResolvedValue({
        data: { success: true, data: { sub: 101, username: 'new-user', email: 'new@example.com', email_verified: true, api_key: 'sk-managed' } },
      });
      let result: Awaited<ReturnType<ModelsellSsoService['exchange']>>;
      if (flow === 'embedded') {
        result = await service.exchangeEmbedded('one-time-code', 'https://modelsell.example', '/image');
      } else {
        const start = await service.start('/projects');
        result = await service.exchange('one-time-code', start.browserBinding, start.browserBinding);
      }
      if (result.consentRequired !== true) throw new Error('Expected an initial consent request');
      return result;
    }

    function expectNoAccountChanges() {
      expect(userRepo.save).not.toHaveBeenCalled();
      expect(identities).toHaveLength(0);
      expect(userBalanceService.addBalanceToNewUser).not.toHaveBeenCalled();
      expect(credentialService.syncSsoManaged).not.toHaveBeenCalled();
      expect(jwtService.sign).not.toHaveBeenCalled();
    }

    it('prepares an encrypted, expiring grant without creating or linking an account', async () => {
      const pending = await prepare();

      expect(pending).toMatchObject({ consentRequired: true, siteOrigin: 'https://modelsell.example', username: 'new-user', email: 'new@example.com', expiresIn: 300 });
      expectNoAccountChanges();
      expect(JSON.stringify(pending)).not.toContain('sk-managed');
      const [key, encrypted, options] = redisClient.set.mock.calls[0];
      expect(key).not.toContain(pending.consentToken);
      expect(encrypted).not.toContain('sk-managed');
      expect(encrypted).not.toContain('new@example.com');
      expect(options).toEqual({ EX: 300 });
    });

    it('only registers after explicit approval and rejects replay', async () => {
      const pending = await prepare();
      await expect(service.confirmConsent(pending.consentToken, true)).resolves.toMatchObject({ token: 'openflower-jwt' });
      expect(userRepo.save).toHaveBeenCalledTimes(1);
      expect(userRepo.save).toHaveBeenCalledWith(expect.objectContaining({ avatar: '/logo.svg' }));
      expect(userBalanceService.addBalanceToNewUser).toHaveBeenCalledTimes(1);
      expect(credentialService.syncSsoManaged).toHaveBeenCalledTimes(1);
      await expect(service.confirmConsent(pending.consentToken, true)).rejects.toThrow('联登授权已失效');
      expect(userRepo.save).toHaveBeenCalledTimes(1);
    });

    it('cancels without registration and prevents later approval', async () => {
      const pending = await prepare();
      await expect(service.confirmConsent(pending.consentToken, false)).resolves.toEqual({ cancelled: true });
      await expect(service.confirmConsent(pending.consentToken, true)).rejects.toThrow('联登授权已失效');
      expectNoAccountChanges();
    });

    it.each([undefined, null, 'true', 1])('rejects a non-boolean decision: %s', async (decision) => {
      const pending = await prepare();
      await expect(service.confirmConsent(pending.consentToken, decision)).rejects.toThrow('请明确同意或取消');
      expect(redisClient.eval).not.toHaveBeenCalled();
      expectNoAccountChanges();
    });

    it('rejects expired grants without account changes', async () => {
      jest.useFakeTimers();
      const pending = await prepare();
      jest.setSystemTime(Date.now() + 300_001);
      await expect(service.confirmConsent(pending.consentToken, true)).rejects.toThrow('联登授权已失效');
      expectNoAccountChanges();
    });

    it('allows only one of two concurrent approvals', async () => {
      const pending = await prepare();
      const results = await Promise.allSettled([
        service.confirmConsent(pending.consentToken, true),
        service.confirmConsent(pending.consentToken, true),
      ]);
      expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(userRepo.save).toHaveBeenCalledTimes(1);
    });
  });

  describe.each(['callback', 'embedded'])('%s active session', (flow) => {
    const claim = { sub: 99, username: 'modelsell-user', email: 'verified@example.com', email_verified: true, api_key: 'sk-managed' };

    async function exchange(token?: string) {
      if (flow === 'embedded') return service.exchangeEmbedded('new-code', 'https://modelsell.example', '/image', undefined, token);
      const start = await service.start('/projects');
      return service.exchange('new-code', start.browserBinding, start.browserBinding, token);
    }

    async function signIn() {
      jest.spyOn(axios, 'post').mockResolvedValue({ data: { success: true, data: claim } });
      const session = await approve(exchange());
      const id = identities[0].userId;
      jwtService.verify.mockReturnValue({ id, role: 'viewer', sv: 0, loginSource: 'authorized_site', exp: Date.now() / 1000 + 3600 });
      return { ...session, id };
    }

    it('reuses the current session and synchronizes a rotated provider key without another consent grant', async () => {
      const session = await signIn();
      const userCount = users.length;
      const grantCount = redisClient.set.mock.calls.length;
      (axios.post as jest.Mock).mockResolvedValue({ data: { success: true, data: { ...claim, api_key: 'sk-rotated' } } });
      await expect(exchange(session.token)).resolves.toEqual({
        consentRequired: false, token: session.token, redirect: flow === 'embedded' ? '/image' : '/projects',
      });
      expect(redisClient.set).toHaveBeenCalledTimes(grantCount);
      expect(jwtService.sign).toHaveBeenCalledTimes(1);
      expect(users).toHaveLength(userCount);
      expect(identities).toHaveLength(1);
      expect(credentialService.syncSsoManaged).toHaveBeenLastCalledWith(session.id, 'sk-rotated', 'https://modelsell.example');
    });

    it('requires fresh consent when SSO adds or replaces a workspace management grant', async () => {
      const session = await signIn();
      const calls = credentialService.syncSsoManaged.mock.calls.length;
      (axios.post as jest.Mock).mockResolvedValue({ data: { success: true, data: { ...claim, management_token: 'nap_new-grant', workspace_id: 9 } } });
      const pending = await exchange(session.token);
      expect(pending).toEqual(expect.objectContaining({ consentRequired: true, workspaceManagementRequired: true }));
      expect(JSON.stringify(pending)).not.toContain('nap_new_grant');
      expect(credentialService.syncSsoManaged).toHaveBeenCalledTimes(calls);
      if ('consentToken' in pending) await service.confirmConsent(pending.consentToken, true);
      expect(credentialService.syncSsoManaged).toHaveBeenLastCalledWith(session.id, 'sk-managed', 'https://modelsell.example', { token: 'nap_new-grant', workspaceId: 9 });
    });

    it('can resume an already approved identical management grant without extending the session', async () => {
      const session = await signIn();
      credentialService.hasSsoManagementGrant.mockResolvedValue(true);
      (axios.post as jest.Mock).mockResolvedValue({ data: { success: true, data: { ...claim, management_token: 'nap_same-grant', workspace_id: 9 } } });
      await expect(exchange(session.token)).resolves.toEqual(expect.objectContaining({ consentRequired: false, token: session.token }));
      expect(jwtService.sign).toHaveBeenCalledTimes(1);
    });

    it.each(['expired', 'revoked', 'replaced', 'ordinary', 'different-modelsell-user', 'different-openflower-user'])('requires approval for a %s session', async (reason) => {
      const session = await signIn();
      const count = credentialService.syncSsoManaged.mock.calls.length;
      if (reason === 'expired') jwtService.verify.mockImplementation(() => { throw new Error('jwt expired'); });
      if (reason === 'revoked') activeTokens.delete(`token:${session.id}`);
      if (reason === 'replaced') activeTokens.set(`token:${session.id}`, 'another-session');
      if (reason === 'ordinary') jwtService.verify.mockReturnValue({ id: session.id, exp: Date.now() / 1000 + 3600 });
      if (reason === 'different-modelsell-user') {
        (axios.post as jest.Mock).mockResolvedValue({ data: { success: true, data: { ...claim, sub: 100 } } });
      }
      if (reason === 'different-openflower-user') {
        jwtService.verify.mockReturnValue({ id: 999, loginSource: 'authorized_site', exp: Date.now() / 1000 + 3600 });
        activeTokens.set('token:999', session.token);
      }
      await expect(exchange(session.token)).resolves.toMatchObject({ consentRequired: true, consentToken: expect.any(String) });
      expect(jwtService.sign).toHaveBeenCalledTimes(1);
      expect(credentialService.syncSsoManaged).toHaveBeenCalledTimes(count);
    });

    it('cannot resume a disabled account', async () => {
      const session = await signIn();
      users.find(user => user.id === session.id).status = UserStatusEnum.LOCKED;
      await expect(exchange(session.token)).rejects.toThrow('KM Flower 账号当前不可用');
      expect(jwtService.sign).toHaveBeenCalledTimes(1);
    });
  });

  it('requires new consent when the same external id comes from another issuer', async () => {
    jest.spyOn(axios, 'post').mockResolvedValue({ data: { success: true, data: { sub: 99, email: 'verified@example.com', email_verified: true, api_key: 'sk-managed' } } });
    const start = await service.start('/image');
    const session = await approve(service.exchange('first-code', start.browserBinding, start.browserBinding));
    jwtService.verify.mockReturnValue({ id: 7, loginSource: 'authorized_site', exp: Date.now() / 1000 + 3600 });
    process.env.MODELSELL_SSO_BASE_URL = 'https://another.example';
    const next = await service.start('/image');
    await expect(service.exchange('next-code', next.browserBinding, next.browserBinding, session.token)).resolves.toMatchObject({ consentRequired: true });
  });

  it('merges a first login by verified email and then binds the immutable Modelsell user id', async () => {
    users[0].openId = 'legacy-payment-fixture';
    const start = await service.start('/projects');
    const stateValue = new URL(start.authorizeUrl).searchParams.get('state');
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { success: true, data: { sub: 99, username: 'modelsell-user', email: 'verified@example.com', email_verified: true, api_key: 'sk-managed' } },
    });

    await expect(approve(service.exchange('one-time-code', stateValue, start.browserBinding))).resolves.toEqual({ token: 'openflower-jwt', redirect: '/projects' });

    expect(axios.post).toHaveBeenCalledWith(
      'https://modelsell.example/api/integrations/openmosaic/exchange',
      expect.objectContaining({ code: 'one-time-code', redirect_uri: 'https://openflower.example/auth/modelsell/callback' }),
      expect.objectContaining({ headers: { Authorization: 'Bearer shared-secret' } }),
    );
    expect(identities).toEqual([expect.objectContaining({ userId: 7, issuerOrigin: 'https://modelsell.example' })]);
    expect(credentialService.syncSsoManaged).toHaveBeenCalledWith(7, 'sk-managed', 'https://modelsell.example');
    expect(jwtService.sign).toHaveBeenCalledWith(expect.objectContaining({ id: 7, loginSource: 'authorized_site' }));
    expect(jwtService.sign.mock.calls[0][0]).not.toHaveProperty('openId');
  });

  it('rejects an unverified email when no immutable identity binding exists', async () => {
    const start = await service.start('/home');
    const stateValue = new URL(start.authorizeUrl).searchParams.get('state');
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { success: true, data: { sub: 100, username: 'modelsell-user', email: 'verified@example.com', email_verified: false, api_key: 'sk-managed' } },
    });

    await expect(approve(service.exchange('one-time-code', stateValue, start.browserBinding))).rejects.toThrow(
      '本站点账号缺少已验证邮箱，无法首次绑定',
    );
    expect(credentialService.syncSsoManaged).not.toHaveBeenCalled();
    expect(jwtService.sign).not.toHaveBeenCalled();
  });

  it('rejects a disabled OpenFlower account without synchronizing the key', async () => {
    users[0].status = UserStatusEnum.LOCKED;
    identities.push({ userId: 7, modelsellUserId: '99', issuerOrigin: '' });
    const start = await service.start('/home');
    const stateValue = new URL(start.authorizeUrl).searchParams.get('state');
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { success: true, data: { sub: 99, username: 'modelsell-user', email: 'verified@example.com', email_verified: true, api_key: 'sk-managed' } },
    });

    await expect(approve(service.exchange('one-time-code', stateValue, start.browserBinding))).rejects.toBeInstanceOf(HttpException);
    expect(credentialService.syncSsoManaged).not.toHaveBeenCalled();
  });

  it('removes a newly created user when balance initialization fails', async () => {
    const start = await service.start('/home');
    const stateValue = new URL(start.authorizeUrl).searchParams.get('state');
    userBalanceService.addBalanceToNewUser.mockRejectedValue(new Error('balance failed'));
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { success: true, data: { sub: 101, username: 'new-modelsell-user', email: 'new@example.com', email_verified: true, api_key: 'sk-managed' } },
    });

    await expect(approve(service.exchange('one-time-code', stateValue, start.browserBinding))).rejects.toThrow('balance failed');
    expect(userRepo.delete).toHaveBeenCalled();
    expect(users.some((item) => item.email === 'new@example.com')).toBe(false);
    expect(identities).toHaveLength(0);
  });

  it('rejects a valid state that was not started by the same browser', async () => {
    const start = await service.start('/home');
    const stateValue = new URL(start.authorizeUrl).searchParams.get('state');

    await expect(service.exchange('one-time-code', stateValue, 'attacker-browser-binding')).rejects.toBeInstanceOf(HttpException);
  });

  it('accepts an authorized proxy site and keeps its account and key scoped to that issuer', async () => {
    const proxySites = JSON.stringify([
      { name: 'Proxy', origin: 'https://proxy.example', authorizationCode: 'proxy-secret' },
    ])
    const globalConfigService = (service as any).globalConfigService
    globalConfigService.getConfigs.mockResolvedValue(proxySites)
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { success: true, data: { sub: 99, username: 'proxy-user', email: 'same@example.com', email_verified: true, api_key: 'sk-proxy' } },
    })

    await expect(approve(service.exchangeEmbedded('one-time-code', 'https://proxy.example', '/image'))).resolves.toEqual({
      token: 'openflower-jwt',
      redirect: '/image',
    })

    expect(axios.post).toHaveBeenCalledWith(
      'https://proxy.example/api/integrations/openmosaic/exchange',
      expect.objectContaining({ code: 'one-time-code', site_origin: 'https://proxy.example' }),
      expect.objectContaining({ headers: { Authorization: 'Bearer proxy-secret' } }),
    )
    expect(users).toContainEqual(expect.objectContaining({ email: expect.stringMatching(/^newapi-.*@openflower\.local$/) }))
    expect(credentialService.syncSsoManaged).toHaveBeenCalledWith(expect.any(Number), 'sk-proxy', 'https://proxy.example')
    expect(jwtService.sign).toHaveBeenCalledWith(expect.objectContaining({ loginSource: 'authorized_site' }))
  });

  it('exchanges both Studio domains with their exact callback while preserving one user identity', async () => {
    const globalConfigService = (service as any).globalConfigService;
    globalConfigService.getConfigs.mockResolvedValue(
      JSON.stringify([{ name: 'Proxy', origin: 'https://proxy.example', authorizationCode: 'proxy-secret' }]),
    );
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { success: true, data: { sub: 99, username: 'proxy-user', email: 'same@example.com', email_verified: true, api_key: 'sk-proxy' } },
    });

    await approve(service.exchangeEmbedded(
      'china-code',
      'https://proxy.example',
      '/image',
      'https://studio.zework.cn/auth/modelsell/callback',
    ));
    await approve(service.exchangeEmbedded(
      'international-code',
      'https://proxy.example',
      '/image',
      'https://studio.zework.ai/auth/modelsell/callback',
    ));

    expect(axios.post).toHaveBeenNthCalledWith(
      1,
      'https://proxy.example/api/integrations/openmosaic/exchange',
      expect.objectContaining({ redirect_uri: 'https://studio.zework.cn/auth/modelsell/callback' }),
      expect.any(Object),
    );
    expect(axios.post).toHaveBeenNthCalledWith(
      2,
      'https://proxy.example/api/integrations/openmosaic/exchange',
      expect.objectContaining({ redirect_uri: 'https://studio.zework.ai/auth/modelsell/callback' }),
      expect.any(Object),
    );
    expect(identities).toHaveLength(1);
    expect(users.filter((item) => item.email !== 'verified@example.com')).toHaveLength(1);
  });

  it('rejects an embedded callback outside the configured Studio allowlist', async () => {
    const post = jest.spyOn(axios, 'post');

    await expect(
      service.exchangeEmbedded('one-time-code', 'https://proxy.example', '/image', 'https://evil.example/auth/modelsell/callback'),
    ).rejects.toThrow('AI 创作中心回调地址未获授权');
    expect(post).not.toHaveBeenCalled();
  });

  it('authorizes the www alias of a configured root domain', async () => {
    const globalConfigService = (service as any).globalConfigService;
    globalConfigService.getConfigs.mockResolvedValue(
      JSON.stringify([{ name: 'Modelsell', origin: 'https://modelsell.com', authorizationCode: 'proxy-secret' }]),
    );
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { success: true, data: { sub: 99, username: 'proxy-user', email: 'same@example.com', email_verified: true, api_key: 'sk-proxy' } },
    });

    await expect(approve(service.exchangeEmbedded('one-time-code', 'https://www.modelsell.com', '/image'))).resolves.toEqual({
      token: 'openflower-jwt',
      redirect: '/image',
    });

    expect(axios.post).toHaveBeenCalledWith(
      'https://www.modelsell.com/api/integrations/openmosaic/exchange',
      expect.objectContaining({ code: 'one-time-code', site_origin: 'https://www.modelsell.com' }),
      expect.objectContaining({ headers: { Authorization: 'Bearer proxy-secret' } }),
    );
    expect(identities).toContainEqual(expect.objectContaining({ issuerOrigin: 'https://modelsell.com' }));
    expect(credentialService.syncSsoManaged).toHaveBeenCalledWith(expect.any(Number), 'sk-proxy', 'https://www.modelsell.com');
  });

  it('inherits authorization for an agent site from the primary new-api site', async () => {
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { success: true, data: { sub: 99, username: 'agent-user', email: 'same@example.com', email_verified: true, api_key: 'sk-agent' } },
    });

    await expect(approve(service.exchangeEmbedded('one-time-code', 'https://agent.example', '/image'))).resolves.toEqual({
      token: 'openflower-jwt',
      redirect: '/image',
    });

    expect(axios.post).toHaveBeenCalledWith(
      'https://modelsell.example/api/integrations/openmosaic/exchange',
      expect.objectContaining({ code: 'one-time-code', site_origin: 'https://agent.example' }),
      expect.objectContaining({ headers: { Authorization: 'Bearer shared-secret' } }),
    );
    expect(identities).toContainEqual(expect.objectContaining({ issuerOrigin: 'https://agent.example' }));
    expect(credentialService.syncSsoManaged).toHaveBeenCalledWith(expect.any(Number), 'sk-agent', 'https://agent.example');
  });

  it('inherits authorization from the configured new-api deployment that issued the agent ticket', async () => {
    const globalConfigService = (service as any).globalConfigService;
    globalConfigService.getConfigs.mockResolvedValue(
      JSON.stringify([{ name: 'Secondary', origin: 'https://secondary.example', authorizationCode: 'secondary-secret' }]),
    );
    jest.spyOn(axios, 'post').mockImplementation(async (url: string) => {
      if (url.startsWith('https://modelsell.example')) {
        throw { response: { status: 400, data: { message: 'authorization code is invalid or expired' } } };
      }
      return {
        data: { success: true, data: { sub: 100, username: 'agent-user', email: 'same@example.com', email_verified: true, api_key: 'sk-agent' } },
      };
    });

    await expect(approve(service.exchangeEmbedded('secondary-code', 'https://agent.secondary.example', '/image'))).resolves.toEqual({
      token: 'openflower-jwt',
      redirect: '/image',
    });

    expect(axios.post).toHaveBeenNthCalledWith(
      2,
      'https://secondary.example/api/integrations/openmosaic/exchange',
      expect.objectContaining({ code: 'secondary-code', site_origin: 'https://agent.secondary.example' }),
      expect.objectContaining({ headers: { Authorization: 'Bearer secondary-secret' } }),
    );
    expect(identities).toContainEqual(expect.objectContaining({ issuerOrigin: 'https://agent.secondary.example' }));
  });
});
