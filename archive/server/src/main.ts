import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as dotenv from 'dotenv';
import helmet from 'helmet';
import { AppModule } from './app.module';

dotenv.config();

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // 1. Bảo mật Header với Helmet
  app.use(helmet());

  // 2. Kích hoạt CORS cho kết nối Frontend
  app.enableCors({
    origin: process.env.CLIENT_URL || '*',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });

  // 3. Tiền tố API toàn cục
  app.setGlobalPrefix('api/v1');

  // 4. Tự động kiểm tra tính hợp lệ của DTO đầu vào (Validation)
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );

  // 5. Cấu hình Swagger API Documentation
  const swaggerConfig = new DocumentBuilder()
    .setTitle('VinFast Web - RESTful API')
    .setDescription(
      'Hệ thống Backend cho website VinFast: Quản lý Ô tô & Xe máy điện, Đặt lịch lái thử, Mạng lưới Showroom & Trạm sạc, Đặt cọc trực tuyến qua VNPay.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT || 5000;
  await app.listen(port);

  console.log(`🚀 VinFast Backend Server is running at: http://localhost:${port}/api/v1`);
  console.log(`📚 Interactive Swagger API Docs available at: http://localhost:${port}/api/docs`);
}

bootstrap();
