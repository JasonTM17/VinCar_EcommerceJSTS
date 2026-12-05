import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { validate } from 'class-validator';

import { BookTestDriveDto, TestDriveController } from './test-drive.controller';

import { TestDriveService } from './test-drive.service';

describe('TestDriveController GET /test-drive-slots', () => {
  const listSlots = jest.fn().mockResolvedValue([]);
  const service = { listSlots } as unknown as TestDriveService;
  const controller = new TestDriveController(service);

  beforeEach(() => jest.clearAllMocks());

  it('rejects a missing dealerId with a 400 and never queries all dealers', () => {
    let thrown: unknown;
    try {
      controller.slots(undefined);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getStatus()).toBe(400);
    expect((thrown as BadRequestException).message).toBe('dealerId is required');
    expect(listSlots).not.toHaveBeenCalled();
  });

  it('rejects an empty dealerId with a 400', () => {
    expect(() => controller.slots('', '2030-01-01')).toThrow(BadRequestException);
    expect(listSlots).not.toHaveBeenCalled();
  });

  it('forwards dealerId and date to the service when dealerId is present', async () => {
    await controller.slots('dealer-1', '2030-01-01');
    expect(listSlots).toHaveBeenCalledWith('dealer-1', '2030-01-01');

    await controller.slots('dealer-2');
    expect(listSlots).toHaveBeenCalledWith('dealer-2', undefined);
  });
});

describe('BookTestDriveDto validation', () => {
  const validPayload = { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'lv-sport-gt' };
  const validHomePayload = {
    ...validPayload,
    deliveryMode: 'AT_HOME',
    homeAddress: 'Số 12 ngõ 34 đường Láng',
    homeWard: 'Phường Láng Thượng',
    homeDistrict: 'Quận Đống Đa',
    homeCity: 'Hà Nội',
  };

  it('accepts a valid booking payload', async () => {
    expect(await validate(Object.assign(new BookTestDriveDto(), validPayload))).toHaveLength(0);
  });

  it('accepts a valid AT_HOME payload with all address parts', async () => {
    expect(await validate(Object.assign(new BookTestDriveDto(), validHomePayload))).toHaveLength(0);
  });

  it('accepts an explicit AT_DEALER payload without any address part', async () => {
    expect(await validate(Object.assign(new BookTestDriveDto(), { ...validPayload, deliveryMode: 'AT_DEALER' }))).toHaveLength(0);
  });

  it('rejects an unknown deliveryMode at the HTTP edge', async () => {
    const payload = { ...validPayload, deliveryMode: 'BY_DRONE' };
    const errors = await validate(Object.assign(new BookTestDriveDto(), payload));
    expect(errors.map((error) => error.property)).toContain('deliveryMode');
  });

  it.each([
    ['dealerId', 65],
    ['slotId', 65],
    ['modelSlug', 81],
  ])('rejects an oversize %s', async (field, length) => {
    const payload = { ...validPayload, [field]: 'x'.repeat(length) };
    const errors = await validate(Object.assign(new BookTestDriveDto(), payload));
    expect(errors.map((error) => error.property)).toContain(field);
  });

  it.each([
    ['homeAddress', 201],
    ['homeWard', 81],
    ['homeDistrict', 81],
    ['homeCity', 81],
  ])('rejects an oversize %s', async (field, length) => {
    const payload = { ...validHomePayload, [field]: 'x'.repeat(length) };
    const errors = await validate(Object.assign(new BookTestDriveDto(), payload));
    expect(errors.map((error) => error.property)).toContain(field);
  });

  it('accepts home-address parts at exactly their caps', async () => {
    const payload = {
      ...validHomePayload,
      homeAddress: 'x'.repeat(200),
      homeWard: 'x'.repeat(80),
      homeDistrict: 'x'.repeat(80),
      homeCity: 'x'.repeat(80),
    };
    expect(await validate(Object.assign(new BookTestDriveDto(), payload))).toHaveLength(0);
  });

  it('rejects a non-string home-address part', async () => {
    const payload = { ...validHomePayload, homeCity: 42 };
    const errors = await validate(Object.assign(new BookTestDriveDto(), payload));
    expect(errors.map((error) => error.property)).toContain('homeCity');
  });

  it('trims surrounding whitespace off the address parts before validation', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
    const transformed = (await pipe.transform(
      { ...validHomePayload, homeAddress: '  Số 12 ngõ 34 đường Láng  ' },
      { type: 'body', metatype: BookTestDriveDto as never },
    )) as BookTestDriveDto;
    expect(transformed.homeAddress).toBe('Số 12 ngõ 34 đường Láng');
  });

  it('keeps rejecting the non-persisted note field as non-whitelisted input with a 400', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
    const error: unknown = await pipe
      .transform({ ...validPayload, note: 'x'.repeat(501) }, { type: 'body', metatype: BookTestDriveDto as never })
      .then(() => null, (thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getStatus()).toBe(400);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('note');
  });
});
