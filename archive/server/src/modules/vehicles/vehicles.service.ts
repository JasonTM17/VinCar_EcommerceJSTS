import { Injectable, NotFoundException } from '@nestjs/common';
import { VehicleCategory, VehicleType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';

@Injectable()
export class VehiclesService {
  constructor(private prisma: PrismaService) {}

  async findAll(
    type?: VehicleType,
    search?: string,
    isFeatured?: boolean,
    category?: VehicleCategory,
  ) {
    const where: any = {};

    if (type) {
      where.type = type;
    }

    if (category) {
      where.category = category;
    }

    if (isFeatured !== undefined) {
      where.isFeatured = isFeatured;
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { tagline: { contains: search, mode: 'insensitive' } },
      ];
    }

    return this.prisma.vehicleModel.findMany({
      where,
      include: {
        variants: {
          select: {
            id: true,
            name: true,
            price: true,
            batteryOption: true,
            rangePerCharge: true,
            powerHp: true,
          },
        },
        colors: {
          select: {
            id: true,
            colorName: true,
            colorHex: true,
            imageUrl: true,
            extraPrice: true,
          },
        },
      },
      orderBy: { basePrice: 'asc' },
    });
  }

  async findBySlug(slug: string) {
    const vehicle = await this.prisma.vehicleModel.findUnique({
      where: { slug },
      include: {
        variants: true,
        colors: true,
        specs: true,
      },
    });

    if (!vehicle) {
      throw new NotFoundException(`Không tìm thấy mẫu xe với slug: ${slug}`);
    }

    // Nhóm specs theo category để frontend hiển thị dạng tab/accordion
    const groupedSpecs = vehicle.specs.reduce((acc, spec) => {
      if (!acc[spec.category]) {
        acc[spec.category] = [];
      }
      acc[spec.category].push({ key: spec.specKey, value: spec.specValue });
      return acc;
    }, {} as Record<string, { key: string; value: string }[]>);

    return {
      ...vehicle,
      specificationsGrouped: groupedSpecs,
    };
  }

  async create(dto: CreateVehicleDto) {
    return this.prisma.vehicleModel.create({
      data: dto,
    });
  }

  async update(id: string, dto: Partial<CreateVehicleDto>) {
    return this.prisma.vehicleModel.update({
      where: { id },
      data: dto,
    });
  }

  async remove(id: string) {
    return this.prisma.vehicleModel.delete({
      where: { id },
    });
  }
}
