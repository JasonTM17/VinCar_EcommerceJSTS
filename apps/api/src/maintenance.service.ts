import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InventoryService } from './inventory/inventory.service';
import { NotificationsService } from './notifications/notifications.service';

const DEFAULT_INTERVAL_MS = 60_000;

@Injectable()
export class MaintenanceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MaintenanceService.name);
  private timer: NodeJS.Timeout | undefined;
  private inFlight = false;

  constructor(
    private readonly inventory: InventoryService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    const enabled = process.env.MAINTENANCE_ENABLED ? process.env.MAINTENANCE_ENABLED === 'true' : process.env.NODE_ENV === 'production';
    if (!enabled) return;
    const interval = Math.max(15_000, Math.min(300_000, Number(process.env.MAINTENANCE_INTERVAL_MS ?? DEFAULT_INTERVAL_MS) || DEFAULT_INTERVAL_MS));
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      const inventory = await this.inventory.releaseExpired();
      const outbox = await this.notifications.dispatch();
      if (inventory.released > 0 || outbox.processed > 0) {
        this.logger.log(`maintenance: released=${inventory.released} outbox=${outbox.processed}`);
      }
    } catch (error) {
      this.logger.error('maintenance tick failed', error instanceof Error ? error.stack : String(error));
    } finally {
      this.inFlight = false;
    }
  }
}
