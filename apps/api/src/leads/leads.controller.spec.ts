import { BadRequestException, ForbiddenException, RequestMethod, ValidationPipe } from '@nestjs/common';
import {
  GUARDS_METADATA,
  HEADERS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { AuditModule } from '../audit/audit.module';
import { AuthGuard } from '../auth/auth.guard';
import { AuthModule } from '../auth/auth.module';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { ROLES_KEY } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AdminLeadsController } from './admin-leads.controller';
import { LEAD_RATE_LIMIT, LEAD_RATE_TTL_MS } from './leads.constants';
import { CreateLeadDto, UpdateLeadDto } from './leads.dto';
import { LeadsController } from './leads.controller';
import { LeadsModule } from './leads.module';
import { LeadsService } from './leads.service';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function transform(payload: unknown, metatype: unknown, type: 'body' | 'query' = 'body') {
  return pipe.transform(payload, { type, metatype: metatype as never });
}

async function expectBad(payload: unknown, metatype: unknown): Promise<BadRequestException> {
  const error: unknown = await transform(payload, metatype).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  return error as BadRequestException;
}

const minimalPayload = { name: 'Nguyễn Văn An', phone: '0912345678', consent: true };

describe('CreateLeadDto validation', () => {
  it('normalizes all fields: trims/collapses name, phone, message, trims slug/session, lowercases email', async () => {
    const dto = (await transform(
      {
        name: '  Nguyễn   Văn An  ',
        phone: '  +84  912 345-678  ',
        email: ' Customer@Example.TEST ',
        message: '  Tôi   muốn tư vấn  ',
        modelSlug: ' vf-5 ',
        sessionId: ' sess_12345678 ',
        consent: true,
      },
      CreateLeadDto,
    )) as CreateLeadDto;

    expect(dto).toBeInstanceOf(CreateLeadDto);
    expect(dto).toEqual({
      name: 'Nguyễn Văn An',
      phone: '+84 912 345-678',
      email: 'customer@example.test',
      message: 'Tôi muốn tư vấn',
      modelSlug: 'vf-5',
      sessionId: 'sess_12345678',
      consent: true,
    });
  });

  it('strips control characters from plain text fields', async () => {
    const dto = (await transform(
      {
        name: 'Nguyễn\u0000 Văn\nAn',
        phone: '0912\n345678',
        consent: true,
      },
      CreateLeadDto,
    )) as CreateLeadDto;
    expect(dto.name).toBe('Nguyễn Văn An');
    expect(dto.phone).toBe('0912 345678');
  });

  it.each(['+84 (912) 345-678', '0912.345.678', '0912 345 678', '0912345678', '+84912345678'])(
    'accepts phone format %s',
    async (phone) => {
      const dto = (await transform({ ...minimalPayload, phone }, CreateLeadDto)) as CreateLeadDto;
      expect(dto.phone).toBe(phone);
    },
  );

  it('accepts minimal payload, optional message omitted/null/empty->null and 1000-char message', async () => {
    const minimal = (await transform(minimalPayload, CreateLeadDto)) as CreateLeadDto;
    expect(minimal).toEqual(minimalPayload);

    const blankMessage = (await transform({ ...minimalPayload, message: '   ' }, CreateLeadDto)) as CreateLeadDto;
    expect(blankMessage.message).toBeNull();

    const nullMessage = (await transform({ ...minimalPayload, message: null }, CreateLeadDto)) as CreateLeadDto;
    expect(nullMessage.message).toBeNull();

    const longMessage = (await transform({ ...minimalPayload, message: 'a'.repeat(1000) }, CreateLeadDto)) as CreateLeadDto;
    expect(longMessage.message).toHaveLength(1000);
  });

  it.each([
    { payload: { ...minimalPayload, name: undefined }, code: 'LEAD_NAME_INVALID' },
    { payload: { ...minimalPayload, name: 'A' }, code: 'LEAD_NAME_INVALID' },
    { payload: { ...minimalPayload, name: '  A  ' }, code: 'LEAD_NAME_INVALID' },
    { payload: { ...minimalPayload, name: 'n'.repeat(101) }, code: 'LEAD_NAME_INVALID' },
    { payload: { ...minimalPayload, name: null }, code: 'LEAD_NAME_INVALID' },
    { payload: { ...minimalPayload, name: 123 }, code: 'LEAD_NAME_INVALID' },
    { payload: { ...minimalPayload, phone: undefined }, code: 'LEAD_PHONE_INVALID' },
    { payload: { ...minimalPayload, phone: '' }, code: 'LEAD_PHONE_INVALID' },
    { payload: { ...minimalPayload, phone: '1234567' }, code: 'LEAD_PHONE_INVALID' },
    { payload: { ...minimalPayload, phone: '1234567890123456' }, code: 'LEAD_PHONE_INVALID' },
    { payload: { ...minimalPayload, phone: '0912 abc 3456' }, code: 'LEAD_PHONE_INVALID' },
    { payload: { ...minimalPayload, phone: '1'.repeat(31) }, code: 'LEAD_PHONE_INVALID' },
    { payload: { ...minimalPayload, phone: 912345678 }, code: 'LEAD_PHONE_INVALID' },
    { payload: { ...minimalPayload, email: 'not-an-email' }, code: 'LEAD_EMAIL_INVALID' },
    { payload: { ...minimalPayload, email: null }, code: 'LEAD_EMAIL_INVALID' },
    { payload: { ...minimalPayload, email: 123 }, code: 'LEAD_EMAIL_INVALID' },
    { payload: { ...minimalPayload, email: `${'a'.repeat(320)}@b.co` }, code: 'LEAD_EMAIL_INVALID' },
    { payload: { ...minimalPayload, message: 'm'.repeat(1001) }, code: 'LEAD_MESSAGE_INVALID' },
    { payload: { ...minimalPayload, message: 123 }, code: 'LEAD_MESSAGE_INVALID' },
    { payload: { ...minimalPayload, modelSlug: 'VF-5' }, code: 'LEAD_MODEL_INVALID' },
    { payload: { ...minimalPayload, modelSlug: 'bad slug' }, code: 'LEAD_MODEL_INVALID' },
    { payload: { ...minimalPayload, modelSlug: '' }, code: 'LEAD_MODEL_INVALID' },
    { payload: { ...minimalPayload, modelSlug: null }, code: 'LEAD_MODEL_INVALID' },
    { payload: { ...minimalPayload, modelSlug: 123 }, code: 'LEAD_MODEL_INVALID' },
    { payload: { ...minimalPayload, sessionId: 'short' }, code: 'LEAD_SESSION_INVALID' },
    { payload: { ...minimalPayload, sessionId: 'bad session' }, code: 'LEAD_SESSION_INVALID' },
    { payload: { ...minimalPayload, sessionId: null }, code: 'LEAD_SESSION_INVALID' },
    { payload: { ...minimalPayload, sessionId: 123 }, code: 'LEAD_SESSION_INVALID' },
    { payload: { name: minimalPayload.name, phone: minimalPayload.phone }, code: 'LEAD_CONSENT_REQUIRED' },
    { payload: { ...minimalPayload, consent: false }, code: 'LEAD_CONSENT_REQUIRED' },
    { payload: { ...minimalPayload, consent: 'true' }, code: 'LEAD_CONSENT_REQUIRED' },
    { payload: { ...minimalPayload, consent: 1 }, code: 'LEAD_CONSENT_REQUIRED' },
    { payload: { ...minimalPayload, consent: null }, code: 'LEAD_CONSENT_REQUIRED' },
  ])('rejects invalid payload with machine-prefixed $code', async ({ payload, code }) => {
    const error = await expectBad(payload, CreateLeadDto);
    expect(JSON.stringify(error.getResponse())).toContain(code);
  });

  it('rejects a non-true consent string with the Vietnamese consent message', async () => {
    const error = await expectBad({ ...minimalPayload, consent: 'true' }, CreateLeadDto);
    expect(JSON.stringify(error.getResponse())).toContain(
      'LEAD_CONSENT_REQUIRED: Bạn cần đồng ý để Lạc Việt EV liên hệ tư vấn.',
    );
  });

  it('rejects unknown/forbidden fields such as client-supplied status or userId', async () => {
    const extraUser = await expectBad({ ...minimalPayload, userId: 'forged' }, CreateLeadDto);
    expect(JSON.stringify(extraUser.getResponse())).toMatch(/userId/);
    const extraStatus = await expectBad({ ...minimalPayload, status: 'QUALIFIED' }, CreateLeadDto);
    expect(JSON.stringify(extraStatus.getResponse())).toMatch(/status/);
  });
});

