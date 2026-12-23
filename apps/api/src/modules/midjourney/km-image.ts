import axios from 'axios';
import FormData = require('form-data');
import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { kmDefinition } from '../modelDisplayConfig/km';
import { inlineLocalImages } from '../../common/utils/localReferenceImage';
import { downloadPublicContent } from '../../common/utils/publicHttpTarget';
import type { KmConnection } from '../auth/km-models';
import type { GlobalConfigService } from '../globalConfig/globalConfig.service';

type ImageConfig = Pick<GlobalConfigService, 'getConfigs'>;

async function multipart(body: any) {
  const form = new FormData();
  const { images, ...fields } = body;
  for (const [key, value] of Object.entries(fields)) {
    if (value != null) form.append(key, String(value));
  }
  let remaining = 50 * 1024 * 1024;
  for (const [index, ref] of images.entries()) {
    if (!ref.image_url) throw new BadRequestException('AI-PaaS 编辑需要图片地址或图片数据');
    const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/i.exec(ref.image_url);
    const { buffer, contentType } = match
      ? { buffer: Buffer.from(match[2], 'base64'), contentType: match[1] }
      : await downloadPublicContent(ref.image_url, remaining);
    remaining -= buffer.length;
    if (remaining < 0 || !/^image\/(png|jpeg|webp)$/.test(contentType)) throw new BadRequestException('参考图格式或大小不支持');
    form.append(images.length === 1 ? 'image' : 'image[]', buffer, { contentType, filename: 'ref-' + index + '.' + contentType.split('/')[1] });
  }
  return form;
}

