import { BadRequestException, CallHandler, ExecutionContext, Injectable, InternalServerErrorException, NestInterceptor, NotFoundException } from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { promises as fs } from 'fs';
import { basename, extname, join, resolve, sep } from 'path';
import { map } from 'rxjs/operators';

export const MAX_RECORDING_BYTES = 42 * 1024 * 1024;

export function recordingFormat(bytes: Buffer): 'mp3' | 'wav' {
  if (!bytes?.length || bytes.length > MAX_RECORDING_BYTES) throw new BadRequestException('请选择不超过 42 MB 的非空录音');
  const header = bytes.toString('latin1', 0, 12);
  if (bytes.length > 44 && header.startsWith('RIFF') && header.endsWith('WAVE')) return 'wav';
  if (bytes.length > 10 && (header.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2))) return 'mp3';
  throw new BadRequestException('请上传有效的 MP3 或 WAV 录音');
}

const formats = { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
  ogg: 'audio/ogg', opus: 'audio/ogg', pcm: 'application/octet-stream', pcm16: 'application/octet-stream', webm: 'audio/webm', mp4: 'audio/mp4' };
const keyPattern = /^([1-9]\d{0,14})_([0-9a-f-]{36})\.([a-z0-9]+)$/;
const prefix = 'private-audio:';
const route = '/api/audio/media/';

function directory() {
  const dir = resolve(process.env.OPENFLOWER_PRIVATE_MEDIA_DIR || 'private-media');
  const publicDir = resolve('public');
  if (dir === publicDir || dir.startsWith(publicDir + sep)) throw new InternalServerErrorException('私有音频不能存入公开目录');
  return dir;
}

function parse(key: string) {
  const parts = keyPattern.exec(key);
  if (!parts || !Object.prototype.hasOwnProperty.call(formats, parts[3])) throw new NotFoundException();
  return { owner: Number(parts[1]), format: parts[3] };
}

export async function savePrivateAudio(userId: number, filename: string, bytes: Buffer) {
  const ext = extname(basename(filename)).slice(1).toLowerCase();
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Object.prototype.hasOwnProperty.call(formats, ext) || !bytes.length) {
    throw new BadRequestException('私有音频记录无效');
  }
  const dir = directory();
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const key = `${userId}_${randomUUID()}.${ext}`;
  await fs.writeFile(join(dir, key), bytes, { flag: 'wx', mode: 0o600 });
  return { storageType: 'private', url: prefix + key };
}

function ownedAudioPath(ref: string, userId: number) {
  if (!ref?.startsWith(prefix)) throw new NotFoundException();
  const key = ref.slice(prefix.length);
  if (parse(key).owner !== userId) throw new NotFoundException();
  return join(directory(), key);
}

export async function readPrivateAudio(ref: string, userId: number) {
  return fs.readFile(ownedAudioPath(ref, userId));
}

export async function removePrivateAudio(ref: string, userId: number) {
  await fs.rm(ownedAudioPath(ref, userId), { force: true });
}

function signature(key: string, exp: number) {
  if (!process.env.JWT_SECRET) throw new InternalServerErrorException('音频签名不可用');
  return createHmac('sha256', process.env.JWT_SECRET).update('openflower-private-audio-v1\n' + key + '\n' + exp).digest('hex');
}

export function privateAudioLink(ref: string, userId: number, upstream = false): string {
  if (typeof ref !== 'string' || !ref) throw new BadRequestException('缺少音频链接');
  if (!ref.startsWith(prefix)) return ref;
  const key = ref.slice(prefix.length);
  if (parse(key).owner !== userId) throw new NotFoundException();
  const exp = Math.floor(Date.now() / 1000) + (upstream ? 3600 : 900);
  const url = route + key + '?exp=' + exp + '&sig=' + signature(key, exp);
  if (!upstream) return url;
  const origin = new URL(process.env.OPENFLOWER_MEDIA_ORIGIN || '');
  if (origin.protocol !== 'https:' || origin.username || origin.password) throw new InternalServerErrorException('需配置音频 HTTPS 服务域名');
  return origin.origin + url;
}

export function authorizedAudioFile(key: string, expString: string, sig: string) {
  const { format } = parse(key);
  const exp = Number(expString), now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(exp) || exp <= now || exp > now + 3600 || typeof sig !== 'string' || !/^[a-f0-9]{64}$/.test(sig) ||
      !timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(signature(key, exp), 'hex'))) throw new NotFoundException();
  return { path: join(directory(), key), type: formats[format] };
}

function present(value: any, userId: number): any {
  if (typeof value === 'string' && value.startsWith(prefix)) return privateAudioLink(value, userId);
  if (Array.isArray(value)) return value.map(item => present(item, userId));
  if (!value || typeof value !== 'object' || value instanceof Date || Buffer.isBuffer(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, present(item, userId)]));
}

@Injectable()
export class PrivateAudioLinks implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const id = Number(context.switchToHttp().getRequest().user?.id);
    return next.handle().pipe(map(value => id > 0 ? present(value, id) : value));
  }
}
