import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';

// The pricing package ships pure ESM, which jest's CJS runtime cannot
// require; unit suites mock it per-service for the same reason. The boot
// test only verifies dependency resolution — the math is never invoked —
// so the module is stubbed with its export surface.
jest.mock('@autonova/pricing', () => ({
  calculateFinance: jest.fn(),
  calculateQuote: jest.fn(),
  ESTIMATION_DISCLAIMER_VI: 'stub',
}));

/**
 * Boot wiring smoke test. The round-2 dealer-management deploy crashed in
 * production because every unit spec constructs its controller directly, so
 * nothing ever resolved the real module graph — a missing AuthModule import
 * in DealersModule only surfaced when Nest booted on Render. `compile()`
 * performs full dependency resolution and instantiates every provider, but
 * does not fire onModuleInit hooks, so no database connection is attempted
 * and this stays a pure wiring check.
 */
describe('application module graph', () => {
  it('resolves every provider dependency across all modules', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(moduleRef).toBeDefined();
  }, 30_000);
});
