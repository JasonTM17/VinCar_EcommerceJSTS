import {
  DEFAULT_MAINTENANCE_IDLE_SKIP_MS,
  isMaintenanceIdle,
  markRequestActivity,
  requestActivityIdleSkipMs,
  resetRequestActivityForTests,
} from './request-activity';

describe('request activity gate', () => {
  beforeEach(() => resetRequestActivityForTests());

  it('starts idle until the first real request is marked', () => {
    expect(isMaintenanceIdle(1_000)).toBe(true);
    markRequestActivity(1_000);
    expect(isMaintenanceIdle(1_001)).toBe(false);
  });

  it('becomes idle once the traffic timestamp is older than the idle window', () => {
    markRequestActivity(10_000);
    expect(isMaintenanceIdle(10_000 + DEFAULT_MAINTENANCE_IDLE_SKIP_MS - 1)).toBe(false);
    expect(isMaintenanceIdle(10_000 + DEFAULT_MAINTENANCE_IDLE_SKIP_MS)).toBe(true);
  });

  it('clamps MAINTENANCE_IDLE_SKIP_MS and ignores junk values', () => {
    expect(requestActivityIdleSkipMs({} as NodeJS.ProcessEnv)).toBe(DEFAULT_MAINTENANCE_IDLE_SKIP_MS);
    expect(requestActivityIdleSkipMs({ MAINTENANCE_IDLE_SKIP_MS: 'abc' } as NodeJS.ProcessEnv)).toBe(
      DEFAULT_MAINTENANCE_IDLE_SKIP_MS,
    );
    expect(requestActivityIdleSkipMs({ MAINTENANCE_IDLE_SKIP_MS: '1000' } as NodeJS.ProcessEnv)).toBe(60_000);
    expect(requestActivityIdleSkipMs({ MAINTENANCE_IDLE_SKIP_MS: '99999999' } as NodeJS.ProcessEnv)).toBe(3_600_000);
    expect(requestActivityIdleSkipMs({ MAINTENANCE_IDLE_SKIP_MS: '300000' } as NodeJS.ProcessEnv)).toBe(300_000);
  });
});
