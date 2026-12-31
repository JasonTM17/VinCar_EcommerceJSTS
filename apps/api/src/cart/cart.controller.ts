import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AddCartItemDto, UpdateCartPreferencesDto } from './cart.dto';
import { CartService } from './cart.service';

@Controller('me/cart')
@UseGuards(AuthGuard)
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  list(@CurrentUser() user: { sub: string }) {
    return this.cart.list(user.sub);
  }

  /** Dedicated cart-seeded suggestions for storefront widgets. */
  @Get('recommendations')
  recommendations(@CurrentUser() user: { sub: string }) {
    return this.cart.recommendations(user.sub);
  }

  @Post()
  add(@CurrentUser() user: { sub: string }, @Body() dto: AddCartItemDto) {
    return this.cart.add(user.sub, dto);
  }

  @Put('preferences')
  preferences(@CurrentUser() user: { sub: string }, @Body() dto: UpdateCartPreferencesDto) {
    return this.cart.updatePreferences(user.sub, dto);
  }

  @Delete(':trimId')
  remove(@CurrentUser() user: { sub: string }, @Param('trimId') trimId: string) {
    return this.cart.remove(user.sub, trimId);
  }
}
