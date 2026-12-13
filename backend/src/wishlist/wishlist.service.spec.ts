import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WishlistService } from './wishlist.service';

describe('WishlistService', () => {
  let service: WishlistService;
  let prisma: {
    product: { findFirst: jest.Mock };
    wishlistItem: {
      findMany: jest.Mock;
      upsert: jest.Mock;
      deleteMany: jest.Mock;
    };
  };

  beforeEach(() => {
    prisma = {
      product: { findFirst: jest.fn() },
      wishlistItem: {
        findMany: jest.fn(),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    service = new WishlistService(prisma as unknown as PrismaService);
  });

  it('adds an active product idempotently', async () => {
    prisma.product.findFirst.mockResolvedValue({ id: 'prod-1' });
    prisma.wishlistItem.upsert.mockResolvedValue({});

    const res = await service.add('user-1', 'prod-1');
    expect(res.message).toBe('Added to wishlist');
    expect(prisma.wishlistItem.upsert).toHaveBeenCalledTimes(1);
  });

  it('throws NotFoundException for missing or inactive product', async () => {
    prisma.product.findFirst.mockResolvedValue(null);

    await expect(service.add('user-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('removes item scoped to userId', async () => {
    prisma.wishlistItem.deleteMany.mockResolvedValue({ count: 1 });

    await service.remove('user-1', 'prod-1');
    expect(prisma.wishlistItem.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', productId: 'prod-1' },
    });
  });
});
