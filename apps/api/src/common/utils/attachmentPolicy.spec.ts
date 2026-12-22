import type { Response } from 'express';
import { attachmentType, rasterImageType, setAttachmentHeaders, validateMultipartAttachment } from './attachmentPolicy';

function headersFor(filename: string) {
  const setHeader = jest.fn();
  setAttachmentHeaders({ setHeader } as unknown as Response, filename);
  return Object.fromEntries(setHeader.mock.calls);
}

describe('attachment handling', () => {
  it('uses an inert MIME mapping and checks raster signatures', () => {
    const file = { originalname: 'photo.PNG', mimetype: 'application/octet-stream', buffer: Buffer.from('89504e470d0a1a0a', 'hex') };
    validateMultipartAttachment(file as Express.Multer.File);
    expect(file.mimetype).toBe('image/png');
    expect(rasterImageType(file.buffer)).toBe('image/png');
    expect(() => validateMultipartAttachment({ ...file, originalname: 'photo.jpeg' } as Express.Multer.File)).toThrow();
    expect(() => attachmentType('legacy.html')).toThrow();
  });

  it.each([
    ['clip.MP4', 'video/mp4'],
    ['clip.m4v', 'video/mp4'],
    ['clip.webm', 'video/webm'],
    ['clip.mov', 'video/quicktime'],
    ['song.mp3', 'audio/mpeg'],
    ['song.wav', 'audio/wav'],
    ['song.m4a', 'audio/mp4'],
    ['song.aac', 'audio/aac'],
    ['song.ogg', 'audio/ogg'],
    ['song.opus', 'audio/ogg'],
    ['song.flac', 'audio/flac'],
  ])('allows the browser player to load %s from its own origin', (filename, mime) => {
    const headers = headersFor(`/public/service_file/${filename}`);
    expect(headers['Content-Security-Policy']).toBe("sandbox allow-same-origin; default-src 'none'; media-src 'self'");
    expect(headers['Content-Type']).toBe(mime);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Content-Disposition']).toBeUndefined();
  });

  it('keeps raster images inline without granting media permissions', () => {
    const headers = headersFor('photo.jpg');
    expect(headers['Content-Type']).toBe('image/jpeg');
    expect(headers['Content-Security-Policy']).toBe("sandbox; default-src 'none'");
    expect(headers['Content-Disposition']).toBeUndefined();
  });

  it.each(['guide.txt', 'report.pdf', 'legacy.html', 'image.svg', 'clip.mp4.html', 'model.glb', 'unknown'])(
    'keeps %s sandboxed and download-only',
    filename => {
      const headers = headersFor(filename);
      expect(headers['Content-Disposition']).toBe('attachment');
      expect(headers['Content-Type']).toBe('application/octet-stream');
      expect(headers['X-Content-Type-Options']).toBe('nosniff');
      expect(headers['Content-Security-Policy']).toBe("sandbox; default-src 'none'");
    },
  );
});
