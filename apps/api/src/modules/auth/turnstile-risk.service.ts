import { HttpException, HttpStatus, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { isIPv6 } from 'node:net';
import type { Request } from 'express';
import { IPv6 } from 'ipaddr.js';
import { getClientIp } from '@/common/utils/getClientIp';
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
local function increment(key)
  local count = redis.call('INCR', key)
  if count == 1 or redis.call('TTL', key) < 0 then
    redis.call('EXPIRE', key, ARGV[1])
  end
  return count
end

local source = increment(KEYS[1])
if source >= tonumber(ARGV[3]) then return 2 end
local decision = 0
if source >= tonumber(ARGV[2]) then decision = 1 end
local accountLimit = tonumber(ARGV[5])
local accountEnd = tonumber(ARGV[6]) + 1
for i = 2, accountEnd do
  local count = increment(KEYS[i])
  if accountLimit > 0 and count >= accountLimit then decision = 2
  elseif decision == 0 and count >= tonumber(ARGV[4]) then decision = 1 end
end
for i = accountEnd + 1, #KEYS do
  if increment(KEYS[i]) >= tonumber(ARGV[7]) then decision = 2 end
end
return decision
`;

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
    // A shared sign-in identifier can require proof, but only the source and
    // its account pair can block a login. This keeps another source usable.
    const pairs = policy.pairLimit ? accounts.map(account => `pair:${source};${account}`) : [];
    const keys = [`source:${source}`, ...accounts, ...pairs].map(value => prefix + digest(value));
    let decision: unknown;
    try {
      const client = this.cache.getClient();
      if (!client.isReady) throw unavailable();
      decision = await client.eval(assessAttempt, {
        keys,
        arguments: [windowSeconds, policy.sourceChallenge, policy.sourceLimit, policy.accountChallenge, policy.accountLimit,
          accounts.length, policy.pairLimit].map(String),
      });
    } catch {
      throw unavailable();
    }
    if (decision === 2) throw new HttpException('操作过于频繁，请稍后重试', HttpStatus.TOO_MANY_REQUESTS);
    if (decision === 1) return true;
    if (decision === 0) return false;
    throw unavailable();
  }
}
