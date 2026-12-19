import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CmsModule } from '../cms/cms.module';
import { PrismaService } from '../prisma/prisma.service';

import { PublicFeatureFlagsController } from './public-flags.controller';
import { SellingModule } from '../selling/selling.module';
import { AdminAssistantController } from './admin-assistant.controller';
import { AdminFeatureFlagsController } from './admin-flags.controller';
import { AdminRagController } from './admin-rag.controller';
import { AssistantService } from './assistant.service';
import { FeatureFlagService } from './feature-flag.service';
import { RagAnswerService } from './rag-answer.service';
import { RagIndexService } from './rag-index.service';
import { RagLlmClient } from './rag-llm.client';
import { RoleConsultController } from './role-consult.controller';
import { RoleConsultService } from './role-consult.service';

@Module({
  imports: [AuthModule, AuditModule, CmsModule, SellingModule],
  controllers: [AdminFeatureFlagsController, AdminRagController, AdminAssistantController, RoleConsultController, PublicFeatureFlagsController],
  providers: [FeatureFlagService, RagIndexService, RagLlmClient, RagAnswerService, AssistantService, RoleConsultService, PrismaService],
  exports: [RagAnswerService, RagIndexService, FeatureFlagService],
})
export class RagModule {}