describe('UpdateLeadDto validation', () => {
  it('normalizes status, multiline note and dealerId', async () => {
    const dto = (await transform(
      { status: 'CONTACTED', note: '  Gọi   lại\r\n\r\n\r\nlần 2  ', dealerId: ' dealer-1 ' },
      UpdateLeadDto,
    )) as UpdateLeadDto;
    expect(dto).toEqual({ status: 'CONTACTED', note: 'Gọi lại\n\nlần 2', dealerId: 'dealer-1' });
  });

  it('accepts empty/null note and dealerId as explicit clear values', async () => {
    const clearNote = (await transform({ note: '' }, UpdateLeadDto)) as UpdateLeadDto;
    expect(clearNote.note).toBeNull();
    const clearNoteNull = (await transform({ note: null }, UpdateLeadDto)) as UpdateLeadDto;
    expect(clearNoteNull.note).toBeNull();
    const clearDealer = (await transform({ dealerId: '' }, UpdateLeadDto)) as UpdateLeadDto;
    expect(clearDealer.dealerId).toBeNull();
    const clearDealerNull = (await transform({ dealerId: null }, UpdateLeadDto)) as UpdateLeadDto;
    expect(clearDealerNull.dealerId).toBeNull();
  });

  it.each([
    { payload: { status: 'PENDING' }, code: 'LEAD_STATUS_INVALID' },
    { payload: { status: 'new' }, code: 'LEAD_STATUS_INVALID' },
    { payload: { status: null }, code: 'LEAD_STATUS_INVALID' },
    { payload: { status: 1 }, code: 'LEAD_STATUS_INVALID' },
    { payload: { note: 'n'.repeat(1001) }, code: 'LEAD_NOTE_INVALID' },
    { payload: { note: 123 }, code: 'LEAD_NOTE_INVALID' },
    { payload: { dealerId: 'bad id' }, code: 'LEAD_DEALER_INVALID' },
    { payload: { dealerId: 123 }, code: 'LEAD_DEALER_INVALID' },
    { payload: { dealerId: 'd'.repeat(65) }, code: 'LEAD_DEALER_INVALID' },
  ])('rejects invalid update payload $payload with $code', async ({ payload, code }) => {
    const error = await expectBad(payload, UpdateLeadDto);
    expect(JSON.stringify(error.getResponse())).toContain(code);
  });

  it('rejects unknown fields on admin update', async () => {
    const error = await expectBad({ status: 'NEW', phone: '0912345678' }, UpdateLeadDto);
    expect(JSON.stringify(error.getResponse())).toMatch(/phone/);
  });
});

