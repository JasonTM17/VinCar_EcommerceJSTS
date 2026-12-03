import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Role, VehicleCategory, VehicleType } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { VehiclesService } from './vehicles.service';

@ApiTags('Vehicles')
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách tất cả các mẫu xe điện VinFast theo phân loại, số chỗ & tải trọng' })
  @ApiQuery({ name: 'type', enum: VehicleType, required: false })
  @ApiQuery({ name: 'category', enum: VehicleCategory, required: false })
  @ApiQuery({ name: 'search', type: String, required: false })
  @ApiQuery({ name: 'isFeatured', type: Boolean, required: false })
  findAll(
    @Query('type') type?: VehicleType,
    @Query('category') category?: VehicleCategory,
    @Query('search') search?: string,
    @Query('isFeatured') isFeatured?: string,
  ) {
    const featuredBool = isFeatured !== undefined ? isFeatured === 'true' : undefined;
    return this.vehiclesService.findAll(type, search, featuredBool, category);
  }

  @Get(':slug')
  @ApiOperation({ summary: 'Lấy thông tin chi tiết xe theo slug (kèm biến thể, màu sắc, thông số kỹ thuật)' })
  findBySlug(@Param('slug') slug: string) {
    return this.vehiclesService.findBySlug(slug);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[Admin] Thêm mẫu xe mới' })
  create(@Body() dto: CreateVehicleDto) {
    return this.vehiclesService.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[Admin] Cập nhật thông tin mẫu xe' })
  update(@Param('id') id: string, @Body() dto: Partial<CreateVehicleDto>) {
    return this.vehiclesService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[Admin] Xóa mẫu xe' })
  remove(@Param('id') id: string) {
    return this.vehiclesService.remove(id);
  }
}
