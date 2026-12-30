import { growthTick } from '@autonova/outbox';
import type { PrismaService } from '../prisma/prisma.service';
import { GrowthMaintenanceService } from './growth-maintenance.service';

jest.mock('@autonova/outbox', () => ({
  clampGrowthSweepMs: jest.fn(() => 60_000),
  growthTick: jest.fn().mockResolvedValue(undefined),
}));

describe('GrowthMaintenanceService', () => {
  beforeEach(() => {
    (growthTick as jest.Mock).mockClear();
  });

  it('runs the shared growth/price/reminder tick only when the sweep interval is due', async () => {
    const prisma = { marker: true } as unknown as PrismaService;
    const service = new GrowthMaintenanceService(prisma);

    await expect(service.runIfDue(60_000)).resolves.toBe(true);
    expect(growthTick).toHaveBeenCalledTimes(1);
    expect(growthTick).toHaveBeenCalledWith(prisma);

    await expect(service.runIfDue(119_999)).resolves.toBe(false);
    expect(growthTick).toHaveBeenCalledTimes(1);

    await expect(service.runIfDue(120_000)).resolves.toBe(true);
    expect(growthTick).toHaveBeenCalledTimes(2);
  });
});
