import { Controller, Get, Optional } from '@nestjs/common';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  /**
   * Liveness-only probe for Render's platform health check. Must never touch
   * Postgres or Redis: platform probes run every few seconds while the
   * instance is awake, and querying Neon here would defeat its 5-minute
   * scale-to-zero idle window (huge CU-hour burn on the free plan).
   */
  @Get('live')
  live() {
    return { status: 'ok', mode: 'live', time: new Date().toISOString() };
  }

  /** Deep readiness check for manual/ops monitoring (queries Postgres + Redis). */
  @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT 1`;
    const redis = !this.redis || !this.redis.enabled ? 'disabled' : (await this.redis.ping()) ? 'up' : 'down';
    return { status: 'ok', db: 'up', redis, time: new Date().toISOString() };
  }
}
