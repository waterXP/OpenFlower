import { setAttachmentHeaders } from '@/common/utils/attachmentPolicy';
import { registerAccountPages } from '@/config/account-pages';
import { createSwagger } from '@/common/swagger';
import { AllExceptionsFilter } from '@/common/filters/allExceptions.filter';
import { TypeOrmQueryFailedFilter } from '@/common/filters/typeOrmQueryFailed.filter';
import { ValidationPipe } from '@nestjs/common';
import { TransformInterceptor } from '@/common/interceptors/transform.interceptor';
import * as express from 'express';
import * as compression from 'compression';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import helmet from 'helmet';

import { APIPREFIX } from '@/config/main';
import { parseCorsOrigins, runtimeSwaggerEnabled } from '@/config/runtime-security';
import { TURNSTILE_CHALLENGE_HEADER } from '@/modules/auth/turnstile.guard';

export function configureHttpApplication(app: NestExpressApplication) {
  const publicRoot = join(__dirname, '../../public');
  const apiPrefix = APIPREFIX.replace(/^\/+|\/+$/g, '');
  const staticOptions = { index: false as const, dotfiles: 'deny' as const, setHeaders: setAttachmentHeaders };
  app.use(helmet());
  app.useStaticAssets(publicRoot, { ...staticOptions, prefix: '/images' });
  // Admin and Web can embed local uploads through their same-origin API proxies.
  for (const prefix of ['/service_file', `/${apiPrefix}/service_file`]) {
    app.useStaticAssets(join(publicRoot, 'service_file'), { ...staticOptions, prefix });
  }
  app.use(
    compression({
      filter: (req, res) => {
        const type = res.getHeader('Content-Type');
        if (typeof type === 'string' && type.includes('text/event-stream')) return false;
        return compression.filter(req, res as any);
      },
    }),
  );
  app.enableCors({ origin: parseCorsOrigins(), credentials: true, exposedHeaders: [TURNSTILE_CHALLENGE_HEADER] });
  app.setGlobalPrefix(APIPREFIX);
  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalFilters(new TypeOrmQueryFailedFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
        // 禁用对数组的隐式转换，避免 parametersConfig 被错误处理
        excludeExtraneousValues: false,
      },
      // 禁用对未知属性的转换
      forbidUnknownValues: false,
    }),
  );
  registerAccountPages(app.getHttpAdapter().getInstance());
  // Express 5 defaults to the simple parser; retain nested query DTOs.
  app.getHttpAdapter().getInstance().set('query parser', 'extended');
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.is(['text/xml', 'application/xml', 'application/*+xml'])) {
      return res.status(415).json({ code: 415, success: false, message: '不支持 XML 请求体' });
    }
    next();
  });
  app.use(`/${apiPrefix}/auth`,
    express.json({ limit: '64kb' }),
    express.urlencoded({ extended: true, limit: '64kb' }),
  );
  // A 15-minute 24 kHz mono WAV occupies ~55 MiB in base64.
  app.use(`/${apiPrefix}/luma_video/speech/compose`, express.json({ limit: '58mb' }));
  app.use(express.json({
    limit: '50mb',
    verify(req: express.Request & { rawBody?: Buffer }, _res, buffer) {
      if (req.method === 'POST' && /\/pay\/notify(?:\/stripe)?\/?$/i.test(req.path)) req.rawBody = Buffer.from(buffer);
    },
  }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));
  app.use((error: { type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (error.type === 'entity.too.large' || error.type === 'parameters.too.many') {
      return res.status(413).json({ code: 413, success: false, message: '请求体超出大小限制' });
    }
    next(error);
  });
  createSwagger(app, runtimeSwaggerEnabled());
}
