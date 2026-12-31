import { Controller, Get, Header, NotFoundException, Param, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { selectRelatedVehicles } from './related-vehicles';
import { serializeVehicle } from './serialize-vehicle';

/** Related-vehicle candidates: bounded pool, newest first — the storefront list ordering. */
const RELATED_CANDIDATE_LIMIT = 100;

type ReviewSummary = {
  modelId: string;
  averageRating: number;
  count: number;
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
};

type CatalogListResponse = {
  data: ReturnType<typeof serializeVehicle>[];
  meta: { page: number; limit: number; total: number; pages: number };
  reviewSummaries?: ReviewSummary[];
};

@Controller('vehicles')
export class CatalogController {
  constructor(private readonly prisma: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  async list(
    @Query('category') category?: string,
    @Query('q') q?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '12',
    @Query('includeReviewSummary') includeReviewSummary?: string,
  ): Promise<CatalogListResponse> {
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
    const response: CatalogListResponse = {
      data: items.map(serializeVehicle),
      meta: { page: p, limit: l, total, pages: Math.ceil(total / l) },
    };
    if (includeReviewSummary !== '1') return response;
    return { ...response, reviewSummaries: await this.reviewSummariesFor(items.map((item) => item.id)) };
  }

  /**
   * Additive review summaries for the current page's vehicle ids. Runs one
   * bounded grouped query over PUBLISHED reviews on PUBLISHED models (same
   * shape/semantics as ReviewsService.modelSummaries); zero-review models are
   * omitted and a summary failure never fails the vehicle list.
   */
  private async reviewSummariesFor(modelIds: string[]): Promise<ReviewSummary[]> {
    if (modelIds.length === 0) return [];
    try {
      const groups = await this.prisma.vehicleReview.groupBy({
        by: ['vehicleModelId', 'rating'],
        where: {
          status: 'PUBLISHED',
          vehicleModelId: { in: modelIds },
          vehicleModel: { status: 'PUBLISHED' },
        },
        _count: { _all: true },
      });
      const groupsByModel = new Map<string, Array<{ rating: number; _count: { _all: number } }>>();
      for (const group of groups) {
        const bucket = groupsByModel.get(group.vehicleModelId) ?? [];
        bucket.push({ rating: group.rating, _count: group._count });
        groupsByModel.set(group.vehicleModelId, bucket);
      }
      const summaries: ReviewSummary[] = [];
      for (const modelId of modelIds) {
        const modelGroups = groupsByModel.get(modelId);
        if (!modelGroups) continue;
        const distribution: Record<'1' | '2' | '3' | '4' | '5', number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        let count = 0;
        let ratingSum = 0;
        for (const group of modelGroups) {
          if (!Number.isInteger(group.rating) || group.rating < 1 || group.rating > 5) continue;
          const bucket = String(group.rating) as keyof typeof distribution;
          distribution[bucket] += group._count._all;
          count += group._count._all;
          ratingSum += group.rating * group._count._all;
        }
        if (count === 0) continue;
        summaries.push({ modelId, averageRating: ratingSum / count, count, distribution });
      }
      return summaries;
    } catch {
      return [];
    }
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
