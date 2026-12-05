import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ListNotificationsQueryDto } from './dto';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function transform(payload: unknown) {
  return pipe.transform(payload, { type: 'query', metatype: ListNotificationsQueryDto as never });
}

describe('ListNotificationsQueryDto', () => {
  it('accepts bounded numeric page and limit query values', async () => {
    await expect(transform({ page: '2', limit: '20' })).resolves.toMatchObject({ page: 2, limit: 20 });
  });

  it.each([{ page: '0' }, { limit: '0' }, { limit: '51' }, { page: '1.5' }])('rejects %j with the machine-prefixed Vietnamese pagination error', async (query) => {
    const error: unknown = await transform(query).then(() => null, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('NOTIFICATION_PAGINATION_INVALID');
  });
});
