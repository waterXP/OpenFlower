import { BadRequestException } from '@nestjs/common';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { attachmentType, maxAttachmentBytes, rasterImageType } from '@/common/utils/attachmentPolicy';
import { isPrivateAddress } from '@/common/utils/publicHttpTarget';
import WishUtils from '@/common/utils/wishUtils';
import type { GlobalConfigService } from '@/modules/globalConfig/globalConfig.service';
import { isSeedance25Model } from './seedanceModel';
import type { buildSeedanceNativePayload, SeedanceVideoRequest } from './seedanceRequest';

export function kmSeedanceInput(input: Record<string, any> & { model: string }) {
  const is25 = isSeedance25Model(input.model);
  if (input.draft || input.draft_task_id || input.content?.some?.(item => item.type === 'draft_task') ||
      ['edit', 'extend'].includes(input.omni_reference_task_type)) {
    throw new BadRequestException('当前 AI-PaaS 渠道不支持视频草稿、编辑或延长');
  }
  const frames = input.head_image || input.first_frame_url || (input.image_url && input.image_tail)
    || input.content?.some?.(item => item.role === 'first_frame');
  const seconds = Number(input.duration ?? input.seconds ?? 4);
  return { ...input, duration: seconds === -1 ? 4 : seconds, seconds: seconds === -1 ? 4 : seconds,
    resolution: is25 ? (input.resolution === '480p' ? '720p' : input.resolution || '720p') : input.resolution || '480p',
    ratio: is25 && frames ? 'adaptive' : input.ratio || input.aspect_ratio || 'adaptive',
    generate_audio: input.generate_audio ?? true, watermark: false } satisfies SeedanceVideoRequest & { seconds: number };
}

const inlineImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

function localImageFilename(url: string, bases: string[]) {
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
    if (target.origin !== root.origin || target.username || target.password || !target.pathname.startsWith(prefix)) continue;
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

async function readLocalImage(filename: string, remaining: number) {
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
      return { url: `data:${mime};base64,${bytes.toString('base64')}`, size: bytes.length };
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('本地参考图无法读取，请重新上传图片');
  }
}

// Only forward fields supported by KM Media's Seedance gateway.
export async function kmSeedancePayload(input: ReturnType<typeof buildSeedanceNativePayload>, config: GlobalConfigService) {
  const { model, resolution, duration, ratio, generate_audio } = input;
  const content = input.content.slice();
  if (!isSeedance25Model(model) && ['video_url', 'audio_url'].some(type => content.filter(item => item.type === type).length > 1)) {
    throw new BadRequestException('Seedance 2.0 当前渠道最多支持一个参考视频和一个参考音频');
  }
  if (content.some(item => item.type === 'image_url')) {
    const { localhostLink, localProxyLink } = await config.getConfigs(['localhostLink', 'localProxyLink']);
    let remaining = maxAttachmentBytes;
    for (const [index, item] of content.entries()) {
      if (item.type !== 'image_url') continue;
      const filename = localImageFilename(item.image_url.url, [localhostLink, localProxyLink]);
      if (!filename) continue;
      const image = await readLocalImage(filename, remaining);
      remaining -= image.size;
      content[index] = { ...item, image_url: { url: image.url } };
    }
  }
  return { model, content, resolution, duration, ratio, generate_audio, watermark: false };
}

export function unwrapSeedanceResponse(payload: any) {
  const text = payload?.output?.[0]?.content?.[0]?.text;
  if (typeof text !== 'string') return payload;
  try { return JSON.parse(text); } catch { return payload; }
}
