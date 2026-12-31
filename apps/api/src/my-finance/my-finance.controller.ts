import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { MyFinanceService } from './my-finance.service';

@Controller()
@UseGuards(AuthGuard)
export class MyFinanceController {
  constructor(private readonly finance: MyFinanceService) {}

  @Get('me/finance')
  summary(@CurrentUser() user: { sub: string }, @Query('months') months?: string) {
    return this.finance.summary(user.sub, months);
  }
}
