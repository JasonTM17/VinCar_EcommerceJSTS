import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class ShowroomsService {
  constructor(private prisma: PrismaService) {}

  async findAllShowrooms(city?: string) {
    const where: any = {};
    if (city) {
      where.city = { contains: city, mode: 'insensitive' };
    }
    return this.prisma.showroom.findMany({
      where,
      orderBy: { city: 'asc' },
    });
  }

  async findAllChargingStations(city?: string) {
    const where: any = {};
    if (city) {
      where.city = { contains: city, mode: 'insensitive' };
    }
    return this.prisma.chargingStation.findMany({
      where,
      orderBy: { city: 'asc' },
    });
  }

  // Tìm trạm sạc hoặc showroom gần nhất dựa trên tọa độ GPS (Haversine formula)
  async findNearby(lat: number, lng: number, radiusKm: number = 20) {
    const [allShowrooms, allStations] = await Promise.all([
      this.prisma.showroom.findMany(),
      this.prisma.chargingStation.findMany(),
    ]);

    const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
      const R = 6371; // Bán kính Trái Đất (km)
      const dLat = ((lat2 - lat1) * Math.PI) / 180;
      const dLon = ((lon2 - lon1) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
          Math.cos((lat2 * Math.PI) / 180) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return R * c;
    };

    const nearbyShowrooms = allShowrooms
      .map((sr) => ({
        ...sr,
        distanceKm: Math.round(calculateDistance(lat, lng, sr.latitude, sr.longitude) * 10) / 10,
      }))
      .filter((sr) => sr.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);

    const nearbyChargingStations = allStations
      .map((cs) => ({
        ...cs,
        distanceKm: Math.round(calculateDistance(lat, lng, cs.latitude, cs.longitude) * 10) / 10,
      }))
      .filter((cs) => cs.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);

    return {
      userLocation: { latitude: lat, longitude: lng },
      showrooms: nearbyShowrooms,
      chargingStations: nearbyChargingStations,
    };
  }
}
