import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListTradeInRequestsQueryDto, PatchTradeInRequestDto } from './dto';
import { TradeInService, type AuthUser } from './trade-in.service';

@Controller('admin/trade-in-requests')
@UseGuards(AuthGuard)
export class AdminTradeInController {
  constructor(private readonly tradeIn: TradeInService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListTradeInRequestsQueryDto) {
    return this.tradeIn.listForAdmin(user, query.status, query.dealerId);
  }

  @Patch(':id')
  patch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PatchTradeInRequestDto) {
    return this.tradeIn.patchForAdmin(user, id, dto);
  }
}
