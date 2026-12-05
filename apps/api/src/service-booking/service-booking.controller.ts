import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { CreateServiceBookingDto } from './dto';
import { SERVICE_BOOKING_ERRORS, ServiceBookingService } from './service-booking.service';

@Controller()
export class ServiceBookingController {
  constructor(private readonly serviceBookings: ServiceBookingService) {}

  @Get('service-slots')
  slots(@Query('dealerId') dealerId: string | undefined, @Query('date') date?: string) {
    // Without a dealerId Prisma would list every dealer's service capacity, so fail closed.
    if (!dealerId) throw new BadRequestException(SERVICE_BOOKING_ERRORS.dealerRequired);
    return this.serviceBookings.listSlots(dealerId, date);
  }

  @Post('service-bookings')
  @UseGuards(AuthGuard)
  book(@CurrentUser() user: { sub: string }, @Body() dto: CreateServiceBookingDto) {
    return this.serviceBookings.book(user.sub, dto);
  }

  @Get('me/service-bookings')
  @UseGuards(AuthGuard)
  mine(@CurrentUser() user: { sub: string }) {
    return this.serviceBookings.listForUser(user.sub);
  }

  @Patch('service-bookings/:id/cancel')
  @UseGuards(AuthGuard)
  cancel(@CurrentUser() user: { sub: string }, @Param('id') id: string) {
    return this.serviceBookings.cancel(user.sub, id);
  }
}
