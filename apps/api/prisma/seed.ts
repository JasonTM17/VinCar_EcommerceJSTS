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
    },
    create: {
      id: 'dealer-hcm',
      name: 'Lạc Việt EV Landmark 81 - Bình Thạnh',
      province: 'Ho Chi Minh',
      city: 'TP. Hồ Chí Minh',
      address: 'Tầng B1, TTTM Vincom Center Landmark 81, 720A Điện Biên Phủ, Phường 22, Bình Thạnh',
      phone: '1900 26 02 88',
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
    await prisma.dealer.upsert({
      where: { id: d.id },
      update: { name: d.name, address: d.address, phone: d.phone },
      create: d,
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
