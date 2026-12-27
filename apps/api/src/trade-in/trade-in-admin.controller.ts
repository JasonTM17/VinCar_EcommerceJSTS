import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListTradeInRequestsQueryDto, PatchTradeInRequestDto } from './dto';
import { TradeInService, type AuthUser } from './trade-in.service';

@Controller('admin/trade-in-requests')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminTradeInController {
  constructor(private readonly tradeIn: TradeInService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListTradeInRequestsQueryDto) {
    return this.tradeIn.listForAdmin(user, query.status, query.dealerId, query.page, query.limit);
  }

  @Patch(':id')
  patch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PatchTradeInRequestDto) {
    return this.tradeIn.patchForAdmin(user, id, dto);
  }
}
