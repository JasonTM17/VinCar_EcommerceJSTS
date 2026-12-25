import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { SeoController } from './seo.controller';
import { SeoService } from './seo.service';

@Module({
  imports: [AuthModule],
  controllers: [SeoController],
  providers: [SeoService, PrismaService],
})
export class SeoModule {}