describe('LeadsController (public POST /chat/leads)', () => {
  it('delegates to LeadsService.submit with the optional user normalized to null', async () => {
    const leads = { submit: jest.fn().mockResolvedValue({ status: 'NEW', already: false }) };
    const controller = new LeadsController(leads as never);
    const dto = minimalPayload as CreateLeadDto;

    await expect(controller.create(undefined, dto)).resolves.toEqual({ status: 'NEW', already: false });
    expect(leads.submit).toHaveBeenLastCalledWith(dto, null);

    await controller.create(null, dto);
    expect(leads.submit).toHaveBeenLastCalledWith(dto, null);

    const user = { sub: 'user-1', email: 'account@example.test' };
    await controller.create(user, dto);
    expect(leads.submit).toHaveBeenLastCalledWith(dto, user);
  });

  it('exposes route, no-store cache header, OptionalAuthGuard and 10/min throttle metadata', () => {
    const handler = LeadsController.prototype.create;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    expect(String(Reflect.getMetadata(PATH_METADATA, handler))).toContain('chat/leads');
    expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Cache-Control', value: 'no-store' })]),
    );
    const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[];
    expect(guards).toContain(OptionalAuthGuard);
    expect(guards).not.toContain(AuthGuard);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(LEAD_RATE_LIMIT);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(LEAD_RATE_TTL_MS);
    expect(LEAD_RATE_LIMIT).toBe(10);
    expect(LEAD_RATE_TTL_MS).toBe(60_000);
  });
});

