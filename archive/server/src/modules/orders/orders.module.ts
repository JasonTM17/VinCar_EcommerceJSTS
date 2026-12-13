import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { VnpayService } from './vnpay.service';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService, VnpayService],
  exports: [OrdersService],
})
export class OrdersModule {}
