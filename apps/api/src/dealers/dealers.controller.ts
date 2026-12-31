import { Controller, Get, Header, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
@Controller('dealers')
export class DealersController {
  constructor(private readonly prisma: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  list(@Query('province') province?: string) { return this.prisma.dealer.findMany({ where: { status: 'ACTIVE', ...(province ? { province } : {}) }, orderBy: { name: 'asc' }, take: 200 }); }
}
