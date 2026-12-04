import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { AdminDealersController } from './admin-dealers.controller';
import { DealersController } from './dealers.controller';
@Module({ imports: [AuthModule, AuditModule], controllers: [DealersController, AdminDealersController], providers: [PrismaService] })
export class DealersModule {}
