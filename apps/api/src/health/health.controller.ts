import { Controller, Get, Optional } from '@nestjs/common';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT 1`;
    const redis = !this.redis || !this.redis.enabled ? 'disabled' : (await this.redis.ping()) ? 'up' : 'down';
    return { status: 'ok', db: 'up', redis, time: new Date().toISOString() };
  }
}
