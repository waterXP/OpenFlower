import { BadRequestException } from '@nestjs/common';
import { inlineLocalImages } from '@/common/utils/localReferenceImage';
import { inlineLocalMedia } from '@/common/utils/localReferenceMedia';
import { maxAttachmentBytes } from '@/common/utils/attachmentPolicy';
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

// Only forward fields supported by KM Media's Seedance gateway.
export async function kmSeedancePayload(input: ReturnType<typeof buildSeedanceNativePayload>, config: GlobalConfigService) {
  const { model, resolution, duration, ratio, generate_audio } = input;
  const content = input.content.slice();
  if (!isSeedance25Model(model) && ['video_url', 'audio_url'].some(type => content.filter(item => item.type === type).length > 1)) {
    throw new BadRequestException('Seedance 2.0 当前渠道最多支持一个参考视频和一个参考音频');
  }
  const payload = { model, content, resolution, duration, ratio, generate_audio, watermark: false };
  const hasMedia = content.some(item => item.type === 'audio_url' || item.type === 'video_url');
  let bases: string[] = [];
  if (hasMedia || content.some(item => item.type === 'image_url')) {
    const { localhostLink, localProxyLink } = await config.getConfigs(['localhostLink', 'localProxyLink']);
    bases = [localhostLink, localProxyLink];
    const refs = content.filter(item => item.type === 'image_url');
    const urls = await inlineLocalImages(refs.map(item => item.image_url.url), bases);
    let index = 0;
    for (const [i, item] of content.entries()) {
      if (item.type === 'image_url') content[i] = { ...item, image_url: { url: urls[index++] } };
    }
  }
  // Only the gateway accepts inline video. Replace URLs after native validation and only on this copy.
  // Count images, text and JSON overhead once, then debit each replacement before reading the next file.
  let remaining = maxAttachmentBytes - Buffer.byteLength(JSON.stringify(payload));
  if (remaining < 0) throw new BadRequestException('参考素材请求超过 64 MB，请减少或压缩素材后重试');
  if (hasMedia) {
    for (const [i, item] of content.entries()) {
      const type = item.type;
      if (type !== 'audio_url' && type !== 'video_url') continue;
      const original = item[type].url;
      const available = remaining + Buffer.byteLength(JSON.stringify(original)) - 2;
      const url = await inlineLocalMedia(original, bases, type === 'video_url' ? 'video' : 'audio', available);
      if (url === original) continue;
      content[i] = { ...item, [type]: { url } };
      remaining = available - url.length;
    }
  }
  return payload;
}

export function unwrapSeedanceResponse(payload: any) {
  const text = payload?.output?.[0]?.content?.[0]?.text;
  if (typeof text !== 'string') return payload;
  try { return JSON.parse(text); } catch { return payload; }
}
