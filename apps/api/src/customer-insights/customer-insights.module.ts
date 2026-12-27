import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CustomerInsightsController } from './customer-insights.controller';
import { CustomerInsightsService } from './customer-insights.service';

@Module({
  imports: [AuthModule],
  controllers: [CustomerInsightsController],
  providers: [CustomerInsightsService],
  exports: [CustomerInsightsService],
})
export class CustomerInsightsModule {}
