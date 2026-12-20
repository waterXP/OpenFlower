import { KmGateway, normalizeModels } from './km-gateway';
import { AuthService } from './auth.service';
import { JwtService } from '@nestjs/jwt';
import { kmContext } from './km-models';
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

it('reuses a local identity only inside the same organization, and never signs upstream secrets', async () => {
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
  const service = new AuthService(
    {} as any,
    repo as any,
    { savaLoginIp: jest.fn(), getUserInfo: () => ({ userInfo: {} }) } as any,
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
  await signIn();
  expect(users.size).toBe(1);
  organizations = [{ corpId: 'b' }];
  expect(await signIn()).toMatchObject({ userInfo: { id: 2, km: { corpId: 'b' } } });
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
