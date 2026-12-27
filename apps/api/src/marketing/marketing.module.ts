import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { MarketingAdminController } from './marketing-admin.controller';
import { MarketingPacingController } from './marketing-pacing.controller';
import { MarketingPacingService } from './marketing-pacing.service';
import { MarketingController } from './marketing.controller';
import { MarketingService } from './marketing.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [MarketingController, MarketingAdminController, MarketingPacingController],
  providers: [MarketingService, MarketingPacingService],
  exports: [MarketingService],
})
export class MarketingModule {}
