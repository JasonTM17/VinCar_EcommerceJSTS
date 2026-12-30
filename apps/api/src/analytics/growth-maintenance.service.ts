import { Injectable } from '@nestjs/common';
import { clampGrowthSweepMs, growthTick } from '@autonova/outbox';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Runs the growth retention + price-watch maintenance + 24h test-drive
 * reminder sweep from the API's in-process maintenance loop as well as from
 * the standalone worker. Production renders the API service alone, so this is
 * what actually delivers price-drop alerts, test-drive reminders and prunes
 * >90-day growth sessions there.
 */
@Injectable()
export class GrowthMaintenanceService {
  private lastRun = 0;
  private readonly intervalMs = clampGrowthSweepMs(process.env.GROWTH_SWEEP_MS);

  constructor(private readonly prisma: PrismaService) {}

  /** Returns true when the sweep actually ran, false when it is not due yet. */
  async runIfDue(now = Date.now()): Promise<boolean> {
    if (now - this.lastRun < this.intervalMs) return false;
    await growthTick(this.prisma);
    this.lastRun = now;
    return true;
  }
}
