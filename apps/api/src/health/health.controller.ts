import { Controller, Get, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { analyzeMessage, normalizeText } from '../chat/chat-nlu';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', db: 'up', time: new Date().toISOString(), build: 'nlu-debug-v3-20251218' };
  }

  @Get('nlu-debug')
  async debugNlu(@Query('msg') msg: string) {
    const text = msg || 'Xe có bảo hiểm không?';
    const normalized = normalizeText(text);
    // Test with empty catalog
    const emptyResult = analyzeMessage(text, []);
    // Test with real catalog from DB
    let realResult: any = null;
    let catalogSize = 0;
    try {
      const vehicles = await this.prisma.vehicleModel.findMany({
        where: { status: 'PUBLISHED' },
        include: { brand: true, trims: { include: { colors: true } } },
      });
      catalogSize = vehicles.length;
      const catalog = vehicles.map((v) => ({
        id: v.id,
        name: v.name,
        slug: v.slug,
        category: v.category,
        seats: v.seats,
        powertrain: v.powertrain,
        brand: { name: v.brand?.name ?? '' },
        trims: v.trims.map((t) => ({
          name: t.name,
          basePriceVnd: t.basePriceVnd,
          rangeKm: t.rangeKm,
          colors: t.colors?.map((c) => ({ name: c.name, surchargeVnd: c.surchargeVnd })) ?? [],
        })),
      }));
      realResult = analyzeMessage(text, catalog);
    } catch (e) {
      realResult = { error: String(e) };
    }
    return {
      input: text,
      normalized,
      emptyCatalogIntent: emptyResult.intent,
      realCatalogIntent: realResult?.intent ?? realResult,
      catalogSize,
      build: 'nlu-debug-v4-20251218',
    };
  }
}
