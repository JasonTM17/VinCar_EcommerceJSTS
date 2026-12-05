import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { AccessoriesController } from './accessories.controller';
import { AdminCatalogController } from './admin-catalog.controller';
import { AdminCatalogService } from './admin-catalog.service';
import { CatalogController } from './catalog.controller';
import { ShortlistController } from './shortlist.controller';
import { ShortlistService } from './shortlist.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [CatalogController, AccessoriesController, AdminCatalogController, ShortlistController],
  providers: [PrismaService, AdminCatalogService, ShortlistService],
})
export class CatalogModule {}
