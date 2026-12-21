import { Body, Controller, Get, Module, Post, Query, Req, Sse, UploadedFile, UseInterceptors } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FileInterceptor, NestExpressApplication } from '@nestjs/platform-express';
import { IsString } from 'class-validator';
import type { Request } from 'express';
import { of } from 'rxjs';
import { QueryFailedError } from 'typeorm';
import { configureHttpApplication } from './http-application';
import { TURNSTILE_CHALLENGE_HEADER } from '@/modules/auth/turnstile.guard';

class EchoDto { @IsString() text: string; }
@Controller('compat')
class CompatibilityController {
  @Get('query') query(@Query() query: any) { return query; }
  @Post('json') json(@Body() body: EchoDto) { return body; }
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 1024, files: 1 } }))
  upload(@UploadedFile() file: Express.Multer.File) { return { size: file.size, name: file.originalname }; }
  @Sse('events') events() { return of({ data: 'ready' }); }
  @Get('database') database(@Query('duplicate') duplicate?: string) {
    const code = duplicate === 'true' ? 'ER_DUP_ENTRY' : 'ER_PARSE_ERROR';
    throw new QueryFailedError('test database query', ['private test value'], Object.assign(new Error('private driver details'), { code }));
  }
}
@Controller('auth')
class AuthBodyController {
  @Post('fixture') body(@Body() body: EchoDto) { return body; }
}

@Controller('pay')
class PaymentBodyController {
  @Post(['notify', 'notify/stripe']) body(@Body() body: Record<string, unknown>, @Req() req: Request & { rawBody?: Buffer }) {
    return { body, raw: req.rawBody?.toString() };
  }
}

@Module({ controllers: [CompatibilityController, AuthBodyController, PaymentBodyController] })
class CompatibilityModule {}

describe('Node 24 LTS / Nest 12 HTTP compatibility', () => {
  let app: NestExpressApplication;
  let base: string;
  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(CompatibilityModule, { logger: false });
    configureHttpApplication(app);
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => { await app?.close(); });

  it('preserves nested Express query parsing and security headers', async () => {
    const response = await fetch(`${base}/api/compat/query?filter[type]=image`);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await response.json()).data).toEqual({ filter: { type: 'image' } });
  });
  it('exposes the risk challenge response header to a trusted frontend origin', async () => {
    const response = await fetch(`${base}/api/compat/query`, { headers: { Origin: 'http://localhost:12002' } });
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:12002');
    expect(response.headers.get('access-control-expose-headers')?.toLowerCase()).toContain(TURNSTILE_CHALLENGE_HEADER.toLowerCase());
  });
  it('validates DTOs, transforms valid JSON and removes unlisted properties', async () => {
    const call = (body: unknown) => fetch(`${base}/api/compat/json`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect((await call({})).status).toBe(400);
    const response = await call({ text: 'hello', isAdmin: true });
    expect((await response.json()).data).toEqual({ text: 'hello' });
  });
  it.each(['application/xml', 'text/xml', 'application/example+xml'])('rejects unsupported %s request bodies', async (contentType) => {
    const response = await fetch(`${base}/api/pay/notify`, { method: 'POST', headers: { 'Content-Type': contentType }, body: '<example />' });
    expect(response.status).toBe(415);
  });
  it('enforces the authentication body limit while keeping valid requests compatible', async () => {
    const call = (text: string) => fetch(`${base}/api/auth/fixture`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
    });
    expect((await (await call('valid')).json()).data).toEqual({ text: 'valid' });
    expect((await call('a'.repeat(64 * 1024))).status).toBe(413);
  });
  it.each(['notify', 'notify/stripe'])('keeps the exact signed JSON bytes for %s', async (path) => {
    const raw = '{ "type": "fixture" }';
    const response = await fetch(`${base}/api/pay/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw });
    expect(await response.json()).toEqual({ body: { type: 'fixture' }, raw });
  });
  it('keeps form-encoded payment callbacks compatible', async () => {
    const response = await fetch(`${base}/api/pay/notify`, { method: 'POST', body: new URLSearchParams({ type: 'fixture' }) });
    expect(await response.json()).toEqual({ body: { type: 'fixture' } });
  });
  it('handles database errors without disclosing driver details', async () => {
    const response = await fetch(`${base}/api/compat/database`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: 500, success: false, message: '数据库操作失败，请稍后重试' });
    const duplicate = await fetch(`${base}/api/compat/database?duplicate=true`);
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toEqual({ code: 400, success: false, message: '该记录已经存在，请勿重复添加！' });
  });
  it('parses multipart files and enforces Multer limits', async () => {
    const send = (size: number) => {
      const form = new FormData();
      form.append('file', new Blob([Buffer.alloc(size)], { type: 'image/png' }), 'image.png');
      return fetch(`${base}/api/compat/upload`, { method: 'POST', body: form });
    };
    expect((await (await send(16)).json()).data).toEqual({ size: 16, name: 'image.png' });
    expect((await send(1025)).status).toBe(413);
  });
  it('delivers SSE frames with compression enabled', async () => {
    const response = await fetch(`${base}/api/compat/events`, { headers: { 'Accept-Encoding': 'gzip' }, signal: AbortSignal.timeout(3000) });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.text()).toContain('ready');
  });
});
