import { Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListSellingServiceBookingsQueryDto, ServiceBookingDealerScopeQueryDto } from './dto';
import { ServiceBookingService } from './service-booking.service';
import type { AuthUser } from './service-booking.service';

@Controller('selling/service-bookings')
@UseGuards(AuthGuard)
export class SellingServiceBookingController {
  constructor(private readonly serviceBookings: ServiceBookingService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListSellingServiceBookingsQueryDto) {
    return this.serviceBookings.listForDealer(user, query.dealerId, query.status);
  }

  @Patch(':id/confirm')
  confirm(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: ServiceBookingDealerScopeQueryDto) {
    return this.serviceBookings.confirm(user, id, query.dealerId);
  }

  @Patch(':id/start')
  start(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: ServiceBookingDealerScopeQueryDto) {
    return this.serviceBookings.start(user, id, query.dealerId);
  }

  @Patch(':id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: ServiceBookingDealerScopeQueryDto) {
    return this.serviceBookings.complete(user, id, query.dealerId);
  }
}
