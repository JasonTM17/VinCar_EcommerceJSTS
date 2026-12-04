import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminCatalogController } from './admin-catalog.controller';
import { CatalogController } from './catalog.controller';
import { ShortlistController } from './shortlist.controller';
import { ShortlistService } from './shortlist.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [CatalogController, AdminCatalogController, ShortlistController],
  providers: [PrismaService, ShortlistService],
})
export class CatalogModule {}
