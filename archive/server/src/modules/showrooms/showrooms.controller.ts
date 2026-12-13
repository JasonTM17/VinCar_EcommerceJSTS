import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ShowroomsService } from './showrooms.service';

@ApiTags('Locations (Showroom & Trạm Sạc)')
@Controller('locations')
export class ShowroomsController {
  constructor(private readonly showroomsService: ShowroomsService) {}

  @Get('showrooms')
  @ApiOperation({ summary: 'Danh sách các Showroom / Đại lý VinFast' })
  @ApiQuery({ name: 'city', type: String, required: false, example: 'TP. Hồ Chí Minh' })
  getShowrooms(@Query('city') city?: string) {
    return this.showroomsService.findAllShowrooms(city);
  }

  @Get('charging-stations')
  @ApiOperation({ summary: 'Danh sách các Trạm sạc xe điện VinFast' })
  @ApiQuery({ name: 'city', type: String, required: false, example: 'Hà Nội' })
  getChargingStations(@Query('city') city?: string) {
    return this.showroomsService.findAllChargingStations(city);
  }

  @Get('nearby')
  @ApiOperation({ summary: 'Tìm Showroom và Trạm sạc gần nhất theo tọa độ GPS' })
  @ApiQuery({ name: 'lat', type: Number, required: true, example: 10.795 })
  @ApiQuery({ name: 'lng', type: Number, required: true, example: 106.721 })
  @ApiQuery({ name: 'radiusKm', type: Number, required: false, example: 15 })
  getNearby(
    @Query('lat') lat: string,
    @Query('lng') lng: string,
    @Query('radiusKm') radiusKm?: string,
  ) {
    return this.showroomsService.findNearby(
      parseFloat(lat),
      parseFloat(lng),
      radiusKm ? parseFloat(radiusKm) : 20,
    );
  }
}
