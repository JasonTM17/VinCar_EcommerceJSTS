import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { CreateTradeInRequestDto } from './dto';
import { TradeInService } from './trade-in.service';

@Controller()
export class TradeInController {
  constructor(private readonly tradeIn: TradeInService) {}

  @Post('trade-in-requests')
  @UseGuards(AuthGuard)
  create(@CurrentUser() user: { sub: string }, @Body() dto: CreateTradeInRequestDto) {
    return this.tradeIn.create(user.sub, dto);
  }

  @Get('me/trade-in-requests')
  @UseGuards(AuthGuard)
  mine(@CurrentUser() user: { sub: string }) {
    return this.tradeIn.listForUser(user.sub);
  }

  @Post('trade-in-requests/:id/cancel')
  @UseGuards(AuthGuard)
  cancel(@CurrentUser() user: { sub: string }, @Param('id') id: string) {
    return this.tradeIn.cancel(user.sub, id);
  }

  @Post('trade-in-requests/:id/accept')
  @UseGuards(AuthGuard)
  accept(@CurrentUser() user: { sub: string }, @Param('id') id: string) {
    return this.tradeIn.accept(user.sub, id);
  }
}
