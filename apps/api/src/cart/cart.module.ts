import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { GuestCartController } from './guest-cart.controller';

@Module({
  imports: [AuthModule],
  controllers: [CartController, GuestCartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}