describe('AdminLeadsController (admin/chat-leads)', () => {
  const admin = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };
  const customer = { sub: 'c1', email: 'c@example.test', role: 'CUSTOMER' };

  it('declares class-level AuthGuard + RolesGuard + ADMIN and admin routes', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, AdminLeadsController) as unknown[];
    expect(guards).toEqual(expect.arrayContaining([AuthGuard, RolesGuard]));
    expect(Reflect.getMetadata(ROLES_KEY, AdminLeadsController)).toEqual(['ADMIN']);
    expect(String(Reflect.getMetadata(PATH_METADATA, AdminLeadsController))).toContain('admin/chat-leads');
    expect(Reflect.getMetadata(METHOD_METADATA, AdminLeadsController.prototype.list)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(METHOD_METADATA, AdminLeadsController.prototype.update)).toBe(RequestMethod.PATCH);
  });

  it('rejects non-ADMIN callers before touching the service', () => {
    const leads = { list: jest.fn(), update: jest.fn() };
    const controller = new AdminLeadsController(leads as never);

    for (const user of [customer, undefined, null, { sub: 'x', role: 'SELLER' }, { sub: 'x' }]) {
      expect(() => controller.list(user as never)).toThrow(ForbiddenException);
      expect(() => controller.update(user as never, 'lead-1', { status: 'CONTACTED' })).toThrow(ForbiddenException);
    }
    expect(leads.list).not.toHaveBeenCalled();
    expect(leads.update).not.toHaveBeenCalled();
  });

  it('forwards query filters, actor id and update dto for ADMIN', async () => {
    const leads = {
      list: jest.fn().mockResolvedValue({ data: [], meta: {}, summary: {} }),
      update: jest.fn().mockResolvedValue({ id: 'lead-1' }),
    };
    const controller = new AdminLeadsController(leads as never);

    await controller.list(admin, 'NEW', 'an', '2', '10');
    expect(leads.list).toHaveBeenCalledWith({ status: 'NEW', q: 'an', page: '2', limit: '10' });

    await controller.list(admin, undefined, undefined, undefined, undefined);
    expect(leads.list).toHaveBeenLastCalledWith({
      status: undefined,
      q: undefined,
      page: undefined,
      limit: undefined,
    });

    await controller.update(admin, 'lead-1', { status: 'CONTACTED' });
    expect(leads.update).toHaveBeenCalledWith('admin-1', 'lead-1', { status: 'CONTACTED' });
  });
});

describe('LeadsModule wiring', () => {
  it('imports AuthModule + AuditModule and registers controllers, service and OptionalAuthGuard', () => {
    expect(Reflect.getMetadata('imports', LeadsModule)).toEqual(
      expect.arrayContaining([AuthModule, AuditModule]),
    );
    expect(Reflect.getMetadata('controllers', LeadsModule)).toEqual(
      expect.arrayContaining([LeadsController, AdminLeadsController]),
    );
    expect(Reflect.getMetadata('providers', LeadsModule)).toEqual(
      expect.arrayContaining([LeadsService, OptionalAuthGuard]),
    );
  });
});
