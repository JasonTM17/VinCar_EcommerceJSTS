import { BadRequestException } from '@nestjs/common';
import { PaymentsController } from './payments.controller';

describe('PaymentsController webhook raw body', () => {
  it('passes the exact received bytes to HMAC verification without JSON reserialization', () => {
    const payments = { handleWebhook: jest.fn().mockReturnValue({ ok: true }) };
    const controller = new PaymentsController(payments as never);
    const raw = '{\n  "id": "evt-1",\n  "paymentId": "pay-1"\n}';
    expect(controller.handle(Buffer.from(raw, 'utf8'), 'sig')).toEqual({ ok: true });
    expect(payments.handleWebhook).toHaveBeenCalledWith(raw, 'sig');
  });

  it('fails closed when the raw body is unavailable', () => {
    const payments = { handleWebhook: jest.fn() };
    const controller = new PaymentsController(payments as never);
    expect(() => controller.handle(undefined, 'sig')).toThrow(BadRequestException);
    expect(payments.handleWebhook).not.toHaveBeenCalled();
  });
});
