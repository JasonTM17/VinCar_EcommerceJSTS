import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { JoinWaitlistDto, UpdateWaitlistStatusDto } from './engagement.dto';
import { WAITLIST_ERRORS } from './waitlist.constants';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function transform(payload: unknown, metatype: unknown, type: 'body' | 'query' = 'body') {
  return pipe.transform(payload, { type, metatype: metatype as never });
}

async function expectBad(payload: unknown, metatype: unknown) {
  const error: unknown = await transform(payload, metatype).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  return error as BadRequestException;
}

describe('JoinWaitlistDto validation', () => {
  it('normalizes email (trim/lowercase), trims name and accepts optional trimId', async () => {
    const dto = (await transform(
      { email: '  Customer@Example.COM ', name: '  Nguyễn Văn An  ', modelId: 'model_01', trimId: 'trim-01' },
      JoinWaitlistDto,
    )) as JoinWaitlistDto;
    expect(dto).toBeInstanceOf(JoinWaitlistDto);
    expect(dto).toEqual({ email: 'customer@example.com', name: 'Nguyễn Văn An', modelId: 'model_01', trimId: 'trim-01' });
  });

  it('accepts a minimal payload without name/trimId', async () => {
    await expect(transform({ email: 'a@b.co', modelId: 'm1' }, JoinWaitlistDto)).resolves.toBeInstanceOf(JoinWaitlistDto);
  });

  it.each([
    { payload: { email: 'not-an-email', modelId: 'm1' }, code: 'WAITLIST_EMAIL_INVALID' },
    { payload: { modelId: 'm1' }, code: 'WAITLIST_EMAIL_INVALID' },
    { payload: { email: `a@b.co`, modelId: 'm1', name: '   ' }, code: 'WAITLIST_NAME_INVALID' },
    { payload: { email: 'a@b.co', modelId: 'm1', name: 'n'.repeat(121) }, code: 'WAITLIST_NAME_INVALID' },
    { payload: { email: 'a@b.co' }, code: 'WAITLIST_MODEL_ID_INVALID' },
    { payload: { email: 'a@b.co', modelId: '../bad' }, code: 'WAITLIST_MODEL_ID_INVALID' },
    { payload: { email: 'a@b.co', modelId: 'm1', trimId: 'bad trim' }, code: 'WAITLIST_TRIM_ID_INVALID' },
    { payload: { email: `${'a'.repeat(315)}@b.co`, modelId: 'm1' }, code: 'WAITLIST_EMAIL_INVALID' },
  ])('rejects invalid payload $payload with machine-prefixed $code', async ({ payload, code }) => {
    const error = await expectBad(payload, JoinWaitlistDto);
    expect(JSON.stringify(error.getResponse())).toContain(code);
  });

  it('rejects explicit null optional fields and unknown properties', async () => {
    const nullName = await expectBad({ email: 'a@b.co', modelId: 'm1', name: null }, JoinWaitlistDto);
    expect(JSON.stringify(nullName.getResponse())).toContain('WAITLIST_NAME_INVALID');
    const nullTrim = await expectBad({ email: 'a@b.co', modelId: 'm1', trimId: null }, JoinWaitlistDto);
    expect(JSON.stringify(nullTrim.getResponse())).toContain('WAITLIST_TRIM_ID_INVALID');
    const extra = await expectBad({ email: 'a@b.co', modelId: 'm1', userId: 'forged' }, JoinWaitlistDto);
    expect(JSON.stringify(extra.getResponse())).toMatch(/userId/);
  });
});

describe('UpdateWaitlistStatusDto validation', () => {
  it.each(['WAITING', 'FULFILLED', 'CANCELLED'])('accepts %s', async (status) => {
    const dto = (await transform({ status }, UpdateWaitlistStatusDto)) as UpdateWaitlistStatusDto;
    expect(dto.status).toBe(status);
  });

  it.each(['NOTIFIED', 'PENDING', '', null, 1])('rejects %p with WAITLIST_STATUS_INVALID', async (status) => {
    const error = await expectBad({ status }, UpdateWaitlistStatusDto);
    expect(JSON.stringify(error.getResponse())).toContain('WAITLIST_STATUS_INVALID');
    expect(WAITLIST_ERRORS.statusInvalid).toContain('WAITLIST_STATUS_INVALID');
  });
});
