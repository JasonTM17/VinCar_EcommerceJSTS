import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { validate } from 'class-validator';

import { CreateTradeInRequestDto, ListTradeInRequestsQueryDto, PatchTradeInRequestDto } from './dto';
import { AdminTradeInController } from './trade-in-admin.controller';
import { SellingTradeInController } from './trade-in-selling.controller';
import { TradeInController } from './trade-in.controller';
import {
  TRADE_IN_ERRORS,
  TRADE_IN_MAX_MILEAGE_KM,
  TRADE_IN_MAX_PHOTOS,
  TRADE_IN_MAX_VEHICLE_YEAR,
  TRADE_IN_MIN_VEHICLE_YEAR,
} from './trade-in.constants';
import { TradeInService } from './trade-in.service';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

const validCreatePayload = {
  brand: 'Toyota',
  model: 'Vios G',
  year: 2020,
  mileageKm: 45_200,
  plate: '30A-123.45',
  conditionNotes: 'Xe bảo dưỡng định kỳ, không tai nạn, nội thất còn tốt.',
  photos: ['https://cdn.example.vn/trade-in/front.webp', 'https://cdn.example.vn/trade-in/interior.webp'],
  dealerId: 'dealer-hcm',
};

function transform(payload: unknown, metatype: unknown) {
  return pipe.transform(payload, { type: 'body', metatype: metatype as never });
}

async function expectBadRequest(payload: unknown, metatype: unknown) {
  const error: unknown = await transform(payload, metatype).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getStatus()).toBe(400);
  return error as BadRequestException;
}

