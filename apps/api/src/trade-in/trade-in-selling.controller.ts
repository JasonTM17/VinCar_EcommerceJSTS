import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListTradeInRequestsQueryDto, PatchTradeInRequestDto, TradeInDealerScopeQueryDto } from './dto';
import { TradeInService, type AuthUser } from './trade-in.service';

@Controller('selling/trade-in-requests')
@UseGuards(AuthGuard)
export class SellingTradeInController {
  constructor(private readonly tradeIn: TradeInService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListTradeInRequestsQueryDto) {
    return this.tradeIn.listForDealer(user, query.dealerId, query.status);
  }

  @Patch(':id')
  patch(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: PatchTradeInRequestDto,
    @Query() query: TradeInDealerScopeQueryDto,
  ) {
    return this.tradeIn.patchForDealer(user, id, dto, query.dealerId);
  }
}
