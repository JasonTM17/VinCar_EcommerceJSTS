import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { AdminDealersController } from './admin-dealers.controller';
import { DealersController } from './dealers.controller';
import { DealerScorecardController } from './dealer-scorecard.controller';
import { DealerScorecardService } from './dealer-scorecard.service';
@Module({
  imports: [AuthModule, AuditModule],
  controllers: [DealersController, AdminDealersController, DealerScorecardController],
  providers: [DealerScorecardService],
})
export class DealersModule {}