describe('CreateTradeInRequestDto validation', () => {
  it('accepts a complete valid payload and normalizes trimming/plate casing', async () => {
    const transformed = (await transform(
      {
        ...validCreatePayload,
        brand: ' Toyota ',
        model: ' Vios G ',
        plate: ' 30a-123.45 ',
        conditionNotes: ' Xe một chủ từ đầu. ',
      },
      CreateTradeInRequestDto,
    )) as CreateTradeInRequestDto;

    expect(transformed).toBeInstanceOf(CreateTradeInRequestDto);
    expect(transformed.brand).toBe('Toyota');
    expect(transformed.model).toBe('Vios G');
    expect(transformed.plate).toBe('30A-123.45');
    expect(transformed.conditionNotes).toBe('Xe một chủ từ đầu.');
  });

  it('accepts the minimal required payload with photos omitted', async () => {
    await expect(
      transform({ brand: 'Honda', model: 'City', year: 2019, mileageKm: 0 }, CreateTradeInRequestDto),
    ).resolves.toBeInstanceOf(CreateTradeInRequestDto);
  });

  it.each(['brand', 'model', 'year', 'mileageKm'])('rejects missing required field %s', async (field) => {
    const payload: Record<string, unknown> = { ...validCreatePayload };
    delete payload[field];
    await expectBadRequest(payload, CreateTradeInRequestDto);
  });

  it(`accepts year edges ${TRADE_IN_MIN_VEHICLE_YEAR} and the current+1 model year`, async () => {
    for (const year of [TRADE_IN_MIN_VEHICLE_YEAR, TRADE_IN_MAX_VEHICLE_YEAR]) {
      await expect(transform({ ...validCreatePayload, year }, CreateTradeInRequestDto)).resolves.toBeInstanceOf(CreateTradeInRequestDto);
    }
  });

  it.each([TRADE_IN_MIN_VEHICLE_YEAR - 1, TRADE_IN_MAX_VEHICLE_YEAR + 1, 2020.5, Number.NaN])(
    'rejects insane or non-integer year %s',
    async (year) => {
      await expectBadRequest({ ...validCreatePayload, year }, CreateTradeInRequestDto);
    },
  );

  it(`accepts mileage edges 0 and ${TRADE_IN_MAX_MILEAGE_KM}`, async () => {
    for (const mileageKm of [0, TRADE_IN_MAX_MILEAGE_KM]) {
      await expect(transform({ ...validCreatePayload, mileageKm }, CreateTradeInRequestDto)).resolves.toBeInstanceOf(CreateTradeInRequestDto);
    }
  });

  it.each([-1, TRADE_IN_MAX_MILEAGE_KM + 1, 10.5, Number.NaN])('rejects invalid mileage %s', async (mileageKm) => {
    await expectBadRequest({ ...validCreatePayload, mileageKm }, CreateTradeInRequestDto);
  });

  it.each([
    ['brand', 81],
    ['model', 101],
    ['plate', 21],
    ['conditionNotes', 1001],
    ['dealerId', 65],
  ])('rejects an oversize %s', async (field, length) => {
    await expectBadRequest({ ...validCreatePayload, [field]: 'x'.repeat(length) }, CreateTradeInRequestDto);
  });

  it.each(['***', '12', '30A_12345'])('rejects malformed plate %s', async (plate) => {
    await expectBadRequest({ ...validCreatePayload, plate }, CreateTradeInRequestDto);
  });

  it('rejects empty optional strings after trimming instead of storing blank noise', async () => {
    await expectBadRequest({ ...validCreatePayload, plate: '   ' }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, conditionNotes: '   ' }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, dealerId: '   ' }, CreateTradeInRequestDto);
  });

  it('rejects explicit null for optional scalar fields at the trust boundary', async () => {
    await expectBadRequest({ ...validCreatePayload, plate: null }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, conditionNotes: null }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, dealerId: null }, CreateTradeInRequestDto);
  });

  it(`accepts exactly ${TRADE_IN_MAX_PHOTOS} photo URLs and trims them`, async () => {
    const photos = Array.from({ length: TRADE_IN_MAX_PHOTOS }, (_, index) => ` https://cdn.example.vn/trade-in/${index}.webp `);
    const transformed = (await transform({ ...validCreatePayload, photos }, CreateTradeInRequestDto)) as CreateTradeInRequestDto;
    expect(transformed.photos).toHaveLength(TRADE_IN_MAX_PHOTOS);
    expect(transformed.photos?.[0]).toBe('https://cdn.example.vn/trade-in/0.webp');
  });

  it('rejects too many, duplicate, non-string, overlong, or non-http(s) photo values', async () => {
    const tooMany = Array.from({ length: TRADE_IN_MAX_PHOTOS + 1 }, (_, index) => `https://cdn.example.vn/${index}.webp`);
    await expectBadRequest({ ...validCreatePayload, photos: tooMany }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, photos: [validCreatePayload.photos[0], validCreatePayload.photos[0]] }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, photos: [42] }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, photos: [`https://cdn.example.vn/${'x'.repeat(2048)}`] }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, photos: ['ftp://cdn.example.vn/car.webp'] }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, photos: ['javascript:alert(1)'] }, CreateTradeInRequestDto);
    await expectBadRequest({ ...validCreatePayload, photos: 'https://cdn.example.vn/one.webp' }, CreateTradeInRequestDto);
  });

  it('rejects forged ownership/status/offer fields as non-whitelisted input', async () => {
    const error = await expectBadRequest(
      { ...validCreatePayload, userId: 'victim-user', status: 'ACCEPTED', offerVnd: 1 },
      CreateTradeInRequestDto,
    );
    expect(JSON.stringify(error.getResponse())).toMatch(/userId|status|offerVnd/);
  });
});

describe('PatchTradeInRequestDto validation', () => {
  it('accepts the supported staff action payload shapes at the DTO layer', async () => {
    await expect(transform({ action: 'ASSIGN_DEALER', dealerId: 'dealer-hcm' }, PatchTradeInRequestDto)).resolves.toBeInstanceOf(PatchTradeInRequestDto);
    await expect(transform({ action: 'START_REVIEW' }, PatchTradeInRequestDto)).resolves.toBeInstanceOf(PatchTradeInRequestDto);
    await expect(transform({ action: 'MAKE_OFFER', offerVnd: '150000000', offerNote: 'Xe đẹp' }, PatchTradeInRequestDto)).resolves.toBeInstanceOf(
      PatchTradeInRequestDto,
    );
    await expect(transform({ action: 'REJECT', reason: 'Xe đã quá cũ' }, PatchTradeInRequestDto)).resolves.toBeInstanceOf(PatchTradeInRequestDto);
  });

  it('preserves an offer above Number.MAX_SAFE_INTEGER as an exact decimal string', async () => {
    const exact = '9007199254740993';
    const dto = await transform({ action: 'MAKE_OFFER', offerVnd: exact }, PatchTradeInRequestDto);
    expect(dto.offerVnd).toBe(exact);
  });

  it('rejects an unknown action with the machine-prefixed Vietnamese error', async () => {
    const error = await expectBadRequest({ action: 'FORCE_ACCEPT' }, PatchTradeInRequestDto);
    expect(JSON.stringify(error.getResponse())).toContain('TRADE_IN_ACTION_INVALID');
  });

  it.each([0, -1, 1.5, Number.NaN, '0', '-1', '1.5', 'abc', '150000000 ', '9223372036854775808', '9'.repeat(20)])(
    'rejects invalid offerVnd %s with TRADE_IN_OFFER_INVALID',
    async (offerVnd) => {
      const error = await expectBadRequest({ action: 'MAKE_OFFER', offerVnd }, PatchTradeInRequestDto);
      expect(JSON.stringify(error.getResponse())).toContain('TRADE_IN_OFFER_INVALID');
    },
  );

  it('rejects explicit null for optional patch fields', async () => {
    await expectBadRequest({ action: 'MAKE_OFFER', offerVnd: '150000000', offerNote: null }, PatchTradeInRequestDto);
    await expectBadRequest({ action: 'REJECT', reason: null }, PatchTradeInRequestDto);
  });
});

