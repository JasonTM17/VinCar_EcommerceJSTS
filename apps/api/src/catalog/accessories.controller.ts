import { Controller, Get } from '@nestjs/common';
import { CachePublic } from '../common/response-cache';
import { PrismaService } from '../prisma/prisma.service';
import { serializeAccessoryCatalog } from './accessory-catalog';
import { TRIM_OPTION_CATEGORY_ACCESSORY } from './trim-option-categories';

@Controller('accessories')
export class AccessoriesController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Public aggregate of trim-scoped ACCESSORY options. The query stays inside
   * the catalog module and performs no pricing math; quote/order pricing remains
   * owned by the existing pricing pipeline.
   */
  @Get()
  @CachePublic(60)
  async list() {
    const models = await this.prisma.vehicleModel.findMany({
      where: {
        status: 'PUBLISHED',
        trims: {
          some: {
            options: {
              some: { category: TRIM_OPTION_CATEGORY_ACCESSORY },
            },
          },
        },
      },
      orderBy: [{ name: 'asc' }, { slug: 'asc' }],
      select: {
        slug: true,
        name: true,
        trims: {
          orderBy: [{ basePriceVnd: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            name: true,
            options: {
              where: { category: TRIM_OPTION_CATEGORY_ACCESSORY },
              orderBy: [{ priceVnd: 'asc' }, { name: 'asc' }, { id: 'asc' }],
              select: {
                id: true,
                name: true,
                description: true,
                imageUrl: true,
                priceVnd: true,
                category: true,
              },
            },
          },
        },
      },
    });

    return { data: serializeAccessoryCatalog(models) };
  }
}
