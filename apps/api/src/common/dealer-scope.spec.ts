import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { resolveDealerId } from './dealer-scope';

const SELLER = { sub: 'u-seller', role: 'SELLER' };
const MANAGER = { sub: 'u-manager', role: 'DEALER_MANAGER' };
const ADMIN = { sub: 'u-admin', role: 'ADMIN' };
const CUSTOMER = { sub: 'u-customer', role: 'CUSTOMER' };

function makePrisma(userRecord: { dealerId: string | null } | null) {
  return { user: { findUnique: jest.fn().mockResolvedValue(userRecord) } } as unknown as Pick<PrismaService, 'user'>;
}

describe('resolveDealerId', () => {
  describe('SELLER', () => {
    it('resolves the bound dealer and ignores any dealerId query', async () => {
      const prisma = makePrisma({ dealerId: 'd-own' });
      await expect(resolveDealerId(prisma, SELLER, 'd-other')).resolves.toBe('d-own');
      await expect(resolveDealerId(prisma, SELLER)).resolves.toBe('d-own');
      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: 'u-seller' }, select: { dealerId: true } });
    });

    it('fails closed when the seller has no dealer bound', async () => {
      await expect(resolveDealerId(makePrisma({ dealerId: null }), SELLER)).rejects.toThrow('Seller has no dealer bound');
      await expect(resolveDealerId(makePrisma(null), SELLER)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('DEALER_MANAGER', () => {
    it('defaults to the bound dealer when the query is absent', async () => {
      await expect(resolveDealerId(makePrisma({ dealerId: 'd-own' }), MANAGER)).resolves.toBe('d-own');
    });

    it('accepts a query naming the bound dealer', async () => {
      await expect(resolveDealerId(makePrisma({ dealerId: 'd-own' }), MANAGER, 'd-own')).resolves.toBe('d-own');
    });

    it('rejects a query naming another dealer without resolving it', async () => {
      const prisma = makePrisma({ dealerId: 'd-own' });
      await expect(resolveDealerId(prisma, MANAGER, 'd-other')).rejects.toThrow('Dealer scope mismatch');
      await expect(resolveDealerId(prisma, MANAGER, 'd-other')).rejects.toThrow(ForbiddenException);
    });

    it('fails closed when the manager is unbound, even with no query', async () => {
      await expect(resolveDealerId(makePrisma({ dealerId: null }), MANAGER)).rejects.toThrow('Dealer scope mismatch');
      await expect(resolveDealerId(makePrisma(null), MANAGER)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('ADMIN', () => {
    it('requires an explicit dealerId and never loads the user record', async () => {
      const prisma = makePrisma(null);
      await expect(resolveDealerId(prisma, ADMIN)).rejects.toThrow(BadRequestException);
      await expect(resolveDealerId(prisma, ADMIN)).rejects.toThrow('dealerId required');
      await expect(resolveDealerId(prisma, ADMIN, 'd-any')).resolves.toBe('d-any');
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('other roles', () => {
    it('rejects non-staff roles', async () => {
      await expect(resolveDealerId(makePrisma(null), CUSTOMER, 'd-any')).rejects.toThrow('Sellers only');
    });
  });
});
