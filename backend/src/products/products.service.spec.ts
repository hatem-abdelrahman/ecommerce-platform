import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsService } from './products.service';

describe('ProductsService', () => {
  let service: ProductsService;
  let prisma: {
    category: { findFirst: jest.Mock };
    product: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    productVariant: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    $transaction: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      category: { findFirst: jest.fn() },
      product: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      productVariant: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    service = new ProductsService(prisma as unknown as PrismaService);
  });

  it('rejects product creation when category does not exist', async () => {
    prisma.category.findFirst.mockResolvedValue(null);

    await expect(
      service.create({
        name: 'Wireless Mouse',
        categoryId: '00000000-0000-0000-0000-000000000001',
        variants: [
          { sku: 'WM-01', name: 'Black', priceCents: 2999, stock: 10 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate SKU across variants', async () => {
    prisma.category.findFirst.mockResolvedValue({ id: 'cat-1' });
    prisma.product.findUnique.mockResolvedValue(null);
    prisma.productVariant.findMany.mockResolvedValue([{ sku: 'WM-01' }]);

    await expect(
      service.create({
        name: 'Wireless Mouse',
        categoryId: 'cat-1',
        variants: [
          { sku: 'WM-01', name: 'Black', priceCents: 2999, stock: 10 },
        ],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when public product is inactive or missing', async () => {
    prisma.product.findFirst.mockResolvedValue(null);

    await expect(service.findBySlugPublic('inactive-item')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('soft-deletes product instead of hard-deleting', async () => {
    prisma.product.findFirst.mockResolvedValue({ id: 'prod-1' });
    prisma.product.update.mockResolvedValue({});

    const res = await service.softDelete('prod-1');
    expect(res.message).toBe('Product archived');
    const updateCalls = prisma.product.update.mock.calls as Array<
      [{ where: { id: string }; data: { deletedAt: Date; isActive: boolean } }]
    >;
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0][0].where).toEqual({ id: 'prod-1' });
    expect(updateCalls[0][0].data.isActive).toBe(false);
    expect(updateCalls[0][0].data.deletedAt).toBeInstanceOf(Date);
  });
});
