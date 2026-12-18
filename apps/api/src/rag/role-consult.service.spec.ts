import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { RoleConsultService } from './role-consult.service';
import { buyerConsultText, sellerConsultText } from './role-consult.copy';
import type { FeatureFlagService } from './feature-flag.service';
import type { RagIndexService } from './rag-index.service';
import type { RagLlmClient } from './rag-llm.client';
import type { SellingService } from '../selling/selling.service';

function makeService(options?: { enabled?: boolean; llm?: jest.Mock }) {
  const prisma = {
    order: {
      // First call: counts-only sample (status only). Second call: detailed
      // rows for the personalized brief. Both share one mock; the implementation
      // distinguishes by the select shape.
      findMany: jest.fn().mockImplementation((args: { select?: Record<string, unknown> }) => {
        if (args?.select?.status && Object.keys(args.select).length === 1) {
          return Promise.resolve([{ status: 'PENDING_DEPOSIT' }]);
        }
        return Promise.resolve([
          {
            status: 'DEPOSIT_PAID',
            amountVnd: 5000n,
            createdAt: new Date('2025-01-01'),
            dealer: { name: 'Lạc Việt Quận 1' },
            quote: { config: { trimId: 'trim-1' } },
          },
        ]);
      }),
      aggregate: jest.fn().mockResolvedValue({ _sum: { depositVnd: 1000n } }),
    },
    quote: {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn().mockResolvedValue([
        { config: { trimId: 'trim-1' }, totalVnd: 850000000n, expiresAt: new Date('2025-02-01') },
      ]),
    },
    testDrive: {
      count: jest.fn().mockResolvedValue(2),
      findMany: jest.fn().mockResolvedValue([
        {
          modelSlug: 'lv-5-suv',
          dealer: { name: 'Lạc Việt Quận 1' },
          slot: { date: new Date('2025-02-01'), startTime: '09:00' },
        },
      ]),
    },
    savedVehicle: {
      findMany: jest.fn().mockResolvedValue([{ model: { name: 'LV-5 SUV' } }]),
    },
    vehicleTrim: {
      findMany: jest.fn().mockResolvedValue([{ id: 'trim-1', model: { name: 'LV-5 SUV' } }]),
    },
    dealer: { findUnique: jest.fn().mockResolvedValue({ name: 'Lạc Việt Quận 1' }) },
    vehicleUnit: { count: jest.fn().mockResolvedValue(4) },
    payout: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 2000n } }) },
  };
  const flags = {
    isEnabled: jest.fn().mockResolvedValue(options?.enabled ?? true),
  } as unknown as FeatureFlagService;
  const index = { retrieve: jest.fn().mockResolvedValue([]) } as unknown as RagIndexService;
  const llm = { complete: options?.llm ?? jest.fn().mockRejectedValue(new Error('down')) } as unknown as RagLlmClient;
  const selling = {
    requireSeller: jest.fn().mockResolvedValue('d-own'),
  } as unknown as SellingService;
  const service = new RoleConsultService(prisma as never, flags, index, llm, selling);
  return { service, prisma, flags, index: index as unknown as { retrieve: jest.Mock }, selling: selling as unknown as { requireSeller: jest.Mock } };
}

