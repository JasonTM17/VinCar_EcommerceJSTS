import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { MarketingAdminController } from './marketing-admin.controller';
import { MarketingPacingController } from './marketing-pacing.controller';
import { MarketingPacingService } from './marketing-pacing.service';
import { MarketingController } from './marketing.controller';
import { MarketingService } from './marketing.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [MarketingController, MarketingAdminController, MarketingPacingController],
  providers: [MarketingService, MarketingPacingService, PrismaService],
  exports: [MarketingService],
})
export class MarketingModule {}
