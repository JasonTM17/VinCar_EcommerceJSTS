import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { GuestCartController } from './guest-cart.controller';

@Module({
  imports: [AuthModule, PromotionsModule],
  controllers: [CartController, GuestCartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}
