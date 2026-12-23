import { KmGateway, kmConfig, normalizeModels } from './km-gateway';
import { AuthService } from './auth.service';
import { JwtService } from '@nestjs/jwt';
import { kmConnection, kmContext } from './km-models';
import { ModelDisplayConfigService } from '../modelDisplayConfig/modelDisplayConfig.service';

const credentials = { mobile: '13800000000', password: 'fixture-password' };
const model = { modelKey: 'gpt-image-2', modelName: 'Image', primarySystemCode: 'model-api', modelType: 'image' };
const env = process.env;
const originalFetch = global.fetch;
const token = 'synthetic-upstream-token';
let gateway: KmGateway;
let records: Map<string, string>;
let organizations: any[];
let catalog: any;
let cache: any;
beforeEach(() => {
  process.env = {
    ...env,
    KM_API_BASE_URL: 'https://fixture.invalid/aipaas',
    KM_DINGTALK_CLIENT_ID: 'client',
    KM_DINGTALK_REDIRECT_URI: 'https://app.invalid/login',
    MODELSELL_CREDENTIAL_ENCRYPTION_KEY: 'fixture-key',
  };
  records = new Map();
  cache = {
    get: (k: string) => records.get(k),
    set: (k: string, v: string) => records.set(k, v),
    getDel: (k: string) => {
      const v = records.get(k);
      records.delete(k);
      return v;
    },
    del: (k: string) => records.delete(k),
  };
  gateway = new KmGateway(cache);
  organizations = [{ corpId: 'a', corpName: 'A' }];
  catalog = { success: true, data: { modelList: [model] } };
  global.fetch = jest.fn(async (url: string, options: any) => {
    expect(url.startsWith('https://fixture.invalid/aipaas/')).toBe(true);
    if (url.endsWith('/user/login')) return Response.json({ data: { accessToken: token } });
    expect(options.headers.Authorization).toBe('Bearer ' + token);
    if (url.endsWith('/user/getUser')) return Response.json({ data: { id: 42, displayName: '小明', corpId: options.headers.corpId || 'a' } });
    if (url.endsWith('/myCorps')) return Response.json({ data: organizations });
    if (url.endsWith('/catalog/visible')) return Response.json(catalog);
    throw new Error('unexpected endpoint');
  }) as any;
});
afterEach(() => {
  process.env = env;
  global.fetch = originalFetch;
});

it.each([undefined, '', '  '])('uses the KM gateway for a missing or blank base URL (%p)', async value => {
  if (value === undefined) delete process.env.KM_API_BASE_URL;
  else process.env.KM_API_BASE_URL = value;
  delete process.env.KM_DINGTALK_CLIENT_ID;
  expect(kmConfig()).toMatchObject({ enabled: true, dingtalk: false });
  (global.fetch as jest.Mock).mockResolvedValueOnce(Response.json({ data: {} }));
  await expect(gateway.login(credentials)).rejects.toThrow('账号或授权码无效');
  expect(global.fetch).toHaveBeenCalledWith('https://aipaas.forwe.store/aipaas/user/login', expect.objectContaining({ method: 'POST' }));
});

it('binds the catalog to the selected organization and consumes the ticket once', async () => {
  organizations.push({ corpId: 'b', corpName: 'B' });
  const first = await gateway.login(credentials);
  if (!('ticket' in first)) throw new Error();
  expect(JSON.stringify(first)).not.toContain(token);
  const selection = { ticket: first.ticket, corpId: 'b' };
  const second = await gateway.login(selection);
  expect(second).toMatchObject({ session: { user: { userId: '42', corpId: 'b', corpName: 'B' } } });
  expect(global.fetch).toHaveBeenLastCalledWith(
    expect.stringContaining('/catalog/visible'),
    expect.objectContaining({ headers: expect.objectContaining({ corpId: 'b' }) }),
  );
  await expect(gateway.login(selection)).rejects.toThrow('过期');
});

