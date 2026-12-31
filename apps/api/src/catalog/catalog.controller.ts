import { Controller, Get, Header, NotFoundException, Param, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { selectRelatedVehicles } from './related-vehicles';
import { serializeVehicle } from './serialize-vehicle';

/** Related-vehicle candidates: bounded pool, newest first — the storefront list ordering. */
const RELATED_CANDIDATE_LIMIT = 100;

@Controller('vehicles')
export class CatalogController {
  constructor(private readonly prisma: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  async list(@Query('category') category?: string, @Query('q') q?: string, @Query('page') page = '1', @Query('limit') limit = '12') {
    const requestedPage = Number(page);
    const requestedLimit = Number(limit);
    const p = Number.isSafeInteger(requestedPage) ? Math.max(1, requestedPage) : 1;
    const l = Number.isSafeInteger(requestedLimit)
      ? Math.min(50, Math.max(1, requestedLimit || 12))
      : 12;
    const skip = (p - 1) * l;
    const where: Record<string, unknown> = { status: 'PUBLISHED' };
    if (category) where['category'] = category;
    if (q) where['name'] = { contains: escapeLikePattern(q), mode: 'insensitive' };
    const [items, total] = await Promise.all([
      Number.isSafeInteger(skip)
        ? this.prisma.vehicleModel.findMany({ where, include: { brand: true, trims: { include: { colors: true, options: true }, orderBy: { basePriceVnd: 'asc' } } }, skip, take: l, orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      this.prisma.vehicleModel.count({ where }),
    ]);
    return { data: items.map(serializeVehicle), meta: { page: p, limit: l, total, pages: Math.ceil(total / l) } };
  }
  @Get(':slug/related')
  async related(@Param('slug') slug: string) {
    const models = await this.prisma.vehicleModel.findMany({
      where: { status: 'PUBLISHED' },
      select: {
        slug: true,
        name: true,
        status: true,
        category: true,
        segment: true,
        trims: { select: { basePriceVnd: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: RELATED_CANDIDATE_LIMIT,
    });
    if (!models.some((model) => model.slug === slug)) throw new NotFoundException('Vehicle not found');
    return {
      data: selectRelatedVehicles(
        slug,
        models.map((model) => ({
          slug: model.slug,
          name: model.name,
          status: model.status,
          category: model.category,
          segment: model.segment,
          lowestPriceVnd: lowestTrimPrice(model.trims.map((trim) => trim.basePriceVnd)),
        })),
      ),
    };
  }

  @Get(':slug')
  async detail(@Param('slug') slug: string) {
    const v = await this.prisma.vehicleModel.findUnique({ where: { slug }, include: { brand: true, trims: { include: { colors: true, options: true }, orderBy: { basePriceVnd: 'asc' } } } });
    if (!v || v.status !== 'PUBLISHED') throw new NotFoundException('Vehicle not found');
    return serializeVehicle(v as never);
  }
}
function lowestTrimPrice(prices: bigint[]): bigint | null {
  if (prices.length === 0) return null;
  return prices.reduce((lowest, price) => (price < lowest ? price : lowest));
}

function escapeLikePattern(query: string) {
  return query.replace(/[\\%_]/g, '\\$&');
}

export { serializeVehicle };
