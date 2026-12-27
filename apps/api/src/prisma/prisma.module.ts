import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Global singleton Prisma module: every feature module shares one bounded
 * connection pool per API replica instead of spawning ~30 independent clients.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
