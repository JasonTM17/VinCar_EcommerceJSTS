import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ValidateReferralDto } from './dto';

/** The exact pipe main.ts installs globally: DTO failures surface as a 400 Bad Request. */
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function transform(payload: unknown) {
  return pipe.transform(payload, { type: 'body', metatype: ValidateReferralDto as never });
}

async function expectBadRequest(payload: unknown) {
  const error: unknown = await transform(payload).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getStatus()).toBe(400);
  return error as BadRequestException;
}

describe('ValidateReferralDto', () => {
  it('accepts upper-case and lower-case LV-XXXXXX input', async () => {
    await expect(transform({ code: 'LV-ABC123' })).resolves.toBeInstanceOf(ValidateReferralDto);
    await expect(transform({ code: 'lv-abc123' })).resolves.toBeInstanceOf(ValidateReferralDto);
  });

  it.each(['', 'ABC123', 'LV-ABC12', 'LV-ABC1234', 'LV-ABC!23', ' LV-ABC123', 'LV-ABC123 '])(
    'rejects malformed code %j with a 400 carrying the machine-prefixed Vietnamese error',
    async (code) => {
      const error = await expectBadRequest({ code });
      expect(JSON.stringify(error.getResponse())).toContain('REFERRAL_CODE_FORMAT_INVALID');
      expect(JSON.stringify(error.getResponse())).toContain('Mã giới thiệu');
    },
  );

  it('rejects non-string and missing code values at the trust boundary', async () => {
    await expectBadRequest({});
    await expectBadRequest({ code: 123456 });
    await expectBadRequest({ code: null });
  });
});
