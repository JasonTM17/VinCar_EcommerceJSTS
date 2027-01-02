import { Prisma, PrismaClient } from '@prisma/client';
import { upsertInsuranceOptions } from './insurance-options';

type GalleryImage = { src: string; label: string };
type Listing = { popular: boolean; fresh: boolean; offer: boolean };

type Presentation = {
  segment: string;
  bodyStyle: string;
  cardImage: string;
  heroImage: string;
  gallery: GalleryImage[];
  listing: Listing;
  powerHp: number;
  accelLabel: string;
};

type ColorSeed = { name: string; hex: string; surchargeVnd: bigint; imageUrl?: string };
type TrimSeed = {
  name: string;
  basePriceVnd: bigint;
  rangeKm: number;
  batteryKwh: string;
  powerHp: number;
  accelLabel: string;
  colors: ColorSeed[];
  options: { name: string; priceVnd: bigint }[];
};

type ModelSeed = {
  name: string;
  slug: string;
  category: string;
  seats: number;
  powertrain: string;
  trims: TrimSeed[];
};

const img = (src: string, label: string): GalleryImage => ({ src, label });

const PRESENTATION: Record<string, Presentation> = {
  'lv-mini-m4': {
    segment: 'do-thi',
    bodyStyle: 'Mini 4 chỗ',
    cardImage: '/assets/cars/editorial/lv-mini-m4-cutout-sage.webp',
    heroImage: '/assets/cars/studio-4k/lv-mini-m4-pearl.webp',
    gallery: [
      img('/assets/cars/catalog-32/lv-mini-m4-pearl.webp', 'Ngọc trai'),
      img('/assets/cars/catalog-32/lv-mini-m4-champagne.webp', 'Champagne'),
      img('/assets/cars/editorial/lv-mini-m4-front34.webp', 'Góc trước'),
      img('/assets/cars/editorial/lv-mini-m4-detail.webp', 'Chi tiết'),
    ],
    listing: { popular: true, fresh: false, offer: true },
    powerHp: 68,
    accelLabel: '8,9 giây',
  },
  'lv-urban-c5': {
    segment: 'pho-thong',
    bodyStyle: 'CUV 5 chỗ',
    cardImage: '/assets/cars/catalog-32/lv-urban-c5-slate.webp',
    heroImage: '/assets/cars/studio-4k/lv-urban-c5-pearl.webp',
    gallery: [
      img('/assets/cars/catalog-32/lv-urban-c5-pearl.webp', 'Ngọc trai'),
      img('/assets/cars/catalog-32/lv-urban-c5-emerald.webp', 'Lục bảo'),
      img('/assets/cars/editorial/lv-urban-c5-front34.webp', 'Góc trước'),
      img('/assets/cars/editorial/lv-urban-c5-detail.webp', 'Chi tiết'),
    ],
    listing: { popular: true, fresh: false, offer: true },
    powerHp: 201,
    accelLabel: '6,4 giây',
  },
  'lv-5-suv': {
    segment: 'gia-dinh',
    bodyStyle: 'SUV 5 chỗ',
    cardImage: '/assets/cars/color-illustrations/lv-5-suv-crimson-red.webp',
    heroImage: '/assets/cars/hero-transparent/lv-5-suv.webp',
    gallery: [
      img('/assets/cars/studio-4k/lv-5-suv-pearl.webp', 'Studio'),
      img('/assets/cars/catalog-32/lv-5-suv-sapphire.webp', 'Sapphire'),
      img('/assets/cars/editorial/lv-5-suv-front34.webp', 'Góc trước'),
      img('/assets/cars/editorial/lv-5-suv-detail.webp', 'Chi tiết'),
    ],
    listing: { popular: true, fresh: false, offer: false },
    powerHp: 349,
    accelLabel: '5,8 giây',
  },
  'lv-sport-gt': {
    segment: 'hieu-nang',
    bodyStyle: 'Coupe 2 chỗ',
    cardImage: '/assets/cars/catalog-32/lv-sport-gt-cobalt.webp',
    heroImage: '/assets/cars/hero-transparent/lv-sport-gt.webp',
    gallery: [
      img('/assets/cars/studio-4k/lv-sport-gt-pearl.webp', 'Studio'),
      img('/assets/cars/catalog-32/lv-sport-gt-red.webp', 'Đỏ đua'),
      img('/assets/cars/editorial/lv-sport-gt-front34.webp', 'Góc trước'),
      img('/assets/cars/editorial/lv-sport-gt-cockpit.webp', 'Khoang lái'),
    ],
    listing: { popular: true, fresh: false, offer: false },
    powerHp: 450,
    accelLabel: '3,1 giây',
  },
  'lv-sedan-s8': {
    segment: 'gia-dinh',
    bodyStyle: 'SUV 5 chỗ',
    cardImage: '/assets/cars/covers/cover-family.webp',
    heroImage: '/assets/cars/covers/cover-family.webp',
    gallery: [img('/assets/cars/covers/cover-family.webp', 'Gia đình')],
    listing: { popular: false, fresh: false, offer: false },
    powerHp: 201,
    accelLabel: '7,5 giây',
  },
  'lv-7-mpv': {
    segment: 'gia-dinh',
    bodyStyle: 'MPV 7 chỗ',
    cardImage: '/assets/cars/catalog-32/lv-7-mpv-ocean.webp',
    heroImage: '/assets/cars/hero-transparent/lv-7-mpv.webp',
    gallery: [
      img('/assets/cars/editorial/lv-7-mpv-cutout.webp', 'Studio'),
      img('/assets/cars/catalog-32/lv-7-mpv-ocean.webp', 'Đại dương'),
      img('/assets/cars/editorial/lv-7-mpv-front34.webp', 'Góc trước'),
      img('/assets/cars/editorial/lv-7-mpv-detail.webp', 'Chi tiết'),
    ],
    listing: { popular: true, fresh: false, offer: false },
    powerHp: 402,
    accelLabel: '6,2 giây',
  },
  'lv-cargo-v9': {
    segment: 'doanh-nghiep',
    bodyStyle: 'Xe tải van điện',
    cardImage: '/assets/cars/color-illustrations/lv-cargo-v9-industrial-gray.webp',
    heroImage: '/assets/cars/hero-transparent/lv-cargo-v9.webp',
    gallery: [
      img('/assets/cars/studio-4k/lv-cargo-v9-pearl.webp', 'Studio'),
      img('/assets/cars/catalog-32/lv-cargo-v9-white.webp', 'Trắng'),
      img('/assets/cars/editorial/lv-cargo-v9-front34.webp', 'Góc trước'),
      img('/assets/cars/editorial/lv-cargo-v9-detail.webp', 'Khoang hàng'),
    ],
    listing: { popular: false, fresh: false, offer: true },
    powerHp: 45,
    accelLabel: 'Leo dốc 20%',
  },
  'lv-city-h3': {
    segment: 'do-thi',
    bodyStyle: 'Hatchback 5 chỗ',
    cardImage: '/assets/cars/catalog-32/lv-city-h3-yellow.webp',
    heroImage: '/assets/cars/catalog-32/lv-city-h3-pearl.webp',
    gallery: [
      img('/assets/cars/studio-4k/lv-city-h3-pearl.webp', 'Studio'),
      img('/assets/cars/catalog-32/lv-city-h3-yellow.webp', 'Vàng'),
      img('/assets/cars/catalog-32/lv-city-h3-blue.webp', 'Cobalt'),
      img('/assets/cars/catalog-32/lv-city-h3-white.webp', 'Trắng'),
    ],
    listing: { popular: false, fresh: true, offer: true },
    powerHp: 95,
    accelLabel: '9,8 giây',
  },
  'lv-sedan-s3': {
    segment: 'pho-thong',
    bodyStyle: 'Sedan 5 chỗ',
    cardImage: '/assets/cars/catalog-32/lv-sedan-s3-black.webp',
    heroImage: '/assets/cars/covers/cover-sedan-s3-1920w.webp',
    gallery: [
      img('/assets/cars/studio-4k/lv-sedan-s3-pearl.webp', 'Studio'),
      img('/assets/cars/catalog-32/lv-sedan-s3-black.webp', 'Obsidian'),
      img('/assets/cars/covers/cover-sedan-s3-1920w.webp', 'Cabin'),
    ],
    listing: { popular: true, fresh: true, offer: false },
    powerHp: 174,
    accelLabel: '7,8 giây',
  },
  'lv-pickup-p6': {
    segment: 'doanh-nghiep',
    bodyStyle: 'Bán tải điện',
    cardImage: '/assets/cars/catalog-32/lv-pickup-p6-titanium.webp',
    heroImage: '/assets/cars/catalog-32/lv-pickup-p6-silver.webp',
    gallery: [
      img('/assets/cars/catalog-32/lv-pickup-p6-titanium.webp', 'Titanium'),
      img('/assets/cars/catalog-32/lv-pickup-p6-silver.webp', 'Bạc'),
      img('/assets/cars/catalog-32/lv-pickup-p6-black.webp', 'Stealth'),
    ],
    listing: { popular: false, fresh: true, offer: false },
    powerHp: 268,
    accelLabel: '7,2 giây',
  },
  'lv-7-prestige': {
    segment: 'gia-dinh',
    bodyStyle: 'Flagship SUV 7 chỗ',
    cardImage: '/assets/cars/catalog-32/lv-7-prestige-indigo.webp',
    heroImage: '/assets/cars/covers/cover-prestige-1920w.webp',
    gallery: [
      img('/assets/cars/studio-4k/lv-7-prestige-pearl.webp', 'Studio'),
      img('/assets/cars/catalog-32/lv-7-prestige-indigo.webp', 'Indigo'),
      img('/assets/cars/catalog-32/lv-7-prestige-silver.webp', 'Platinum'),
      img('/assets/cars/covers/cover-prestige-1920w.webp', 'Khoang thương gia'),
    ],
    listing: { popular: true, fresh: true, offer: false },
    powerHp: 360,
    accelLabel: '5,4 giây',
  },
  'lv-trail-x7': {
    segment: 'hieu-nang',
    bodyStyle: 'SUV 4x4 địa hình',
    cardImage: '/assets/cars/covers/cover-trail-x7-1920w.webp',
    heroImage: '/assets/cars/covers/cover-trail-x7-2560w.webp',
    gallery: [
      img('/assets/cars/covers/cover-trail-x7-1920w.webp', 'Địa hình'),
      img('/assets/cars/covers/cover-trail-x7-2560w.webp', 'Đỉnh cao'),
    ],
    listing: { popular: false, fresh: true, offer: false },
    powerHp: 360,
    accelLabel: '5,8 giây',
  },
};