it('refuses a revoked membership before selecting an organization', async () => {
  organizations.push({ corpId: 'b' });
  const first = await gateway.login(credentials);
  organizations.pop();
  await expect(gateway.login({ ...first, corpId: 'b' })).rejects.toThrow('无权');
});

it('derives the callback from the deployment home, never from an arbitrary Origin', async () => {
  process.env.CLIENT_HOME_PATH = 'https://studio.example.com/';
  process.env.KM_DINGTALK_REDIRECT_URI = '';
  expect(kmConfig().dingtalk).toBe(true);
  const { url } = await gateway.start('https://untrusted.example');
  const params = new URL(url).searchParams;
  expect(params.get('client_id')).toBe('client');
  expect(params.get('redirect_uri')).toBe('https://studio.example.com/auth/dingtalk/callback');
});

it('supports the explicitly allowed local tunnel in tests, while preserving a registered callback', async () => {
  process.env.NODE_ENV = 'test';
  process.env.CLIENT_HOME_PATH = 'http://192.0.2.1:18081';
  const tunnel = 'http://127.0.0.1:18081';
  process.env.OPENFLOWER_CORS_ORIGINS = process.env.CLIENT_HOME_PATH + ',' + tunnel;
  const callback = async (origin: string) => new URL((await gateway.start(origin)).url).searchParams.get('redirect_uri');
  expect(await callback(tunnel)).toBe('https://app.invalid/login');
  delete process.env.KM_DINGTALK_REDIRECT_URI;
  expect(await callback(tunnel)).toBe(tunnel + '/auth/dingtalk/callback');
  expect(await callback('http://127.0.0.1:9999')).toBe('http://192.0.2.1:18081/auth/dingtalk/callback');
});

it('does not offer a scan without a usable callback', async () => {
  delete process.env.KM_DINGTALK_REDIRECT_URI;
  process.env.CLIENT_HOME_PATH = 'not-a-url';
  expect(kmConfig().dingtalk).toBe(false);
  await expect(gateway.start()).rejects.toThrow('未配置钉钉登录');
});

it('binds DingTalk state to the initiating browser and rejects replay', async () => {
  const { state, proof, url } = await gateway.start();
  expect(url).not.toContain(proof);
  const body = { state, proof, code: 'fixture' };
  await expect(gateway.login({ ...body, proof: '0'.repeat(64) })).rejects.toThrow('失效');
  await expect(gateway.login(body)).resolves.toHaveProperty('session');
  expect(global.fetch).toHaveBeenNthCalledWith(
    1,
    expect.any(String),
    expect.objectContaining({ body: JSON.stringify({ source: 'dingding_scan', authCode: 'fixture' }) }),
  );
  await expect(gateway.login(body)).rejects.toThrow('失效');
});

it('stores encrypted credentials and returns only public profile and authorized models', async () => {
  const result = await gateway.login(credentials);
  if (!('session' in result)) throw new Error();
  await gateway.save('jti', result.session);
  expect(records.get('km:session:jti')).not.toContain(token);
  const info = await gateway.read('jti');
  expect(info.models).toEqual([{ id: 'gpt-image-2', name: 'Image', type: 'image', systemCode: 'model-api' }]);
  expect(JSON.stringify(info)).not.toContain(token);
  const service = new ModelDisplayConfigService({ find: async () => [] } as any);
  await kmContext.run({ gateway, jti: 'jti', owner: 1 }, async () => {
    expect(await service.clientList('image')).toMatchObject([{ model: model.modelKey }]);
    expect(await service.clientList('video')).toEqual([]);
  });
  expect(await service.clientList('image')).toEqual([]);
  process.env.KM_API_BASE_URL = 'https://different.invalid';
  await expect(gateway.read('jti')).rejects.toThrow('变更');
  expect(records.has('km:session:jti')).toBe(false);
});