describe('RoleConsultService', () => {
  it('writes buyer advice only from that account brief', () => {
    const text = buyerConsultText({
      audience: 'buyer',
      orderCount: 2,
      openOrderCount: 1,
      depositDueVnd: '47900000',
      upcomingTestDrives: 1,
      activeQuotes: 0,
      recentOrders: [],
      activeQuoteDetails: [],
      savedVehicles: [],
      upcomingTestDriveDetails: [],
    });
    expect(text).toContain('47.900.000');
    expect(text).toContain('Đơn đã tạo: 2');
    expect(text).not.toMatch(/email|số điện thoại/i);
  });

  it('renders detailed buyer brief rows for personalized consulting', () => {
    const text = buyerConsultText({
      audience: 'buyer',
      orderCount: 1,
      openOrderCount: 1,
      depositDueVnd: '0',
      upcomingTestDrives: 1,
      activeQuotes: 1,
      recentOrders: [
        { vehicleName: 'LV-5 SUV', status: 'DEPOSIT_PAID', amountVnd: '850000000', dealerName: 'Lạc Việt Quận 1' },
      ],
      activeQuoteDetails: [
        { vehicleName: 'LV-Urban C5', totalVnd: '548000000', expiresAt: '2025-02-01' },
      ],
      savedVehicles: ['LV-Sport GT'],
      upcomingTestDriveDetails: [
        { modelSlug: 'lv-5-suv', dealerName: 'Lạc Việt Quận 1', date: '2025-02-01', startTime: '09:00' },
      ],
    });
    expect(text).toContain('LV-5 SUV');
    expect(text).toContain('đã đặt cọc');
    expect(text).toContain('Lạc Việt Quận 1');
    expect(text).toContain('LV-Urban C5');
    expect(text).toContain('LV-Sport GT');
    expect(text).toContain('lv-5-suv');
    expect(text).toContain('09:00');
  });

  it('writes seller advice only from that showroom brief', () => {
    const text = sellerConsultText({
      audience: 'seller',
      dealerName: 'Lạc Việt Quận 1',
      orderCount: 3,
      openOrderCount: 1,
      gmvVnd: '900000000',
      inStockUnits: 4,
      upcomingTestDrives: 2,
      pendingPayoutVnd: '1000',
    });
    expect(text).toContain('Lạc Việt Quận 1');
    expect(text).toContain('900000000');
    expect(text).toContain('Không suy ra dữ liệu đại lý khác');
  });

  it('does not read orders or call the model when the flag is off', async () => {
    const { service, prisma, index } = makeService({ enabled: false });
    await expect(service.buyer('user-1', 'Đơn của tôi thế nào?')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.order.findMany).not.toHaveBeenCalled();
    expect(prisma.order.aggregate).not.toHaveBeenCalled();
    expect(index.retrieve).not.toHaveBeenCalled();
  });

  describe('env bootstrap default', () => {
    const ENV_KEY = 'RAG_ROLE_CONSULT_ENABLED';
    const original = process.env[ENV_KEY];

    afterEach(() => {
      if (original === undefined) delete process.env[ENV_KEY];
      else process.env[ENV_KEY] = original;
    });

    function envDefaultService() {
      const llm = jest.fn().mockResolvedValue('Trả lời.');
      const made = makeService({ llm });
      // No DB row: isEnabled falls back to the env bootstrap default.
      (made.flags as unknown as { isEnabled: jest.Mock }).isEnabled.mockImplementation(
        (_key: string, envDefault: boolean) => Promise.resolve(envDefault),
      );
      return { ...made, llm };
    }

    it.each([['unset', undefined], ['0', '0'], ['false ', 'false '], ['false', 'false']])(
      'stays disabled and never calls the provider when RAG_ROLE_CONSULT_ENABLED is %s',
      async (_label, value) => {
        if (value === undefined) delete process.env[ENV_KEY];
        else process.env[ENV_KEY] = value;
        const { service, prisma, llm, index } = envDefaultService();

        await expect(service.buyer('user-1', 'Đơn của tôi thế nào?')).rejects.toBeInstanceOf(ServiceUnavailableException);
        expect(llm).not.toHaveBeenCalled();
        expect(prisma.order.findMany).not.toHaveBeenCalled();
        expect(index.retrieve).not.toHaveBeenCalled();
      },
    );

    it('enables the consult when RAG_ROLE_CONSULT_ENABLED is exactly true', async () => {
      process.env[ENV_KEY] = 'true';
      const { service } = envDefaultService();
      const result = await service.buyer('user-1', 'Đơn của tôi thế nào?');
      expect(result.audience).toBe('buyer');
    });
  });

  it('scopes a seller consult to requireSeller and never selects a customer', async () => {
    const { service, prisma, selling } = makeService();
    const result = await service.seller({ sub: 'seller-1', email: 's@e.test', role: 'SELLER' }, 'Tồn kho thế nào?');
    expect(selling.requireSeller).toHaveBeenCalledWith(expect.objectContaining({ sub: 'seller-1' }), undefined);
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dealerId: 'd-own' },
        select: { status: true, amountVnd: true },
      }),
    );
    expect(JSON.stringify(prisma.order.findMany.mock.calls[0][0].select)).not.toMatch(/user|email|phone|name/);
    expect(result.brief.dealerName).toBe('Lạc Việt Quận 1');
    expect(result.answer).toContain('Lạc Việt Quận 1');
    expect(result.mode).toBe('extractive');
  });

  it('samples the seller orders newest-first so the brief is deterministic', async () => {
    const { service, prisma } = makeService();
    await service.seller({ sub: 'seller-1', email: 's@e.test', role: 'SELLER' }, 'Tồn kho thế nào?');
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dealerId: 'd-own' },
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  it('rejects a caller who is not allowed into a dealer before reading data', async () => {
    const { service, prisma, selling } = makeService();
    selling.requireSeller.mockRejectedValue(new ForbiddenException('Sellers only'));
    await expect(service.seller({ sub: 'c1', email: 'c@e.test', role: 'CUSTOMER' }, 'Xem đại lý khác')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('keeps the buyer reply when generation fails', async () => {
    const { service } = makeService();
    const result = await service.buyer('user-1', 'Tôi còn phải cọc bao nhiêu?');
    expect(result.brief.depositDueVnd).toBe('1000');
    expect(result.answer).toContain('1.000');
    expect(result.audience).toBe('buyer');
  });

  it('derives depositDueVnd from the server-side aggregate, never from the bounded sample', async () => {
    const { service, prisma } = makeService();
    // The slice sums to 1000n while the server-side aggregate is 47900000n —
    // an implementation reading money from the bounded slice can only produce
    // the wrong figure here, which is what makes this test fail before the fix.
    (prisma.order.findMany as jest.Mock).mockImplementation((args: { select?: Record<string, unknown> }) => {
      if (args?.select?.status && Object.keys(args.select).length === 1) {
        return Promise.resolve([
          { status: 'PENDING_DEPOSIT' },
          { status: 'DEPOSIT_PAID' },
        ]);
      }
      return Promise.resolve([]);
    });
    prisma.order.aggregate.mockResolvedValue({ _sum: { depositVnd: 47_900_000n } });

    const result = await service.buyer('user-1', 'Tôi còn phải cọc bao nhiêu?');

    expect(prisma.order.aggregate).toHaveBeenCalledWith({
      where: { userId: 'user-1', status: 'PENDING_DEPOSIT' },
      _sum: { depositVnd: true },
    });
    expect(result.brief.depositDueVnd).toBe('47900000');
    expect(result.answer).toContain('47.900.000');
  });

  it('reads a null deposit aggregate as zero instead of crashing the consult', async () => {
    const { service, prisma } = makeService();
    (prisma.order.findMany as jest.Mock).mockResolvedValue([]);
    prisma.order.aggregate.mockResolvedValue({ _sum: { depositVnd: null } });

    const result = await service.buyer('user-1', 'Tôi còn phải cọc bao nhiêu?');

    expect(result.brief.depositDueVnd).toBe('0');
  });

  it('bounds the buyer order counts sample newest-first and selects status only', async () => {
    const { service, prisma } = makeService();

    await service.buyer('user-1', 'Đơn của tôi thế nào?');

    // The counts query is the one with select: { status: true } and take: 200.
    const countsCall = (prisma.order.findMany as jest.Mock).mock.calls.find(
      ([args]) => args?.take === 200,
    );
    expect(countsCall?.[0]).toEqual({
      where: { userId: 'user-1' },
      select: { status: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  });

  it('passes detailed buyer rows to the LLM as data instead of object coercion', async () => {
    const llm = jest.fn().mockResolvedValue('Đã xem hồ sơ.');
    const { service } = makeService({ llm });

    await service.buyer('user-1', 'Tôi nên làm gì tiếp theo?');

    expect(llm).toHaveBeenCalledTimes(1);
    const prompt = llm.mock.calls[0][1] as string;
    expect(prompt).toContain('"vehicleName":"LV-5 SUV"');
    expect(prompt).toContain('"dealerName":"Lạc Việt Quận 1"');
    expect(prompt).toContain('"expiresAt":"2025-02-01"');
    expect(prompt).toContain('"startTime":"09:00"');
    expect(prompt).not.toContain('[object Object]');
  });

  it('enriches the buyer brief with order, quote, saved-vehicle and test-drive details', async () => {
    const { service } = makeService();
    const result = await service.buyer('user-1', 'Tôi nên làm gì tiếp theo?');

    expect(result.brief.recentOrders).toHaveLength(1);
    expect(result.brief.recentOrders[0].vehicleName).toBe('LV-5 SUV');
    expect(result.brief.recentOrders[0].dealerName).toBe('Lạc Việt Quận 1');
    expect(result.brief.activeQuoteDetails).toHaveLength(1);
    expect(result.brief.activeQuoteDetails[0].vehicleName).toBe('LV-5 SUV');
    expect(result.brief.savedVehicles).toContain('LV-5 SUV');
    expect(result.brief.upcomingTestDriveDetails).toHaveLength(1);
    expect(result.brief.upcomingTestDriveDetails[0].modelSlug).toBe('lv-5-suv');
  });
});