const wallCharger = { name: 'Bộ sạc treo tường 7.4kW', priceVnd: 9_500_000n };

const STUDIO_MODELS: ModelSeed[] = [
  {
    name: 'LV-City H3',
    slug: 'lv-city-h3',
    category: 'Hatchback',
    seats: 5,
    powertrain: 'Electric',
    trims: [
      trim('Standard', 295_000_000n, 310, '38.00', 95, '9,8 giây', [
        color('Vàng Năng Động', '#EAB308', '/assets/cars/catalog-32/lv-city-h3-yellow.webp'),
        color('Xanh Cobalt Thành Thị', '#0066CC', '/assets/cars/catalog-32/lv-city-h3-blue.webp'),
        color('Trắng Ngọc Sứ', '#F8FAFC', '/assets/cars/catalog-32/lv-city-h3-white.webp'),
      ]),
      trim('Plus', 330_000_000n, 355, '45.00', 122, '8,4 giây', [
        color('Vàng Năng Động', '#EAB308', '/assets/cars/catalog-32/lv-city-h3-yellow.webp'),
        color('Trắng Ngọc Sứ', '#F8FAFC', '/assets/cars/catalog-32/lv-city-h3-white.webp'),
      ]),
    ],
  },
  {
    name: 'LV-Sedan S3',
    slug: 'lv-sedan-s3',
    category: 'Sedan',
    seats: 5,
    powertrain: 'Electric',
    trims: [
      trim('Standard', 479_000_000n, 430, '60.00', 174, '7,8 giây', [
        color('Đen Obsidian', '#111827', '/assets/cars/catalog-32/lv-sedan-s3-black.webp'),
        color('Ngọc trai', '#F8FAFC', '/assets/cars/color-illustrations/lv-sedan-s3-pearl.webp'),
      ]),
      trim('Plus', 536_000_000n, 495, '72.00', 218, '6,6 giây', [
        color('Đen Obsidian', '#111827', '/assets/cars/catalog-32/lv-sedan-s3-black.webp'),
        color('Ngọc trai', '#F8FAFC', '/assets/cars/color-illustrations/lv-sedan-s3-pearl.webp'),
      ]),
    ],
  },
  {
    name: 'LV-Pickup P6',
    slug: 'lv-pickup-p6',
    category: 'Pickup',
    seats: 5,
    powertrain: 'Electric',
    trims: [
      trim('Standard', 620_000_000n, 410, '78.00', 268, '7,2 giây', [
        color('Xám Titanium Matte', '#6B7280', '/assets/cars/catalog-32/lv-pickup-p6-titanium.webp'),
        color('Bạc Alpine Satin', '#CBD5E1', '/assets/cars/catalog-32/lv-pickup-p6-silver.webp'),
        color('Đen Stealth Graphite', '#18181B', '/assets/cars/catalog-32/lv-pickup-p6-black.webp'),
      ]),
      trim('Plus', 694_000_000n, 480, '92.00', 365, '5,5 giây', [
        color('Xám Titanium Matte', '#6B7280', '/assets/cars/catalog-32/lv-pickup-p6-titanium.webp'),
        color('Đen Stealth Graphite', '#18181B', '/assets/cars/catalog-32/lv-pickup-p6-black.webp'),
      ]),
    ],
  },
  {
    name: 'LV-7 Prestige',
    slug: 'lv-7-prestige',
    category: 'SUV',
    seats: 7,
    powertrain: 'Electric',
    trims: [
      trim('Standard', 950_000_000n, 540, '98.00', 360, '5,4 giây', [
        color('Xanh Indigo Flagship', '#1D3557', '/assets/cars/catalog-32/lv-7-prestige-indigo.webp'),
        color('Bạc Platinum Satin', '#94A3B8', '/assets/cars/catalog-32/lv-7-prestige-silver.webp'),
        color('Đen Obsidian Executive', '#0F172A', '/assets/cars/catalog-32/lv-7-prestige-black.webp'),
      ]),
      trim('Plus', 1_064_000_000n, 600, '112.00', 460, '4,5 giây', [
        color('Xanh Indigo Flagship', '#1D3557', '/assets/cars/catalog-32/lv-7-prestige-indigo.webp'),
        color('Ngọc trai', '#F8FAFC', '/assets/cars/color-illustrations/lv-7-prestige-pearl.webp'),
      ]),
    ],
  },
  {
    name: 'LV-Trail X7',
    slug: 'lv-trail-x7',
    category: 'SUV',
    seats: 5,
    powertrain: 'Electric',
    trims: [
      trim('Standard 4x4', 820_000_000n, 460, '88.00', 360, '5,8 giây', [
        color('Trắng Olive Expedition', '#E7E5E4', '/assets/cars/covers/cover-trail-x7-1920w.webp'),
        color('Xanh Rêu Quân Đội', '#3A543E', '/assets/cars/color-illustrations/lv-trail-x7-forest-green.webp'),
        color('Vàng Cát Sa Mạc', '#C7AF87', '/assets/cars/color-illustrations/lv-trail-x7-desert-sand.webp'),
        color('Đen Obsidian Matte', '#232830', '/assets/cars/color-illustrations/lv-trail-x7-obsidian-black.webp'),
      ]),
      trim('Expedition', 910_000_000n, 520, '102.00', 450, '4,9 giây', [
        color('Trắng Olive Expedition', '#E7E5E4', '/assets/cars/covers/cover-trail-x7-2560w.webp'),
        color('Xanh Rêu Quân Đội', '#3A543E', '/assets/cars/color-illustrations/lv-trail-x7-forest-green.webp'),
        color('Vàng Cát Sa Mạc', '#C7AF87', '/assets/cars/color-illustrations/lv-trail-x7-desert-sand.webp'),
        color('Đen Obsidian Matte', '#232830', '/assets/cars/color-illustrations/lv-trail-x7-obsidian-black.webp'),
      ]),
    ],
  },
];

