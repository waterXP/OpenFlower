import { HttpException, HttpStatus } from '@nestjs/common';
import { lookup } from 'dns';
import { promises as dnsPromises } from 'dns';
import { Agent as HttpAgent } from 'http';
import { Agent as HttpsAgent } from 'https';
import { isIP } from 'net';
import * as ipaddr from 'ipaddr.js';
import axios from 'axios';

export function isPrivateAddress(address: string) {
  try {
    // process() converts both decimal and hexadecimal IPv4-mapped IPv6.
    const parsed = ipaddr.process(address.replace(/^\[|\]$/g, ''));
    if (parsed.range() !== 'unicast') return true;
    // Only global IPv6 unicast; exclude transition/translation mechanisms.
    return parsed.kind() === 'ipv6' && !parsed.match(ipaddr.parse('2000::') as any, 3);
  } catch {
    return true;
  }
}

export function privateCustomApiAllowed() {
  return process.env.NODE_ENV !== 'production' && process.env.ALLOW_PRIVATE_CUSTOM_CHAT_API === '1';
}

export function normalizeTrustedHttpTarget(input: string) {
  let parsed: URL;
  try {
    parsed = new URL(String(input || '').trim());
  } catch {
    throw new HttpException('请输入有效的 API 地址', HttpStatus.BAD_REQUEST);
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new HttpException('API 地址仅支持不含账号密码的 HTTP/HTTPS 地址', HttpStatus.BAD_REQUEST);
  }
  parsed.hash = '';
  parsed.search = '';
  return parsed.toString().replace(/\/$/, '');
}

export async function normalizePublicHttpTarget(input: string) {
  const normalized = normalizeTrustedHttpTarget(input);
  await validatePublicHttpUrl(normalized, privateCustomApiAllowed());
  return normalized;
}

export async function resolvePublicAddresses(hostname: string) {
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    throw new HttpException('API 地址不允许访问本机或内网', HttpStatus.BAD_REQUEST);
  }
  const family = isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await dnsPromises.lookup(hostname, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some((item) => isPrivateAddress(item.address))) {
    throw new HttpException('API 地址无法解析或指向本机/内网', HttpStatus.BAD_REQUEST);
  }
  return addresses;
}

export async function validatePublicHttpUrl(input: string, allowPrivate = false) {
  // Reuse scheme/credential validation, but preserve signed media query strings.
  normalizeTrustedHttpTarget(input);
  const parsed = new URL(input);
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!allowPrivate) await resolvePublicAddresses(hostname);
  parsed.hash = '';
  return parsed.toString();
}

function publicLookup(allowPrivate: boolean, hostname: string, options: any, callback: (error: NodeJS.ErrnoException | null, address?: string, family?: number) => void) {
  lookup(hostname, { ...options, all: true }, (error, addresses: any) => {
    if (error) return callback(error);
    const list = Array.isArray(addresses) ? addresses : [addresses];
    if (!list.length || (!allowPrivate && list.some((item) => isPrivateAddress(item.address)))) {
      const blocked = Object.assign(new Error('API 地址解析到本机或内网'), { code: 'EHOSTUNREACH' });
      return callback(blocked as NodeJS.ErrnoException);
    }
    // Node expects an address array when lookup is called with `all: true`.
    // Returning the scalar form here makes its HTTPS agent validate an
    // undefined address and throw ERR_INVALID_IP_ADDRESS.
    if (options?.all) {
      return callback(null, list as any);
    }
    callback(null, list[0].address, list[0].family);
  });
}

export function createPublicOnlyAgents(allowPrivate = privateCustomApiAllowed()) {
  return {
    // Environment proxies bypass our DNS lookup and must not handle user URLs.
    proxy: false as const,
    httpAgent: new HttpAgent({ lookup: publicLookup.bind(null, allowPrivate) as any }),
    httpsAgent: new HttpsAgent({ lookup: publicLookup.bind(null, allowPrivate) as any }),
  };
}

/** Bounded public media download shared by the image proxy and download route. */
export function downloadPublicImage(input: string) {
  return downloadPublicMedia(input, 25 * 1024 * 1024);
}

export async function downloadPublicMedia(input: string, maxBytes: number, timeout = 30000): Promise<Buffer> {
  return (await downloadPublicContent(input, maxBytes, timeout)).buffer;
}

export async function downloadPublicContent(input: string, maxBytes: number, timeout = 30000) {
  const url = await validatePublicHttpUrl(input);
  const agents = createPublicOnlyAgents(false);
  try {
    const response = await axios.get(url, {
      ...agents,
      responseType: 'arraybuffer',
      timeout,
      signal: AbortSignal.timeout(timeout),
      maxRedirects: 0,
      maxContentLength: maxBytes,
      maxBodyLength: maxBytes,
    });
    const type = String(response.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
    const allowed = /^(image\/(png|jpeg|gif|webp|avif)|audio\/(mpeg|wav|x-wav|ogg|mp4|flac|aac)|video\/(mp4|webm|quicktime)|application\/pdf)$/;
    return { buffer: Buffer.from(response.data), contentType: allowed.test(type) ? type : 'application/octet-stream' };
  } finally {
    agents.httpAgent.destroy();
    agents.httpsAgent.destroy();
  }
}
