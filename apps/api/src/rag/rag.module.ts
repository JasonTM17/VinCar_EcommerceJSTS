import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CmsModule } from '../cms/cms.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminAssistantController } from './admin-assistant.controller';
import { AdminFeatureFlagsController } from './admin-flags.controller';
import { AdminRagController } from './admin-rag.controller';
import { AssistantService } from './assistant.service';
import { FeatureFlagService } from './feature-flag.service';
import { RagAnswerService } from './rag-answer.service';
import { RagIndexService } from './rag-index.service';
import { RagLlmClient } from './rag-llm.client';

@Module({
  imports: [AuthModule, AuditModule, CmsModule],
  controllers: [AdminFeatureFlagsController, AdminRagController, AdminAssistantController],
  providers: [FeatureFlagService, RagIndexService, RagLlmClient, RagAnswerService, AssistantService, PrismaService],
  exports: [RagAnswerService, FeatureFlagService],
})
export class RagModule {}
