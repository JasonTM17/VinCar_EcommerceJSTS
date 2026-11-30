import { Controller, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PaymentsService } from './payments.service';

@Controller('payments')
export class PaymentsCheckoutController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':id/mock-pay')
  @UseGuards(AuthGuard)
  mockPay(@CurrentUser() user: { sub: string }, @Param('id') paymentId: string) {
    return this.payments.completeMockPayment(user.sub, paymentId);
  }
}
