import { HttpException, HttpStatus, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { isIPv6 } from 'node:net';
import type { Request } from 'express';
import { IPv6 } from 'ipaddr.js';
import { getClientIp } from '@/common/utils/getClientIp';
import { turnstileEnabled } from '@/config/runtime-security';
import { RedisCacheService } from '../redisCache/redisCache.service';

export type SsoAction = 'sso_modelsell' | 'sso_google';
export type TurnstileAction = 'login' | 'register' | 'sms_code' | 'sso_embed' | SsoAction;

const limits = {
  login: { sourceChallenge: 10, sourceLimit: 60, accountChallenge: 4, accountLimit: 0, pairLimit: 20 },
  register: { sourceChallenge: 5, sourceLimit: 25, accountChallenge: 3, accountLimit: 0, pairLimit: 12 },
  sms_code: { sourceChallenge: 4, sourceLimit: 20, accountChallenge: 3, accountLimit: 10, pairLimit: 0 },
  sso_embed: { sourceChallenge: 12, sourceLimit: 60, accountChallenge: 0, accountLimit: 0, pairLimit: 0 },
  sso_google: { sourceChallenge: 12, sourceLimit: 60, accountChallenge: 0, accountLimit: 0, pairLimit: 0 },
  sso_modelsell: { sourceChallenge: 12, sourceLimit: 60, accountChallenge: 0, accountLimit: 0, pairLimit: 0 },
} satisfies Record<TurnstileAction, Record<string, number>>;

const windowSeconds = 300;

// A fixed window starts on the first attempt and is never extended by retries.
const assessAttempt = `
local decision = 0
local waitMs = 0
local function assess(key, challenge, limit, alreadyBlocked)
  local count
  if alreadyBlocked then
    -- Don't charge an account for traffic from a blocked source.
    count = tonumber(redis.call('GET', key)) or 0
  else
    count = redis.call('INCR', key)
    if count == 1 or redis.call('TTL', key) < 0 then
      redis.call('EXPIRE', key, ARGV[1])
    end
  end
  if limit > 0 and count >= limit then
    decision = 2
    waitMs = math.max(waitMs, redis.call('PTTL', key))
  elseif decision == 0 and challenge > 0 and count >= challenge then
    decision = 1
  end
end

assess(KEYS[1], tonumber(ARGV[2]), tonumber(ARGV[3]), false)
local sourceBlocked = decision == 2
local accountEnd = tonumber(ARGV[6]) + 1
for i = 2, accountEnd do
  assess(KEYS[i], tonumber(ARGV[4]), tonumber(ARGV[5]), sourceBlocked)
end
for i = accountEnd + 1, #KEYS do
  assess(KEYS[i], 0, tonumber(ARGV[7]), sourceBlocked)
end
return {decision, math.ceil(waitMs / 1000)}
`;

function retryMessage(action: TurnstileAction, seconds: number) {
  const reason = action === 'register' ? '注册尝试过多' : action === 'sms_code' ? '验证码请求过多' : '登录尝试过多';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const duration = !minutes ? `${rest} 秒` : rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`;
  return `${reason}，请在 ${duration}后重试`;
}

function normalizeText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return '';
  const text = String(value);
  return text.length <= 320 ? text.normalize('NFKC').trim().toLowerCase() : '';
}

function normalizePhone(text: string): string {
  return /^(?:\+?86)?(1\d{10})$/.exec(text.replace(/[\s()-]/g, ''))?.[1] ?? '';
}

function accountKeys(action: TurnstileAction, body: Record<string, unknown> = {}): string[] {
  const phone = normalizePhone(normalizeText(body.phone));
  if (action === 'sms_code') return phone ? [`phone:${phone}`] : [];
  if (action !== 'login' && action !== 'register') return [];

  const username = normalizeText(body.username);
  const mobile = action === 'login' ? normalizePhone(normalizeText(body.mobile)) : '';
  const usernamePhone = normalizePhone(username);
  const email = action === 'register' ? normalizeText(body.email) : '';
  const uid = action === 'login' ? Number(normalizeText(body.uid)) : 0;
  // The password service can use more than one supplied credential field. Count
  // all of them so additional fields cannot hide an active account identifier.
  return [...new Set([
    Number.isSafeInteger(uid) && uid > 0 ? `uid:${uid}` : '',
    usernamePhone ? `phone:${usernamePhone}` : username ? `account:${username}` : '',
    mobile ? `phone:${mobile}` : '',
    phone ? `phone:${phone}` : '',
    email ? `account:${email}` : '',
  ].filter(Boolean))];
}

@Injectable()
export class TurnstileRiskService {
  constructor(private readonly cache: RedisCacheService) {}

  async requiresVerification(action: TurnstileAction, req: Request): Promise<boolean> {
    const policy = limits[action];
    const secret = process.env.JWT_SECRET;
    const unavailable = () => new ServiceUnavailableException('登录保护暂不可用，请稍后重试');
    if (!policy || !secret) throw unavailable();

    // getClientIp trusts the custom relay header only from a loopback peer. The
    // production ingress replaces that header on every proxied API request.
    const address = getClientIp(req) || 'unknown';
    const source = isIPv6(address) ? `${IPv6.parse(address).parts.slice(0, 4).join('.')}/64` : address;
    const prefix = `turnstile:risk:${action}:`;
    const digest = (value: string) => createHmac('sha256', secret).update(prefix).update(value).digest('hex');
    const accounts = accountKeys(action, req.body ?? {});
    const useWidget = turnstileEnabled();
    // Without challenges, throttle sign-ins per source/account pair so another
    // network cannot lock someone out. SMS still has a shared phone limit.
    const shared = useWidget || action === 'sms_code' ? accounts : [];
    const pairs = policy.pairLimit ? accounts.map(account => `pair:${source};${account}`) : [];
    const keys = [`source:${source}`, ...shared, ...pairs].map(value => prefix + digest(value));
    const sourceLimit = useWidget ? policy.sourceLimit : policy.sourceChallenge;
    const accountLimit = !useWidget && action === 'sms_code' ? policy.accountChallenge : policy.accountLimit;
    const pairLimit = useWidget ? policy.pairLimit : policy.accountChallenge;
    let result: unknown;
    try {
      const client = this.cache.getClient();
      if (!client.isReady) throw unavailable();
      result = await client.eval(assessAttempt, {
        keys,
        arguments: [windowSeconds, policy.sourceChallenge, sourceLimit, policy.accountChallenge, accountLimit,
          shared.length, pairLimit].map(String),
      });
    } catch {
      throw unavailable();
    }
    if (!Array.isArray(result) || result.length !== 2) throw unavailable();
    const [decision, seconds] = result;
    if (decision === 2 && Number.isSafeInteger(seconds) && seconds >= 0) {
      const retryAfter = Math.max(1, seconds);
      req.res?.setHeader('Retry-After', String(retryAfter));
      req.res?.setHeader('Cache-Control', 'no-store');
      throw new HttpException(retryMessage(action, retryAfter), HttpStatus.TOO_MANY_REQUESTS);
    }
    if (decision === 1 && useWidget) return true;
    if (decision === 0) return false;
    throw unavailable();
  }
}
