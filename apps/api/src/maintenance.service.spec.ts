import { MaintenanceService } from './maintenance.service';
import { markRequestActivity, resetRequestActivityForTests } from './common/request-activity';
import type { GrowthMaintenanceService } from './analytics/growth-maintenance.service';
import type { InventoryService } from './inventory/inventory.service';
import type { NotificationsService } from './notifications/notifications.service';

describe('MaintenanceService', () => {
  const originalEnabled = process.env.MAINTENANCE_ENABLED;
  const originalInterval = process.env.MAINTENANCE_INTERVAL_MS;
  const originalNodeEnv = process.env.NODE_ENV;

  const originalIdleSkip = process.env.MAINTENANCE_IDLE_SKIP_MS;

  beforeEach(() => {
    jest.useFakeTimers();
    delete process.env.MAINTENANCE_ENABLED;
    delete process.env.MAINTENANCE_INTERVAL_MS;
    delete process.env.MAINTENANCE_IDLE_SKIP_MS;
    process.env.NODE_ENV = 'test';
    resetRequestActivityForTests();
    markRequestActivity(Date.now());
  });

  afterEach(() => {
    jest.useRealTimers();
    resetRequestActivityForTests();
    if (originalEnabled === undefined) delete process.env.MAINTENANCE_ENABLED;
    else process.env.MAINTENANCE_ENABLED = originalEnabled;
    if (originalInterval === undefined) delete process.env.MAINTENANCE_INTERVAL_MS;
    else process.env.MAINTENANCE_INTERVAL_MS = originalInterval;
    if (originalIdleSkip === undefined) delete process.env.MAINTENANCE_IDLE_SKIP_MS;
    else process.env.MAINTENANCE_IDLE_SKIP_MS = originalIdleSkip;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  function makeService(
    releaseExpired = jest.fn().mockResolvedValue({ expired: 0, released: 0, remaining: 0 }),
    dispatch = jest.fn().mockResolvedValue({ pending: 0, processed: 0 }),
    growth?: { runIfDue: jest.Mock },
  ) {
    const service = new MaintenanceService(
      { releaseExpired } as unknown as InventoryService,
      { dispatch } as unknown as NotificationsService,
      growth as unknown as GrowthMaintenanceService | undefined,
    );
    return { service, releaseExpired, dispatch };
  }

  it('stays disabled outside production unless MAINTENANCE_ENABLED=true', () => {
    const { service, releaseExpired, dispatch } = makeService();
    service.onModuleInit();
    jest.advanceTimersByTime(120_000);
    expect(releaseExpired).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });

  it('clamps interval to 15s..300s and stops ticking after onModuleDestroy', async () => {
    process.env.MAINTENANCE_ENABLED = 'true';
    process.env.MAINTENANCE_INTERVAL_MS = '1000'; // below 15s -> clamped to 15s
    const { service, releaseExpired, dispatch } = makeService();
    service.onModuleInit();

    await jest.advanceTimersByTimeAsync(14_999);
    expect(releaseExpired).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(releaseExpired).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);

    service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(releaseExpired).toHaveBeenCalledTimes(1);
  });

  it('prevents overlapping ticks and swallows transient errors', async () => {
    process.env.MAINTENANCE_ENABLED = 'true';
    process.env.MAINTENANCE_INTERVAL_MS = '15000';
    let releaseFirst!: () => void;
    const releaseExpired = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseFirst = () => resolve({ expired: 0, released: 0, remaining: 0 });
          }),
      )
      .mockRejectedValueOnce(new Error('db blip'));
    const dispatch = jest.fn().mockResolvedValue({ pending: 0, processed: 0 });
    const { service } = makeService(releaseExpired, dispatch);
    const errorSpy = jest
      .spyOn((service as unknown as { logger: { error: (msg: string, trace?: string) => void } }).logger, 'error')
      .mockImplementation(() => undefined);

    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(15_000);
    await jest.advanceTimersByTimeAsync(15_000); // first still running -> skipped
    expect(releaseExpired).toHaveBeenCalledTimes(1);

    releaseFirst();
    await Promise.resolve();
    await Promise.resolve();

    await jest.advanceTimersByTimeAsync(15_000); // second tick fails -> swallowed
    expect(releaseExpired).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledWith('maintenance tick failed', expect.stringContaining('db blip'));
    service.onModuleDestroy();
  });

  it('runs the growth/price sweep when due in the embedded production loop', async () => {
    process.env.MAINTENANCE_ENABLED = 'true';
    process.env.MAINTENANCE_INTERVAL_MS = '60000';
    const runIfDue = jest.fn().mockResolvedValue(true);
    const { service } = makeService(undefined, undefined, { runIfDue });
    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(runIfDue).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
  });

  it('skips DB work once real traffic stops and resumes on the next marked request', async () => {
    process.env.MAINTENANCE_ENABLED = 'true';
    process.env.MAINTENANCE_INTERVAL_MS = '60000';
    const { service, releaseExpired, dispatch } = makeService();
    service.onModuleInit();

    // At 60s traffic is still recent (<=120s): tick performs DB work.
    await jest.advanceTimersByTimeAsync(60_000);
    expect(releaseExpired).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);

    // At 120s with no new real traffic the tick is skipped entirely.
    await jest.advanceTimersByTimeAsync(60_000);
    expect(releaseExpired).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);

    // A real request refreshes the gate; next tick runs DB work again.
    markRequestActivity(Date.now());
    await jest.advanceTimersByTimeAsync(60_000);
    expect(releaseExpired).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });
});
