import 'reflect-metadata';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import { ROLES_KEY } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SALES_STRATEGY_ERRORS } from './sales-strategy.constants';
import { parseAiBriefBody, parseStrategyDays, parseStrategyQuery } from './sales-strategy.dto';
import { SalesStrategyController } from './sales-strategy.controller';
import type { SalesStrategyService } from './sales-strategy.service';

describe('SalesStrategyController', () => {
  const getStrategy = jest.fn();
  const generateAiBrief = jest.fn();
  const service = { getStrategy, generateAiBrief } as unknown as SalesStrategyService;
  const controller = new SalesStrategyController(service);

  beforeEach(() => {
    getStrategy.mockReset();
    generateAiBrief.mockReset();
  });

  it('is declaratively ADMIN-only with AuthGuard + RolesGuard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SalesStrategyController)).toEqual(
      expect.arrayContaining([AuthGuard, RolesGuard]),
    );
    expect(Reflect.getMetadata(ROLES_KEY, SalesStrategyController)).toEqual(['ADMIN']);
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER', undefined])(
    'rejects role %s on every route without touching the service',
    async (role) => {
      const user = { role };
      expect(() => controller.getStrategy(user, {})).toThrow(ForbiddenException);
      expect(() => controller.generateAiBrief(user, {})).toThrow(ForbiddenException);
      expect(() => controller.getStrategy(user, { days: 'not-a-number' })).toThrow(ForbiddenException);
      expect(getStrategy).not.toHaveBeenCalled();
      expect(generateAiBrief).not.toHaveBeenCalled();
    },
  );

  it('serves the report to ADMIN with default days and clamps out-of-range values', async () => {
    getStrategy.mockResolvedValue({ generatedAt: '2026-12-31T00:00:00.000Z' });
    const user = { role: 'ADMIN' };

    await expect(controller.getStrategy(user, {})).resolves.toEqual({ generatedAt: '2026-12-31T00:00:00.000Z' });
    expect(getStrategy).toHaveBeenLastCalledWith(180);

    await controller.getStrategy(user, { days: '90' });
    expect(getStrategy).toHaveBeenLastCalledWith(90);

    await controller.getStrategy(user, { days: '999' });
    expect(getStrategy).toHaveBeenLastCalledWith(365);

    await controller.getStrategy(user, { days: '1' });
    expect(getStrategy).toHaveBeenLastCalledWith(30);
  });

  it('serves the AI brief to ADMIN with body validation and clamping', async () => {
    generateAiBrief.mockResolvedValue({ brief: { source: 'deterministic' } });
    const user = { role: 'ADMIN' };

    await controller.generateAiBrief(user, {});
    expect(generateAiBrief).toHaveBeenLastCalledWith(180);

    await controller.generateAiBrief(user, { days: 60 });
    expect(generateAiBrief).toHaveBeenLastCalledWith(60);

    await controller.generateAiBrief(user, { days: 999 });
    expect(generateAiBrief).toHaveBeenLastCalledWith(365);

    await controller.generateAiBrief(user, { days: 0 });
    expect(generateAiBrief).toHaveBeenLastCalledWith(30);
  });

  it('rejects invalid GET queries with a 400 machine code before calling the service', () => {
    const user = { role: 'ADMIN' };
    for (const query of [
      { days: 'abc' },
      { days: '30.5' },
      { days: '-5' },
      { days: '' },
      { days: ['30', '60'] },
      { days: '30', extra: 'x' },
    ]) {
      try {
        controller.getStrategy(user, query as Record<string, unknown>);
        throw new Error('expected BadRequestException');
      } catch (error) {
        expect(error).toBeInstanceOf(BadRequestException);
        const message = (error as BadRequestException).message;
        expect(message).toMatch(/^SALES_STRATEGY_(DAYS|QUERY)_INVALID:/);
      }
    }
    expect(getStrategy).not.toHaveBeenCalled();
  });

  it('rejects invalid POST bodies with a 400 machine code before calling the service', () => {
    const user = { role: 'ADMIN' };
    for (const body of [
      { days: '180' },
      { days: 30.5 },
      { days: null },
      { days: 'x', extra: true },
      { extra: true },
      [],
      '180',
      { days: Number.NaN },
    ]) {
      try {
        controller.generateAiBrief(user, body);
        throw new Error('expected BadRequestException');
      } catch (error) {
        expect(error).toBeInstanceOf(BadRequestException);
        const message = (error as BadRequestException).message;
        expect(message).toMatch(/^SALES_STRATEGY_(DAYS|BODY)_INVALID:/);
      }
    }
    expect(generateAiBrief).not.toHaveBeenCalled();
  });
});

describe('sales strategy DTO parsers', () => {
  it('parses strict days query with default and clamp', () => {
    expect(parseStrategyDays(undefined)).toBe(180);
    expect(parseStrategyDays('180')).toBe(180);
    expect(parseStrategyDays('30')).toBe(30);
    expect(parseStrategyDays('365')).toBe(365);
    expect(parseStrategyDays('29')).toBe(30);
    expect(parseStrategyDays('366')).toBe(365);
    expect(parseStrategyQuery(undefined)).toBe(180);
    expect(parseStrategyQuery({})).toBe(180);
    expect(parseStrategyQuery({ days: '120' })).toBe(120);
  });

  it('uses stable machine codes for invalid query and body values', () => {
    for (const bad of ['', '  ', '1e2', '+180', '180abc', '180.0', -5, null, {}, ['180']]) {
      expect(() => parseStrategyDays(bad)).toThrow(SALES_STRATEGY_ERRORS.daysInvalid);
    }
    expect(() => parseStrategyQuery({ days: '30', foo: 'bar' })).toThrow(SALES_STRATEGY_ERRORS.queryInvalid);
    expect(() => parseAiBriefBody({ days: '180' })).toThrow(SALES_STRATEGY_ERRORS.daysInvalid);
    expect(() => parseAiBriefBody({ foo: 1 })).toThrow(SALES_STRATEGY_ERRORS.bodyInvalid);
    expect(() => parseAiBriefBody([])).toThrow(SALES_STRATEGY_ERRORS.bodyInvalid);
    expect(parseAiBriefBody(undefined)).toBe(180);
    expect(parseAiBriefBody({})).toBe(180);
    expect(parseAiBriefBody({ days: 10 })).toBe(30);
    expect(parseAiBriefBody({ days: 400 })).toBe(365);
  });
});
