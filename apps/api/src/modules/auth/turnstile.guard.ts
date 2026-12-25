import { DEFAULT_SITE_NAME } from '@/common/constants/site.constant';
import { turnstileEnabled } from '@/config/runtime-security';
import {
  applyDecorators, CanActivate, ExecutionContext, ForbiddenException, Injectable,
  ServiceUnavailableException, SetMetadata, Type, UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'crypto';
import type { Request, Response } from 'express';
import { RedisCacheService } from '../redisCache/redisCache.service';
import { TurnstileRiskService, type SsoAction, type TurnstileAction } from './turnstile-risk.service';

export type { TurnstileAction } from './turnstile-risk.service';
export const TURNSTILE_CHALLENGE_HEADER = 'X-OpenFlower-Challenge';
const actionMetadata = Symbol('auth.turnstile.action');
const siteverify = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const unavailable = () => new ServiceUnavailableException('人机验证服务暂不可用，请稍后重试');

function deny(response: Response): never {
  response.setHeader(TURNSTILE_CHALLENGE_HEADER, 'turnstile');
  response.setHeader('Cache-Control', 'no-store');
  throw new ForbiddenException('请完成人机验证后继续');
}

function widgetCredentials() {
  const siteKey = process.env.OPENFLOWER_TURNSTILE_SITE_KEY?.trim();
  const secret = process.env.OPENFLOWER_TURNSTILE_SECRET_KEY?.trim();
  // Cloudflare's public dummy credentials cannot protect a production login.
  if (!siteKey || !/^[A-Za-z0-9_-]{1,120}$/.test(siteKey) || !secret ||
      (process.env.NODE_ENV === 'production' && [siteKey, secret].some(value => /^[123]x0{10}/.test(value)))) {
    throw unavailable();
  }
  return { siteKey, secret };
}

export function publicTurnstileConfig() {
  if (!turnstileEnabled()) return { enabled: false };
  return { siteKey: widgetCredentials().siteKey };
}

@Injectable()
export class TurnstileGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cache: RedisCacheService,
    private readonly risk: TurnstileRiskService,
  ) {}

  requiresVerification(action: TurnstileAction, req: Request): Promise<boolean> {
    return this.risk.requiresVerification(action, req);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const action = this.reflector.get<TurnstileAction>(actionMetadata, context.getHandler());
    if (!action) throw unavailable();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const challenged = await this.requiresVerification(action, req);
    const token = req.body?.turnstileToken ?? req.body?.['cf-turnstile-response'];
    // These form POSTs continue a challenged OAuth GET. They must always prove
    // completion, including when the originating counter has since expired.
    const oauthContinuation = action === 'sso_google' || action === 'sso_modelsell';
    if (!turnstileEnabled()) {
      // These POST endpoints only exist to continue a verification form.
      if (oauthContinuation) throw new ForbiddenException('请重新发起登录');
      return true;
    }
    if (!challenged && !oauthContinuation && token === undefined) return true;
    const res = http.getResponse<Response>();
    if (typeof token !== 'string' || token.length === 0 || token.length > 2048) deny(res);

    const { secret } = widgetCredentials();

    let result: { success?: boolean; action?: string; hostname?: string; 'error-codes'?: string[] };
    try {
      const response = await fetch(siteverify, {
        method: 'POST',
        body: new URLSearchParams({ secret, response: token }),
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw unavailable();
      result = await response.json();
      if (!result || typeof result.success !== 'boolean') throw unavailable();
    } catch {
      throw unavailable();
    }
    if (Array.isArray(result['error-codes']) && result['error-codes'].some(code => ['missing-input-secret', 'invalid-input-secret', 'internal-error'].includes(code))) {
      throw unavailable();
    }
    const hosts = (process.env.OPENFLOWER_TURNSTILE_HOSTNAMES?.trim() || 'openflower.cc')
      .split(',').map(host => host.trim().toLowerCase()).filter(Boolean);
    if (!result.success || typeof result.hostname !== 'string' || !hosts.includes(result.hostname.toLowerCase()) || result.action !== action) deny(res);

    const digest = createHash('sha256').update(token).digest('hex');
    let consumed: unknown;
    try {
      const client = this.cache.getClient();
      if (!client.isReady) throw unavailable();
      consumed = await client.set('turnstile:used:' + digest, '1', { NX: true, EX: 300 });
    } catch {
      throw unavailable();
    }
    if (consumed !== 'OK') deny(res);
    return true;
  }
}

export function RequireTurnstile(action: TurnstileAction, ...followingGuards: Type<CanActivate>[]) {
  return applyDecorators(SetMetadata(actionMetadata, action), UseGuards(TurnstileGuard, ...followingGuards));
}

// A challenged OAuth GET displays this form and submits its proof in the POST body.
export function renderSsoVerification(res: Response, action: SsoAction) {
  const { siteKey } = publicTurnstileConfig();
  const provider = action === 'sso_google' ? 'Google' : 'Modelsell';
  const providerOrigin = action === 'sso_google' ? 'https://accounts.google.com'
    : new URL(process.env.MODELSELL_SSO_BASE_URL).origin;
  res.set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' " + providerOrigin,
  });
  return res.type('html').send(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>登录验证 · ${DEFAULT_SITE_NAME}</title>
<style>body{margin:3rem auto;padding:0 1rem;max-width:26rem;color:#212529;font:1rem/1.6 system-ui,sans-serif}h1{font-size:1.5rem}button{margin-top:1rem;padding:.55rem 1.2rem;font:inherit;cursor:pointer}</style>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script></head>
<body><main><h1>登录 ${DEFAULT_SITE_NAME}</h1><form method="post">
<div class="cf-turnstile" data-sitekey="${siteKey}" data-action="${action}"></div>
<noscript>请启用 JavaScript 以完成人机验证。</noscript><button type="submit">继续使用 ${provider} 登录</button>
</form></main></body></html>`);
}
