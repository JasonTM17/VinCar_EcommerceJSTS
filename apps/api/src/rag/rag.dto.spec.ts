import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ConsultQuestionDto } from './rag.dto';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function transform(payload: unknown) {
  return pipe.transform(payload, { type: 'body', metatype: ConsultQuestionDto as never });
}

describe('ConsultQuestionDto', () => {
  it('accepts an optional bounded orderId alongside a valid question', async () => {
    await expect(
      transform({ question: '  Vì sao đơn này   đang chờ cọc? ', orderId: 'order_AB-12' }),
    ).resolves.toMatchObject({ question: 'Vì sao đơn này đang chờ cọc?', orderId: 'order_AB-12' });
    await expect(transform({ question: 'Đơn của tôi thế nào?' })).resolves.toMatchObject({
      question: 'Đơn của tôi thế nào?',
    });
  });

  it('accepts a 1 and 80 character orderId (pattern boundary)', async () => {
    await expect(transform({ question: 'Đơn?', orderId: 'a' })).resolves.toMatchObject({ orderId: 'a' });
    await expect(transform({ question: 'Đơn?', orderId: 'A'.repeat(80) })).resolves.toMatchObject({
      orderId: 'A'.repeat(80),
    });
  });

  it.each([
    '',
    ' ',
    ' order-1',
    'order 1',
    'order/1',
    'order!',
    'a'.repeat(81),
    'cuid😀',
  ])('rejects invalid orderId %j with a 400 validation error', async (orderId) => {
    await expect(transform({ question: 'Xem đơn này', orderId })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a non-string orderId', async () => {
    await expect(transform({ question: 'Xem đơn này', orderId: 123 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(transform({ question: 'Xem đơn này', orderId: { id: 'order-1' } })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('keeps the existing question validation (blank, too long, forged field)', async () => {
    await expect(transform({ question: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(transform({ question: 'a'.repeat(801) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      transform({ question: 'Đơn của tôi?', orderId: 'order-1', userId: 'someone-else' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