it('uses the saved model order for one KM identity and rejects stale choices before requesting a key', async () => {
  const seedream = 'doubao-seedream-5-0-pro-260628';
  const gemini = 'gemini-3-pro-image-preview';
  catalog.data.modelList = [model, { ...model, modelKey: seedream }, { ...model, modelKey: gemini },
    { ...model, modelKey: 'gpt-5-mini', modelType: 'chat' }];
  const result = await gateway.login(credentials);
  if (!('session' in result)) throw new Error();
  await gateway.save('jti', result.session);
  const subject = gateway.subject(result.session.user);
  const prefs = { chat: [], image: [model.modelKey, 'missing', model.modelKey, seedream], video: [gemini] };
  process.env.KM_MODEL_PREFERENCES = JSON.stringify({ [subject]: prefs });
  const profile = await gateway.read('jti');
  expect(profile).toMatchObject({ hasModelPreferences: true });
  expect(profile.models.map(m => m.id)).toEqual([model.modelKey, seedream]);
  const service = new ModelDisplayConfigService({ find: async () => [] } as any);
  const scope = { gateway, jti: 'jti', owner: 1 };
  await kmContext.run(scope, async () => {
    expect((await service.clientList('image')).map(m => m.model)).toEqual([model.modelKey, 'dola-seedream-5-0-pro-260628']);
    expect(await service.clientList('chat')).toEqual([]);
    const key = jest.spyOn(gateway, 'modelKey');
    await expect(kmConnection(scope, 1, 'image', 'nano-banana-pro')).rejects.toThrow('未授权');
    expect(key).not.toHaveBeenCalled();
  });
  for (const change of [{ corpId: 'b' }, { userId: '43' }]) {
    await gateway.save('other', { ...result.session, user: { ...result.session.user, ...change } });
    expect((await gateway.read('other')).models).toHaveLength(4);
  }
  delete process.env.KM_MODEL_PREFERENCES;
  expect((await gateway.read('jti')).models).toHaveLength(4);
});

it('does not restore the whole catalog when a personal model list is malformed', async () => {
  const result = await gateway.login(credentials);
  if (!('session' in result)) throw new Error();
  await gateway.save('jti', result.session);
  process.env.KM_MODEL_PREFERENCES = JSON.stringify({ [gateway.subject(result.session.user)]: { image: 'bad' } });
  await expect(gateway.read('jti')).rejects.toThrow('模型偏好');
  process.env.KM_MODEL_PREFERENCES = '{';
  await expect(gateway.read('jti')).rejects.toThrow('模型偏好');
});

it('does not substitute default models on catalog failure or expired user credentials', async () => {
  catalog = { success: false };
  await expect(gateway.login(credentials)).resolves.toMatchObject({ session: { unavailable: true, models: [] } });
  catalog = { success: false, code: '1001' };
  await expect(gateway.login(credentials)).rejects.toThrow('登录');
});

it('filters disabled, duplicate, unsupported and delisted catalog rows', () => {
  expect(
    normalizeModels([
      model,
      model,
      { ...model, modelKey: 'off', enabled: false },
      { ...model, modelKey: 'invalid', availabilityStatus: 'invalid' },
      { ...model, modelKey: 'veo_3_1' },
      { ...model, primarySystemCode: 'unknown', modelKey: 'x' },
      null,
    ]),
  ).toHaveLength(1);
});

