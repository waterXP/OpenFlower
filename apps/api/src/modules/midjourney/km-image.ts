import axios from 'axios';
import FormData = require('form-data');
import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { downloadPublicContent } from '../../common/utils/publicHttpTarget';
import type { KmConnection } from '../auth/km-models';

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
export async function buildKmImage(model: string, source: any, options: any) {
  const { image, images, quality, background, output_format, output_compression } = source;
  const prompt = options.prompt ?? source.prompt;
  const refs = images?.length || image?.length || 0;
  const is26 = model.startsWith('gpt-image-2.6-');
  const limit = model.startsWith('qwen-') ? 0 : is26 || model.startsWith('gemini-') ? 1 : 10;
  if (refs > limit) throw new BadRequestException(limit ? `当前渠道最多支持 ${limit} 张参考图` : '当前千问接口仅支持文生图');
  const scale = /^\d+:\d+$/.test(options.scale) ? options.scale : '1:1';
  const [w, h] = scale.split(':').map(Number);
  if (!w || !h || !Number.isFinite(w + h)) throw new BadRequestException('图片比例无效');
  const resolution = String(options.size || '').toUpperCase();
  const pixels = /^\d+X\d+$/.test(resolution) ? resolution.toLowerCase() : undefined;
  const base = { model, prompt, ...(image?.length ? { image } : {}), response_format: 'url' };
  const path = '/v1/images/generations';
  if (model.startsWith('qwen-')) {
    const size = ['1K', '1024X1024', '1024*1024'].includes(resolution) ? '1024*1024' : '2048*2048';
    return { path: '/api/v1/services/aigc/multimodal-generation/generation',
      body: { model, input: { messages: [{ role: 'user', content: [{ text: prompt }] }] },
        parameters: { size, negative_prompt: options.negativePrompt || '', prompt_extend: options.promptExpansion ?? true, watermark: false } } };
  }
  if (model.startsWith('doubao-')) {
    const flash = model.includes('-flash-');
    return { path, body: { ...base, size: options.size || options.scale ? source.size || '2K' : '2K', output_format: output_format || 'jpeg', watermark: false,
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

export async function sendKmImage(connection: KmConnection, source: any, options: any) {
  const model = connection.km.upstream;
  const { path, body } = await buildKmImage(model, source, options);
  const qwen = model.startsWith('qwen-');
  const headers = { Authorization: 'Bearer ' + connection.apiKey, ...(body instanceof FormData ? body.getHeaders() : {}) };
  const { data } = await axios.post(connection.baseUrl + path, body, { headers, timeout: 300000, maxRedirects: 0 })
    .catch(error => { throw new BadGatewayException('AI-PaaS 图片请求失败 (' + (error.response?.status || '网络异常') + ')'); });
  const items = qwen ? data?.output?.results || data?.output?.choices?.[0]?.message?.content : data?.data;
  const results = Array.isArray(items) && items.map(item => ({ url: item.url || item.image, b64_json: item.b64_json }))
    .filter(item => item.url || item.b64_json);
  if (!results?.length) throw new BadGatewayException('AI-PaaS 未返回图片');
  return { data: results };
}
