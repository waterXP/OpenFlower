import { BadRequestException } from '@nestjs/common';
import { inlineLocalImages, localImageFilename } from '@/common/utils/localReferenceImage';
import { validatePublicHttpUrl } from '@/common/utils/publicHttpTarget';
import { getFileType } from '@/common/utils/tools';
import { CanvasAgentContext } from './canvasAgent.protocol';

export async function resolveCanvasAgentImages(context: CanvasAgentContext, capabilities: Record<string, any> = {}, bases: string[] = []) {
  const urls: string[] = [];
  const nodeIds: string[][] = [];
  if (capabilities.isMultimodal !== true && capabilities.isArbitraryMultimodal !== true) return { urls, nodeIds, images: urls };
  const selected = new Set(context.selectedNodeIds);
  const upstream = new Set(context.edges.filter((edge) => selected.has(edge.target)).map((edge) => edge.source));
  const images = context.nodes.filter((node) => node.type === 'image');
  const byId = new Map(images.map((node) => [node.id, node]));
  const explicit = (context.mentions || []).map((item) => byId.get(item.nodeId)).filter(Boolean);
  const ordered = explicit.length ? explicit : [
    ...images.filter((node) => selected.has(node.id)),
    ...images.filter((node) => !selected.has(node.id) && upstream.has(node.id)),
  ];
  const candidates = new Map<string, string[]>();
  for (const node of ordered) {
    const url = node.content?.trim();
    if (!url) continue;
    if (!candidates.has(url)) candidates.set(url, []);
    candidates.get(url).push(node.id);
  }

  let hasLocal = false;
  for (const [candidate, ids] of [...candidates].slice(0, 16)) {
    try {
      const url = new URL(candidate);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || getFileType(candidate) !== 'image') throw new Error();
      // Only explicitly mentioned uploads can be read locally. Never fetch a private URL.
      const local = explicit.length && localImageFilename(candidate, bases);
      const resolved = local ? candidate : await validatePublicHttpUrl(candidate, false);
      if (local) hasLocal = true;
      const index = urls.indexOf(resolved);
      if (index < 0) {
        urls.push(resolved);
        nodeIds.push(ids);
      } else nodeIds[index].push(...ids);
      if (urls.length === 4) break;
    } catch {
      if (explicit.length) throw new BadRequestException('引用的参考图无法读取，请重新上传图片或检查图片地址');
      // Keep the existing best-effort selection behavior. Never report signed URLs.
    }
  }
  return { urls, nodeIds, images: hasLocal ? await inlineLocalImages(urls, bases) : urls };
}

export async function collectCanvasAgentImages(context: CanvasAgentContext, capabilities: Record<string, any> = {}) {
  return (await resolveCanvasAgentImages(context, capabilities)).images;
}
