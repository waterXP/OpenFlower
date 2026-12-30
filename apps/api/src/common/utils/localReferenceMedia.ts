import { BadRequestException } from '@nestjs/common';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { sameUploadOrigin, attachmentType } from './attachmentPolicy';
import { isPrivateAddress } from './publicHttpTarget';
import WishUtils from './wishUtils';

type MediaKind = 'audio' | 'video';
const formats = {
  audio: { label: '音频', extensions: /\.(mp3|wav)$/i, names: 'MP3/WAV', maxMB: 15 },
  video: { label: '视频', extensions: /\.(mp4|mov)$/i, names: 'MP4/MOV', maxMB: 200 },
};

function localMediaFilename(url: string, bases: string[], kind: MediaKind) {
  const { label, extensions, names } = formats[kind];
  if (!/^https?:\/\//i.test(url)) return;
  if (!URL.canParse(url)) throw new BadRequestException(`参考${label}地址无效，请重新上传`);
  const target = new URL(url);
  const host = target.hostname.replace(/^\[|\]$|\.$/g, '');
  if (!(host === 'localhost' || host.endsWith('.localhost') || (isIP(host) && isPrivateAddress(host)))) return;

  // Map only configured, flat upload paths. Never fetch a caller-supplied LAN URL.
  for (const base of bases) {
    if (!base || !URL.canParse(base)) continue;
    const root = new URL(base);
    const prefix = root.pathname.replace(/\/+$/, '') + '/service_file/';
    if (!sameUploadOrigin(target, root) || target.username || target.password || !target.pathname.startsWith(prefix)) continue;
    try {
      const filename = decodeURIComponent(target.pathname.slice(prefix.length));
      // attachmentType also rejects slashes, backslashes and control characters.
      if (!filename.startsWith('.') && !filename.includes(':') && extensions.test(filename)) {
        return { filename, mime: attachmentType(filename) };
      }
    } catch {
      throw new BadRequestException(`本地参考${label}文件名无效，请重新上传`);
    }
    throw new BadRequestException(`本地参考${label}仅支持 ${names} 文件`);
  }
  throw new BadRequestException(`模型无法访问该本地参考${label}，请重新上传或使用公网地址`);
}

export function matchesMediaHeader(bytes: Buffer, mime: string) {
  const prefix = bytes.toString('latin1', 0, 12);
  if (mime === 'audio/mpeg') return (bytes.length >= 10 && prefix.startsWith('ID3'))
    || (bytes.length >= 4 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0);
  if (mime === 'audio/wav') return prefix.startsWith('RIFF') && prefix.slice(8, 12) === 'WAVE';
  if (bytes.length < 16 || prefix.slice(4, 8) !== 'ftyp') return false;
  const boxSize = bytes.readUInt32BE(0);
  if (boxSize < 16 || boxSize > bytes.length) return false;
  const brand = prefix.slice(8, 12);
  if (mime === 'video/quicktime') return brand === 'qt  ';
  return mime === 'video/mp4' && /^(?:iso[m2-9]|mp4[12]|avc1|M4V |dash|MSNV|cmfc|cmfs)$/.test(brand);
}

// The budget is for the complete encoded URL, including the MIME prefix and Base64 padding.
export async function inlineLocalMedia(url: string, bases: string[], kind: MediaKind, budget: number): Promise<string> {
  const media = await readLocalMedia(url, bases, kind, budget);
  return media ? media.prefix + media.bytes.toString('base64') : url;
}

export async function readLocalMedia(url: string, bases: string[], kind: MediaKind, budget = Infinity) {
  const local = localMediaFilename(url, bases, kind);
  if (!local) return;
  const { filename, mime } = local;
  const { label, names, maxMB } = formats[kind];
  try {
    const file = await open(join(WishUtils.getLocalStoragePath(), filename), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile() || !info.size) throw new BadRequestException(`本地参考${label}无效，请重新上传`);
      if (info.size > maxMB * 1024 * 1024) throw new BadRequestException(`单段参考${label}不能超过 ${maxMB} MB`);
      const prefix = `data:${mime};base64,`;
      if (prefix.length + 4 * Math.ceil(info.size / 3) > budget) {
        throw new BadRequestException('参考素材请求超过 64 MB，请减少或压缩素材后重试');
      }
      const bytes = await file.readFile();
      if (bytes.length !== info.size) throw new BadRequestException(`本地参考${label}已变更，请重新提交`);
      if (!matchesMediaHeader(bytes, mime)) throw new BadRequestException(`本地参考${label}内容与 ${names} 格式不符，请重新上传`);
      return { prefix, bytes };
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException(`本地参考${label}无法读取，请重新上传`);
  }
}
