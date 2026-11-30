import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { SellingController } from './selling.controller';
import { SellingService } from './selling.service';

@Module({
  imports: [AuthModule],
  controllers: [SellingController],
  providers: [SellingService, PrismaService],
  exports: [SellingService],
})
export class SellingModule {}
