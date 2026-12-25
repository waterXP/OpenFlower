import { BadRequestException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { Response } from 'express';
import { extname } from 'path';

export const maxAttachmentBytes = 64 * 1024 * 1024;

// Browser previews can use either loopback spelling for the same upload origin.
// The caller must still check credentials, the configured path and file type.
export function sameUploadOrigin(target: URL, root: URL): boolean {
  if (target.origin === root.origin) return true;
  const loopback = ['localhost', '127.0.0.1'];
  return loopback.includes(target.hostname) && loopback.includes(root.hostname)
    && target.protocol === root.protocol && target.port === root.port;
}

const mediaTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4v: 'video/mp4',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg',
  opus: 'audio/ogg', flac: 'audio/flac', txt: 'text/plain', pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function attachmentType(filename: string): string {
  if (!filename || filename.length > 255 || /[/\\\x00-\x1f\x7f]/.test(filename)) {
    throw new BadRequestException('无效的文件名');
  }
  const extension = extname(filename).slice(1).toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(mediaTypes, extension)) throw new UnsupportedMediaTypeException('不支持此附件格式');
  return mediaTypes[extension];
}

export function rasterImageType(bytes: Buffer): string {
  const prefix = bytes.toString('latin1', 0, 16);
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (prefix.startsWith('GIF87a') || prefix.startsWith('GIF89a')) return 'image/gif';
  if (prefix.startsWith('RIFF') && prefix.slice(8, 12) === 'WEBP') return 'image/webp';
  if (prefix.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(prefix.slice(8, 12))) return 'image/avif';
  if (prefix.startsWith('BM') && bytes.length >= 26) return 'image/bmp';
  throw new UnsupportedMediaTypeException('文件不是受支持的位图');
}

export function validateMultipartAttachment(file: Express.Multer.File): void {
  if (!file || !Buffer.isBuffer(file.buffer) || !file.buffer.length || file.buffer.length > maxAttachmentBytes) {
    throw new BadRequestException('文件为空或超出大小限制');
  }
  const type = attachmentType(file.originalname);
  if (type.startsWith('image/') && rasterImageType(file.buffer) !== type) {
    throw new UnsupportedMediaTypeException('文件内容与图片格式不一致');
  }
  const prefix = file.buffer.subarray(0, 4096).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^(?:<\?xml|<!doctype\s+html|<html\b|<svg\b|<script\b)/i.test(prefix)) {
    throw new UnsupportedMediaTypeException('附件包含不可接受的网页内容');
  }
  // Use the server's extension mapping for every storage adapter, including R2 uploads.
  file.mimetype = type;
}

export function setAttachmentHeaders(res: Response, filename: string): void {
  const extension = extname(filename).slice(1).toLowerCase();
  const type = Object.prototype.hasOwnProperty.call(mediaTypes, extension) ? mediaTypes[extension] : '';
  const isAudioVideo = type.startsWith('audio/') || type.startsWith('video/');
  const inline = isAudioVideo || type.startsWith('image/');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // The browser's standalone player needs its original origin to request the media again.
  res.setHeader(
    'Content-Security-Policy',
    isAudioVideo ? "sandbox allow-same-origin; default-src 'none'; media-src 'self'" : "sandbox; default-src 'none'",
  );
  res.setHeader('Content-Type', inline ? type : 'application/octet-stream');
  if (!inline) res.setHeader('Content-Disposition', 'attachment');
}
