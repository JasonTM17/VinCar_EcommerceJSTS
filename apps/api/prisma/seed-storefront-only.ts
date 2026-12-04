import { PrismaClient } from '@prisma/client';
import { seedStorefrontCatalog } from './storefront-catalog';

async function main() {
  const prisma = new PrismaClient();
  const brand =
    (await prisma.brand.findUnique({ where: { slug: 'lac-viet-ev' } })) ?? (await prisma.brand.findFirst());
  if (!brand) throw new Error('no brand');
  await seedStorefrontCatalog(prisma, brand.id);
  const count = await prisma.vehicleModel.count({
    where: { slug: { in: ['lv-city-h3', 'lv-sedan-s3', 'lv-pickup-p6', 'lv-7-prestige', 'lv-trail-x7'] } },
  });
  console.log(`STOREFRONT_MODELS ${count} BRAND ${brand.slug}`);
  await prisma.$disconnect();
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'seed failed';
  console.error(message.split('\n')[0]);
  process.exit(1);
});
