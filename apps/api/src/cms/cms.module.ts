import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';

import { AuthModule } from '../auth/auth.module';

import { PrismaService } from '../prisma/prisma.service';

import { CmsAdminController } from './cms-admin.controller';

import { CmsEventsController, CmsEventsService } from './cms-events.controller';

import { CmsPublicController } from './cms-public.controller';

import { CmsService } from './cms.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [CmsPublicController, CmsAdminController, CmsEventsController],
  providers: [CmsService, CmsEventsService, PrismaService],
  exports: [CmsEventsService],
})
export class CmsModule {}