describe('trade-in query DTO validation', () => {
  it('accepts canonical statuses and rejects unknown status filters', async () => {
    expect(await validate(Object.assign(new ListTradeInRequestsQueryDto(), { status: 'OFFERED' }))).toHaveLength(0);
    const errors = await validate(Object.assign(new ListTradeInRequestsQueryDto(), { status: 'DONE' }));
    expect(errors.map((error) => error.property)).toContain('status');
  });
});

describe('trade-in controllers forward the authenticated user and validated input', () => {
  const user = { sub: 'customer-1', email: 'customer@example.vn', role: 'CUSTOMER' };

  it('forwards customer create/list/cancel/accept calls', async () => {
    const service = {
      create: jest.fn().mockResolvedValue({ id: 'trade-1' }),
      listForUser: jest.fn().mockResolvedValue([]),
      cancel: jest.fn().mockResolvedValue({ status: 'CANCELLED' }),
      accept: jest.fn().mockResolvedValue({ status: 'ACCEPTED' }),
    } as unknown as TradeInService;
    const controller = new TradeInController(service);

    await controller.create(user, validCreatePayload as CreateTradeInRequestDto);
    expect(service.create).toHaveBeenCalledWith(user.sub, validCreatePayload);
    await controller.mine(user);
    expect(service.listForUser).toHaveBeenCalledWith(user.sub);
    await controller.cancel(user, 'trade-1');
    expect(service.cancel).toHaveBeenCalledWith(user.sub, 'trade-1');
    await controller.accept(user, 'trade-1');
    expect(service.accept).toHaveBeenCalledWith(user.sub, 'trade-1');
  });

  it('forwards admin list and patch calls with filters', async () => {
    const service = {
      listForAdmin: jest.fn().mockResolvedValue([]),
      patchForAdmin: jest.fn().mockResolvedValue({ status: 'REVIEWING' }),
    } as unknown as TradeInService;
    const controller = new AdminTradeInController(service);
    const admin = { sub: 'admin-1', email: 'admin@example.vn', role: 'ADMIN' };
    const patch = { action: 'START_REVIEW' } as PatchTradeInRequestDto;

    await controller.list(admin, { status: 'OFFERED', dealerId: 'dealer-hcm' });
    expect(service.listForAdmin).toHaveBeenCalledWith(admin, 'OFFERED', 'dealer-hcm', undefined, undefined);
    await controller.patch(admin, 'trade-1', patch);
    expect(service.patchForAdmin).toHaveBeenCalledWith(admin, 'trade-1', patch);
  });

  it('forwards selling list and patch calls with their dealer scope query', async () => {
    const service = {
      listForDealer: jest.fn().mockResolvedValue([]),
      patchForDealer: jest.fn().mockResolvedValue({ status: 'OFFERED' }),
    } as unknown as TradeInService;
    const controller = new SellingTradeInController(service);
    const seller = { sub: 'seller-1', email: 'seller@example.vn', role: 'SELLER' };
    const patch = { action: 'MAKE_OFFER', offerVnd: '150000000' } as PatchTradeInRequestDto;

    await controller.list(seller, { status: 'REVIEWING', dealerId: 'dealer-hcm' });
    expect(service.listForDealer).toHaveBeenCalledWith(seller, 'dealer-hcm', 'REVIEWING');
    await controller.patch(seller, 'trade-1', patch, { dealerId: 'dealer-hcm' });
    expect(service.patchForDealer).toHaveBeenCalledWith(seller, 'trade-1', patch, 'dealer-hcm');
  });
});
