import { ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import { TurnstileRiskService } from './turnstile-risk.service';

describe('authentication risk assessment', () => {
  let client: { isReady: boolean; eval: jest.Mock };
  let risk: TurnstileRiskService;
  const env = process.env;

  const request = (body: Record<string, unknown> = {}, remoteAddress = '192.0.2.10', headers: Record<string, string> = {}) => (
    { body, socket: { remoteAddress }, headers } as unknown as Request
  );

  beforeEach(() => {
    process.env = { ...env, JWT_SECRET: 'auth-risk-test-fixture-secret', OPENFLOWER_TURNSTILE_ENABLED: 'true' };
    client = { isReady: true, eval: jest.fn().mockResolvedValue([0, 0]) };
    risk = new TurnstileRiskService({ getClient: () => client } as any);
  });

  afterEach(() => {
    process.env = env;
  });

  it('evaluates atomically using a bounded source, shared account and source-account window', async () => {
    await expect(risk.requiresVerification('login', request({ username: 'Person@example.test' }))).resolves.toBe(false);
    expect(client.eval).toHaveBeenCalledTimes(1);
    const [, options] = client.eval.mock.calls[0];
    expect(options.keys).toHaveLength(3);
    expect(options.keys.every((key: string) => /^turnstile:risk:login:[a-f0-9]{64}$/.test(key))).toBe(true);
    expect(options.arguments).toEqual(['300', '10', '60', '4', '0', '1', '20']);
  });

  it('normalizes password identifiers and phone formats without using browser risk input', async () => {
    await risk.requiresVerification('login', request({ uid: '001', username: ' Person@Example.Test ', phone: '+86 138-0013-8000', risk: 'low' }));
    await risk.requiresVerification('login', request({ uid: 1, username: 'person@example.test', phone: '13800138000', risk: 'high' }));
    await risk.requiresVerification('login', request({ uid: 1, username: 'person@example.test', phone: '13800138000' }, '192.0.2.11'));
    const [[, first], [, second], [, third]] = client.eval.mock.calls;
    expect(first.keys).toHaveLength(7);
    expect(first.keys).toEqual(second.keys);
    expect(first.keys.slice(1, 4)).toEqual(third.keys.slice(1, 4));
    expect(first.keys[0]).not.toBe(third.keys[0]);
    expect(first.keys.slice(4)).not.toEqual(third.keys.slice(4));
  });

  it('uses a separate window for each action and limits code sends by normalized phone', async () => {
    const req = request({ phone: '13800138000' });
    await risk.requiresVerification('sms_code', req);
    await risk.requiresVerification('register', req);
    await risk.requiresVerification('sso_google', req);
    await risk.requiresVerification('sso_modelsell', req);
    const [[, sms], [, registration], [, google], [, modelsell]] = client.eval.mock.calls;
    expect(sms.keys).toHaveLength(2);
    expect(sms.arguments).toEqual(['300', '4', '20', '3', '10', '1', '0']);
    expect(new Set([sms.keys[0], registration.keys[0], google.keys[0], modelsell.keys[0]]).size).toBe(4);
    expect(google.keys).toHaveLength(1);
    expect(modelsell.keys).toHaveLength(1);
  });

  it('trusts only the local ingress relay and ignores raw forwarding headers', async () => {
    const headers = { 'x-openflower-client-ip': '192.0.2.11', 'x-forwarded-for': '192.0.2.12', 'cf-connecting-ip': '192.0.2.13' };
    await risk.requiresVerification('login', request({}, '192.0.2.10', headers));
    await risk.requiresVerification('login', request({}, '192.0.2.10'));
    await risk.requiresVerification('login', request({}, '::ffff:127.0.0.1', headers));
    await risk.requiresVerification('login', request({}, '192.0.2.11'));
    const [[, direct], [, current], [, proxied], [, relay]] = client.eval.mock.calls;
    expect(direct.keys).toEqual(current.keys);
    expect(proxied.keys).toEqual(relay.keys);
  });

  it('keeps IPv6 privacy addresses within the same client network in one source window', async () => {
    await risk.requiresVerification('sso_embed', request({}, '2001:db8:1234:10::1'));
    await risk.requiresVerification('sso_embed', request({}, '2001:db8:1234:10::2'));
    await risk.requiresVerification('sso_embed', request({}, '2001:db8:1234:11::1'));

    const [[, first], [, second], [, unrelated]] = client.eval.mock.calls;
    expect(first.keys).toEqual(second.keys);
    expect(first.keys).not.toEqual(unrelated.keys);
  });

  it('escalates to proof or a hard rate limit without granting an extra attempt', async () => {
    client.eval.mockResolvedValueOnce([1, 0]).mockResolvedValueOnce([2, 28]);
    await expect(risk.requiresVerification('login', request())).resolves.toBe(true);
    await expect(risk.requiresVerification('login', request())).rejects.toMatchObject({ status: 429 });
  });

  it('defaults to a timed limit for KM logins without locking the account on another network', async () => {
    delete process.env.OPENFLOWER_TURNSTILE_ENABLED;
    const body = { mobile: '13800138000' };
    const setHeader = jest.fn();
    const req = Object.assign(request(body), { res: { setHeader } });
    client.eval.mockResolvedValueOnce([2, 125]);
    await expect(risk.requiresVerification('login', req)).rejects.toMatchObject({
      status: 429, message: '登录尝试过多，请在 2 分 5 秒后重试',
    });
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '125');
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    await expect(risk.requiresVerification('login', request(body, '192.0.2.11'))).resolves.toBe(false);
    const [[, first], [, second]] = client.eval.mock.calls;
    expect(first.keys).toHaveLength(2);
    expect(first.keys.every((key: string) => !second.keys.includes(key))).toBe(true);
    expect(first.arguments).toEqual(['300', '10', '10', '4', '0', '0', '4']);
  });

  it.each([
    ['login', 1, '登录尝试过多，请在 1 秒后重试'],
    ['register', 60, '注册尝试过多，请在 1 分钟后重试'],
    ['sms_code', 19, '验证码请求过多，请在 19 秒后重试'],
    ['sso_google', 300, '登录尝试过多，请在 5 分钟后重试'],
  ] as const)('uses the actual wait for %s', async (action, wait, message) => {
    process.env.OPENFLOWER_TURNSTILE_ENABLED = 'false';
    client.eval.mockResolvedValueOnce([2, wait]);
    await expect(risk.requiresVerification(action, request())).rejects.toMatchObject({ status: 429, message });
  });

  it('fails closed for unavailable Redis and unexpected decisions', async () => {
    client.isReady = false;
    await expect(risk.requiresVerification('login', request())).rejects.toThrow(ServiceUnavailableException);
    expect(client.eval).not.toHaveBeenCalled();
    client.isReady = true;
    client.eval.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null);
    await expect(risk.requiresVerification('login', request())).rejects.toThrow(ServiceUnavailableException);
    await expect(risk.requiresVerification('login', request())).rejects.toThrow(ServiceUnavailableException);
  });
});