it('keeps the local identity and nickname within the same organization and never signs upstream secrets', async () => {
  const users = new Map();
  const repo = {
    create: (v: any) => v,
    findOne: ({ where }) => users.get(where.kmSubject),
    save: (v: any) => {
      v.id = users.size + 1;
      users.set(v.kmSubject, v);
    },
  };
  const jwt = new JwtService({ secret: 'fixture' });
  const localUser = (id: number) => [...users.values()].find(user => user.id === id);
  const getUserInfo = (id: number) => ({ userInfo: { username: localUser(id).username } });
  const service = new AuthService(
    {} as any,
    repo as any,
    { savaLoginIp: jest.fn(), getUserInfo } as any,
    jwt,
    {} as any,
    {} as any,
    {} as any,
    { getClient: () => cache, saveToken: jest.fn() } as any,
    {} as any,
    {} as any,
  );
  const req: any = { headers: {}, socket: { remoteAddress: '127.0.0.1' } };
  const signIn = async () => {
    const result = await service.loginKm(credentials, req);
    if (!('token' in result)) throw new Error();
    req.user = jwt.verify(result.token);
    expect(JSON.stringify(req.user)).not.toContain(token);
    return service.getInfo(req);
  };
  expect(await signIn()).toMatchObject({ userInfo: { id: 1, username: '小明', km: { corpId: 'a' } } });
  localUser(1).username = '';
  expect(await service.getInfo(req)).toMatchObject({ userInfo: { username: '小明' } });
  localUser(1).username = '新昵称';
  const renamed = { userInfo: { id: 1, username: '新昵称', km: { displayName: '小明', corpId: 'a' } } };
  expect(await service.getInfo(req)).toMatchObject(renamed);
  expect(await signIn()).toMatchObject(renamed);
  expect(users.size).toBe(1);
  organizations = [{ corpId: 'b' }];
  expect(await signIn()).toMatchObject({ userInfo: { id: 2, username: '小明', km: { corpId: 'b' } } });
});

it('invalidates a logged-out session and refuses stale upstream identities', async () => {
  const result = await gateway.login(credentials);
  if (!('session' in result)) throw new Error();
  await gateway.save('one', result.session);
  await gateway.revoke('one');
  await expect(gateway.read('one')).rejects.toThrow('过期');
  await gateway.save('two', { ...result.session, checked: 0 });
  global.fetch = jest.fn(async () => Response.json({ data: { id: 'another', corpId: 'a' } })) as any;
  await expect(gateway.read('two')).rejects.toThrow('变更');
  expect(records.has('km:session:two')).toBe(false);
});

it('selects only an enabled unmasked key in the authenticated organization', async () => {
  const login = await gateway.login(credentials);
  if (!('session' in login)) throw new Error();
  await gateway.save('test', login.session);
  const reply = (list: any[]) => (global.fetch as jest.Mock).mockImplementationOnce(async (url, options) => {
    expect(url).toContain('/api/aiznt/list?');
    expect(options.headers.corpId).toBe('a');
    expect(options.headers.Authorization).toBe('Bearer ' + token);
    return Response.json({ success: true, code: 200, data: { list } });
  });
  const invalid = [{ status: 0, apikey: 'disabled' }, { status: 1, apikey: 'masked***' }];
  reply(invalid);
  await expect(gateway.modelKey('test')).rejects.toThrow('没有可用');
  reply([...invalid, { status: 1, apikey: 'fixture' }]);
  await expect(gateway.modelKey('test')).resolves.toBe('fixture');
});

it('keeps audio grants for legacy preferences and respects explicit audio selection', async () => {
  const tts = 'seed-tts-2.0', asr = 'muse-voice-transcribe-1.0';
  catalog.data.modelList = [model, { ...model, modelKey: tts, modelType: 'tts' }, { ...model, modelKey: asr, modelType: 'audio' }];
  const login = await gateway.login(credentials);
  if (!('session' in login)) throw new Error();
  await gateway.save('jti', login.session);
  const subject = gateway.subject(login.session.user);
  for (const [audio, expected] of [[undefined, [tts, asr]], [[], []], [[asr, 'missing', asr], [asr]]]) {
    process.env.KM_MODEL_PREFERENCES = JSON.stringify({ [subject]: { chat: [], image: [], video: [], audio } });
    expect((await gateway.read('jti')).models.map(item => item.id)).toEqual(expected);
  }
});
