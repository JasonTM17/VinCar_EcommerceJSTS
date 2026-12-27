import { Module } from '@nestjs/common';
import { RagModule } from '../rag/rag.module';
import { LongCatClient } from './longcat.client';
import { RecommendationsController } from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';

@Module({
  imports: [RagModule],
  controllers: [RecommendationsController],
  providers: [LongCatClient, RecommendationsService],
})
export class RecommendationsModule {}
