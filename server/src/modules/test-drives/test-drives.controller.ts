import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { BookingStatus, Role } from '@prisma/client';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CreateTestDriveDto } from './dto/create-test-drive.dto';
import { TestDrivesService } from './test-drives.service';

@ApiTags('Test Drive Booking (Lái thử)')
@Controller('test-drives')
export class TestDrivesController {
  constructor(private readonly testDrivesService: TestDrivesService) {}

  @Post()
  @ApiOperation({ summary: 'Khách hàng đăng ký lái thử xe mới (Không bắt buộc login)' })
  create(@Body() dto: CreateTestDriveDto) {
    return this.testDrivesService.create(dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[Staff/Admin] Danh sách đăng ký lái thử' })
  @ApiQuery({ name: 'status', enum: BookingStatus, required: false })
  @ApiQuery({ name: 'showroomId', type: String, required: false })
  findAll(
    @Query('status') status?: BookingStatus,
    @Query('showroomId') showroomId?: string,
  ) {
    return this.testDrivesService.findAll(status, showroomId);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[Staff/Admin] Cập nhật trạng thái lái thử (CONFIRMED, COMPLETED, CANCELLED)' })
  updateStatus(
    @Param('id') id: string,
    @Body('status') status: BookingStatus,
  ) {
    return this.testDrivesService.updateStatus(id, status);
  }
}
