import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerInsightsController } from './customer-insights.controller';
import { CustomerInsightsService } from './customer-insights.service';

@Module({
  imports: [AuthModule],
  controllers: [CustomerInsightsController],
  providers: [CustomerInsightsService, PrismaService],
  exports: [CustomerInsightsService],
})
export class CustomerInsightsModule {}
