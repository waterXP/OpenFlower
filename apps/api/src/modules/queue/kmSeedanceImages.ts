import { Raw, type Repository } from 'typeorm';
import { MidjourneyStatusEnum } from '@/common/constants/midjourney.constant';
import type { MidjourneyEntity } from '../midjourney/midjourney.entity';
import { seedanceContent, type SeedanceVideoRequest } from '../lumaVideo/common/seedanceRequest';

// KM Media reserves ten minutes for the video provider to fetch the image.
function usableOriginal(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 8192 || !URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
      !/\.tos-[a-z0-9-]+\.volces\.com$/.test(url.hostname)) return false;
  const single = (key: string) => {
    const values = url.searchParams.getAll(key);
    return values.length === 1 ? values[0] : '';
  };
  const date = single('X-Tos-Date');
  const seconds = single('X-Tos-Expires');
  if (!single('X-Tos-Signature') || !/^\d{8}T\d{6}Z$/.test(date) || !/^[1-9]\d{0,9}$/.test(seconds)) return false;
  const iso = date.replace(/^(....)(..)(..)T(..)(..)(..)Z$/, '$1-$2-$3T$4:$5:$6.000Z');
  const signedAt = Date.parse(iso);
  return Number.isFinite(signedAt) && new Date(signedAt).toISOString() === iso &&
    signedAt + Number(seconds) * 1000 > Date.now() + 10 * 60_000;
}

// Only replace references in the provider request. Canvas nodes and job records keep durable URLs.
export async function withKmGeneratedImages(request: SeedanceVideoRequest, userId: number, images: Repository<MidjourneyEntity>) {
  const content = seedanceContent(request);
  const urls = new Set(content.map(item => item.image_url?.url)
    .filter(url => url && url.length <= 8192 && /^https?:\/\//i.test(url) && url.includes('/service_file/')));
  if (!urls.size || !userId) return request;

  // fileInfo is JSON text. Prefilter in one owner-scoped query, then match each stored URL exactly.
  const parameters = Object.fromEntries([...urls].map((url, index) => ['imageUrl' + index, JSON.stringify(url)]));
  const rows = await images.find({
    select: { fileInfo: true },
    where: {
      userId, status: MidjourneyStatusEnum.DRAWED, isDelete: 0,
      fileInfo: Raw(field => '(' + Object.keys(parameters).map(key => `LOCATE(:${key}, ${field}) > 0`).join(' OR ') + ')', parameters),
    },
    order: { id: 'DESC' }, take: urls.size,
  });
  const sources = new Map<string, string>();
  for (const row of rows) {
    let items;
    try { items = JSON.parse(row.fileInfo)?.images; } catch { continue; }
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (urls.has(item?.cosUrl) && !sources.has(item.cosUrl) && usableOriginal(item.originalUrl)) {
        sources.set(item.cosUrl, item.originalUrl);
      }
    }
  }
  if (!sources.size) return request;
  return { ...request, content: content.map(item => {
    const url = sources.get(item.image_url?.url);
    return url ? { ...item, image_url: { url } } : item;
  }) };
}
