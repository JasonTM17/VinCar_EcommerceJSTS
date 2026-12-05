import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { validate } from 'class-validator';

import { CreateServiceBookingDto, ListSellingServiceBookingsQueryDto, SERVICE_TYPES } from './dto';
import { SellingServiceBookingController } from './service-booking-selling.controller';
import { ServiceBookingController } from './service-booking.controller';
import { SERVICE_BOOKING_ERRORS, ServiceBookingService } from './service-booking.service';

const validPayload = {
  dealerId: 'dealer-hcm',
  slotId: 'service-slot-1',
  serviceType: 'MAINTENANCE',
  vehiclePlate: '30A-123.45',
  modelSlug: 'lv-5-suv',
  note: 'Kiểm tra phanh trước khi bảo dưỡng',
};

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function transformBody(payload: unknown, metatype: unknown) {
  return pipe.transform(payload, { type: 'body', metatype: metatype as never });
}

describe('ServiceBookingController GET /service-slots', () => {
  const listSlots = jest.fn().mockResolvedValue([]);
  const service = { listSlots } as unknown as ServiceBookingService;
  const controller = new ServiceBookingController(service);

  beforeEach(() => jest.clearAllMocks());

  it('rejects a missing dealerId with a machine-prefixed Vietnamese 400 and never queries all dealers', () => {
    let thrown: unknown;
    try {
      controller.slots(undefined);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getStatus()).toBe(400);
    expect((thrown as BadRequestException).message).toBe(SERVICE_BOOKING_ERRORS.dealerRequired);
    expect(listSlots).not.toHaveBeenCalled();
  });

  it('rejects an empty dealerId before reading slots', () => {
    expect(() => controller.slots('', '2030-01-01')).toThrow(BadRequestException);
    expect(listSlots).not.toHaveBeenCalled();
  });

  it('forwards dealerId and date to the service when dealerId is present', async () => {
    await controller.slots('dealer-hcm', '2030-01-01');
    expect(listSlots).toHaveBeenCalledWith('dealer-hcm', '2030-01-01');

    await controller.slots('dealer-danang');
    expect(listSlots).toHaveBeenCalledWith('dealer-danang', undefined);
  });
});

describe('CreateServiceBookingDto validation', () => {
  it('accepts a valid booking payload for every supported service type', async () => {
    for (const serviceType of SERVICE_TYPES) {
      expect(await validate(Object.assign(new CreateServiceBookingDto(), { ...validPayload, serviceType }))).toHaveLength(0);
    }
  });

  it.each([
    ['dealerId', 65],
    ['slotId', 65],
    ['vehiclePlate', 21],
    ['modelSlug', 81],
    ['note', 501],
  ])('rejects an oversize %s', async (field, length) => {
    const payload = { ...validPayload, [field]: 'x'.repeat(length) };
    const errors = await validate(Object.assign(new CreateServiceBookingDto(), payload));
    expect(errors.map((error) => error.property)).toContain(field);
  });

  it('rejects unsupported service types', async () => {
    const errors = await validate(Object.assign(new CreateServiceBookingDto(), { ...validPayload, serviceType: 'OIL_CHANGE' }));
    expect(errors.map((error) => error.property)).toContain('serviceType');
  });

  it.each(['30A_12345', '***', '12'])('rejects malformed vehicle plate %s', async (vehiclePlate) => {
    const errors = await validate(Object.assign(new CreateServiceBookingDto(), { ...validPayload, vehiclePlate }));
    expect(errors.map((error) => error.property)).toContain('vehiclePlate');
  });

  it.each(['LV-5-SUV', 'not a model', '-bad-slug'])('rejects malformed model slug %s', async (modelSlug) => {
    const errors = await validate(Object.assign(new CreateServiceBookingDto(), { ...validPayload, modelSlug }));
    expect(errors.map((error) => error.property)).toContain('modelSlug');
  });

  it('normalizes plate casing and model slug casing at the trust boundary', async () => {
    const transformed = (await transformBody(
      { ...validPayload, vehiclePlate: ' 30a-123.45 ', modelSlug: ' LV-5-SUV ' },
      CreateServiceBookingDto,
    )) as CreateServiceBookingDto;
    expect(transformed.vehiclePlate).toBe('30A-123.45');
    expect(transformed.modelSlug).toBe('lv-5-suv');
  });

  it('rejects a forged vin or order ownership field as non-whitelisted input', async () => {
    const error: unknown = await transformBody({ ...validPayload, vin: 'LVHMA1234567890', orderId: 'order-1' }, CreateServiceBookingDto).then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getStatus()).toBe(400);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('vin');
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('orderId');
  });
});

describe('selling service-booking controller and query validation', () => {
  it('rejects an unknown status filter before it reaches the service', async () => {
    const error: unknown = await pipe
      .transform({ dealerId: 'dealer-hcm', status: 'NO_SUCH_STATUS' }, { type: 'query', metatype: ListSellingServiceBookingsQueryDto as never })
      .then(() => null, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(BadRequestException);
  });

  it('forwards list and transition calls with their dealer scope query', async () => {
    const service = {
      listForDealer: jest.fn().mockResolvedValue([]),
      confirm: jest.fn().mockResolvedValue({ status: 'CONFIRMED' }),
      start: jest.fn().mockResolvedValue({ status: 'IN_SERVICE' }),
      complete: jest.fn().mockResolvedValue({ status: 'COMPLETED' }),
    } as unknown as ServiceBookingService;
    const controller = new SellingServiceBookingController(service);
    const user = { sub: 'seller-1', email: 'seller@example.vn', role: 'SELLER' };

    await controller.list(user, { dealerId: 'dealer-hcm', status: 'BOOKED' });
    expect(service.listForDealer).toHaveBeenCalledWith(user, 'dealer-hcm', 'BOOKED');

    await controller.confirm(user, 'booking-1', { dealerId: 'dealer-hcm' });
    expect(service.confirm).toHaveBeenCalledWith(user, 'booking-1', 'dealer-hcm');
    await controller.start(user, 'booking-1', { dealerId: 'dealer-hcm' });
    expect(service.start).toHaveBeenCalledWith(user, 'booking-1', 'dealer-hcm');
    await controller.complete(user, 'booking-1', { dealerId: 'dealer-hcm' });
    expect(service.complete).toHaveBeenCalledWith(user, 'booking-1', 'dealer-hcm');
  });
});
