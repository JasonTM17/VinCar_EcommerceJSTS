import type { PrismaClient } from '@prisma/client';
import { TRIM_OPTION_CATEGORY_ACCESSORY } from '../src/catalog/trim-option-categories';

export type AccessorySeed = {
  code: string;
  name: string;
  priceVnd: bigint;
  description: string;
  imageUrl?: string | null;
};

/**
 * Genuine accessory merchandise seeded on representative trims. Compatibility
 * remains trim-scoped (the TrimOption row itself is the compatibility record);
 * the key here is only a seed lookup, never a second product hierarchy.
 */
export const ACCESSORY_SEEDS_BY_MODEL_AND_TRIM: Record<string, readonly AccessorySeed[]> = {
  'lv-mini-m4:Thuê pin': [
    {
      code: 'PHUKIEN-AO-TRUM-XE',
      name: 'Áo trùm xe chống nắng mưa',
      priceVnd: 1_200_000n,
      description: 'Vải phủ chống nắng và mưa nhẹ, form may theo LV-Mini M4; bàn giao cùng xe tại đại lý.',
    },
  ],
  'lv-urban-c5:Thuê pin': [
    {
      code: 'PHUKIEN-SAC-TUONG-74',
      name: 'Bộ sạc treo tường 7.4kW chính hãng',
      priceVnd: 10_500_000n,
      description: 'Sạc AC 7,4 kW chính hãng; đại lý khảo sát và xác nhận phương án lắp đặt phù hợp trước khi thi công.',
    },
  ],
  'lv-urban-c5:Kèm pin': [
    {
      code: 'PHUKIEN-THAM-SAN-CAOSU',
      name: 'Thảm sàn cao su nguyên khối',
      priceVnd: 2_400_000n,
      description: 'Thảm cao su nguyên khối theo form sàn LV-Urban C5, có viền chống trượt và dễ vệ sinh.',
    },
  ],
  'lv-5-suv:Plus': [
    {
      code: 'PHUKIEN-GIA-NOC',
      name: 'Giá nóc thể thao chính hãng',
      priceVnd: 7_500_000n,
      description: 'Thanh giá nóc ngang theo điểm bắt chuẩn của LV-5 SUV, đồng bộ thiết kế ngoại thất.',
    },
  ],
  'lv-7-mpv:Eco 7 Chỗ': [
    {
      code: 'PHUKIEN-CAMERA-HANH-TRINH',
      name: 'Camera hành trình trước sau chính hãng',
      priceVnd: 6_900_000n,
      description: 'Camera trước và sau chính hãng, đấu nguồn theo chuẩn điện của xe và lắp đặt tại đại lý.',
    },
  ],
  'lv-cargo-v9:Kèm pin (Tải 900 kg)': [
    {
      code: 'PHUKIEN-TAM-LOT-THUNG',
      name: 'Tấm lót thùng cao su chống trượt',
      priceVnd: 5_500_000n,
      description: 'Tấm lót cao su chống trượt cho sàn khoang hàng LV-Cargo V9, bề mặt dễ vệ sinh sau vận chuyển.',
    },
  ],
};

export function accessorySeedsForTrim(modelSlug: string, trimName: string): readonly AccessorySeed[] {
  return ACCESSORY_SEEDS_BY_MODEL_AND_TRIM[`${modelSlug}:${trimName}`] ?? [];
}

export function accessoryOptionId(trimId: string, code: string): string {
  return `${trimId}-${code}`;
}

/**
 * Idempotently converges genuine accessory rows. Like the insurance seed, the
 * deterministic id is `<trimId>-<PHUKIEN code>` and the update clause repairs
 * copy/price on reseed without introducing a redundant product-code column.
 */
export async function upsertAccessoryOptions(
  prisma: Pick<PrismaClient, 'trimOption'>,
  trim: { id: string },
  options: readonly AccessorySeed[],
) {
  for (const option of options) {
    const id = accessoryOptionId(trim.id, option.code);
    const imageUrl = option.imageUrl ?? null;
    await prisma.trimOption.upsert({
      where: { id },
      update: {
        name: option.name,
        priceVnd: option.priceVnd,
        description: option.description,
        imageUrl,
        category: TRIM_OPTION_CATEGORY_ACCESSORY,
      },
      create: {
        id,
        trimId: trim.id,
        name: option.name,
        priceVnd: option.priceVnd,
        description: option.description,
        imageUrl,
        category: TRIM_OPTION_CATEGORY_ACCESSORY,
      },
    });
  }
}
