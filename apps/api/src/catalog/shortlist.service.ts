import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type SavedVehicleView = {
  slug: string;
  name: string;
  priceVnd: string;
};

@Injectable()
export class ShortlistService {
  constructor(private readonly prisma: PrismaService) {}

  async save(userId: string, slug: string): Promise<{ saved: true; slug: string }> {
    const model = await this.prisma.vehicleModel.findUnique({
      where: { slug },
      select: { id: true, status: true },
    });
    if (!model || model.status !== 'PUBLISHED') throw new NotFoundException('Vehicle not found');
    await this.prisma.savedVehicle.upsert({
      where: { userId_modelId: { userId, modelId: model.id } },
      create: { userId, modelId: model.id },
      update: {},
    });
    return { saved: true, slug };
  }

  async list(userId: string): Promise<SavedVehicleView[]> {
    const rows = await this.prisma.savedVehicle.findMany({
      where: { userId, model: { status: 'PUBLISHED' } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        model: {
          select: {
            slug: true,
            name: true,
            trims: { select: { basePriceVnd: true } },
          },
        },
      },
    });
    return rows.flatMap((row) => {
      const price = lowestPrice(row.model.trims.map((trim) => trim.basePriceVnd));
      if (price === null) return [];
      return [{ slug: row.model.slug, name: row.model.name, priceVnd: price.toString() }];
    });
  }

  async remove(userId: string, slug: string): Promise<{ removed: true }> {
    const row = await this.prisma.savedVehicle.findFirst({
      where: { userId, model: { slug } },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Save not found');
    await this.prisma.savedVehicle.delete({ where: { id: row.id } });
    return { removed: true };
  }
}

function lowestPrice(prices: bigint[]): bigint | null {
  if (prices.length === 0) return null;
  return prices.reduce((lowest, price) => (price < lowest ? price : lowest));
}
