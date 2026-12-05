import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { LoginDto, RegisterDto } from './auth.controller';

/** The exact pipe main.ts installs globally: DTO failures surface as a 400 Bad Request. */
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

type Metatype = new () => object;

function transform(payload: unknown, metatype: Metatype) {
  return pipe.transform(payload, { type: 'body', metatype: metatype as never });
}

async function expectBadRequest(payload: unknown, metatype: Metatype) {
  const error: unknown = await transform(payload, metatype).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getStatus()).toBe(400);
  return error as BadRequestException;
}

describe('auth DTO validation', () => {
  const validRegister = { email: 'ann@example.com', password: 'correct-horse', name: 'Ann' };

  it('accepts valid register and login payloads', async () => {
    await expect(transform(validRegister, RegisterDto)).resolves.toBeInstanceOf(RegisterDto);
    await expect(transform({ email: validRegister.email, password: validRegister.password }, LoginDto)).resolves.toBeInstanceOf(LoginDto);
  });

  it('rejects an oversize register name with a 400', async () => {
    const error = await expectBadRequest({ ...validRegister, name: 'x'.repeat(121) }, RegisterDto);
    expect(JSON.stringify(error.getResponse())).toContain('name');
  });

  it('rejects oversize email and password strings with a 400', async () => {
    const oversizedButWellFormedEmail = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.${'e'.repeat(60)}.com`;
    expect(oversizedButWellFormedEmail).toHaveLength(321);
    const email = await expectBadRequest({ ...validRegister, email: oversizedButWellFormedEmail }, RegisterDto);
    expect(JSON.stringify(email.getResponse())).toContain('email');

    const password = await expectBadRequest({ ...validRegister, password: `x${'y'.repeat(256)}` }, RegisterDto);
    expect(JSON.stringify(password.getResponse())).toContain('password');

    const loginPassword = await expectBadRequest({ email: validRegister.email, password: `x${'y'.repeat(256)}` }, LoginDto);
    expect(JSON.stringify(loginPassword.getResponse())).toContain('password');
  });
});
