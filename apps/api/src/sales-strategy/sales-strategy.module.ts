import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SalesStrategyAiClient } from './sales-strategy-ai.client';
import { SalesStrategyController } from './sales-strategy.controller';
import { SalesStrategyService } from './sales-strategy.service';

@Module({
  imports: [AuthModule],
  controllers: [SalesStrategyController],
  providers: [SalesStrategyService, SalesStrategyAiClient],
})
export class SalesStrategyModule {}
