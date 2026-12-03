import { BadRequestException, Controller, Headers, Post, RawBody } from '@nestjs/common';
import { PaymentsService } from './payments.service';
@Controller('webhooks/payments/mock')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}
  @Post()
  handle(@RawBody() rawBody: Buffer | undefined, @Headers('x-signature') signature = '') {
    if (!rawBody) throw new BadRequestException('Missing raw webhook body');
    return this.payments.handleWebhook(rawBody.toString('utf8'), signature);
  }
}