// Match KM Media's gateway adapters. Similar model names can have different wire formats.
export async function buildKmImage(model: string, source: any, options: any, config?: ImageConfig) {
  const { quality, background, output_format, output_compression } = source;
  let { image, images } = source;
  const prompt = options.prompt ?? source.prompt;
  const refs = Math.max(images?.length || 0, image?.length || 0);
  const is26 = model.startsWith('gpt-image-2.6-');
  const caps = kmDefinition('image', model)?.capabilities;
  if (!caps) throw new BadRequestException('未配置当前 KM 图片模型');
  const limit = caps.maxRefImages;
  if (refs > limit) throw new BadRequestException(limit ? `当前渠道最多支持 ${limit} 张参考图` : '当前千问接口仅支持文生图');
  if (model.startsWith('qwen-') && (images?.length || (image != null && !Array.isArray(image)))) {
    throw new BadRequestException('千问参考图请使用 image 数组');
  }
  // Keep stable URLs in the canvas and job. Inline only trusted uploads in the outgoing request.
  if (refs) {
    const { localhostLink, localProxyLink } = await config?.getConfigs(['localhostLink', 'localProxyLink']) ?? {};
    const bases = [localhostLink, localProxyLink];
    if (is26 && images?.length) {
      const urls = await inlineLocalImages(images.map(ref => ref.image_url), bases);
      images = images.map((ref, i) => ({ ...ref, image_url: urls[i] }));
    } else if (image?.length) {
      image = await inlineLocalImages(image, bases);
    }
  }
  const scale = /^\d+:\d+$/.test(options.scale) ? options.scale : '1:1';
  const [w, h] = scale.split(':').map(Number);
  if (!w || !h || !Number.isFinite(w + h)) throw new BadRequestException('图片比例无效');
  const resolution = String(options.size || '').toUpperCase();
  const pixels = /^\d+X\d+$/.test(resolution) ? resolution.toLowerCase() : undefined;
  const base = { model, prompt, ...(image?.length ? { image } : {}), response_format: 'url' };
  const path = '/v1/images/generations';
  if (model.startsWith('qwen-')) {
    // DashScope edits use ordered image blocks followed by one text instruction.
    // https://help.aliyun.com/zh/model-studio/qwen-image-edit-api
    const blocks = (image ?? []).map((url: string) => {
      if (typeof url !== 'string') throw new BadRequestException('千问参考图地址无效');
      if (/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+={0,2}$/i.test(url)) {
        if (Buffer.byteLength(url.slice(url.indexOf(',') + 1), 'base64') > caps.maxRefImageMB * 1024 * 1024)
          throw new BadRequestException(`千问单张参考图不能超过 ${caps.maxRefImageMB} MB`);
      } else if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) {
        throw new BadRequestException('千问参考图地址无效，请重新上传');
      }
      return { image: url };
    });
    const size = ['1K', '1024X1024', '1024*1024'].includes(resolution) ? '1024*1024' : '2048*2048';
    const parameters = {
      // When editing without an explicit size, preserve the last reference's aspect ratio.
      ...(!refs || resolution ? { size } : {}), ...(refs ? { n: 1 } : {}),
      negative_prompt: options.negativePrompt || '', prompt_extend: options.promptExpansion ?? true,
      watermark: options.watermark === true,
    };
    return { path: '/api/v1/services/aigc/multimodal-generation/generation',
      body: { model, input: { messages: [{ role: 'user', content: [...blocks, { text: prompt }] }] }, parameters } };
  }
  if (model.startsWith('doubao-')) {
    const flash = model.includes('-flash-');
    return { path, body: { ...base, size: options.size || options.scale ? source.size || '2K' : '2K', output_format: output_format || 'jpeg', watermark: (options.watermark ?? source.watermark) === true,
      ...(image?.length === 1 ? { image: image[0] } : {}),
      ...(flash ? { n: 1, ...(background === 'transparent' ? { background } : {}) } : {}) } };
  }
  if (model.startsWith('gemini-')) {
    const imageSize = /^(1|2|4)K$/.test(resolution) ? resolution : '2K';
    if (model === 'gemini-nano-banana-2.1') return { path, body: { ...base, aspect_ratio: scale, image_size: imageSize } };
    const factor = parseInt(imageSize) * 1024 / Math.max(w, h);
    return { path, body: { ...base, n: 1, size: pixels || Math.round(w * factor) + 'x' + Math.round(h * factor) } };
  }
  if (is26) {
    if (source.mask || source.markup || source.stream || source.svg) throw new BadRequestException('当前接口不支持蒙版、标注、流式或 SVG 输出');
    // Strict gateway mode rejects response_format, including on multipart edits.
    const body = { model, prompt, n: source.n || 1, size: source.size === 'auto' && !options.size ? '1024x1024' : source.size || pixels || '1024x1024',
      quality: quality || 'medium', background: background || 'auto', output_format: output_format || 'png',
      ...(['jpeg', 'webp'].includes(output_format) && output_compression != null ? { output_compression } : {}) };
    if (images?.length) return { path: '/v1/images/edits', body: await multipart({ ...body, images }) };
    return { path, body };
  }
  const is25 = model.startsWith('gpt-image-2.5-');
  const factor = Math.sqrt((resolution === '2K' ? 2048 : 1024) ** 2 / (w * h));
  const size = pixels || [w, h].map(n => Math.round(n * factor / 16) * 16).join('x');
  const [width, height] = size.split('x').map(Number);
  if (!width || !height || width % 16 || height % 16 || width / height < 1 / 3 || width / height > 3 ||
    (is25 && (Math.max(width, height) > 3840 || width * height < 655360 || width * height > 8294400))) {
    throw new BadRequestException('图片尺寸不符合 GPT Image 渠道要求');
  }
  return { path, body: { ...base, size, quality: quality || 'medium', ...(is25 ? { output_format: output_format || 'png' } : {}) } };
}

export async function sendKmImage(connection: KmConnection, source: any, options: any, config?: ImageConfig) {
  const model = connection.km.upstream;
  const { path, body } = await buildKmImage(model, source, options, config);
  const qwen = model.startsWith('qwen-');
  const headers = { Authorization: 'Bearer ' + connection.apiKey, ...(body instanceof FormData ? body.getHeaders() : {}) };
  const { data } = await axios.post(connection.baseUrl + path, body, { headers, timeout: 300000, maxRedirects: 0 })
    .catch(error => {
      const failure = new BadGatewayException('AI-PaaS 图片请求失败 (' + (error.response?.status || '网络异常') + ')');
      // The existing logger reads code. Do not retain the Axios request, credentials or image data.
      if (typeof error.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)) Object.assign(failure, { code: error.code });
      throw failure;
    });
  const items = qwen ? data?.output?.results || data?.output?.choices?.[0]?.message?.content : data?.data;
  const results = Array.isArray(items) && items.map(item => ({ url: item.url || item.image, b64_json: item.b64_json }))
    .filter(item => item.url || item.b64_json);
  if (!results?.length) throw new BadGatewayException('AI-PaaS 未返回图片');
  return { data: results };
}
