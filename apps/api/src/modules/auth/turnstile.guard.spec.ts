import { ExecutionContext, ForbiddenException, HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'crypto';
import { AuthController } from './auth.controller';
import { GoogleAuthGuard } from './google-auth.guard';
import { publicTurnstileConfig, renderSsoVerification, TURNSTILE_CHALLENGE_HEADER, TurnstileGuard } from './turnstile.guard';

describe('OpenFlower Turnstile authorization', () => {
  const env = process.env;
  const originalFetch = global.fetch;
  const token = 'single-use-test-response';
  let set: jest.Mock, verify: jest.Mock, assess: jest.Mock, setHeader: jest.Mock, guard: TurnstileGuard;

  function context(method: keyof AuthController, body: object): ExecutionContext {
    return {
      getHandler: () => AuthController.prototype[method],
      switchToHttp: () => ({ getRequest: () => ({ body }), getResponse: () => ({ setHeader }) }),
    } as unknown as ExecutionContext;
  }

  function verdict(fields: object) {
    verify.mockResolvedValue({ ok: true, json: async () => fields });
  }

  beforeEach(() => {
    process.env = { ...env, OPENFLOWER_TURNSTILE_ENABLED: 'true', OPENFLOWER_TURNSTILE_SITE_KEY: 'openflower-site', OPENFLOWER_TURNSTILE_SECRET_KEY: 'test-private' };
    set = jest.fn().mockResolvedValue('OK');
    assess = jest.fn().mockResolvedValue(false);
    setHeader = jest.fn();
    guard = new TurnstileGuard(new Reflector(), { getClient: () => ({ isReady: true, set }) } as any, { requiresVerification: assess } as any);
    verify = jest.fn();
    global.fetch = verify;
  });

  afterEach(() => {
    process.env = env;
    global.fetch = originalFetch;
  });

  it.each<[keyof AuthController, string]>([
    ['loginKm', 'login'], ['startKm', 'login'],
    ['login', 'login'], ['loginByPhone', 'login'], ['LoginByPhoneVerify', 'login'],
    ['register', 'register'], ['registerByPhone', 'register'], ['sendPhoneCode', 'sms_code'],
    ['startModelsellSso', 'sso_modelsell'], ['googleAuth', 'sso_google'],
    ['exchangeEmbeddedModelsellSso', 'sso_embed'],
  ])('%s verifies a supplied token against %s', async (method, action) => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AuthController.prototype[method])[0]).toBe(TurnstileGuard);
    verdict({ success: true, action, hostname: 'openflower.cc' });
    const requestBody = method === 'googleAuth' || method === 'startModelsellSso'
      ? { 'cf-turnstile-response': token } : { turnstileToken: token };
    await expect(guard.canActivate(context(method, requestBody))).resolves.toBe(true);
    const [url, options] = verify.mock.calls[0];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(options.redirect).toBe('error');
    expect(options.body.get('secret')).toBe('test-private');
    expect(options.body.get('response')).toBe(token);
    expect(set).toHaveBeenCalledWith('turnstile:used:' + createHash('sha256').update(token).digest('hex'), '1', { NX: true, EX: 300 });
  });

  it('keeps the limiter but makes no Cloudflare requests when disabled, even with stale keys and tokens', async () => {
    delete process.env.OPENFLOWER_TURNSTILE_ENABLED;
    expect(publicTurnstileConfig()).toEqual({ enabled: false });
    await expect(guard.canActivate(context('loginKm', { turnstileToken: token }))).resolves.toBe(true);
    expect(assess).toHaveBeenCalledTimes(1);
    assess.mockRejectedValue(new HttpException('登录尝试过多，请在 5 秒后重试', 429));
    await expect(guard.canActivate(context('login', { turnstileToken: token }))).rejects.toMatchObject({ status: 429 });
    expect(verify).not.toHaveBeenCalled();
    expect(setHeader).not.toHaveBeenCalled();
  });

  it('does not accept unchecked OAuth continuation POSTs or send a challenge when disabled', async () => {
    process.env.OPENFLOWER_TURNSTILE_ENABLED = 'false';
    await expect(guard.canActivate(context('googleAuth', {}))).rejects.toThrow(ForbiddenException);
    expect(setHeader).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it('requires an exact configured hostname for KM login', async () => {
    process.env.OPENFLOWER_TURNSTILE_HOSTNAMES = 'studio.example, admin.example';
    verdict({ success: true, action: 'login', hostname: 'studio.example.invalid' });
    await expect(guard.canActivate(context('loginKm', { turnstileToken: token }))).rejects.toThrow(ForbiddenException);
    verdict({ success: true, action: 'login', hostname: 'studio.example' });
    await expect(guard.canActivate(context('loginKm', { turnstileToken: token }))).resolves.toBe(true);
  });

  it.each<keyof AuthController>(['login', 'registerByPhone', 'sendPhoneCode', 'exchangeEmbeddedModelsellSso'])(
    'allows low-risk %s without Siteverify', async method => {
      delete process.env.OPENFLOWER_TURNSTILE_SECRET_KEY;
      await expect(guard.canActivate(context(method, {}))).resolves.toBe(true);
      expect(assess).toHaveBeenCalledTimes(1);
      expect(verify).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, [], '', 'x'.repeat(2049)])('rejects malformed or missing tokens before contacting the provider', async value => {
    assess.mockResolvedValue(true);
    await expect(guard.canActivate(context('login', { turnstileToken: value }))).rejects.toThrow(ForbiddenException);
    expect(setHeader).toHaveBeenCalledWith(TURNSTILE_CHALLENGE_HEADER, 'turnstile');
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(verify).not.toHaveBeenCalled();
  });

  it.each<keyof AuthController>(['googleAuth', 'startModelsellSso'])('requires proof on OAuth continuation %s after the risk window expires', async method => {
    await expect(guard.canActivate(context(method, {}))).rejects.toThrow(ForbiddenException);
    expect(setHeader).toHaveBeenCalledWith(TURNSTILE_CHALLENGE_HEADER, 'turnstile');
    expect(verify).not.toHaveBeenCalled();
  });

  it.each([
    { success: false, 'error-codes': ['timeout-or-duplicate'] },
    { success: true, action: 'register', hostname: 'openflower.cc' },
    { success: true, action: 'login', hostname: 'elsewhere.example' },
  ])('rejects an expired, mismatched or untrusted verdict', async result => {
    verdict(result);
    await expect(guard.canActivate(context('login', { turnstileToken: token }))).rejects.toThrow(ForbiddenException);
    expect(set).not.toHaveBeenCalled();
  });

  it('allows only one concurrent redemption even when both provider verdicts arrive successfully', async () => {
    verdict({ success: true, action: 'login', hostname: 'openflower.cc' });
    set.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
    const results = await Promise.allSettled([1, 2].map(() => guard.canActivate(context('login', { turnstileToken: token }))));
    expect(results.map(x => x.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('fails closed on provider or Redis failure and never returns private verification material', async () => {
    expect(publicTurnstileConfig()).toEqual({siteKey: 'openflower-site'});
    verify.mockRejectedValue(new Error('offline'));
    await expect(guard.canActivate(context('register', {turnstileToken: token}))).rejects.toThrow(ServiceUnavailableException);
    verdict({ success: true, action: 'register', hostname: 'openflower.cc' });
    set.mockRejectedValue(new Error('offline'));
    await expect(guard.canActivate(context('register', {turnstileToken: token}))).rejects.toThrow(ServiceUnavailableException);
    delete process.env.OPENFLOWER_TURNSTILE_SECRET_KEY;
    expect(publicTurnstileConfig).toThrow(ServiceUnavailableException);
  });

  it('applies the hard rate limit before forwarding a supplied proof', async () => {
    assess.mockRejectedValue(new HttpException('操作过于频繁，请稍后重试', HttpStatus.TOO_MANY_REQUESTS));
    await expect(guard.canActivate(context('login', { turnstileToken: token }))).rejects.toMatchObject({ status: 429 });
    expect(verify).not.toHaveBeenCalled();
    expect(setHeader).not.toHaveBeenCalled();
  });

  it('rejects public dummy credentials in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.OPENFLOWER_TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
    expect(publicTurnstileConfig).toThrow(ServiceUnavailableException);
  });

  it('legacy OAuth links render the form and only verified POST starts OAuth', () => {
    process.env.MODELSELL_SSO_BASE_URL = 'https://modelsell.example';
    const res = {set: jest.fn(), type: jest.fn().mockReturnThis(), send: jest.fn()};
    renderSsoVerification(res as any, 'sso_modelsell');
    const html = res.send.mock.calls[0][0];
    expect(html).toContain('method="post"');
    expect(html).toContain('data-action="sso_modelsell"');
    expect(html).not.toContain('test-private');
    const route = AuthController.prototype;
    expect(Reflect.getMetadata(METHOD_METADATA, route.googleVerification)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(METHOD_METADATA, route.modelsellVerification)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(METHOD_METADATA, route.googleAuth)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(METHOD_METADATA, route.startModelsellSso)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(GUARDS_METADATA, route.googleAuth)).toEqual([TurnstileGuard, GoogleAuthGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, route.googleAuthRedirect)).toEqual([GoogleAuthGuard]);
  });
});
