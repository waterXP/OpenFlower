import { BadRequestException } from '@nestjs/common';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { sameUploadOrigin, attachmentType, maxAttachmentBytes, rasterImageType } from '@/common/utils/attachmentPolicy';
import { isPrivateAddress } from '@/common/utils/publicHttpTarget';
import WishUtils from '@/common/utils/wishUtils';

const inlineImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function localImageFilename(url: string, bases: string[]) {
  if (!/^https?:\/\//i.test(url)) return;
  if (!URL.canParse(url)) throw new BadRequestException('参考图地址无效，请重新选择图片');
  const target = new URL(url);
  const host = target.hostname.replace(/^\[|\]$|\.$/g, '');
  const local = host === 'localhost' || host.endsWith('.localhost') || (isIP(host) && isPrivateAddress(host));
  if (!local) return;

  // Map only our own flat, public upload directory. Never fetch a supplied private URL.
  for (const base of bases) {
    if (!base || !URL.canParse(base)) continue;
    const root = new URL(base);
    const prefix = root.pathname.replace(/\/+$/, '') + '/service_file/';
    if (!sameUploadOrigin(target, root) || target.username || target.password || !target.pathname.startsWith(prefix)) continue;
    try {
      const filename = decodeURIComponent(target.pathname.slice(prefix.length));
      // attachmentType rejects path separators, control characters and unknown extensions.
      if (!filename.startsWith('.') && !filename.includes(':') && inlineImageTypes.has(attachmentType(filename))) return filename;
    } catch {
      throw new BadRequestException('本地参考图文件名无效，请重新上传图片');
    }
    throw new BadRequestException('本地参考图请使用 PNG、JPEG 或 WebP 文件');
  }
  throw new BadRequestException('模型无法访问该本地参考图，请重新上传图片或使用公网地址');
}

export async function readLocalImage(filename: string, remaining: number) {
  const path = join(WishUtils.getLocalStoragePath(), filename);
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile() || !info.size) throw new BadRequestException('本地参考图无效，请重新上传图片');
      if (info.size >= 30 * 1024 * 1024) throw new BadRequestException('单张参考图必须小于 30 MB，请压缩后重试');
      if (info.size > remaining) throw new BadRequestException(`本地参考图总大小不能超过 ${maxAttachmentBytes / 1024 / 1024} MB，请减少图片或压缩后重试`);
      const bytes = await file.readFile();
      if (bytes.length !== info.size) throw new BadRequestException('本地参考图已变更，请重新提交');
      const mime = rasterImageType(bytes);
      if (!inlineImageTypes.has(mime)) throw new BadRequestException('本地参考图请使用 PNG、JPEG 或 WebP 文件');
      return { bytes, mime };
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('本地参考图无法读取，请重新上传图片');
  }
}

// Share the read budget across a whole request and never fetch an arbitrary LAN URL.
export async function inlineLocalImages(urls: string[], bases: string[]): Promise<string[]> {
  let remaining = maxAttachmentBytes;
  const result: string[] = [];
  for (const url of urls) {
    const filename = localImageFilename(url, bases);
    if (!filename) {
      result.push(url);
      continue;
    }
    const image = await readLocalImage(filename, remaining);
    remaining -= image.bytes.length;
    result.push(`data:${image.mime};base64,${image.bytes.toString('base64')}`);
  }
  return result;
}
