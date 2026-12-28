import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { inlineLocalImages } from '@/common/utils/localReferenceImage';
import { inlineLocalMedia, matchesMediaHeader } from '@/common/utils/localReferenceMedia';
import { maxAttachmentBytes, rasterImageType } from '@/common/utils/attachmentPolicy';
import { validatePublicHttpUrl } from '@/common/utils/publicHttpTarget';
import type { KmConnection } from '@/modules/auth/km-models';
import type { GlobalConfigService } from '@/modules/globalConfig/globalConfig.service';
import { kmDefinition } from '../../modelDisplayConfig/km';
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

type UploadGateway = Pick<KmConnection, 'baseUrl' | 'apiKey'>;

type ReferenceType = 'image_url' | 'audio_url' | 'video_url';
const labels = { image_url: '参考图', audio_url: '参考音频', video_url: '参考视频' };
const extensions: Record<ReferenceType, Record<string, string>> = {
  image_url: { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp' },
  audio_url: { 'audio/mpeg': 'mp3', 'audio/wav': 'wav' },
  video_url: { 'video/mp4': 'mp4', 'video/quicktime': 'mov' },
};

function referenceFile(type: ReferenceType, source: string) {
  const header = /^data:([a-z]+\/[\w.+-]+);base64,/i.exec(source);
  const mime = header?.[1].toLowerCase().replace('image/jpg', 'image/jpeg').replace('audio/mp3', 'audio/mpeg');
  const extension = extensions[type][mime];
  if (!extension) throw new BadRequestException(labels[type] + '格式不支持，请重新上传');
  const bytes = Buffer.from(source.slice(header[0].length), 'base64');
  if (type === 'image_url' && bytes.length >= 30 * 1024 * 1024) throw new BadRequestException('单张参考图必须小于 30 MB，请压缩后重试');
  if (type === 'audio_url' && bytes.length > 15 * 1024 * 1024) throw new BadRequestException('单段参考音频不能超过 15 MB');
  if (type === 'image_url' ? rasterImageType(bytes) !== mime : !matchesMediaHeader(bytes, mime)) {
    throw new BadRequestException(labels[type] + '格式与文件内容不符，请重新上传');
  }
  return new File([bytes], 'reference.' + extension, { type: mime });
}

async function uploadReference(file: File, type: ReferenceType, model: string, gateway: UploadGateway) {
  const form = new FormData();
  form.append('model', model);
  form.append('file', file);
  try {
    const response = await fetch(gateway.baseUrl + '/v1/uploads', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000), body: form,
      headers: { Authorization: 'Bearer ' + gateway.apiKey, Accept: 'application/json' },
    });
    if (response.ok) {
      const { url } = await response.json();
      if (typeof url === 'string' && url.length <= 8192) return await validatePublicHttpUrl(url);
    }
  } catch {
    // Never echo gateway errors, credentials or temporary URLs into a task.
  }
  throw new BadGatewayException(labels[type] + '上传失败，请稍后重试');
}

// Only forward fields supported by KM Media's Seedance gateway.
export async function kmSeedancePayload(input: ReturnType<typeof buildSeedanceNativePayload>, config: GlobalConfigService, gateway: UploadGateway) {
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
  // Transport is fixed by the upstream model, never by user-supplied panel settings.
  const policy = kmDefinition('video', model)?.referenceUpload ?? 'images';
  if (policy === 'none') return payload;
  const files = new Map<string, { file: File; type: ReferenceType; indices: number[] }>();
  for (const [i, item] of content.entries()) {
    const type = item.type;
    if (type !== 'image_url' && !(policy === 'all' && (type === 'audio_url' || type === 'video_url'))) continue;
    const source = item[type].url;
    if (!/^data:/i.test(source)) continue;
    const existing = files.get(source);
    if (existing && existing.type === type) existing.indices.push(i);
    else files.set(source, { file: referenceFile(type, source), type, indices: [i] });
  }
  // Validate every attachment before uploading. Never save temporary URLs to the original task.
  for (const { file, type, indices } of files.values()) {
    const url = await uploadReference(file, type, model, gateway);
    for (const i of indices) content[i] = { ...content[i], [type]: { url } };
  }
  return payload;
}

export function unwrapSeedanceResponse(payload: any) {
  const text = payload?.output?.[0]?.content?.[0]?.text;
  if (typeof text !== 'string') return payload;
  try { return JSON.parse(text); } catch { return payload; }
}
