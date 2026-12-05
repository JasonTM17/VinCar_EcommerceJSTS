import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { BatteryRentalController } from './battery-rental.controller';

@Module({
  imports: [AuthModule],
  controllers: [BatteryRentalController],
  providers: [PrismaService],
})
export class BatteryRentalModule {}
