import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BatteryRentalController } from './battery-rental.controller';

@Module({
  imports: [AuthModule],
  controllers: [BatteryRentalController],
  providers: [],
})
export class BatteryRentalModule {}
