import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { BigIntInterceptor } from './common/bigint.interceptor';

import { assertRequiredEnv } from './common/env';

import { securityHeaders } from './common/security-headers';
import { markRequestActivity } from './common/request-activity';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';
import { HttpAdapterHost } from '@nestjs/core';

const logger = new Logger('Bootstrap');

async function bootstrap() {
  assertRequiredEnv(process.env, undefined, (message) => logger.warn(message));
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const trustProxy = process.env.TRUST_PROXY ?? (process.env.NODE_ENV === 'production' ? '1' : 'false');
  if (!['0', 'false', 'off'].includes(trustProxy.toLowerCase())) {
    app.set('trust proxy', trustProxy.toLowerCase() === 'true' ? 1 : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  }
  // Gzip/deflate responses above 1 KB. Large public catalog JSON shrinks ~5-8x
  // on the wire; health/status responses stay uncompressed to keep tiny calls cheap.
  app.use(compression({ threshold: 1024 }));
  // Real traffic refreshes the maintenance activity gate; health probes must
  // not (they would otherwise keep DB maintenance alive forever).
  app.use(
    (req: { baseUrl?: string; path?: string }, _res: unknown, next: () => void) => {
      const path = `${req.baseUrl ?? ''}${req.path ?? ''}`.replace(/\/+$/, '');
      if (!/\/health(?:\/live)?$/.test(path)) markRequestActivity();
      next();
    },
  );
  app.use(securityHeaders);
  app.setGlobalPrefix('api/v1');
  // Without this, SIGTERM (Render redeploy, Ctrl+C) kills the process before
  // PrismaService/RedisService onModuleDestroy run: in-flight transactions are
  // cut and ~60 pooled connections are dropped on every deploy.
  app.enableShutdownHooks();
  const webOrigins = (process.env.WEB_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({
    origin: webOrigins.length === 1 ? webOrigins[0] : webOrigins,
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  app.useGlobalInterceptors(new BigIntInterceptor());
  const adapterHost = app.get(HttpAdapterHost);
  app.useGlobalFilters(new PrismaExceptionFilter(adapterHost.httpAdapter));
  if (process.env.NODE_ENV !== 'production' || process.env.SWAGGER_ENABLED === 'true') {
    const config = new DocumentBuilder().setTitle('Lạc Việt EV API').setVersion('1.0').addBearerAuth().build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  logger.log(`Lạc Việt EV API listening on http://localhost:${port}/api/v1`);
}
void bootstrap();
