import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SellingController } from './selling.controller';
import { SellingService } from './selling.service';
import { SellingStatsController } from './selling-stats.controller';
import { SellingStatsService } from './selling-stats.service';

@Module({
  imports: [AuthModule],
  controllers: [SellingController, SellingStatsController],
  providers: [SellingService, SellingStatsService],
  exports: [SellingService],
})
export class SellingModule {}
