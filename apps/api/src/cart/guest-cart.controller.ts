import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { GuestCartPreviewDto } from './cart.dto';
import { CartService } from './cart.service';

/**
 * Public, stateless cart preview for guests whose cart lives in localStorage.
 * It never writes to the database and returns the same live pricing,
 * promotions and cart-seeded recommendations as GET /me/cart.
 */
@Controller('cart')
export class GuestCartController {
  constructor(private readonly cart: CartService) {}

  @Post('preview')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  preview(@Body() dto: GuestCartPreviewDto) {
    return this.cart.preview(dto);
  }
}
