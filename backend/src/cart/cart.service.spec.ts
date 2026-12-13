import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CartService } from './cart.service';

describe('CartService', () => {
  let service: CartService;
  let prisma: {
    cart: { upsert: jest.Mock; findUnique: jest.Mock };
    cartItem: {
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      deleteMany: jest.Mock;
    };
    productVariant: { findFirst: jest.Mock; findMany: jest.Mock };
    $transaction: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      cart: { upsert: jest.fn(), findUnique: jest.fn() },
      cartItem: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      productVariant: { findFirst: jest.fn(), findMany: jest.fn() },
      $transaction: jest.fn((cb: (tx: unknown) => Promise<unknown>) =>
        cb(prisma),
      ),
    };
    service = new CartService(prisma as unknown as PrismaService);
  });

  it('computes subtotal from live DB prices and flags unavailable items', async () => {
    prisma.cart.upsert.mockResolvedValue({
      id: 'cart-1',
      items: [
        {
          id: 'ci-1',
          quantity: 2,
          variant: {
            id: 'v-1',
            sku: 'SKU-1',
            name: 'Black',
            priceCents: 1500,
            stock: 5,
            isActive: true,
            deletedAt: null,
            product: {
              id: 'p-1',
              name: 'Mouse',
              slug: 'mouse',
              isActive: true,
              deletedAt: null,
              images: [],
            },
          },
        },
        {
          id: 'ci-2',
          quantity: 3,
          variant: {
            id: 'v-2',
            sku: 'SKU-2',
            name: 'White',
            priceCents: 2000,
            stock: 1,
            isActive: true,
            deletedAt: null,
            product: {
              id: 'p-2',
              name: 'Keyboard',
              slug: 'keyboard',
              isActive: true,
              deletedAt: null,
              images: [],
            },
          },
        },
      ],
    });

    const cart = await service.getCart('user-1');
    expect(cart.subtotalCents).toBe(3000);
    expect(cart.totalItems).toBe(5);
    expect(cart.hasUnavailableItems).toBe(true);
    expect(cart.items[1].unavailableReason).toBe('Only 1 left in stock');
  });

  it('rejects adding inactive or missing variant', async () => {
    prisma.productVariant.findFirst.mockResolvedValue(null);

    await expect(
      service.addItem('user-1', { variantId: 'v-missing', quantity: 1 }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects adding quantity exceeding stock', async () => {
    prisma.productVariant.findFirst.mockResolvedValue({ id: 'v-1', stock: 2 });
    prisma.cart.upsert.mockResolvedValue({ id: 'cart-1' });
    prisma.cartItem.findUnique.mockResolvedValue({ id: 'ci-1', quantity: 2 });

    await expect(
      service.addItem('user-1', { variantId: 'v-1', quantity: 1 }),
    ).rejects.toThrow(BadRequestException);
  });
});
