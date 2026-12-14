import { PrismaClient } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { accessorySeedsForTrim, upsertAccessoryOptions } from './accessory-options';
import { upsertInsuranceOptions } from './insurance-options';
import { seedCommerceDemo } from './seed-commerce-demo';
import { seedStorefrontCatalog } from './storefront-catalog';

const prisma = new PrismaClient();

const DAY = 24 * 60 * 60 * 1000;
const LOCAL_DATABASE_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  'db',
  'postgres',
  'host.docker.internal',
]);

function isLocalDatabase(databaseUrl: string | undefined): boolean {
  if (!databaseUrl) return true;
  try {
    return LOCAL_DATABASE_HOSTS.has(new URL(databaseUrl).hostname);
  } catch {
    return false;
  }
}

function assertSeedEnvironment() {
  if (process.env.ALLOW_PRODUCTION_SEED === 'true') return;
  const production = process.env.NODE_ENV === 'production';
  if (production || !isLocalDatabase(process.env.DATABASE_URL)) {
    throw new Error(
      'Refusing to seed a production or non-local database. Seed data includes public demo credentials; set ALLOW_PRODUCTION_SEED=true only for an intentional one-time bootstrap.',
    );
  }
}

async function main() {
  assertSeedEnvironment();
  // 0. Clean up any transient models created during test runs (e.g. e2e-presales)
  const testModels = await prisma.vehicleModel.findMany({
    where: { OR: [{ slug: { startsWith: 'e2e-test' } }, { slug: { startsWith: 'nova-test' } }] },
    select: { id: true },
  });
  if (testModels.length > 0) {
    const testModelIds = testModels.map((m) => m.id);
    const testTrims = await prisma.vehicleTrim.findMany({
      where: { modelId: { in: testModelIds } },
      select: { id: true },
    });
    const testTrimIds = testTrims.map((t) => t.id);
    await prisma.exteriorColor.deleteMany({ where: { trimId: { in: testTrimIds } } });
    await prisma.trimOption.deleteMany({ where: { trimId: { in: testTrimIds } } });
    await prisma.promotionExcludedTrim.deleteMany({ where: { trimId: { in: testTrimIds } } });
    await prisma.vehicleTrim.deleteMany({ where: { id: { in: testTrimIds } } });
    await prisma.promotionModel.deleteMany({ where: { modelId: { in: testModelIds } } });
    await prisma.vehicleModel.deleteMany({ where: { id: { in: testModelIds } } });
  }

  const admin = await prisma.user.upsert({
    where: { email: 'admin@autonova.local' },
    // The update clause repairs pre-rebrand rows ("Admin VinFast") that the
    // original seed created and empty update objects never fixed; the display
    // name is user-facing (CMS authorship, consult history) so it stays fully
    // Vietnamese and on-brand.
    update: { name: 'Quản trị viên Lạc Việt EV' },
    create: {
      email: 'admin@autonova.local',
      passwordHash: await bcrypt.hash('Admin123!', 12),
      name: 'Quản trị viên Lạc Việt EV',
      role: 'ADMIN',
    },
  });
  const customer = await prisma.user.upsert({
    where: { email: 'customer@autonova.local' },
    update: {},
    create: {
      email: 'customer@autonova.local',
      passwordHash: await bcrypt.hash('Customer123!', 12),
      name: 'Nguyễn Văn An',
      role: 'CUSTOMER',
    },
  });

  // 1. Brand (single Lạc Việt EV marque; the pre-rebrand fixture brand and its
  // nova-v8 test model are never seeded — existing rows are archived below).
  const lacViet = await prisma.brand.upsert({
    where: { slug: 'lac-viet-ev' },
    update: { name: 'Lạc Việt EV' },
    create: { name: 'Lạc Việt EV', slug: 'lac-viet-ev' },
  });

  // Archive the legacy pre-rebrand fixture rows wherever they still exist
  // (dev databases seeded before the rebrand). The public catalog only serves
  // PUBLISHED models, so archived rows vanish from every surface while their
  // historical quotes and test drives keep resolving.
  await prisma.vehicleModel.updateMany({ where: { slug: 'nova-v8' }, data: { status: 'ARCHIVED' } });

  // Self-healing slug migration: rename pre-rebrand vf-* rows in place so
  // existing trims, units, quotes and test drives keep their identity links
  // even in databases where the SQL migration has not run yet.
  const LEGACY_SLUG_RENAMES: Array<[string, string]> = [
    ['vf-3', 'lv-mini-m4'],
    ['vf-5-plus', 'lv-urban-c5'],
    ['vf-6', 'lv-5-suv'],
    ['vf-7', 'lv-sport-gt'],
    ['vf-8', 'lv-sedan-s8'],
    ['vf-9', 'lv-7-mpv'],
    ['vf-cargo', 'lv-cargo-v9'],
  ];
  for (const [oldSlug, newSlug] of LEGACY_SLUG_RENAMES) {
    const legacy = await prisma.vehicleModel.findUnique({ where: { slug: oldSlug } });
    if (!legacy) continue;
    const target = await prisma.vehicleModel.findUnique({ where: { slug: newSlug } });
    if (!target) {
      await prisma.vehicleModel.update({ where: { id: legacy.id }, data: { slug: newSlug } });
    }
  }

  // 2. Lạc Việt EV complete electric vehicle lineup (canonical slugs preserved)
  const createdLvModelIds: string[] = [];
  const seededModelsBySlug = new Map<string, { modelId: string; trimIds: string[] }>();
  const lacVietCars = [
    {
      name: 'LV-Mini M4',
      slug: 'lv-mini-m4',
      category: 'Mini',
      seats: 4,
      powertrain: 'Electric',
      trims: [
        {
          name: 'Thuê pin',
          basePriceVnd: 240_000_000n,
          rangeKm: 235,
          batteryKwh: '18.64',
          colors: [
            { name: 'Vàng Solar (Solar Yellow)', hex: '#FACC15', surchargeVnd: 0n },
            { name: 'Trắng Brahminy (Brahminy White)', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Hồng Iris (Iris Pink)', hex: '#F472B6', surchargeVnd: 5_000_000n },
            { name: 'Xanh Lá Zen (Zen Green)', hex: '#4ADE80', surchargeVnd: 5_000_000n },
          ],
          options: [
            { name: 'Bọc vô lăng da cao cấp', priceVnd: 1_500_000n },
            { name: 'Thảm lót sàn chính hãng', priceVnd: 2_000_000n },
            { name: 'Bộ sạc di động 2.2kW', priceVnd: 4_000_000n },
          ],
        },
        {
          name: 'Kèm pin',
          basePriceVnd: 322_000_000n,
          rangeKm: 235,
          batteryKwh: '18.64',
          colors: [
            { name: 'Vàng Solar (Solar Yellow)', hex: '#FACC15', surchargeVnd: 0n },
            { name: 'Trắng Brahminy (Brahminy White)', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Hồng Iris (Iris Pink)', hex: '#F472B6', surchargeVnd: 5_000_000n },
          ],
          options: [
            { name: 'Bộ sạc treo tường 7.4kW', priceVnd: 9_500_000n },
            { name: 'Bọc vô lăng da cao cấp', priceVnd: 1_500_000n },
          ],
        },
      ],
    },
    {
      name: 'LV-Urban C5',
      slug: 'lv-urban-c5',
      category: 'Sedan',
      seats: 5,
      powertrain: 'Electric',
      trims: [
        {
          name: 'Thuê pin',
          basePriceVnd: 468_000_000n,
          rangeKm: 410,
          batteryKwh: '37.23',
          colors: [
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Xanh Lạc Việt Blue', hex: '#0284C7', surchargeVnd: 0n },
            { name: 'Bạc Desat Silver', hex: '#94A3B8', surchargeVnd: 0n },
            { name: 'Đỏ Crimson Red', hex: '#DC2626', surchargeVnd: 8_000_000n },
          ],
          options: [
            { name: 'Gói tính năng ADAS cơ bản', priceVnd: 15_000_000n },
            { name: 'Bộ sạc di động 3.5kW', priceVnd: 6_000_000n },
          ],
        },
        {
          name: 'Kèm pin',
          basePriceVnd: 548_000_000n,
          rangeKm: 410,
          batteryKwh: '37.23',
          colors: [
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Xanh Lạc Việt Blue', hex: '#0284C7', surchargeVnd: 0n },
            { name: 'Đỏ Crimson Red', hex: '#DC2626', surchargeVnd: 8_000_000n },
          ],
          options: [
            { name: 'Bộ sạc treo tường 7.4kW', priceVnd: 9_500_000n },
            { name: 'Gói tiện nghi thông minh Smart Services', priceVnd: 12_000_000n },
          ],
        },
      ],
    },
    {
      name: 'LV-5 SUV',
      slug: 'lv-5-suv',
      category: 'SUV',
      seats: 5,
      powertrain: 'Electric',
      trims: [
        {
          name: 'Eco',
          basePriceVnd: 675_000_000n,
          rangeKm: 440,
          batteryKwh: '59.60',
          colors: [
            { name: 'Xanh Rêu (Deep Ocean)', hex: '#14532D', surchargeVnd: 0n },
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Đen Jet Black', hex: '#0F172A', surchargeVnd: 0n },
            { name: 'Xám Neptune Grey', hex: '#475569', surchargeVnd: 10_000_000n },
          ],
          options: [
            { name: 'Cửa sổ trời toàn cảnh Panorama', priceVnd: 20_000_000n },
            { name: 'Trợ lái ADAS Cấp độ 2', priceVnd: 30_000_000n },
          ],
        },
        {
          name: 'Plus',
          basePriceVnd: 765_000_000n,
          rangeKm: 420,
          batteryKwh: '59.60',
          colors: [
            { name: 'Xanh Rêu (Deep Ocean)', hex: '#14532D', surchargeVnd: 0n },
            { name: 'Đỏ Crimson Red', hex: '#DC2626', surchargeVnd: 10_000_000n },
            { name: 'Xám Neptune Grey', hex: '#475569', surchargeVnd: 10_000_000n },
          ],
          options: [
            { name: 'Nội thất da cao cấp phối 2 màu', priceVnd: 25_000_000n },
            { name: 'Âm thanh 10 loa vòm cao cấp', priceVnd: 18_000_000n },
          ],
        },
      ],
    },
    {
      name: 'LV-Sport GT',
      slug: 'lv-sport-gt',
      category: 'Coupe',
      seats: 2,
      powertrain: 'Electric',
      trims: [
        {
          name: 'Base',
          basePriceVnd: 850_000_000n,
          rangeKm: 480,
          batteryKwh: '59.60',
          colors: [
            { name: 'Xanh Lạc Việt Blue', hex: '#003F87', surchargeVnd: 0n },
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Đen Jet Black', hex: '#0F172A', surchargeVnd: 0n },
            { name: 'Xám Titan', hex: '#334155', surchargeVnd: 12_000_000n },
          ],
          options: [
            { name: 'Gói hỗ trợ lái ADAS nâng cao', priceVnd: 35_000_000n },
            { name: 'Cửa cốp đóng mở điện thông minh', priceVnd: 15_000_000n },
          ],
        },
        {
          name: 'Plus AWD (450 HP)',
          basePriceVnd: 999_000_000n,
          rangeKm: 540,
          batteryKwh: '75.30',
          colors: [
            { name: 'Xanh Lạc Việt Blue', hex: '#003F87', surchargeVnd: 0n },
            { name: 'Đỏ Crimson Red', hex: '#DC2626', surchargeVnd: 15_000_000n },
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
          ],
          options: [
            { name: 'Trần kính toàn cảnh Panorama', priceVnd: 25_000_000n },
            { name: 'Gói mâm đúc 20 inch thể thao', priceVnd: 30_000_000n },
            { name: 'Hiển thị kính lái HUD cao cấp', priceVnd: 18_000_000n },
          ],
        },
      ],
    },
    {
      name: 'LV-Sedan S8',
      slug: 'lv-sedan-s8',
      category: 'SUV',
      seats: 5,
      powertrain: 'Electric',
      trims: [
        {
          name: 'Eco',
          basePriceVnd: 1_079_000_000n,
          rangeKm: 471,
          batteryKwh: '87.70',
          colors: [
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Đen Jet Black', hex: '#0F172A', surchargeVnd: 0n },
            { name: 'Bạc Desat Silver', hex: '#94A3B8', surchargeVnd: 0n },
            { name: 'Đỏ Crimson Red', hex: '#DC2626', surchargeVnd: 15_000_000n },
          ],
          options: [
            { name: 'Gói trợ lái ADAS Cấp độ 2+', priceVnd: 45_000_000n },
            { name: 'Bộ sạc treo tường tại nhà 11kW', priceVnd: 12_000_000n },
          ],
        },
        {
          name: 'Plus',
          basePriceVnd: 1_289_000_000n,
          rangeKm: 457,
          batteryKwh: '87.70',
          colors: [
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Xanh Lạc Việt Blue', hex: '#003F87', surchargeVnd: 0n },
            { name: 'Xám Neptune Grey', hex: '#475569', surchargeVnd: 15_000_000n },
          ],
          options: [
            { name: 'Ghế da thật chỉnh điện 12 hướng làm mát', priceVnd: 35_000_000n },
            { name: 'Hệ thống âm thanh cao cấp 10 loa', priceVnd: 22_000_000n },
          ],
        },
      ],
    },
    {
      name: 'LV-7 MPV',
      slug: 'lv-7-mpv',
      category: 'MPV',
      seats: 7,
      powertrain: 'Electric',
      trims: [
        {
          name: 'Eco 7 Chỗ',
          basePriceVnd: 1_566_000_000n,
          rangeKm: 626,
          batteryKwh: '123.00',
          colors: [
            { name: 'Đen Jet Black', hex: '#0F172A', surchargeVnd: 0n },
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Xám Neptune Grey', hex: '#475569', surchargeVnd: 0n },
            { name: 'Xanh Lạc Việt Blue', hex: '#003F87', surchargeVnd: 20_000_000n },
          ],
          options: [
            { name: 'Gói an toàn chủ động ADAS toàn diện', priceVnd: 50_000_000n },
            { name: 'Trần kính toàn cảnh chống tia UV', priceVnd: 30_000_000n },
          ],
        },
        {
          name: 'Plus 6 Chỗ Ghế Cơ Trưởng',
          basePriceVnd: 2_114_000_000n,
          rangeKm: 602,
          batteryKwh: '123.00',
          colors: [
            { name: 'Đen Jet Black', hex: '#0F172A', surchargeVnd: 0n },
            { name: 'Trắng Brahminy', hex: '#F8FAFC', surchargeVnd: 0n },
            { name: 'Đỏ Crimson Red', hex: '#DC2626', surchargeVnd: 20_000_000n },
          ],
          options: [
            { name: 'Ghế cơ trưởng massage đa điểm sưởi thông gió', priceVnd: 60_000_000n },
            { name: 'Màn hình giải trí hàng ghế sau 8 inch', priceVnd: 35_000_000n },
          ],
        },
      ],
    },
    {
      name: 'LV-Cargo V9',
      slug: 'lv-cargo-v9',
      category: 'Van',
      seats: 2,
      powertrain: 'Electric',
      trims: [
        {
          name: 'Tiêu chuẩn (Thuê pin)',
          basePriceVnd: 245_000_000n,
          rangeKm: 300,
          batteryKwh: '42.00',
          colors: [
            { name: 'Xám Công nghiệp', hex: '#5A5D5E', surchargeVnd: 0n },
            { name: 'Trắng Tiêu chuẩn', hex: '#F8FAFC', surchargeVnd: 0n },
          ],
          options: [
            { name: 'Vách ngăn khoang hàng gia cường', priceVnd: 6_500_000n },
            { name: 'Bộ sạc nhanh AC 7.4kW theo xe', priceVnd: 9_500_000n },
          ],
        },
        {
          name: 'Kèm pin (Tải 900 kg)',
          basePriceVnd: 295_000_000n,
          rangeKm: 300,
          batteryKwh: '42.00',
          colors: [
            { name: 'Xám Công nghiệp', hex: '#5A5D5E', surchargeVnd: 0n },
            { name: 'Trắng Tiêu chuẩn', hex: '#F8FAFC', surchargeVnd: 0n },
          ],
          options: [
            { name: 'Sàn khoang hàng chống trượt hợp kim', priceVnd: 8_000_000n },
            { name: 'Camera hành trình & cảm biến lùi', priceVnd: 4_500_000n },
          ],
        },
      ],
    },
  ];

  // Clean up legacy ExteriorColor names containing "VinFast" without duplicating trims
  const staleColors = await prisma.exteriorColor.findMany({
    where: { name: { contains: 'VinFast' } },
  });
  for (const oldCol of staleColors) {
    const cleanName = oldCol.name.replace(/VinFast/gi, 'Lạc Việt');
    const targetExists = await prisma.exteriorColor.findFirst({
      where: { trimId: oldCol.trimId, name: cleanName },
    });
    if (targetExists) {
      await prisma.exteriorColor.delete({ where: { id: oldCol.id } });
    } else {
      await prisma.exteriorColor.update({ where: { id: oldCol.id }, data: { name: cleanName } });
    }
  }

  for (const car of lacVietCars) {
    const vModel = await prisma.vehicleModel.upsert({
      where: { slug: car.slug },
      update: {
        name: car.name,
        category: car.category,
        seats: car.seats,
        powertrain: car.powertrain,
        status: 'PUBLISHED',
      },
      create: {
        brandId: lacViet.id,
        name: car.name,
        slug: car.slug,
        category: car.category,
        seats: car.seats,
        powertrain: car.powertrain,
        status: 'PUBLISHED',
      },
    });

    createdLvModelIds.push(vModel.id);

    // Rename legacy LV-Sport GT trim in-place so existing quotes/units stay linked
    if (car.slug === 'lv-sport-gt') {
      const legacyTrim = await prisma.vehicleTrim.findUnique({
        where: { modelId_name: { modelId: vModel.id, name: 'Plus AWD (349 HP)' } },
      });
      const targetTrim = await prisma.vehicleTrim.findUnique({
        where: { modelId_name: { modelId: vModel.id, name: 'Plus AWD (450 HP)' } },
      });
      if (legacyTrim && !targetTrim) {
        await prisma.vehicleTrim.update({
          where: { id: legacyTrim.id },
          data: { name: 'Plus AWD (450 HP)' },
        });
      }
    }

    const trimIds: string[] = [];
    for (const trim of car.trims) {
      const vTrim = await prisma.vehicleTrim.upsert({
        where: {
          modelId_name: {
            modelId: vModel.id,
            name: trim.name,
          },
        },
        update: {
          basePriceVnd: trim.basePriceVnd,
          rangeKm: trim.rangeKm,
          batteryKwh: trim.batteryKwh,
        },
        create: {
          modelId: vModel.id,
          name: trim.name,
          basePriceVnd: trim.basePriceVnd,
          rangeKm: trim.rangeKm,
          batteryKwh: trim.batteryKwh,
        },
      });
      trimIds.push(vTrim.id);

      // Colors
      for (const col of trim.colors) {
        const existingColor = await prisma.exteriorColor.findFirst({
          where: { trimId: vTrim.id, name: col.name },
        });
        if (!existingColor) {
          await prisma.exteriorColor.create({
            data: {
              trimId: vTrim.id,
              name: col.name,
              hex: col.hex,
              surchargeVnd: col.surchargeVnd,
            },
          });
        }
      }

      // Options
      for (const opt of trim.options) {
        const existingOpt = await prisma.trimOption.findFirst({
          where: { trimId: vTrim.id, name: opt.name },
        });
        if (!existingOpt) {
          await prisma.trimOption.create({
            data: {
              trimId: vTrim.id,
              name: opt.name,
              priceVnd: opt.priceVnd,
            },
          });
        }
      }

      // Genuine accessory merchandise uses deterministic upserts so storefront
      // descriptions and demo prices converge on reseed. Compatibility stays
      // trim-scoped: the row exists only on the exact trim it fits.
      await upsertAccessoryOptions(prisma, { id: vTrim.id }, accessorySeedsForTrim(car.slug, trim.name));

      // Insurance is a trim-scoped priced option too, but unlike the legacy
      // accessory rows above it converges by deterministic upsert so price/rate
      // corrections reach existing demo databases on reseed.
      await upsertInsuranceOptions(prisma, { id: vTrim.id, basePriceVnd: vTrim.basePriceVnd });
    }

    seededModelsBySlug.set(car.slug, { modelId: vModel.id, trimIds });
  }

  await seedStorefrontCatalog(prisma, lacViet.id);

  // 3. Dealers across Vietnam
  const dealer = await prisma.dealer.upsert({
    where: { id: 'dealer-hcm' },
    update: {
      name: 'Lạc Việt EV Landmark 81 - Bình Thạnh',
      city: 'TP. Hồ Chí Minh',
      address: 'Tầng B1, TTTM Vincom Center Landmark 81, 720A Điện Biên Phủ, Phường 22, Bình Thạnh',
      phone: '1900 26 02 88',
      vrUrl: '/vr/dealer-hcm',
    },
    create: {
      id: 'dealer-hcm',
      name: 'Lạc Việt EV Landmark 81 - Bình Thạnh',
      province: 'Ho Chi Minh',
      city: 'TP. Hồ Chí Minh',
      address: 'Tầng B1, TTTM Vincom Center Landmark 81, 720A Điện Biên Phủ, Phường 22, Bình Thạnh',
      phone: '1900 26 02 88',
      vrUrl: '/vr/dealer-hcm',
    },
  });

  const dealersList = [
    {
      id: 'dealer-timescity',
      name: 'Showroom Lạc Việt EV 3S Times City - Hà Nội',
      province: 'Ha Noi',
      city: 'Hà Nội',
      address: 'Tầng B1, Vincom Mega Mall Times City, 458 Minh Khai, Hai Bà Trưng',
      phone: '0901234567',
    },
    {
      id: 'dealer-smartcity',
      name: 'Showroom Lạc Việt EV Smart City - Hà Nội',
      province: 'Ha Noi',
      city: 'Hà Nội',
      address: 'TTTM Vincom Mega Mall Smart City, Tây Mỗ, Nam Từ Liêm',
      phone: '0901234568',
    },
    {
      id: 'dealer-thaodien',
      name: 'Showroom Lạc Việt EV Thảo Điền - TP.HCM',
      province: 'Ho Chi Minh',
      city: 'TP. Hồ Chí Minh',
      address: 'Vincom Mega Mall Thảo Điền, 161 Xa Lộ Hà Nội, TP. Thủ Đức',
      phone: '0901234569',
    },
    {
      id: 'dealer-danang',
      name: 'Showroom Lạc Việt EV 3S Đà Nẵng',
      province: 'Da Nang',
      city: 'Đà Nẵng',
      address: 'TTTM Vincom Plaza Ngô Quyền, 910A Ngô Quyền, Sơn Trà',
      phone: '0901234570',
    },
    {
      id: 'dealer-haiphong',
      name: 'Showroom Lạc Việt EV Lê Thánh Tông - Hải Phòng',
      province: 'Hai Phong',
      city: 'Hải Phòng',
      address: 'Số 1 Lê Thánh Tông, Máy Tơ, Ngô Quyền',
      phone: '0901234571',
    },
    {
      id: 'dealer-cantho',
      name: 'Showroom Lạc Việt EV Xuân Khánh - Cần Thơ',
      province: 'Can Tho',
      city: 'Cần Thơ',
      address: 'TTTM Vincom Plaza Xuân Khánh, 209 đường 30/4, Ninh Kiều',
      phone: '0901234572',
    },
  ];

  for (const d of dealersList) {
    // Every showroom ships its own embedded VR stage (/vr/<dealerId>) so the
    // header VR tool always opens real interactive content in the demo.
    const vrUrl = `/vr/${d.id}`;
    await prisma.dealer.upsert({
      where: { id: d.id },
      update: { name: d.name, address: d.address, phone: d.phone, vrUrl },
      create: { ...d, vrUrl },
    });
  }

  // Demo checkout credit: one customer-owned accepted offer. It is deliberately
  // unconsumed; order creation is the only path allowed to set appliedOrderId.
  await prisma.tradeInRequest.upsert({
    where: { id: 'seed-trade-in-credit-demo' },
    update: {
      status: 'ACCEPTED',
      offerVnd: 120_000_000n,
      dealerId: dealer.id,
    },
    create: {
      id: 'seed-trade-in-credit-demo',
      userId: customer.id,
      dealerId: dealer.id,
      brand: 'Toyota',
      model: 'Vios G',
      year: 2020,
      mileageKm: 48_000,
      plate: '51H-12345',
      conditionNotes: 'Xe gia đình, bảo dưỡng định kỳ đầy đủ.',
      photos: [],
      status: 'ACCEPTED',
      offerVnd: 120_000_000n,
      offerNote: 'Báo giá trưng bày để kiểm thử trừ giá xe cũ khi đặt cọc.',
    },
  });

  // 3b. Showroom vehicle units across all 6 Lạc Việt EV models
  const unitSpecs: Array<{ slug: string; trimIndex: 0 | 1; dealerId: string; vin: string; status: string }> = [
    { slug: 'lv-mini-m4', trimIndex: 0, dealerId: 'dealer-hcm', vin: 'LV-M4-HCM-001', status: 'IN_STOCK' },
    { slug: 'lv-mini-m4', trimIndex: 1, dealerId: 'dealer-timescity', vin: 'LV-M4-HN-001', status: 'IN_STOCK' },
    { slug: 'lv-urban-c5', trimIndex: 0, dealerId: 'dealer-hcm', vin: 'LV-C5-HCM-001', status: 'IN_STOCK' },
    { slug: 'lv-urban-c5', trimIndex: 1, dealerId: 'dealer-timescity', vin: 'LV-C5-HN-001', status: 'IN_STOCK' },
    { slug: 'lv-urban-c5', trimIndex: 0, dealerId: 'dealer-danang', vin: 'LV-C5-DN-001', status: 'IN_TRANSIT' },
    { slug: 'lv-5-suv', trimIndex: 0, dealerId: 'dealer-hcm', vin: 'LV-5S-HCM-001', status: 'IN_STOCK' },
    { slug: 'lv-5-suv', trimIndex: 1, dealerId: 'dealer-smartcity', vin: 'LV-5S-HN-001', status: 'IN_STOCK' },
    { slug: 'lv-5-suv', trimIndex: 0, dealerId: 'dealer-cantho', vin: 'LV-5S-CT-001', status: 'IN_STOCK' },
    { slug: 'lv-sport-gt', trimIndex: 1, dealerId: 'dealer-hcm', vin: 'LV-GT-HCM-001', status: 'IN_STOCK' },
    { slug: 'lv-sport-gt', trimIndex: 0, dealerId: 'dealer-thaodien', vin: 'LV-GT-TD-001', status: 'IN_STOCK' },
    { slug: 'lv-sport-gt', trimIndex: 1, dealerId: 'dealer-timescity', vin: 'LV-GT-HN-001', status: 'IN_TRANSIT' },
    { slug: 'lv-7-mpv', trimIndex: 1, dealerId: 'dealer-hcm', vin: 'LV-7M-HCM-001', status: 'IN_STOCK' },
    { slug: 'lv-7-mpv', trimIndex: 0, dealerId: 'dealer-timescity', vin: 'LV-7M-HN-001', status: 'IN_STOCK' },
    { slug: 'lv-cargo-v9', trimIndex: 0, dealerId: 'dealer-hcm', vin: 'LV-V9-HCM-001', status: 'IN_STOCK' },
    { slug: 'lv-cargo-v9', trimIndex: 1, dealerId: 'dealer-haiphong', vin: 'LV-V9-HP-001', status: 'IN_STOCK' },
  ];

  for (const unit of unitSpecs) {
    const entry = seededModelsBySlug.get(unit.slug);
    if (!entry) continue;
    const trimId = entry.trimIds[unit.trimIndex] ?? entry.trimIds[0] ?? null;
    await prisma.vehicleUnit.upsert({
      where: { vin: unit.vin },
      update: {},
      create: {
        dealerId: unit.dealerId,
        modelId: entry.modelId,
        trimId,
        vin: unit.vin,
        status: unit.status,
      },
    });
  }

  // 4. Test Drive Slots
  const tomorrow = new Date(Date.now() + DAY);
  tomorrow.setUTCHours(0, 0, 0, 0);
  await prisma.testDriveSlot.upsert({
    where: { id: 'slot-hcm-1' },
    update: {},
    create: { id: 'slot-hcm-1', dealerId: dealer.id, date: tomorrow, startTime: '10:00', capacity: 5, booked: 0 },
  });
  await prisma.testDriveSlot.upsert({
    where: { id: 'slot-hcm-2' },
    update: {},
    create: { id: 'slot-hcm-2', dealerId: dealer.id, date: tomorrow, startTime: '14:00', capacity: 5, booked: 0 },
  });

  for (const d of dealersList) {
    await prisma.testDriveSlot.upsert({
      where: { id: `slot-${d.id}-morning` },
      update: {},
      create: { id: `slot-${d.id}-morning`, dealerId: d.id, date: tomorrow, startTime: '09:00', capacity: 5, booked: 0 },
    });
    await prisma.testDriveSlot.upsert({
      where: { id: `slot-${d.id}-afternoon` },
      update: {},
      create: { id: `slot-${d.id}-afternoon`, dealerId: d.id, date: tomorrow, startTime: '15:00', capacity: 5, booked: 0 },
    });
  }

  // 4b. After-sales service capacity. The composite natural key keeps reseeds
  // idempotent for a given service day while still adding fresh capacity on a
  // later day; existing rows and their booked counts are never rewritten.
  for (const d of [dealer, ...dealersList]) {
    for (const slot of [
      { startTime: '09:00', capacity: 3 },
      { startTime: '14:00', capacity: 3 },
    ]) {
      await prisma.dealerServiceSlot.upsert({
        where: { dealerId_date_startTime: { dealerId: d.id, date: tomorrow, startTime: slot.startTime } },
        update: {},
        create: { dealerId: d.id, date: tomorrow, startTime: slot.startTime, capacity: slot.capacity, booked: 0 },
      });
    }
  }

  // 5. On-Road Fee Rules
  // Clean up any stale or conflicting fee rules
  await prisma.onRoadFeeRule.deleteMany({});

  // 5.1 Ho Chi Minh fee rules (Standard baseline for E2E tests & HCM registrations: 10M + 500K + 1M = 11.5M)
  for (const [feeType, amountVnd] of [
    ['REGISTRATION', 10_000_000n],
    ['PLATE', 500_000n],
    ['OTHER', 1_000_000n],
  ] as const) {
    await prisma.onRoadFeeRule.create({
      data: {
        id: `fee-hcm-${feeType.toLowerCase()}`,
        province: 'Ho Chi Minh',
        category: 'ALL',
        feeType,
        amountVnd,
      },
    });
  }

  // 5.2 Provincial rules for other key markets (Ha Noi, Hai Phong, Can Tho)
  // Note: Da Nang is intentionally unseeded so that E2E tests can verify 400 rejection for unconfigured provinces
  const otherProvinces = [
    { name: 'Ha Noi', plateFee: 20_000_000n },
    { name: 'Hai Phong', plateFee: 1_000_000n },
    { name: 'Can Tho', plateFee: 1_000_000n },
  ];

  for (const p of otherProvinces) {
    await prisma.onRoadFeeRule.create({
      data: {
        id: `fee-${p.name.toLowerCase().replace(/\s+/g, '-')}-registration`,
        province: p.name,
        category: 'ALL',
        feeType: 'REGISTRATION',
        amountVnd: 0n,
      },
    });

    await prisma.onRoadFeeRule.create({
      data: {
        id: `fee-${p.name.toLowerCase().replace(/\s+/g, '-')}-plate`,
        province: p.name,
        category: 'ALL',
        feeType: 'PLATE',
        amountVnd: p.plateFee,
      },
    });

    await prisma.onRoadFeeRule.create({
      data: {
        id: `fee-${p.name.toLowerCase().replace(/\s+/g, '-')}-other`,
        province: p.name,
        category: 'ALL',
        feeType: 'OTHER',
        amountVnd: 2_380_000n,
      },
    });
  }

  // 5b. Battery rental plans ("thuê pin"). DEMO BUSINESS DATA: monthly fees and
  // battery values are reasonable research-free figures for the demo storefront
  // backing the "Ưu đãi thuê pin 0 đồng" banner, not committed commercial pricing.
  // Upserted by `code` so re-seeds converge and admin edits to other columns are
  // repaired to the demo baseline; min/maxRangeKm are informational tiering hints
  // for the storefront picker, never pricing inputs.
  const batteryRentalPlans = [
    {
      code: 'THUEPIN-TIEU-CHUAN',
      name: 'Thuê pin Tiêu chuẩn',
      monthlyFeeVnd: 1_900_000n,
      batteryValueVnd: 120_000_000n,
      minRangeKm: null,
      maxRangeKm: 350,
    },
    {
      code: 'THUEPIN-MO-RONG',
      name: 'Thuê pin Mở rộng',
      monthlyFeeVnd: 2_900_000n,
      batteryValueVnd: 180_000_000n,
      minRangeKm: 351,
      maxRangeKm: 500,
    },
    {
      code: 'THUEPIN-CAO-CAP',
      name: 'Thuê pin Cao cấp',
      monthlyFeeVnd: 3_900_000n,
      batteryValueVnd: 240_000_000n,
      minRangeKm: 501,
      maxRangeKm: null,
    },
  ];
  for (const plan of batteryRentalPlans) {
    await prisma.batteryRentalPlan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        monthlyFeeVnd: plan.monthlyFeeVnd,
        batteryValueVnd: plan.batteryValueVnd,
        minRangeKm: plan.minRangeKm,
        maxRangeKm: plan.maxRangeKm,
        status: 'ACTIVE',
      },
      create: { ...plan, status: 'ACTIVE' },
    });
  }

  // 6. Promotions
  const manhLietPromo = await prisma.promotion.upsert({
    where: { code: 'MANHLIETVN' },
    update: { status: 'ACTIVE' },
    create: {
      code: 'MANHLIETVN',
      name: 'Mãnh liệt Tinh thần Việt Nam',
      description: 'Hỗ trợ trực tiếp 3% giá trị xe cho khách hàng đăng ký chuyển đổi xe điện.',
      discountType: 'PERCENTAGE',
      discountValue: 300n,
      maxDiscountVnd: 50_000_000n,
      minVehiclePriceVnd: 0n,
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 60 * DAY),
      stacking: 'EXCLUSIVE',
    },
  });

  // Attach MANHLIETVN specifically to the Lạc Việt EV lineup models.
  for (const mId of createdLvModelIds) {
    await prisma.promotionModel.upsert({
      where: {
        promotionId_modelId: {
          promotionId: manhLietPromo.id,
          modelId: mId,
        },
      },
      update: {},
      create: {
        promotionId: manhLietPromo.id,
        modelId: mId,
      },
    });
  }

  // Promotion rule fixtures exercised by the e2e suite. They attach to
  // lv-sedan-s8 — the legacy-alias model already hidden from showroom
  // listings — so the showcase lineup keeps clean pricing while the rules
  // (best-exclusive, expiry window, excluded trim) stay covered end to end.
  const fixtureModelId = seededModelsBySlug.get('lv-sedan-s8')?.modelId;
  if (!fixtureModelId) throw new Error('lv-sedan-s8 must be seeded before promotion fixtures');
  const fixtureEcoTrim = await prisma.vehicleTrim.findFirst({
    where: { modelId: fixtureModelId, name: 'Eco' },
  });
  if (!fixtureEcoTrim) throw new Error('lv-sedan-s8 Eco trim must be seeded before promotion fixtures');

  const lacViet5 = await prisma.promotion.upsert({
    where: { code: 'LACVIET5' },
    update: {
      status: 'ACTIVE',
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 30 * DAY),
    },
    create: {
      code: 'LACVIET5',
      name: 'Ưu đãi Lạc Việt EV 5%',
      description: 'Demo campaign: 5% off, capped at 50,000,000 VND.',
      discountType: 'PERCENTAGE',
      discountValue: 500n,
      maxDiscountVnd: 50_000_000n,
      minVehiclePriceVnd: 0n,
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 30 * DAY),
      stacking: 'EXCLUSIVE',
    },
  });

  const expired10 = await prisma.promotion.upsert({
    where: { code: 'EXPIRED10' },
    update: {},
    create: {
      code: 'EXPIRED10',
      name: 'Expired campaign',
      description: 'Always outside its validity window.',
      discountType: 'PERCENTAGE',
      discountValue: 1_000n,
      minVehiclePriceVnd: 0n,
      startsAt: new Date(Date.now() - 30 * DAY),
      endsAt: new Date(Date.now() - DAY),
      stacking: 'EXCLUSIVE',
    },
  });

  const ecoExtra = await prisma.promotion.upsert({
    where: { code: 'ECOEXTRA' },
    update: {
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 30 * DAY),
    },
    create: {
      code: 'ECOEXTRA',
      name: 'Eco trim excluded',
      description: 'Applies to the model but explicitly excludes the Eco trim.',
      discountType: 'FIXED',
      discountValue: 5_000_000n,
      minVehiclePriceVnd: 0n,
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 30 * DAY),
      stacking: 'STACKABLE',
    },
  });

  // Attachments are upserted explicitly (instead of nested creates) so
  // reseeding a database that predates the rebrand converges on lv-sedan-s8.
  for (const promo of [lacViet5, expired10, ecoExtra]) {
    await prisma.promotionModel.upsert({
      where: { promotionId_modelId: { promotionId: promo.id, modelId: fixtureModelId } },
      update: {},
      create: { promotionId: promo.id, modelId: fixtureModelId },
    });
  }
  await prisma.promotionExcludedTrim.upsert({
    where: { promotionId_trimId: { promotionId: ecoExtra.id, trimId: fixtureEcoTrim.id } },
    update: {},
    create: { promotionId: ecoExtra.id, trimId: fixtureEcoTrim.id },
  });

  // 10. Seller and Dealer Manager accounts bound to the flagship dealer
  await prisma.user.upsert({
    where: { email: 'seller@autonova.local' },
    update: { dealerId: dealer.id },
    create: {
      email: 'seller@autonova.local',
      passwordHash: await bcrypt.hash('Seller123!', 12),
      name: 'Trần Văn Bán',
      role: 'SELLER',
      dealerId: dealer.id,
    },
  });

  await prisma.user.upsert({
    where: { email: 'manager@autonova.local' },
    update: { dealerId: dealer.id },
    create: {
      email: 'manager@autonova.local',
      passwordHash: await bcrypt.hash('Manager123!', 12),
      name: 'Lê Minh Quản Lý',
      role: 'DEALER_MANAGER',
      dealerId: dealer.id,
    },
  });

  // 11. Commission rules: global baseline plus a higher SUV rate. The most
  // specific ACTIVE rule wins at accrual time.
  await prisma.commissionRule.upsert({
    where: { id: 'commission-global-all' },
    update: { rateBps: 300 },
    create: { id: 'commission-global-all', category: 'ALL', rateBps: 300 },
  });
  await prisma.commissionRule.upsert({
    where: { id: 'commission-global-suv' },
    update: { rateBps: 500 },
    create: { id: 'commission-global-suv', category: 'SUV', rateBps: 500 },
  });
  await prisma.commissionRule.upsert({
    where: { id: 'commission-hcm-all' },
    update: {},
    create: { id: 'commission-hcm-all', dealerId: dealer.id, category: 'ALL', rateBps: 250 },
  });

  // 12. Coupons (order-level marketing; discounts are computed server-side).
  // Windows are refreshed on re-seed so the demo data (and the e2e suite that
  // depends on it) never ages out of validity.
  await prisma.coupon.upsert({
    where: { code: 'WELCOME500' },
    update: {
      status: 'ACTIVE',
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 90 * DAY),
    },
    create: {
      code: 'WELCOME500',
      name: 'Giảm 5 triệu cho đơn đầu tiên',
      description: 'Áp dụng cho đơn hàng từ 100 triệu VND.',
      discountType: 'FIXED',
      discountValue: 5_000_000n,
      minOrderVnd: 100_000_000n,
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 90 * DAY),
      usageLimit: 1000,
      perUserLimit: 1,
    },
  });
  await prisma.coupon.upsert({
    where: { code: 'TET5PERCENT' },
    update: {
      status: 'ACTIVE',
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 45 * DAY),
    },
    create: {
      code: 'TET5PERCENT',
      name: 'Tết giảm 5%',
      description: 'Giảm 5% giá trị đơn, tối đa 30 triệu VND.',
      discountType: 'PERCENTAGE',
      discountValue: 500n,
      maxDiscountVnd: 30_000_000n,
      minOrderVnd: 200_000_000n,
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 45 * DAY),
      usageLimit: 500,
      perUserLimit: 2,
    },
  });
  await prisma.coupon.upsert({
    where: { code: 'EXPIREDCOUPON' },
    update: {},
    create: {
      code: 'EXPIREDCOUPON',
      name: 'Coupon đã hết hạn',
      discountType: 'FIXED',
      discountValue: 1_000_000n,
      startsAt: new Date(Date.now() - 30 * DAY),
      endsAt: new Date(Date.now() - DAY),
      perUserLimit: 1,
    },
  });

  // 13. Marketing campaigns (utm codes) + storefront banner
  await prisma.marketingCampaign.upsert({
    where: { code: 'TET-2026' },
    update: {
      status: 'RUNNING',
      startsAt: new Date(Date.now() - 7 * DAY),
      endsAt: new Date(Date.now() + 60 * DAY),
    },
    create: {
      code: 'TET-2026',
      name: 'Chiến dịch Tết 2026',
      channel: 'BANNER',
      objective: 'SALES',
      budgetVnd: 200_000_000n,
      status: 'RUNNING',
      startsAt: new Date(Date.now() - 7 * DAY),
      endsAt: new Date(Date.now() + 60 * DAY),
    },
  });
  await prisma.marketingCampaign.upsert({
    where: { code: 'LAUNCH-EMAIL' },
    update: { name: 'Email ra mắt LV-7 MPV' },
    create: {
      code: 'LAUNCH-EMAIL',
      name: 'Email ra mắt LV-7 MPV',
      channel: 'EMAIL',
      objective: 'LEADS',
      budgetVnd: 50_000_000n,
      status: 'DRAFT',
      startsAt: new Date(Date.now() + 7 * DAY),
      endsAt: new Date(Date.now() + 37 * DAY),
    },
  });
  await prisma.banner.upsert({
    where: { id: 'banner-home-strip-1' },
    update: { status: 'ACTIVE' },
    create: {
      id: 'banner-home-strip-1',
      title: 'Lái thử miễn phí — đặt lịch trong 2 phút',
      subtitle: 'Ưu đãi thuê pin 0 đồng cho 100 khách đầu tiên trong tháng này.',
      imageUrl: '/assets/cars/campaign/story-motion.webp',
      linkUrl: '/test-drive',
      placement: 'HOME_STRIP',
      status: 'ACTIVE',
      priority: 10,
    },
  });

  // 14. Newsletter sample
  await prisma.newsletterSubscriber.upsert({
    where: { email: 'early.adopter@autonova.local' },
    update: {},
    create: { email: 'early.adopter@autonova.local', source: 'storefront' },
  });

  // 14b. Rich deterministic commerce/marketing history for admin finance and
  // marketing demos. The rows are namespaced seed-demo-* and converge on reseed;
  // production remains protected by the seed environment guard at the top.
  await seedCommerceDemo(prisma, { adminId: admin.id });

  // 15. Feature flags for the native RAG surface. Env values only bootstrap
  // the first creation; the admin console owns runtime toggles afterwards.
  const ragChatDefault = process.env.RAG_CHAT_ENABLED === 'true';
  const assistantDefault = process.env.RAG_ADMIN_ASSISTANT_ENABLED === 'true';
  const roleConsultDefault = process.env.RAG_ROLE_CONSULT_ENABLED === 'true';
  await prisma.featureFlag.upsert({
    where: { key: 'RAG_CHAT_ENABLED' },
    update: {},
    create: {
      key: 'RAG_CHAT_ENABLED',
      enabled: ragChatDefault,
      description: 'Trả lời chatbot theo kiến thức CMS (RAG).',
    },
  });
  await prisma.featureFlag.upsert({
    where: { key: 'RAG_ADMIN_ASSISTANT_ENABLED' },
    update: {},
    create: {
      key: 'RAG_ADMIN_ASSISTANT_ENABLED',
      enabled: assistantDefault,
      description: 'Trợ lý tư vấn AI cho quản trị.',
    },
  });
  await prisma.featureFlag.upsert({
    where: { key: 'RAG_ROLE_CONSULT_ENABLED' },
    update: {},
    create: {
      key: 'RAG_ROLE_CONSULT_ENABLED',
      enabled: roleConsultDefault,
      description: 'Tư vấn RAG cho người mua và người bán, mỗi bên chỉ thấy dữ liệu của mình.',
    },
  });

  // 16. Knowledge CMS pages backing the RAG chatbot out of the box. Upserts
  // keep them stable across re-seeds; the RAG index picks them up via the
  // normal CMS publish lifecycle once the API is running.
  const knowledgePages = [
    {
      slug: 'chinh-sach-bao-hanh',
      title: 'Chính sách bảo hành & hậu mãi',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Hậu mãi',
          title: 'Chính sách bảo hành & hậu mãi',
          subtitle: 'Cam kết dài hạn cho mọi dòng xe điện',
          description: 'Mọi xe điện được bảo hành 10 năm hoặc 200.000 km, tùy điều kiện nào đến trước.',
          vehicleSlug: 'lv-sport-gt',
          image: '/assets/cars/hero-transparent/lv-sport-gt.webp',
          primaryCta: { label: 'Xem dòng xe', href: '/vehicles' },
        },
        {
          type: 'rich-text',
          heading: 'Bảo hành pin',
          text: 'Pin xe điện được bảo hành 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Suy giảm dung lượng pin vượt ngưỡng cam kết sẽ được thay thế miễn phí tại các xưởng dịch vụ ủy quyền. Bảo hành áp dụng cho chủ xe đầu tiên và các chủ xe kế tiếp theo quy định hiện hành.',
        },
        {
          type: 'rich-text',
          heading: 'Dịch vụ cứu hộ & bảo dưỡng',
          text: 'Khách hàng được cứu hộ miễn phí trong 3 năm đầu trên toàn quốc, hỗ trợ 24/7 qua tổng đài 1900 26 02 88. Bảo dưỡng định kỳ bắt đầu từ 8.000 km hoặc 6 tháng. Mạng lưới xưởng dịch vụ phủ 63 tỉnh thành.',
        },
      ],
    },
    {
      slug: 'huong-dan-dat-coc',
      title: 'Hướng dẫn đặt cọc & thanh toán',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Mua xe',
          title: 'Hướng dẫn đặt cọc & thanh toán',
          subtitle: 'Đặt cọc online trong 4 bước',
          description: 'Chọn mẫu xe và phiên bản, dự toán chi phí lăn bánh, chọn showroom bàn giao rồi thanh toán tiền cọc 10% tổng báo giá.',
          vehicleSlug: 'lv-5-suv',
          image: '/assets/cars/hero-transparent/lv-5-suv.webp',
          primaryCta: { label: 'Cấu hình xe', href: '/configurator' },
        },
        {
          type: 'rich-text',
          heading: 'Quy trình 4 bước',
          text: 'Bước 1: cấu hình xe và tạo báo giá tại trang Cấu hình. Bước 2: kiểm tra chi phí lăn bánh và phương án trả góp. Bước 3: chọn showroom bàn giao xe trên toàn quốc. Bước 4: thanh toán tiền cọc bằng VNPAY-QR, thẻ ATM nội địa hoặc thẻ quốc tế; hệ thống giữ xe cho bạn trong 48 giờ.',
        },
        {
          type: 'rich-text',
          heading: 'Chính sách hoàn cọc',
          text: 'Tiền cọc được hoàn lại đầy đủ khi khách hàng hủy đơn trước khi xe được phân bổ. Sau khi xe đã được phân bổ, việc hủy đơn xem xét theo chính sách của showroom bàn giao; yêu cầu hoàn cọc được quản trị viên duyệt trong mục Vận hành.',
        },
      ],
    },
    {
      slug: 'thue-pin-va-tra-gop',
      title: 'Thuê pin & trả góp',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Tài chính',
          title: 'Thuê pin & trả góp',
          subtitle: 'Sở hữu xe điện theo cách phù hợp với bạn',
          description: 'Chọn mua đứt pin để sở hữu trọn vẹn, hoặc thuê pin để giảm ngay giá xe và trả phí cố định hàng tháng.',
          vehicleSlug: 'lv-5-suv',
          image: '/assets/cars/hero-transparent/lv-5-suv.webp',
          primaryCta: { label: 'Dự toán chi phí', href: '/configurator' },
        },
        {
          type: 'rich-text',
          heading: 'Ba gói thuê pin',
          text: 'Thuê pin Tiêu chuẩn 1.900.000 đồng mỗi tháng cho xe tầm hoạt động đến 350 km, giảm 120 triệu đồng giá xe. Thuê pin Mở rộng 2.900.000 đồng mỗi tháng cho tầm hoạt động 351 đến 500 km, giảm 180 triệu đồng. Thuê pin Cao cấp 3.900.000 đồng mỗi tháng cho tầm hoạt động trên 500 km, giảm 240 triệu đồng. Phí thuê pin là chi phí định kỳ hàng tháng, không nằm trong tổng chi phí lăn bánh một lần và luôn được hiển thị riêng khi bạn cấu hình xe.',
        },
        {
          type: 'rich-text',
          heading: 'Mua đứt pin hay thuê pin',
          text: 'Mua đứt pin phù hợp khi bạn muốn sở hữu trọn vẹn và không phát sinh chi phí định kỳ; pin vẫn được bảo hành 10 năm hoặc 200.000 km. Thuê pin phù hợp khi bạn muốn giảm chi phí ban đầu tới 240 triệu đồng; pin suy giảm dung lượng vượt ngưỡng cam kết được thay thế theo chính sách thuê. Bạn có thể đổi hình thức sở hữu pin theo quy định hiện hành tại showroom.',
        },
        {
          type: 'rich-text',
          heading: 'Mô phỏng trả góp',
          text: 'Công cụ trả góp tại trang Cấu hình xe tính khoản trả hàng tháng theo dư nợ giảm dần hoặc niên kim cố định từ số tiền vay, lãi suất và kỳ hạn bạn nhập. Kết quả chỉ là ước tính tham khảo để bạn dự toán, không phải cam kết tín dụng; phương án chính thức do ngân hàng đối tác phê duyệt. Tiền cọc 10 phần trăm đã thanh toán được trừ vào khoản thanh toán cuối cùng khi nhận xe.',
        },
      ],
    },
    {
      slug: 'huong-dan-lai-thu',
      title: 'Đặt lịch lái thử',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Trải nghiệm',
          title: 'Đặt lịch lái thử',
          subtitle: 'Cảm nhận xe điện trước khi quyết định',
          description: 'Đặt lịch trực tuyến trong một phút, showroom xác nhận theo khung giờ còn trống.',
          vehicleSlug: 'lv-sport-gt',
          image: '/assets/cars/hero-transparent/lv-sport-gt.webp',
          primaryCta: { label: 'Đặt lịch lái thử', href: '/test-drive' },
        },
        {
          type: 'rich-text',
          heading: 'Đặt lịch trong 3 bước',
          text: 'Bước 1: chọn dòng xe bạn muốn trải nghiệm. Bước 2: chọn showroom và khung giờ còn trống trên lịch trực tuyến. Bước 3: xác nhận thông tin liên hệ; yêu cầu được ghi nhận ngay và showroom xác nhận trong giờ làm việc. Bạn có thể theo dõi hoặc hủy lịch trong mục Tài khoản của tôi.',
        },
        {
          type: 'rich-text',
          heading: 'Chuẩn bị cho buổi lái thử',
          text: 'Mang theo giấy phép lái xe hạng phù hợp còn hiệu lực và đến trước giờ hẹn 10 phút để hoàn tất thỏa thuận lái thử. Mỗi buổi kéo dài khoảng 30 đến 45 phút trên cung đường quanh showroom, có nhân viên đồng hành giải thích tính năng. Xe lái thử là xe demo chuẩn của showroom, không phải xe kho bán.',
        },
        {
          type: 'rich-text',
          heading: 'Đổi hoặc hủy lịch',
          text: 'Bạn có thể hủy lịch trước giờ hẹn trên trang Tài khoản mà không mất phí. Nếu cần đổi khung giờ, hủy lịch cũ rồi đặt lịch mới để showroom sắp xếp xe và nhân viên phù hợp. Vào ngày cao điểm cuối tuần, nên đặt trước ít nhất hai ngày.',
        },
      ],
    },
    {
      slug: 'chinh-sach-doi-xe-cu',
      title: 'Chính sách thu cũ đổi mới',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Thu cũ đổi mới',
          title: 'Chính sách thu cũ đổi mới',
          subtitle: 'Đổi xe xăng cũ lấy xe điện mới',
          description: 'Định giá minh bạch, trừ trực tiếp vào báo giá xe mới trong một giao dịch.',
          vehicleSlug: 'lv-7-mpv',
          image: '/assets/cars/hero-transparent/lv-7-mpv.webp',
          primaryCta: { label: 'Định giá xe cũ', href: '/trade-in' },
        },
        {
          type: 'rich-text',
          heading: 'Quy trình 4 bước',
          text: 'Bước 1: gửi yêu cầu trực tuyến với hãng xe, dòng xe, năm sản xuất, số km và hình ảnh xe cũ. Bước 2: showroom tiếp nhận và hẹn thẩm định thực tế tại showroom hoặc tận nơi. Bước 3: nhận báo giá thu mua bằng văn bản; bạn có thể chấp nhận hoặc từ chối mà không mất phí. Bước 4: giá trị xe cũ được trừ trực tiếp vào báo giá xe mới, bạn chỉ thanh toán phần chênh lệch.',
        },
        {
          type: 'rich-text',
          heading: 'Giấy tờ cần chuẩn bị',
          text: 'Đăng ký xe bản gốc, đăng kiểm còn hạn, căn cước công dân của chủ xe và giấy tờ mua bán hợp lệ nếu xe chưa đứng tên bạn. Xe đang thế chấp ngân hàng cần cam kết tất toán trước khi ký hợp đồng. Mỗi yêu cầu thu cũ chỉ áp dụng cho một đơn xe mới và không chuyển nhượng cho tài khoản khác.',
        },
        {
          type: 'rich-text',
          heading: 'Minh bạch định giá',
          text: 'Báo giá thu mua dựa trên năm sản xuất, số km đã đi, tình trạng máy và thân vỏ theo biên bản thẩm định, kèm ghi chú rõ ràng khi trừ các hạng mục cần sửa chữa. Nếu hủy đơn xe mới sau khi đã áp dụng ưu đãi, giá trị thu cũ được giải phóng để bạn dùng cho đơn khác hoặc nhận lại theo thỏa thuận với showroom.',
        },
      ],
    },
    {
      slug: 'huong-dan-sac-pin',
      title: 'Hướng dẫn sạc pin',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Sử dụng',
          title: 'Hướng dẫn sạc pin',
          subtitle: 'Sạc đúng cách, pin bền lâu',
          description: 'Sạc chậm tại nhà cho nhu cầu hàng ngày, sạc nhanh trên đường dài.',
          vehicleSlug: 'lv-5-suv',
          image: '/assets/cars/hero-transparent/lv-5-suv.webp',
          primaryCta: { label: 'Xem dòng xe', href: '/vehicles' },
        },
        {
          type: 'rich-text',
          heading: 'Sạc tại nhà',
          text: 'Bộ sạc treo tường công suất 7,4 kW hoặc 11 kW sạc đầy pin trong khoảng 6 đến 8 giờ, phù hợp sạc qua đêm. Đội kỹ thuật khảo sát và lắp đặt tại nhà miễn phí với đơn xe mới, bao gồm kiểm tra công suất điện và cầu dao riêng. Bạn cũng có thể dùng bộ sạc di động với ổ điện dân dụng khi cần thiết, thời gian sạc sẽ dài hơn.',
        },
        {
          type: 'rich-text',
          heading: 'Sạc nhanh công cộng',
          text: 'Trạm sạc nhanh một chiều công suất cao nạp từ 10 lên 70 phần trăm pin trong khoảng 30 phút, phù hợp hành trình đường dài. Tốc độ sạc tự động giảm sau 80 phần trăm để bảo vệ pin, vì vậy chỉ nên sạc nhanh đủ dùng thay vì chờ đầy. Mạng lưới trạm sạc hiển thị trên bản đồ trong xe và ứng dụng.',
        },
        {
          type: 'rich-text',
          heading: 'Thói quen tốt cho pin',
          text: 'Với nhu cầu hàng ngày, duy trì mức pin từ 20 đến 80 phần trăm giúp tối ưu tuổi thọ; chỉ sạc đầy 100 phần trăm trước chuyến đi xa. Tránh để pin cạn kiệt kéo dài và hạn chế sạc nhanh liên tiếp nhiều lần trong ngày nóng. Khi xe đậu lâu hơn hai tuần, giữ pin ở khoảng 50 phần trăm và tắt các tính năng nền không cần thiết.',
        },
      ],
    },
    {
      slug: 'cam-ket-dich-vu-showroom',
      title: 'Cam kết dịch vụ showroom',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Cam kết',
          title: 'Cam kết dịch vụ showroom',
          subtitle: 'Chuẩn mực vận hành thống nhất toàn quốc',
          description: 'Mọi showroom chính hãng vận hành theo cùng một bộ cam kết dịch vụ được công khai.',
          vehicleSlug: 'lv-7-mpv',
          image: '/assets/cars/hero-transparent/lv-7-mpv.webp',
          primaryCta: { label: 'Tìm showroom', href: '/dealers' },
        },
        {
          type: 'rich-text',
          heading: 'Xác nhận đơn trong 24 giờ',
          text: 'Sau khi bạn đặt cọc thành công, showroom bàn giao xác nhận đơn và chủ động liên hệ trong vòng 24 giờ làm việc để thống nhất tiến độ. Nhân viên bán hàng theo sát đơn của bạn trên hệ thống: từ đặt cọc, phân bổ xe, vận chuyển đến bàn giao; mọi thay đổi trạng thái đều được thông báo qua tài khoản trực tuyến của bạn.',
        },
        {
          type: 'rich-text',
          heading: 'Chuẩn bị xe trước bàn giao',
          text: 'Trước ngày hẹn bàn giao, xe qua kiểm tra xuất xưởng đầy đủ: hệ thống điện, pin, lốp, phanh, phần mềm bản mới nhất, vệ sinh nội ngoại thất và sạc pin tối thiểu 80 phần trăm. Hồ sơ bàn giao gồm hợp đồng, phiếu xuất kho, giấy đăng ký tạm thời và danh mục phụ kiện theo phiên bản. Bạn kiểm tra xe cùng nhân viên trước khi ký nhận.',
        },
        {
          type: 'rich-text',
          heading: 'Minh bạch chi phí',
          text: 'Showroom không thu bất kỳ khoản phí nào ngoài báo giá lăn bánh đã xác nhận trên hệ thống. Mọi phát sinh như phụ kiện bổ sung hoặc thay đổi cấu hình đều cần báo giá mới có xác nhận của bạn. Khoản chi trả của đại lý được hạch toán trên sổ cái nội bộ và không ảnh hưởng tới giá bạn trả.',
        },
      ],
    },
    {
      slug: 'chi-so-kinh-doanh',
      title: 'Giải thích chỉ số kinh doanh',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Dành cho đối tác',
          title: 'Giải thích chỉ số kinh doanh',
          subtitle: 'Đọc đúng các con số trên bảng điều khiển',
          description: 'Định nghĩa thống nhất cho các chỉ số doanh thu, hoa hồng và hiệu quả marketing dành cho đại lý và quản trị viên.',
          vehicleSlug: 'lv-sport-gt',
          image: '/assets/cars/hero-transparent/lv-sport-gt.webp',
          primaryCta: { label: 'Trung tâm đối tác', href: '/seller' },
        },
        {
          type: 'rich-text',
          heading: 'Giá trị giao dịch và doanh thu thuần',
          text: 'Giá trị giao dịch là tổng giá trị đơn hàng trước giảm giá, tính trên các đơn không bị hủy. Doanh thu thuần bằng giá trị giao dịch trừ chiết khấu coupon và khuyến mãi. Tiền cọc được ghi nhận khi thanh toán chuyển sang trạng thái thành công; giao dịch thất bại hay hết hạn không được tính. Đơn bị hủy sau khi cọc tạo yêu cầu hoàn tiền và loại khỏi doanh thu thuần kỳ.',
        },
        {
          type: 'rich-text',
          heading: 'Hoa hồng và chi trả đại lý',
          text: 'Hoa hồng nền tảng được tính theo tỷ lệ cấu hình trên doanh thu thuần của từng đơn khi đơn chuyển sang đã cọc. Phần doanh thu còn lại sau hoa hồng được ghi có vào sổ cái đại lý cùng thời điểm. Khoản chi trả được tạo theo kỳ, qua trạng thái chờ duyệt, phê duyệt rồi đã chi; hủy đơn đảo ngược bút toán sổ cái để số dư không bị treo.',
        },
        {
          type: 'rich-text',
          heading: 'Hiệu quả marketing và tồn kho',
          text: 'ROAS 30 ngày là tổng doanh thu ghi nhận từ đơn có gắn chiến dịch chia cho chi tiêu quảng cáo trong 30 ngày gần nhất. Chuyển đổi chiến dịch được ghi khi đơn đầu tiên của khách thanh toán cọc thành công sau điểm chạm; hủy đơn xóa chuyển đổi đó. Tồn kho khả dụng đếm xe trạng thái trong kho tại từng showroom; xe đã giữ hoặc phân bổ cho đơn không còn tính là khả dụng.',
        },
      ],
    },
  ];
  for (const page of knowledgePages) {
    const saved = await prisma.cmsPage.upsert({
      where: { slug: page.slug },
      update: {
        title: page.title,
        blocks: page.blocks as unknown as Prisma.InputJsonValue,
        status: 'PUBLISHED',
        publishedVersion: 1,
        publishedAt: new Date(),
      },
      create: {
        slug: page.slug,
        title: page.title,
        status: 'PUBLISHED',
        blocks: page.blocks as unknown as Prisma.InputJsonValue,
        publishedVersion: 1,
        publishedAt: new Date(),
        createdById: admin.id,
        updatedById: admin.id,
      },
    });
    await prisma.cmsRevision.upsert({
      where: { pageId_version: { pageId: saved.id, version: 1 } },
      update: { title: page.title, blocks: page.blocks as unknown as Prisma.InputJsonValue },
      create: {
        pageId: saved.id,
        version: 1,
        title: page.title,
        blocks: page.blocks as unknown as Prisma.InputJsonValue,
        note: 'Seeded knowledge page',
        createdById: admin.id,
      },
    });
  }

  console.log('Lạc Việt EV seed completed successfully.');
}

void main().finally(() => prisma.$disconnect());
