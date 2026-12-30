import { PrismaClient } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { accessorySeedsForTrim, upsertAccessoryOptions } from './accessory-options';
import { colorImageOverride } from './color-image-overrides';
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
        const imageUrl = colorImageOverride(car.slug, col.name);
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
              imageUrl: imageUrl ?? null,
            },
          });
        } else if (imageUrl && existingColor.imageUrl !== imageUrl) {
          // Reseeding must repair older databases whose color rows were created
          // before per-color catalog imagery existed.
          await prisma.exteriorColor.update({
            where: { id: existingColor.id },
            data: { imageUrl },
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

  // 4. Test Drive Slots (14 days ahead)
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

  for (let dayOffset = 1; dayOffset <= 14; dayOffset += 1) {
    const slotDay = new Date(tomorrow);
    slotDay.setUTCDate(tomorrow.getUTCDate() + (dayOffset - 1));
    for (const d of dealersList) {
      for (const startTime of ['09:00', '15:00']) {
        await prisma.testDriveSlot.upsert({
          where: { dealerId_date_startTime: { dealerId: d.id, date: slotDay, startTime } },
          update: {},
          create: { dealerId: d.id, date: slotDay, startTime, capacity: 5, booked: 0 },
        });
      }
    }
  }

  // 4b. After-sales service capacity (14 days ahead). The composite natural key keeps reseeds
  // idempotent for a given service day while still adding fresh capacity on a
  // later day; existing rows and their booked counts are never rewritten.
  for (let dayOffset = 1; dayOffset <= 14; dayOffset += 1) {
    const serviceDay = new Date(tomorrow);
    serviceDay.setUTCDate(tomorrow.getUTCDate() + (dayOffset - 1));
    for (const d of [dealer, ...dealersList]) {
      for (const slot of [
        { startTime: '09:00', capacity: 3 },
        { startTime: '14:00', capacity: 3 },
      ]) {
        await prisma.dealerServiceSlot.upsert({
          where: { dealerId_date_startTime: { dealerId: d.id, date: serviceDay, startTime: slot.startTime } },
          update: {},
          create: { dealerId: d.id, date: serviceDay, startTime: slot.startTime, capacity: slot.capacity, booked: 0 },
        });
      }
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
  // Default ON unless explicitly set to 'false' — the RAG surface is a core
  // part of the product experience and should be live after a fresh seed.
  const ragChatDefault = process.env.RAG_CHAT_ENABLED !== 'false';
  const assistantDefault = process.env.RAG_ADMIN_ASSISTANT_ENABLED !== 'false';
  const roleConsultDefault = process.env.RAG_ROLE_CONSULT_ENABLED !== 'false';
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
    {
      slug: 'so-sanh-dong-xe',
      title: 'So sánh các dòng xe Lạc Việt EV',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Tư vấn chọn xe',
          title: 'So sánh các dòng xe Lạc Việt EV',
          subtitle: 'Sáu dòng xe điện, một nhu cầu phù hợp cho bạn',
          description: 'Từ mini đô thị đến MPV 7 chỗ cao cấp — bảng so sánh tổng quan giúp bạn chọn đúng mẫu xe.',
          vehicleSlug: 'lv-5-suv',
          image: '/assets/cars/hero-transparent/lv-5-suv.webp',
          primaryCta: { label: 'Xem tất cả dòng xe', href: '/vehicles' },
        },
        {
          type: 'rich-text',
          heading: 'Tổng quan sáu dòng xe',
          text: 'LV-Mini M4 là xe đô thị 4 chỗ nhỏ gọn, giá từ 240 triệu đồng (thuê pin) hoặc 322 triệu đồng (kèm pin), tầm di chuyển 235 km, phù hợp di chuyển nội thành và đỗ xe dễ dàng. LV-Urban C5 là sedan 5 chỗ thanh lịch, giá từ 468 triệu đồng (thuê pin) hoặc 548 triệu đồng (kèm pin), tầm di chuyển 410 km, phù hợp gia đình trẻ và đi làm hàng ngày. LV-5 SUV là SUV 5 chỗ đa dụng, giá từ 675 triệu đồng, tầm di chuyển 420 đến 440 km, phù hợp gia đình cần không gian rộng và đi xa cuối tuần.',
        },
        {
          type: 'rich-text',
          heading: 'Dòng cao cấp và thương mại',
          text: 'LV-Sport GT là coupé thể thao 2 chỗ, giá từ 850 triệu đồng đến 999 triệu đồng, tầm di chuyển 480 đến 540 km, công suất lên đến 450 HP, dành cho khách hàng yêu thích cảm giác lái thể thao. LV-7 MPV là MPV 7 chỗ cao cấp, giá từ 1,566 tỷ đồng đến 2,114 tỷ đồng, tầm di chuyển 602 đến 626 km, phù hợp gia đình đông thành viên hoặc kinh doanh dịch vụ đưa đón. LV-Cargo V9 là van tải 2 chỗ, giá từ 245 triệu đồng (thuê pin) hoặc 295 triệu đồng (kèm pin), tầm di chuyển 300 km, tải trọng đến 900 kg, dành cho kinh doanh vận chuyển hàng hóa nội thành.',
        },
        {
          type: 'rich-text',
          heading: 'Cách chọn xe phù hợp',
          text: 'Nếu bạn di chuyển chủ yếu trong thành phố dưới 50 km mỗi ngày và cần đỗ xe linh hoạt, LV-Mini M4 là lựa chọn kinh tế nhất. Nếu gia đình 4 đến 5 người cần xe đi làm và đi chơi cuối tuần, LV-Urban C5 hoặc LV-5 SUV phù hợp tùy sở thích sedan hay SUV. Nếu bạn cần chở 6 đến 7 người thường xuyên, LV-7 MPV là lựa chọn duy nhất. Nếu bạn kinh doanh vận tải hàng hóa, LV-Cargo V9 tối ưu chi phí đầu tư ban đầu. Đừng ngần ngại đặt lịch lái thử để cảm nhận trực tiếp trước khi quyết định.',
        },
      ],
    },
    {
      slug: 'chi-phi-van-hanh',
      title: 'Chi phí vận hành xe điện so với xe xăng',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Tài chính',
          title: 'Chi phí vận hành xe điện so với xe xăng',
          subtitle: 'Bài toán tổng chi phí sở hữu (TCO) sau 5 năm',
          description: 'Xe điện tiết kiệm đáng kể chi phí nhiên liệu và bảo dưỡng so với xe xăng cùng phân khúc.',
          vehicleSlug: 'lv-urban-c5',
          image: '/assets/cars/hero-transparent/lv-urban-c5.webp',
          primaryCta: { label: 'Dự toán chi phí', href: '/on-road' },
        },
        {
          type: 'rich-text',
          heading: 'Chi phí năng lượng',
          text: 'Với giá điện sinh hoạt trung bình khoảng 3.000 đồng mỗi kWh, chi phí sạc đầy pin LV-Urban C5 (37,23 kWh) khoảng 112.000 đồng cho 410 km, tương đương khoảng 273 đồng mỗi km. Cùng quãng đường đó, xe xăng tiêu thụ 7 lít mỗi 100 km với giá xăng 25.000 đồng mỗi lít tốn khoảng 1.750 đồng mỗi km. Sau 20.000 km một năm, xe điện tiết kiệm khoảng 29 triệu đồng tiền nhiên liệu so với xe xăng cùng phân khúc. Sạc tại trạm nhanh công cộng có giá cao hơn sạc tại nhà, nhưng vẫn thấp hơn đáng kể so với xăng.',
        },
        {
          type: 'rich-text',
          heading: 'Chi phí bảo dưỡng',
          text: 'Xe điện có ít bộ phận chuyển động hơn xe xăng: không cần thay dầu máy, lọc dầu, bugi, dây curoa hay bảo dưỡng hệ thống xả. Bảo dưỡng định kỳ xe điện chủ yếu kiểm tra phanh, lốp, hệ thống làm mát pin và cập nhật phần mềm, chi phí thấp hơn khoảng 40 đến 60 phần trăm so với xe xăng cùng phân khúc. Phanh tái sinh trên xe điện cũng giúp má phanh mòn chậm hơn đáng kể. Pin được bảo hành 10 năm hoặc 200.000 km nên chi phí thay pin không phát sinh trong thời gian bảo hành.',
        },
        {
          type: 'rich-text',
          heading: 'Các chi phí khác cần lưu ý',
          text: 'Ngoài nhiên liệu và bảo dưỡng, chủ xe cần tính phí thuê pin hàng tháng nếu chọn gói thuê pin (từ 1.900.000 đồng mỗi tháng tùy gói), phí bảo hiểm thân vỏ, phí đường bộ và khấu hao. Xe điện thường có giá mua ban đầu cao hơn xe xăng cùng phân khúc nhưng tổng chi phí sở hữu sau 5 năm thường thấp hơn nhờ tiết kiệm nhiên liệu và bảo dưỡng. Công cụ dự toán lăn bánh trên website giúp bạn so sánh tổng chi phí giữa các phương án trước khi quyết định.',
        },
      ],
    },
    {
      slug: 'thu-tuc-dang-ky-dang-kiem',
      title: 'Thủ tục đăng ký & đăng kiểm xe điện',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Pháp lý',
          title: 'Thủ tục đăng ký & đăng kiểm xe điện',
          subtitle: 'Hoàn tất giấy tờ xe trong vài ngày làm việc',
          description: 'Hướng dẫn chi tiết thủ tục đăng ký biển số và đăng kiểm cho xe điện tại Việt Nam.',
          vehicleSlug: 'lv-5-suv',
          image: '/assets/cars/hero-transparent/lv-5-suv.webp',
          primaryCta: { label: 'Tìm showroom', href: '/dealers' },
        },
        {
          type: 'rich-text',
          heading: 'Đăng ký biển số xe',
          text: 'Sau khi nhận xe, chủ xe cần đăng ký biển số tại cơ quan công an nơi cư trú. Hồ sơ gồm: căn cước công dân, hợp đồng mua bán xe, phiếu xuất xưởng, giấy nộp lệ phí trước bạ và tờ khai đăng ký xe. Lệ phí trước bạ cho xe điện hiện được ưu đãi theo chính sách hiện hành; showroom hỗ trợ tư vấn mức phí cụ thể theo địa phương. Biển số được cấp trong khoảng 2 đến 7 ngày làm việc tùy địa phương.',
        },
        {
          type: 'rich-text',
          heading: 'Đăng kiểm lần đầu và định kỳ',
          text: 'Xe mới được miễn đăng kiểm lần đầu trong thời gian theo quy định; sau đó đăng kiểm định kỳ tại các trung tâm đăng kiểm trên toàn quốc. Chu kỳ đăng kiểm cho xe cá nhân không kinh doanh vận tải thường là 24 tháng cho xe dưới 7 năm tuổi và 12 tháng cho xe cũ hơn. Khi đi đăng kiểm, mang theo đăng ký xe, căn cước công dân và giấy chứng nhận bảo hiểm trách nhiệm dân sự còn hiệu lực. Xe điện được kiểm tra các hạng mục an toàn tương tự xe xăng, riêng hệ thống pin và điện cao áp được kiểm tra theo quy chuẩn riêng.',
        },
        {
          type: 'rich-text',
          heading: 'Hỗ trợ từ showroom',
          text: 'Hầu hết showroom Lạc Việt EV hỗ trợ khách hàng hoàn tất thủ tục đăng ký biển số trọn gói với một khoản phí dịch vụ minh bạch được báo trước. Nhân viên showroom sẽ hướng dẫn chuẩn bị hồ sơ, đại diện nộp và theo dõi tiến độ, giúp bạn tiết kiệm thời gian đi lại. Hãy hỏi nhân viên tư vấn về gói hỗ trợ thủ tục khi ký hợp đồng mua xe.',
        },
      ],
    },
    {
      slug: 'bao-hiem-xe-dien',
      title: 'Bảo hiểm xe điện — những điều cần biết',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Bảo vệ tài sản',
          title: 'Bảo hiểm xe điện — những điều cần biết',
          subtitle: 'Bảo vệ toàn diện cho chiếc xe điện của bạn',
          description: 'Các loại bảo hiểm cần có và lưu ý riêng khi mua bảo hiểm cho xe điện.',
          vehicleSlug: 'lv-sport-gt',
          image: '/assets/cars/hero-transparent/lv-sport-gt.webp',
          primaryCta: { label: 'Tư vấn mua xe', href: '/configurator' },
        },
        {
          type: 'rich-text',
          heading: 'Bảo hiểm bắt buộc và tự nguyện',
          text: 'Bảo hiểm trách nhiệm dân sự là bắt buộc với mọi chủ xe khi tham gia giao thông. Ngoài ra, bảo hiểm thân vỏ (vật chất xe) là tự nguyện nhưng được khuyến nghị, đặc biệt với xe điện giá trị cao. Bảo hiểm thân vỏ chi trả chi phí sửa chữa khi xe bị va chạm, ngập nước, cháy nổ hoặc mất cắp theo điều khoản hợp đồng. Một số gói còn bao gồm bảo hiểm thủy kích — rủi ro đặc biệt cần lưu ý với xe điện khi di chuyển qua vùng ngập.',
        },
        {
          type: 'rich-text',
          heading: 'Lưu ý riêng cho pin xe điện',
          text: 'Pin là bộ phận giá trị nhất trên xe điện, chiếm tới 30 đến 40 phần trăm giá trị xe. Khi mua bảo hiểm thân vỏ, hãy kiểm tra kỹ điều khoản về pin: mức khấu trừ, điều kiện bồi thường khi pin suy giảm hoặc hư hỏng do tai nạn, và quy trình giám định pin sau va chạm. Với gói thuê pin, đơn vị cho thuê pin thường đã bao gồm bảo hiểm pin trong phí thuê hàng tháng; khách hàng chỉ cần mua bảo hiểm cho phần thân xe còn lại.',
        },
        {
          type: 'rich-text',
          heading: 'Chọn gói bảo hiểm phù hợp',
          text: 'Phí bảo hiểm thân vỏ thường khoảng 1,5 đến 2 phần trăm giá trị xe mỗi năm, tùy giá trị xe, phạm vi bảo hiểm và mức khấu trừ. Nên so sánh ít nhất ba công ty bảo hiểm, đọc kỹ điều khoản loại trừ (đặc biệt về ngập nước, sửa chữa tại xưởng không ủy quyền) và chọn mức khấu trừ phù hợp với khả năng tài chính. Showroom có thể giới thiệu đối tác bảo hiểm với thủ tục nhanh gọn khi bạn mua xe.',
        },
      ],
    },
    {
      slug: 'faq-tong-hop',
      title: 'Câu hỏi thường gặp về xe điện Lạc Việt EV',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Hỗ trợ',
          title: 'Câu hỏi thường gặp về xe điện Lạc Việt EV',
          subtitle: 'Giải đáp nhanh các thắc mắc phổ biến nhất',
          description: 'Tổng hợp câu trả lời cho những câu hỏi khách hàng hỏi nhiều nhất trước và sau khi mua xe.',
          vehicleSlug: 'lv-mini-m4',
          image: '/assets/cars/hero-transparent/lv-mini-m4.webp',
          primaryCta: { label: 'Đặt câu hỏi với chatbot', href: '/' },
        },
        {
          type: 'rich-text',
          heading: 'Về pin và tầm di chuyển',
          text: 'Pin xe điện Lạc Việt EV được bảo hành 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Tầm di chuyển công bố được đo theo chu trình chuẩn; thực tế phụ thuộc tốc độ, tải trọng, điều hòa và địa hình, thường đạt 80 đến 90 phần trăm con số công bố trong điều kiện hỗn hợp. Pin suy giảm dung lượng tự nhiên khoảng 2 đến 3 phần trăm mỗi năm; nếu suy giảm vượt ngưỡng cam kết trong thời gian bảo hành, pin được thay thế miễn phí. Bạn có thể theo dõi tình trạng pin qua màn hình xe hoặc ứng dụng di động.',
        },
        {
          type: 'rich-text',
          heading: 'Về sạc pin và chi phí',
          text: 'Xe điện có thể sạc tại nhà bằng bộ sạc treo tường 7,4 kW hoặc 11 kW (6 đến 8 giờ đầy pin), sạc di động qua ổ dân dụng (chậm hơn), hoặc sạc nhanh DC tại trạm công cộng (10 đến 70 phần trăm trong khoảng 30 phút). Chi phí sạc tại nhà khoảng 200 đến 300 đồng mỗi km, rẻ hơn nhiều so với xăng. Lắp đặt sạc treo tường tại nhà được khảo sát và lắp miễn phí với đơn xe mới. Khi đi xa, ứng dụng và màn hình xe hiển thị bản đồ trạm sạc dọc tuyến đường.',
        },
        {
          type: 'rich-text',
          heading: 'Về mua xe và hậu mãi',
          text: 'Quy trình mua xe gồm 4 bước: cấu hình và tạo báo giá, dự toán lăn bánh và trả góp, chọn showroom bàn giao, thanh toán cọc 10 phần trăm. Tiền cọc được hoàn đầy đủ nếu hủy trước khi xe được phân bổ. Sau mua, bạn được cứu hộ miễn phí 3 năm đầu toàn quốc 24 trên 7 qua tổng đài 1900 26 02 88, bảo dưỡng định kỳ từ 8.000 km hoặc 6 tháng tại 63 tỉnh thành. Mọi thắc mắc khác, chatbot trên website hoặc tổng đài luôn sẵn sàng hỗ trợ.',
        },
      ],
    },
    {
      slug: 'sac-pin-chung-cu',
      title: 'Sạc xe điện tại chung cư & nhà phố',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Sử dụng',
          title: 'Sạc xe điện tại chung cư & nhà phố',
          subtitle: 'Giải pháp sạc cho người sống ở đô thị',
          description: 'Hướng dẫn thực tế cho chủ xe điện sống trong chung cư, nhà phố không có gara riêng.',
          vehicleSlug: 'lv-mini-m4',
          image: '/assets/cars/hero-transparent/lv-mini-m4.webp',
          primaryCta: { label: 'Xem trạm sạc', href: '/charging' },
        },
        {
          type: 'rich-text',
          heading: 'Sạc tại chung cư',
          text: 'Nhiều chung cư mới đã bố trí khu vực sạc xe điện tại tầng hầm với ổ cắm hoặc trạm sạc chuyên dụng; hãy liên hệ ban quản lý tòa nhà để đăng ký vị trí sạc. Nếu tòa nhà chưa có hạ tầng sạc, bạn có thể đề xuất ban quản lý lắp đặt trạm sạc chung — chi phí thường được chia sẻ giữa các chủ xe điện trong tòa nhà. Một số chủ xe sử dụng bộ sạc di động kéo từ căn hộ xuống hầm qua ổ cắm tạm thời, nhưng cần đảm bảo dây dẫn đủ tải và được ban quản lý cho phép để tránh rủi ro cháy nổ.',
        },
        {
          type: 'rich-text',
          heading: 'Sạc tại nhà phố',
          text: 'Nhà phố có gara hoặc sân trước là điều kiện lý tưởng để lắp bộ sạc treo tường 7,4 kW hoặc 11 kW. Đội kỹ thuật Lạc Việt EV khảo sát và lắp đặt miễn phí với đơn xe mới, bao gồm kiểm tra công suất điện tổng, lắp cầu dao riêng và chống rò điện. Nếu hệ thống điện nhà cũ không đủ tải, kỹ thuật viên sẽ tư vấn nâng cấp. Chi phí điện sạc tại nhà tính theo giá điện sinh hoạt bậc thang; sạc qua đêm thường rơi vào bậc giá thấp hơn.',
        },
        {
          type: 'rich-text',
          heading: 'Kết hợp sạc công cộng',
          text: 'Với chủ xe không thể sạc tại nơi ở, mạng lưới trạm sạc nhanh công cộng phủ rộng là giải pháp thay thế. Nên sạc nhanh đến khoảng 80 phần trăm thay vì 100 phần trăm để tiết kiệm thời gian và bảo vệ pin, vì tốc độ sạc tự động giảm mạnh sau 80 phần trăm. Kết hợp sạc nhanh công cộng cuối tuần và sạc chậm tại nơi làm việc (nếu có ổ cắm) giúp tối ưu chi phí và thời gian. Ứng dụng di động hiển thị trạm sạc còn trống theo thời gian thực.',
        },
      ],
    },
    {
      slug: 'phu-kien-va-tuy-chon',
      title: 'Phụ kiện & gói tùy chọn cho xe điện',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Cá nhân hóa',
          title: 'Phụ kiện & gói tùy chọn cho xe điện',
          subtitle: 'Hoàn thiện chiếc xe theo phong cách của bạn',
          description: 'Tổng quan các phụ kiện chính hãng và gói option theo từng dòng xe.',
          vehicleSlug: 'lv-5-suv',
          image: '/assets/cars/hero-transparent/lv-5-suv.webp',
          primaryCta: { label: 'Xem phụ kiện', href: '/accessories' },
        },
        {
          type: 'rich-text',
          heading: 'Phụ kiện an toàn và tiện ích',
          text: 'Các phụ kiện an toàn phổ biến gồm camera hành trình trước sau, cảm biến lùi, camera 360 độ và film cách nhiệt. Gói hỗ trợ lái ADAS (Advanced Driver Assistance Systems) có trên nhiều dòng xe với các cấp độ khác nhau: ADAS cơ bản trên LV-Urban C5, ADAS cấp độ 2 trên LV-5 SUV, và ADAS toàn diện trên LV-7 MPV, bao gồm ga tự động thích ứng, giữ làn đường, phanh khẩn cấp tự động và cảnh báo điểm mù. Hãy chọn gói ADAS phù hợp với nhu cầu di chuyển thực tế thay vì chọn gói cao nhất.',
        },
        {
          type: 'rich-text',
          heading: 'Phụ kiện nội thất và ngoại thất',
          text: 'Nội thất có các option như bọc vô lăng da cao cấp, thảm lót sàn chính hãng, nội thất da phối hai màu, ghế chỉnh điện có sưởi và làm mát, màn hình giải trí hàng ghế sau. Ngoại thất gồm mâm đúc thể thao 20 inch, cửa sổ trời toàn cảnh Panorama, cửa cốp đóng mở điện thông minh và hiển thị kính lái HUD. Mỗi option có giá niêm yết riêng và được cộng vào báo giá lăn bánh; bạn có thể thêm hoặc bớt option khi cấu hình xe trên website trước khi chốt báo giá.',
        },
        {
          type: 'rich-text',
          heading: 'Lưu ý khi chọn option',
          text: 'Một số option chỉ có trên phiên bản (trim) nhất định — ví dụ ghế cơ trưởng massage chỉ có trên LV-7 MPV Plus. Option lắp đặt sau khi nhận xe thường đắt hơn và có thể ảnh hưởng bảo hành nếu không chính hãng, nên cân nhắc chọn ngay khi cấu hình. Phụ kiện sạc gồm bộ sạc di động 2,2 kW đến 3,5 kW cho nhu cầu cơ bản và bộ sạc treo tường 7,4 kW đến 11 kW cho sạc tại nhà hàng ngày. Trang Phụ kiện trên website liệt kê đầy đủ theo từng dòng xe với giá minh bạch.',
        },
      ],
    },
    {
      slug: 'chinh-sach-doi-tra-khieu-nai',
      title: 'Chính sách đổi trả & khiếu nại',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Quyền lợi khách hàng',
          title: 'Chính sách đổi trả & khiếu nại',
          subtitle: 'Minh bạch và bảo vệ quyền lợi khách hàng',
          description: 'Quy trình đổi trả, hoàn cọc và giải quyết khiếu nại rõ ràng, công bằng.',
          vehicleSlug: 'lv-urban-c5',
          image: '/assets/cars/hero-transparent/lv-urban-c5.webp',
          primaryCta: { label: 'Liên hệ hỗ trợ', href: '/dealers' },
        },
        {
          type: 'rich-text',
          heading: 'Hủy đơn và hoàn cọc',
          text: 'Khách hàng có thể hủy đơn và nhận lại đầy đủ tiền cọc nếu hủy trước khi xe được phân bổ (trạng thái ALLOCATED). Sau khi xe đã được phân bổ, việc hủy đơn được xem xét theo chính sách của showroom bàn giao; yêu cầu hoàn cọc được quản trị viên duyệt trong mục Vận hành và tiền được hoàn về phương thức thanh toán ban đầu. Thời gian xử lý hoàn cọc thường từ 5 đến 10 ngày làm việc tùy ngân hàng. Trạng thái đơn và yêu cầu hoàn tiền luôn hiển thị minh bạch trong tài khoản trực tuyến của bạn.',
        },
        {
          type: 'rich-text',
          heading: 'Khiếu nại về chất lượng xe',
          text: 'Nếu phát hiện lỗi kỹ thuật sau khi nhận xe, liên hệ ngay showroom bàn giao hoặc tổng đài 1900 26 02 88 để được hỗ trợ. Các lỗi thuộc phạm vi bảo hành được sửa chữa miễn phí tại xưởng dịch vụ ủy quyền. Trường hợp lỗi nghiêm trọng không khắc phục được sau nhiều lần sửa, khách hàng có quyền yêu cầu đổi xe mới hoặc hoàn tiền theo quy định pháp luật về bảo vệ quyền lợi người tiêu dùng. Mọi khiếu nại được ghi nhận có mã số theo dõi và phản hồi trong thời gian cam kết.',
        },
        {
          type: 'rich-text',
          heading: 'Kênh tiếp nhận và giải quyết',
          text: 'Ba kênh tiếp nhận khiếu nại: tổng đài 1900 26 02 88 (24 trên 7), chatbot trên website, và trực tiếp tại showroom. Khiếu nại được phân loại theo mức độ: thông tin tư vấn (phản hồi trong 24 giờ), sự cố dịch vụ (xử lý trong 48 giờ), và tranh chấp hợp đồng (chuyển bộ phận pháp chế, giải quyết trong 7 ngày làm việc). Lạc Việt EV cam kết không thu bất kỳ khoản phí nào ngoài báo giá đã xác nhận; mọi phát sinh đều cần báo giá mới có xác nhận của khách hàng.',
        },
      ],
    },
    {
      slug: 'goi-vay-ngan-hang-doi-tac',
      title: 'Gói vay ngân hàng đối tác',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Tài chính',
          title: 'Gói vay ngân hàng đối tác',
          subtitle: 'Lãi suất ưu đãi từ các ngân hàng liên kết',
          description: 'So sánh các gói vay mua xe điện từ ngân hàng đối tác của Lạc Việt EV.',
          vehicleSlug: 'lv-5-suv',
          image: '/assets/cars/hero-transparent/lv-5-suv.webp',
          primaryCta: { label: 'Mô phỏng trả góp', href: '/finance' },
        },
        {
          type: 'rich-text',
          heading: 'Gói lãi suất ưu đãi',
          text: 'Lạc Việt EV liên kết với nhiều ngân hàng thương mại cung cấp gói vay mua xe điện với lãi suất ưu đãi. Gói Lạc Việt 5,0% mỗi năm cố định trong suốt thời gian vay dành cho khách hàng đủ điều kiện theo chương trình khuyến mãi. Gói cố định 7,0% mỗi năm phù hợp khách hàng muốn ổn định khoản trả hàng tháng. Gói tiêu chuẩn 8,5% mỗi năm áp dụng cho hồ sơ thông thường. Lãi suất thực tế do ngân hàng phê duyệt dựa trên hồ sơ tín dụng của từng khách hàng.',
        },
        {
          type: 'rich-text',
          heading: 'Hạn mức và thời hạn vay',
          text: 'Hạn mức vay tối đa 80% giá trị xe, thời hạn vay từ 12 đến 96 tháng tùy gói. Khoản trả trước tối thiểu 20% giá trị xe. Với gói thuê pin, hạn mức vay tính trên giá xe đã trừ giá trị pin. Tiền cọc 10% đã thanh toán được trừ vào khoản thanh toán cuối cùng khi nhận xe. Công cụ mô phỏng trả góp trên website giúp bạn ước tính khoản trả hàng tháng theo phương thức trả đều (annuity) hoặc gốc đều (dư nợ giảm dần).',
        },
        {
          type: 'rich-text',
          heading: 'So sánh phương thức trả nợ',
          text: 'Phương thức trả đều hàng tháng (EQUAL_PAYMENT) giữ khoản thanh toán cố định suốt thời gian vay, phù hợp khách hàng muốn dự toán chi phí hàng tháng ổn định; tổng lãi phải trả cao hơn. Phương thức gốc đều hàng tháng (EQUAL_PRINCIPAL) chia đều tiền gốc mỗi tháng, lãi tính trên dư nợ giảm dần nên khoản trả giảm dần theo thời gian; tổng lãi thấp hơn nhưng áp lực tài chính cao hơn trong những tháng đầu. Hãy dùng công cụ mô phỏng để so sánh hai phương thức trước khi chọn.',
        },
      ],
    },
    {
      slug: 'dieu-kien-vay-tra-gop',
      title: 'Điều kiện vay trả góp mua xe điện',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Tài chính',
          title: 'Điều kiện vay trả góp mua xe điện',
          subtitle: 'Chuẩn bị hồ sơ để được phê duyệt nhanh',
          description: 'Các điều kiện và hồ sơ cần thiết khi vay mua xe điện trả góp.',
          vehicleSlug: 'lv-urban-c5',
          image: '/assets/cars/hero-transparent/lv-urban-c5.webp',
          primaryCta: { label: 'Mô phỏng khoản vay', href: '/finance' },
        },
        {
          type: 'rich-text',
          heading: 'Điều kiện cơ bản',
          text: 'Khách hàng cá nhân từ 18 đến 65 tuổi tại thời điểm kết thúc khoản vay, có quốc tịch Việt Nam hoặc người nước ngoài cư trú hợp pháp. Có thu nhập ổn định tối thiểu theo quy định từng ngân hàng, thường từ 8 đến 10 triệu đồng mỗi tháng với khoản vay phổ thông. Không có nợ xấu nhóm 3 trở lên tại thời điểm xét duyệt. Có tài sản đảm bảo là chính chiếc xe mua hoặc tài sản khác theo yêu cầu ngân hàng.',
        },
        {
          type: 'rich-text',
          heading: 'Hồ sơ cần chuẩn bị',
          text: 'Hồ sơ cá nhân gồm căn cước công dân, sổ hộ khẩu hoặc giấy xác nhận cư trú, giấy đăng ký kết hôn hoặc xác nhận độc thân. Hồ sơ thu nhập gồm hợp đồng lao động, sao kê lương 3 đến 6 tháng gần nhất, hoặc giấy phép kinh doanh và báo cáo thuế với chủ doanh nghiệp. Hồ sơ tài sản đảm bảo gồm giấy tờ xe (nếu dùng xe khác thế chấp) hoặc bất động sản. Showroom hỗ trợ tư vấn và kết nối với ngân hàng đối tác để hoàn thiện hồ sơ.',
        },
        {
          type: 'rich-text',
          heading: 'Quy trình phê duyệt',
          text: 'Bước 1: nộp hồ sơ tại showroom hoặc trực tiếp với ngân hàng. Bước 2: ngân hàng thẩm định hồ sơ và định giá tài sản đảm bảo, thường mất 3 đến 7 ngày làm việc. Bước 3: nhận thông báo phê duyệt kèm hạn mức, lãi suất và thời hạn cụ thể. Bước 4: ký hợp đồng tín dụng và hợp đồng mua xe, ngân hàng giải ngân trực tiếp cho showroom. Toàn bộ quy trình thường hoàn tất trong 7 đến 14 ngày làm việc. Kết quả mô phỏng trên website chỉ mang tính tham khảo, không phải cam kết tín dụng.',
        },
      ],
    },
    {
      slug: 'tra-no-truoc-han',
      title: 'Trả nợ trước hạn & tái cấu trúc khoản vay',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Tài chính',
          title: 'Trả nợ trước hạn & tái cấu trúc khoản vay',
          subtitle: 'Linh hoạt quản lý khoản vay của bạn',
          description: 'Quy định về trả nợ trước hạn, phí phạt và các phương án tái cấu trúc.',
          vehicleSlug: 'lv-5-suv',
          image: '/assets/cars/hero-transparent/lv-5-suv.webp',
          primaryCta: { label: 'Tính toán khoản vay', href: '/finance' },
        },
        {
          type: 'rich-text',
          heading: 'Trả nợ trước hạn một phần hoặc toàn bộ',
          text: 'Khách hàng có thể trả nợ trước hạn một phần hoặc toàn bộ dư nợ còn lại bất kỳ lúc nào. Phí trả trước hạn thường từ 1 đến 3% trên số tiền trả trước, tùy thời điểm và ngân hàng; một số gói ưu đãi miễn phí trả trước sau 12 đến 24 tháng đầu. Khi trả trước một phần, khách hàng có thể chọn giảm khoản trả hàng tháng (giữ nguyên thời hạn) hoặc rút ngắn thời hạn vay (giữ nguyên khoản trả). Trả trước hạn giúp tiết kiệm đáng kể tổng lãi phải trả.',
        },
        {
          type: 'rich-text',
          heading: 'Tái cấu trúc khi gặp khó khăn',
          text: 'Nếu gặp khó khăn tài chính tạm thời, hãy liên hệ ngân hàng sớm để được xem xét tái cấu trúc: giãn thời hạn vay để giảm khoản trả hàng tháng, tạm hoãn trả gốc trong thời gian nhất định, hoặc chuyển đổi phương thức trả nợ. Ngân hàng xem xét từng trường hợp dựa trên lịch sử thanh toán và tình hình thực tế. Chủ động liên hệ trước khi quá hạn giúp tránh phí phạt và ảnh hưởng điểm tín dụng.',
        },
        {
          type: 'rich-text',
          heading: 'Lưu ý khi tất toán khoản vay',
          text: 'Khi tất toán toàn bộ khoản vay, yêu cầu ngân hàng cấp giấy xác nhận đã hoàn thành nghĩa vụ trả nợ và thực hiện thủ tục giải chấp tài sản đảm bảo (rút giấy tờ xe gốc). Kiểm tra kỹ sao kê cuối cùng để đảm bảo không còn dư nợ hoặc phí phát sinh. Giữ lại toàn bộ chứng từ thanh toán để đối chiếu khi cần. Thời gian giải chấp thường từ 5 đến 15 ngày làm việc tùy ngân hàng.',
        },
      ],
    },
    {
      slug: 'chuong-trinh-uu-dai-hien-hanh',
      title: 'Chương trình ưu đãi & khuyến mãi hiện hành',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Khuyến mãi',
          title: 'Chương trình ưu đãi & khuyến mãi hiện hành',
          subtitle: 'Cập nhật các ưu đãi mới nhất khi mua xe điện',
          description: 'Tổng hợp coupon, quà tặng và ưu đãi tài chính đang áp dụng.',
          vehicleSlug: 'lv-sport-gt',
          image: '/assets/cars/hero-transparent/lv-sport-gt.webp',
          primaryCta: { label: 'Xem dòng xe', href: '/vehicles' },
        },
        {
          type: 'rich-text',
          heading: 'Ưu đãi tài chính',
          text: 'Chương trình hỗ trợ lãi suất 5,0% mỗi năm cố định cho khách hàng vay qua ngân hàng đối tác, áp dụng theo thời gian khuyến mãi. Miễn 100% lệ phí trước bạ cho xe điện theo chính sách hiện hành của Nhà nước, giúp tiết kiệm từ 10 đến 12% giá trị xe tùy địa phương. Gói thuê pin 0 đồng tháng đầu tiên cho khách hàng đặt cọc trong thời gian khuyến mãi. Quà tặng bộ sạc treo tường 7,4 kW trị giá 9,5 triệu đồng cho đơn xe kèm pin.',
        },
        {
          type: 'rich-text',
          heading: 'Coupon và mã giảm giá',
          text: 'Các mã coupon được phát hành theo chiến dịch marketing và có điều kiện áp dụng riêng: giá trị giảm cố định hoặc theo phần trăm, giới hạn số lượt sử dụng mỗi khách hàng và tổng số lượt toàn hệ thống, thời gian hiệu lực cụ thể. Coupon được nhập tại bước tạo báo giá hoặc đặt cọc; hệ thống tự động kiểm tra điều kiện và áp dụng mức giảm hợp lệ. Mỗi đơn hàng chỉ sử dụng một coupon; coupon không có giá trị quy đổi thành tiền mặt.',
        },
        {
          type: 'rich-text',
          heading: 'Cách nhận ưu đãi mới nhất',
          text: 'Đăng ký nhận bản tin qua form trên website để nhận thông báo khuyến mãi qua email. Theo dõi banner ưu đãi trên trang chủ và các kênh mạng xã hội chính thức của Lạc Việt EV. Liên hệ tổng đài 1900 26 02 88 hoặc chatbot trên website để được tư vấn chương trình phù hợp tại thời điểm mua. Nhân viên showroom cũng cập nhật các gói ưu đãi đang chạy khi bạn đến trải nghiệm xe.',
        },
      ],
    },
    {
      slug: 'gioi-thieu-ban-be-nhan-qua',
      title: 'Giới thiệu bạn bè — Cùng nhận quà',
      blocks: [
        {
          type: 'hero',
          eyebrow: 'Ưu đãi',
          title: 'Giới thiệu bạn bè — Cùng nhận quà',
          subtitle: 'Chia sẻ trải nghiệm xe điện, cả hai cùng có lợi',
          description: 'Chương trình referral: bạn và người được giới thiệu đều nhận ưu đãi khi đặt cọc.',
          vehicleSlug: 'lv-mini-m4',
          image: '/assets/cars/hero-transparent/lv-mini-m4.webp',
          primaryCta: { label: 'Tạo tài khoản', href: '/register' },
        },
        {
          type: 'rich-text',
          heading: 'Cách tham gia',
          text: 'Mỗi khách hàng có tài khoản Lạc Việt EV đều nhận một mã giới thiệu riêng. Chia sẻ mã này cho bạn bè, người thân; khi họ đăng ký tài khoản và nhập mã của bạn lúc đặt cọc, cả hai bên đều được ghi nhận ưu đãi. Mã giới thiệu được lưu trong đơn hàng để đảm bảo ghi nhận chính xác. Một mã giới thiệu có thể dùng cho nhiều người được giới thiệu, không giới hạn số lượt.',
        },
        {
          type: 'rich-text',
          heading: 'Quyền lợi hai bên',
          text: 'Người giới thiệu và người được giới thiệu đều nhận khoản ưu đãi bằng tiền theo giá trị công bố tại thời điểm chương trình, được ghi nhận khi đơn hàng của người được giới thiệu thanh toán cọc thành công. Khoản ưu đãi được ghi vào hồ sơ khách hàng và có thể dùng cho đơn hàng tiếp theo hoặc nhận theo thỏa thuận với showroom. Chương trình không áp dụng cho đơn hàng bị hủy sau khi đã ghi nhận ưu đãi.',
        },
        {
          type: 'rich-text',
          heading: 'Lưu ý khi sử dụng mã giới thiệu',
          text: 'Mã giới thiệu chỉ được nhập một lần khi tạo đơn hàng đầu tiên, không thể thêm vào đơn đã tạo. Không được tự giới thiệu chính mình hoặc dùng nhiều tài khoản để trục lợi; các trường hợp vi phạm sẽ bị thu hồi ưu đãi. Giá trị ưu đãi và điều kiện cụ thể có thể thay đổi theo từng thời kỳ; liên hệ tổng đài hoặc chatbot để biết chương trình hiện hành.',
        },
      ],
    },
  ];
  for (const page of knowledgePages) {
    // Derive search metadata from the page hero so a fresh seed is SEO-complete
    // (titles <= 60 chars, descriptions 50-160 chars) and the admin SEO audit
    // starts from clean content instead of warning on every seeded page.
    const heroBlock = page.blocks.find((block) => block.type === 'hero') as
      | { description?: string; subtitle?: string }
      | undefined;
    const cleanSeoText = (value: string) => value.replace(/\s+/g, ' ').trim();
    let seoDescription = cleanSeoText(heroBlock?.description || heroBlock?.subtitle || '');
    if (seoDescription.length < 50) {
      seoDescription = cleanSeoText(`${seoDescription} Thông tin chi tiết và hướng dẫn từ Lạc Việt EV.`);
    }
    if (seoDescription.length < 50) {
      seoDescription = cleanSeoText(`${seoDescription} ${page.title} — cập nhật mới nhất từ Lạc Việt EV.`);
    }
    if (seoDescription.length > 160) {
      seoDescription = `${seoDescription.slice(0, 159).trimEnd()}…`;
    }
    const seoTitle = page.title.length <= 60 ? page.title : `${page.title.slice(0, 59).trimEnd()}…`;
    const saved = await prisma.cmsPage.upsert({
      where: { slug: page.slug },
      update: {
        title: page.title,
        blocks: page.blocks as unknown as Prisma.InputJsonValue,
        seoTitle,
        seoDescription,
        status: 'PUBLISHED',
        publishedVersion: 1,
        publishedAt: new Date(),
      },
      create: {
        slug: page.slug,
        title: page.title,
        blocks: page.blocks as unknown as Prisma.InputJsonValue,
        seoTitle,
        seoDescription,
        status: 'PUBLISHED',
        publishedVersion: 1,
        publishedAt: new Date(),
        createdById: admin.id,
        updatedById: admin.id,
      },
    });
    await prisma.cmsRevision.upsert({
      where: { pageId_version: { pageId: saved.id, version: 1 } },
      update: { title: page.title, blocks: page.blocks as unknown as Prisma.InputJsonValue, seoTitle, seoDescription },
      create: {
        pageId: saved.id,
        version: 1,
        title: page.title,
        blocks: page.blocks as unknown as Prisma.InputJsonValue,
        seoTitle,
        seoDescription,
        note: 'Seeded knowledge page',
        createdById: admin.id,
      },
    });
  }

  console.log('Lạc Việt EV seed completed successfully.');
}

void main().finally(() => prisma.$disconnect());
