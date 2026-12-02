import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { BigIntInterceptor } from './common/bigint.interceptor';

import { assertRequiredEnv } from './common/env';

import { securityHeaders } from './common/security-headers';

async function bootstrap() {
  assertRequiredEnv(process.env);
  const app = await NestFactory.create(AppModule);
  app.use(securityHeaders);
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000', credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  app.useGlobalInterceptors(new BigIntInterceptor());
  const config = new DocumentBuilder().setTitle('Lạc Việt EV API').setVersion('1.0').addBearerAuth().build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`Lạc Việt EV API listening on http://localhost:${port}/api/v1`);
}
void bootstrap();
