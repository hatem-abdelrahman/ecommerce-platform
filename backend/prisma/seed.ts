import { PrismaClient, Role } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const adminPasswordHash = await argon2.hash('Admin123!', {
    type: argon2.argon2id,
  });
  const customerPasswordHash = await argon2.hash('Customer123!', {
    type: argon2.argon2id,
  });

  const admin = await prisma.user.upsert({
    where: { email: 'admin@store.com' },
    update: {},
    create: {
      email: 'admin@store.com',
      passwordHash: adminPasswordHash,
      firstName: 'Store',
      lastName: 'Admin',
      role: Role.ADMIN,
      isEmailVerified: true,
    },
  });

  const alice = await prisma.user.upsert({
    where: { email: 'alice@store.com' },
    update: {},
    create: {
      email: 'alice@store.com',
      passwordHash: customerPasswordHash,
      firstName: 'Alice',
      lastName: 'Johnson',
      role: Role.CUSTOMER,
      isEmailVerified: true,
    },
  });

  await prisma.user.upsert({
    where: { email: 'bob@store.com' },
    update: {},
    create: {
      email: 'bob@store.com',
      passwordHash: customerPasswordHash,
      firstName: 'Bob',
      lastName: 'Miller',
      role: Role.CUSTOMER,
      isEmailVerified: true,
    },
  });

  const categoriesData = [
    {
      name: 'Electronics',
      slug: 'electronics',
      description: 'Audio, peripherals, and smart devices',
    },
    {
      name: 'Clothing',
      slug: 'clothing',
      description: 'Everyday apparel and essentials',
    },
    {
      name: 'Home & Kitchen',
      slug: 'home-kitchen',
      description: 'Desk and kitchen gear',
    },
    {
      name: 'Accessories',
      slug: 'accessories',
      description: 'Bags, sleeves, and everyday carry',
    },
  ];

  const categories = new Map<string, string>();
  for (const cat of categoriesData) {
    const record = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, description: cat.description },
      create: cat,
    });
    categories.set(cat.slug, record.id);
  }

  const productsData = [
    {
      name: 'Wireless Mechanical Keyboard',
      slug: 'wireless-mechanical-keyboard',
      brand: 'KeyCraft',
      categorySlug: 'electronics',
      description:
        'Compact 75% hot-swappable mechanical keyboard with Bluetooth 5.1 and USB-C.',
      imageUrl: 'https://picsum.photos/seed/keyboard/600/600',
      variants: [
        {
          sku: 'KC-KB-BLK',
          name: 'Matte Black / Tactile',
          attributes: { color: 'Black', switch: 'Tactile' },
          priceCents: 11900,
          stock: 15,
        },
        {
          sku: 'KC-KB-WHT',
          name: 'Chalk White / Linear',
          attributes: { color: 'White', switch: 'Linear' },
          priceCents: 12400,
          stock: 8,
        },
      ],
    },
    {
      name: 'Noise-Canceling Studio Headphones',
      slug: 'noise-canceling-studio-headphones',
      brand: 'SoundWave',
      categorySlug: 'electronics',
      description:
        'Over-ear wireless headphones with 40-hour battery life and active noise cancellation.',
      imageUrl: 'https://picsum.photos/seed/headphones/600/600',
      variants: [
        {
          sku: 'SW-HP-SLV',
          name: 'Silver',
          attributes: { color: 'Silver' },
          priceCents: 19900,
          stock: 12,
        },
        {
          sku: 'SW-HP-MID',
          name: 'Midnight Blue',
          attributes: { color: 'Midnight Blue' },
          priceCents: 19900,
          stock: 0,
        },
      ],
    },
    {
      name: 'Ergonomic Wireless Mouse',
      slug: 'ergonomic-wireless-mouse',
      brand: 'KeyCraft',
      categorySlug: 'electronics',
      description:
        'Lightweight 4000 DPI wireless mouse with silent clicks and multi-device pairing.',
      imageUrl: 'https://picsum.photos/seed/mouse/600/600',
      variants: [
        {
          sku: 'KC-MS-GRY',
          name: 'Space Gray',
          attributes: { color: 'Space Gray' },
          priceCents: 4900,
          stock: 25,
        },
      ],
    },
    {
      name: 'Heavyweight Cotton Hoodie',
      slug: 'heavyweight-cotton-hoodie',
      brand: 'NorthThread',
      categorySlug: 'clothing',
      description:
        '420gsm organic French terry hoodie with relaxed fit and double-lined hood.',
      imageUrl: 'https://picsum.photos/seed/hoodie/600/600',
      variants: [
        {
          sku: 'NT-HD-M-BLK',
          name: 'Medium / Black',
          attributes: { size: 'M', color: 'Black' },
          priceCents: 6800,
          stock: 18,
        },
        {
          sku: 'NT-HD-L-BLK',
          name: 'Large / Black',
          attributes: { size: 'L', color: 'Black' },
          priceCents: 6800,
          stock: 3,
        },
      ],
    },
    {
      name: 'Merino Crewneck Sweater',
      slug: 'merino-crewneck-sweater',
      brand: 'NorthThread',
      categorySlug: 'clothing',
      description:
        'Breathable 100% extra-fine merino wool sweater for year-round layering.',
      imageUrl: 'https://picsum.photos/seed/sweater/600/600',
      variants: [
        {
          sku: 'NT-SW-M-OAT',
          name: 'Medium / Oatmeal',
          attributes: { size: 'M', color: 'Oatmeal' },
          priceCents: 8900,
          stock: 10,
        },
      ],
    },
    {
      name: 'Pour-Over Coffee Kettle',
      slug: 'pour-over-coffee-kettle',
      brand: 'BrewLab',
      categorySlug: 'home-kitchen',
      description:
        'Precision gooseneck electric kettle with variable temperature control.',
      imageUrl: 'https://picsum.photos/seed/kettle/600/600',
      variants: [
        {
          sku: 'BL-KT-BLK',
          name: 'Matte Black 0.9L',
          attributes: { capacity: '0.9L', color: 'Matte Black' },
          priceCents: 7900,
          stock: 14,
        },
      ],
    },
    {
      name: 'Minimalist Laptop Backpack',
      slug: 'minimalist-laptop-backpack',
      brand: 'CarryCo',
      categorySlug: 'accessories',
      description:
        'Water-resistant 20L commuter backpack with padded 16-inch laptop compartment.',
      imageUrl: 'https://picsum.photos/seed/backpack/600/600',
      variants: [
        {
          sku: 'CC-BP-CHR',
          name: 'Charcoal 20L',
          attributes: { color: 'Charcoal', volume: '20L' },
          priceCents: 9500,
          stock: 20,
        },
      ],
    },
  ];

  const createdProducts: { id: string; firstVariantId: string }[] = [];

  for (const prod of productsData) {
    const categoryId = categories.get(prod.categorySlug);
    if (!categoryId) continue;

    const existing = await prisma.product.findUnique({
      where: { slug: prod.slug },
      include: { variants: true },
    });

    if (existing) {
      createdProducts.push({
        id: existing.id,
        firstVariantId: existing.variants[0]?.id ?? '',
      });
      continue;
    }

    const created = await prisma.product.create({
      data: {
        name: prod.name,
        slug: prod.slug,
        brand: prod.brand,
        description: prod.description,
        categoryId,
        variants: {
          create: prod.variants,
        },
        images: {
          create: [
            {
              url: prod.imageUrl,
              altText: prod.name,
              sortOrder: 0,
              isPrimary: true,
            },
          ],
        },
      },
      include: { variants: true },
    });

    createdProducts.push({
      id: created.id,
      firstVariantId: created.variants[0]?.id ?? '',
    });
  }

  // Seed Alice's cart and wishlist
  const aliceCart = await prisma.cart.upsert({
    where: { userId: alice.id },
    update: {},
    create: { userId: alice.id },
  });

  if (createdProducts[0]?.firstVariantId) {
    await prisma.cartItem.upsert({
      where: {
        cartId_variantId: {
          cartId: aliceCart.id,
          variantId: createdProducts[0].firstVariantId,
        },
      },
      update: {},
      create: {
        cartId: aliceCart.id,
        variantId: createdProducts[0].firstVariantId,
        quantity: 1,
      },
    });
  }

  if (createdProducts[2]?.firstVariantId) {
    await prisma.cartItem.upsert({
      where: {
        cartId_variantId: {
          cartId: aliceCart.id,
          variantId: createdProducts[2].firstVariantId,
        },
      },
      update: {},
      create: {
        cartId: aliceCart.id,
        variantId: createdProducts[2].firstVariantId,
        quantity: 2,
      },
    });
  }

  for (const prod of createdProducts.slice(1, 3)) {
    await prisma.wishlistItem.upsert({
      where: {
        userId_productId: {
          userId: alice.id,
          productId: prod.id,
        },
      },
      update: {},
      create: {
        userId: alice.id,
        productId: prod.id,
      },
    });
  }

  const aliceAddresses = await prisma.address.count({
    where: { userId: alice.id, deletedAt: null },
  });
  if (aliceAddresses === 0) {
    await prisma.address.create({
      data: {
        userId: alice.id,
        label: 'Home',
        fullName: 'Alice Johnson',
        phone: '+1-512-555-0142',
        line1: '742 Evergreen Terrace',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
        country: 'US',
        isDefault: true,
      },
    });
  }

  console.log(`Seed complete. Admin: ${admin.email}, Customer: ${alice.email}`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