function color(name: string, hex: string, imageUrl?: string, surchargeVnd = 0n): ColorSeed {
  return { name, hex, surchargeVnd, imageUrl };
}

function trim(
  name: string,
  basePriceVnd: bigint,
  rangeKm: number,
  batteryKwh: string,
  powerHp: number,
  accelLabel: string,
  colors: ColorSeed[],
): TrimSeed {
  return { name, basePriceVnd, rangeKm, batteryKwh, powerHp, accelLabel, colors, options: [wallCharger] };
}

export async function seedStorefrontCatalog(prisma: PrismaClient, brandId: string) {
  for (const car of STUDIO_MODELS) {
    const model = await prisma.vehicleModel.upsert({
      where: { slug: car.slug },
      update: {
        name: car.name,
        category: car.category,
        seats: car.seats,
        powertrain: car.powertrain,
        status: 'PUBLISHED',
      },
      create: {
        brandId,
        name: car.name,
        slug: car.slug,
        category: car.category,
        seats: car.seats,
        powertrain: car.powertrain,
        status: 'PUBLISHED',
      },
    });

    for (const trimSeed of car.trims) {
      const saved = await prisma.vehicleTrim.upsert({
        where: { modelId_name: { modelId: model.id, name: trimSeed.name } },
        update: {
          basePriceVnd: trimSeed.basePriceVnd,
          rangeKm: trimSeed.rangeKm,
          batteryKwh: trimSeed.batteryKwh,
          powerHp: trimSeed.powerHp,
          accelLabel: trimSeed.accelLabel,
        },
        create: {
          modelId: model.id,
          name: trimSeed.name,
          basePriceVnd: trimSeed.basePriceVnd,
          rangeKm: trimSeed.rangeKm,
          batteryKwh: trimSeed.batteryKwh,
          powerHp: trimSeed.powerHp,
          accelLabel: trimSeed.accelLabel,
        },
      });
      for (const col of trimSeed.colors) {
        const existing = await prisma.exteriorColor.findFirst({ where: { trimId: saved.id, name: col.name } });
        if (!existing) {
          await prisma.exteriorColor.create({
            data: {
              trimId: saved.id,
              name: col.name,
              hex: col.hex,
              surchargeVnd: col.surchargeVnd,
              imageUrl: col.imageUrl,
            },
          });
        } else if (col.imageUrl && existing.imageUrl !== col.imageUrl) {
          await prisma.exteriorColor.update({ where: { id: existing.id }, data: { imageUrl: col.imageUrl } });
        }
      }
      for (const opt of trimSeed.options) {
        const existing = await prisma.trimOption.findFirst({ where: { trimId: saved.id, name: opt.name } });
        if (!existing) {
          await prisma.trimOption.create({ data: { trimId: saved.id, name: opt.name, priceVnd: opt.priceVnd } });
        }
      }
      await upsertInsuranceOptions(prisma, { id: saved.id, basePriceVnd: saved.basePriceVnd });
    }
  }

  for (const [slug, presentation] of Object.entries(PRESENTATION)) {
    const model = await prisma.vehicleModel.findUnique({
      where: { slug },
      include: { trims: { orderBy: { basePriceVnd: 'asc' } } },
    });
    if (!model) continue;

    if (!STUDIO_MODELS.some((m) => m.slug === slug)) {
      await prisma.vehicleTrim.updateMany({
        where: { modelId: model.id },
        data: { powerHp: presentation.powerHp, accelLabel: presentation.accelLabel },
      });
    }

    const trims = await prisma.vehicleTrim.findMany({
      where: { modelId: model.id },
      orderBy: { basePriceVnd: 'asc' },
    });
    const specGroups = [
      {
        title: 'Phiên bản',
        rows: trims.map((trimRow) => ({
          label: trimRow.name,
          value: [
            `${trimRow.rangeKm} km`,
            trimRow.batteryKwh ? `${trimRow.batteryKwh.toString()} kWh` : null,
            trimRow.powerHp ? `${trimRow.powerHp} HP` : null,
            trimRow.accelLabel,
          ]
            .filter((part): part is string => Boolean(part))
            .join(' · '),
        })),
      },
      {
        title: 'Khung gầm',
        rows: [
          { label: 'Số chỗ', value: String(model.seats) },
          { label: 'Dẫn động', value: model.powertrain === 'Electric' ? 'Thuần điện' : model.powertrain },
          { label: 'Kiểu dáng', value: presentation.bodyStyle },
        ],
      },
    ];

    await prisma.vehicleModel.update({
      where: { id: model.id },
      data: {
        segment: presentation.segment,
        bodyStyle: presentation.bodyStyle,
        cardImage: presentation.cardImage,
        heroImage: presentation.heroImage,
        gallery: presentation.gallery as unknown as Prisma.InputJsonValue,
        specGroups: specGroups as unknown as Prisma.InputJsonValue,
        listing: presentation.listing as unknown as Prisma.InputJsonValue,
      },
    });
  }
}
