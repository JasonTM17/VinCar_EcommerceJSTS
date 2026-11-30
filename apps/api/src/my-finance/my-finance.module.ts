import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { MyFinanceController } from './my-finance.controller';
import { MyFinanceService } from './my-finance.service';

@Module({
  imports: [AuthModule],
  controllers: [MyFinanceController],
  providers: [MyFinanceService, PrismaService],
})
export class MyFinanceModule {}
