import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CategoriesService } from './categories.service';

describe('CategoriesService', () => {
  let service: CategoriesService;
  let prisma: {
    category: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    product: { count: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      category: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      product: { count: jest.fn() },
    };
    service = new CategoriesService(prisma as unknown as PrismaService);
  });

  it('auto-generates slug on category creation', async () => {
    prisma.category.findUnique.mockResolvedValue(null);
    prisma.category.create.mockResolvedValue({
      id: 'cat-1',
      name: 'Smart Watches',
      slug: 'smart-watches',
    });

    const result = await service.create({ name: 'Smart Watches' });
    expect(result.slug).toBe('smart-watches');
  });

  it('rejects duplicate category slug', async () => {
    prisma.category.findUnique.mockResolvedValue({ id: 'existing' });

    await expect(service.create({ name: 'Electronics' })).rejects.toThrow(
      ConflictException,
    );
  });

  it('prevents deleting a category with active products', async () => {
    prisma.category.findFirst.mockResolvedValue({ id: 'cat-1' });
    prisma.product.count.mockResolvedValue(3);

    await expect(service.remove('cat-1')).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when updating missing category', async () => {
    prisma.category.findFirst.mockResolvedValue(null);

    await expect(
      service.update('missing-id', { name: 'Updated' }),
    ).rejects.toThrow(NotFoundException);
  });
});
