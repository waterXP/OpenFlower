import { ForbiddenException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SessionOnlyAuthGuard } from '@/common/auth/jwtAuth.guard';
import { Strategy } from 'passport-google-oauth20';
import request = require('supertest');
import { RedisCacheService } from '../redisCache/redisCache.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleAuthGuard } from './google-auth.guard';
import { ModelsellSsoService } from './modelsell-sso.service';
import { TURNSTILE_CHALLENGE_HEADER, TurnstileGuard } from './turnstile.guard';

describe('OAuth start routes', () => {
  const passport = require('passport');
  const env = process.env;
  const googleCallback = 'https://openflower.cc/api/auth/google/callback';
  const authorizeUrl = 'https://modelsell.example/api/integrations/openmosaic/authorize?state=fixture';
  const risk = jest.fn();
  const checkProof = jest.fn();
  const set = jest.fn();
  const getDel = jest.fn();
  const start = jest.fn();
  const canonicalStartRedirect = jest.fn();
  let app: INestApplication;

  beforeAll(async () => {
    process.env = {
      ...env,
      GOOGLE_CLIENT_ID: 'google-client-fixture',
      GOOGLE_CLIENT_SECRET: 'google-secret-fixture',
      MODELSELL_SSO_BASE_URL: 'https://modelsell.example',
      OPENFLOWER_TURNSTILE_ENABLED: 'true',
      OPENFLOWER_TURNSTILE_SITE_KEY: 'site-fixture',
      OPENFLOWER_TURNSTILE_SECRET_KEY: 'secret-fixture',
    };
    passport.use('google', new Strategy({
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: googleCallback,
      scope: ['email', 'profile'],
    }, (_access, _refresh, _profile, done) => done(null, false)));
    const turnstile = { requiresVerification: risk, canActivate: checkProof };
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        GoogleAuthGuard,
        { provide: AuthService, useValue: {} },
        { provide: ModelsellSsoService, useValue: { canonicalStartRedirect, start } },
        { provide: RedisCacheService, useValue: { getClient: () => ({ set, getDel }) } },
        { provide: TurnstileGuard, useValue: turnstile },
      ],
    })
      .overrideGuard(TurnstileGuard).useValue(turnstile)
      .overrideGuard(SessionOnlyAuthGuard).useValue({ canActivate: () => false })
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    risk.mockResolvedValue(false);
    checkProof.mockResolvedValue(true);
    getDel.mockResolvedValue(null);
    canonicalStartRedirect.mockReturnValue(null);
    start.mockResolvedValue({ authorizeUrl, browserBinding: 'fixture-binding' });
  });

  afterAll(async () => {
    await app?.close();
    passport.unuse('google');
    process.env = env;
  });

  it('redirects low-risk ModelSell requests with the existing browser binding', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/auth/modelsell/start').query({ redirect: '/image' }).expect(302);
    expect(response.headers.location).toBe(authorizeUrl);
    expect(response.headers['cache-control']).toBe('no-store');
    const [cookie] = response.headers['set-cookie'];
    expect(cookie).toContain('modelsell_sso_state=fixture-binding');
    expect(cookie).toContain('Path=/api/auth/modelsell');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(start).toHaveBeenCalledWith('/image');
    expect(risk).toHaveBeenCalledWith('sso_modelsell', expect.anything());
    expect(checkProof).not.toHaveBeenCalled();
  });

  it('follows the canonical ModelSell start before evaluating risk or starting OAuth', async () => {
    const canonical = 'https://openflower.cc/api/auth/modelsell/start?redirect=%2Fimage';
    canonicalStartRedirect.mockReturnValue(canonical);
    await request(app.getHttpServer()).get('/api/auth/modelsell/start').expect(302).expect('Location', canonical);
    expect(risk).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it('redirects low-risk Google requests through Passport with callback state and a browser cookie', async () => {
    const response = await request(app.getHttpServer()).get('/api/auth/google').expect(302);
    const location = new URL(response.headers.location);
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.searchParams.get('redirect_uri')).toBe(googleCallback);
    expect(location.searchParams.get('state')).toMatch(/^[a-f0-9]{64}$/);
    const [cookie] = response.headers['set-cookie'];
    expect(cookie).toMatch(/^openflower_google_state=[a-f0-9]{64};/);
    expect(cookie).toContain('Path=/api/auth/google');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(set).toHaveBeenCalledWith(expect.stringMatching(/^google-state:turnstile:/), '1', { EX: 300 });
    expect(getDel).not.toHaveBeenCalled();
    expect(risk).toHaveBeenCalledWith('sso_google', expect.anything());
    expect(checkProof).not.toHaveBeenCalled();
  });

  it.each([
    ['/api/auth/modelsell/start', 'sso_modelsell'],
    ['/api/auth/google', 'sso_google'],
  ])('renders a challenge without creating OAuth state for %s', async (path, action) => {
    risk.mockResolvedValue(true);
    const response = await request(app.getHttpServer()).get(path).expect(403);
    expect(response.headers[TURNSTILE_CHALLENGE_HEADER.toLowerCase()]).toBe('turnstile');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).toContain(`data-action="${action}"`);
    expect(response.text).toContain('method="post"');
    expect(start).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it.each(['/api/auth/modelsell/start', '/api/auth/google'])('checks challenge proof before creating OAuth state at %s', async path => {
    checkProof.mockRejectedValueOnce(new ForbiddenException());
    await request(app.getHttpServer()).post(path).type('form').send({}).expect(403);
    expect(start).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();

    const response = await request(app.getHttpServer()).post(path).type('form').send({ 'cf-turnstile-response': 'proof-fixture' }).expect(302);
    expect(response.headers['set-cookie']).toBeDefined();
    expect(checkProof).toHaveBeenCalledTimes(2);
    expect(risk).not.toHaveBeenCalled();
  });

  it('keeps callback state validation separate from the start risk policy', async () => {
    await request(app.getHttpServer()).get('/api/auth/google/callback').query({ state: 'a'.repeat(64) })
      .set('Cookie', `openflower_google_state=${'b'.repeat(64)}`).expect(401);
    expect(getDel).toHaveBeenCalledTimes(1);
    expect(risk).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });
});
