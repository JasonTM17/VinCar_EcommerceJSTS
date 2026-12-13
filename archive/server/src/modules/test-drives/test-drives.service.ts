import { Injectable, NotFoundException } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateTestDriveDto } from './dto/create-test-drive.dto';

@Injectable()
export class TestDrivesService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateTestDriveDto, userId?: string) {
    // Kiểm tra xe và showroom có tồn tại không
    const [model, showroom] = await Promise.all([
      this.prisma.vehicleModel.findUnique({ where: { id: dto.modelId } }),
      this.prisma.showroom.findUnique({ where: { id: dto.showroomId } }),
    ]);

    if (!model) {
      throw new NotFoundException('Mẫu xe không tồn tại');
    }
    if (!showroom) {
      throw new NotFoundException('Showroom không tồn tại');
    }

    const booking = await this.prisma.testDrive.create({
      data: {
        userId,
        customerName: dto.customerName,
        customerPhone: dto.customerPhone,
        customerEmail: dto.customerEmail,
        driverLicense: dto.driverLicense,
        modelId: dto.modelId,
        showroomId: dto.showroomId,
        preferredDate: new Date(dto.preferredDate),
        notes: dto.notes,
        status: BookingStatus.PENDING,
      },
      include: {
        model: { select: { name: true, type: true } },
        showroom: { select: { name: true, address: true, phoneNumber: true } },
      },
    });

    return {
      message: 'Đăng ký lái thử thành công. Nhân viên VinFast sẽ liên hệ để xác nhận lịch hẹn!',
      booking,
    };
  }

  async findAll(status?: BookingStatus, showroomId?: string) {
    const where: any = {};
    if (status) where.status = status;
    if (showroomId) where.showroomId = showroomId;

    return this.prisma.testDrive.findMany({
      where,
      include: {
        model: { select: { name: true, thumbnailUrl: true } },
        showroom: { select: { name: true, city: true } },
      },
      orderBy: { preferredDate: 'desc' },
    });
  }

  async updateStatus(id: string, status: BookingStatus) {
    const booking = await this.prisma.testDrive.findUnique({ where: { id } });
    if (!booking) {
      throw new NotFoundException('Không tìm thấy lịch hẹn lái thử');
    }

    return this.prisma.testDrive.update({
      where: { id },
      data: { status },
      include: {
        model: true,
        showroom: true,
      },
    });
  }
}
