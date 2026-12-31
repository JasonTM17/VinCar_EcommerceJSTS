import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { PROFILE_ERRORS, ProfileController, parseDateOfBirthInput } from './profile.controller';

function makeController() {
  const findUniqueOrThrow = jest.fn();
  const update = jest.fn();
  const prisma = { user: { findUniqueOrThrow, update } } as unknown as PrismaService;
  return { controller: new ProfileController(prisma), findUniqueOrThrow, update };
}

describe('ProfileController', () => {
  it('requires AuthGuard on both profile handlers', () => {
    for (const handler of [ProfileController.prototype.get, ProfileController.prototype.update]) {
      const guards = (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
      expect(guards).toContain(AuthGuard);
    }
  });

  it('stores a valid date-only birthday at UTC midnight and formats it back as YYYY-MM-DD', async () => {
    const { controller, findUniqueOrThrow, update } = makeController();
    findUniqueOrThrow.mockResolvedValue({
      name: 'Ann',
      email: 'ann@example.com',
      dateOfBirth: new Date('1995-06-15T00:00:00.000Z'),
    });
    await expect(controller.get({ sub: 'u1' })).resolves.toEqual({
      name: 'Ann',
      email: 'ann@example.com',
      dateOfBirth: '1995-06-15',
    });

    update.mockResolvedValue({
      name: 'Ann',
      email: 'ann@example.com',
      dateOfBirth: new Date('1995-06-15T00:00:00.000Z'),
    });
    await expect(controller.update({ sub: 'u1' }, { dateOfBirth: '1995-06-15' })).resolves.toEqual({
      name: 'Ann',
      email: 'ann@example.com',
      dateOfBirth: '1995-06-15',
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { dateOfBirth: new Date('1995-06-15T00:00:00.000Z') },
      select: { name: true, email: true, dateOfBirth: true },
    });

    update.mockResolvedValue({ name: 'Ann', email: 'ann@example.com', dateOfBirth: null });
    await expect(controller.update({ sub: 'u1' }, { dateOfBirth: null })).resolves.toEqual({
      name: 'Ann',
      email: 'ann@example.com',
      dateOfBirth: null,
    });
    expect(update).toHaveBeenLastCalledWith({
      where: { id: 'u1' },
      data: { dateOfBirth: null },
      select: { name: true, email: true, dateOfBirth: true },
    });
  });

  it.each([
    null,
    [],
    {},
    { dateOfBirth: undefined },
    { dateOfBirth: '15/06/1995' },
    { dateOfBirth: '1995-02-30' },
    { dateOfBirth: '1995-13-01' },
    { dateOfBirth: 19950615 },
    { dateOfBirth: '1899-12-31' },
    { dateOfBirth: '2999-01-01' },
    { dateOfBirth: '1995-06-15', extra: true },
  ])('rejects invalid birthday input %j with the machine-prefixed error', (input) => {
    expect(() => parseDateOfBirthInput(input, new Date('2027-01-01T00:00:00.000Z'))).toThrow(BadRequestException);
    expect(() => parseDateOfBirthInput(input, new Date('2027-01-01T00:00:00.000Z'))).toThrow(
      PROFILE_ERRORS.birthdayInvalid,
    );
  });

  it('accepts today in Vietnam time and rejects tomorrow', () => {
    // 2026-12-31 18:00 UTC is already 2027-01-01 01:00 in Vietnam.
    const now = new Date('2026-12-31T18:00:00.000Z');
    expect(parseDateOfBirthInput({ dateOfBirth: '2027-01-01' }, now)).toEqual(new Date('2027-01-01T00:00:00.000Z'));
    expect(() => parseDateOfBirthInput({ dateOfBirth: '2027-01-02' }, now)).toThrow(BadRequestException);
  });
});
