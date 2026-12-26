import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WishlistService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const items = await this.prisma.wishlistItem.findMany({
      where: {
        userId,
        product: { isActive: true, deletedAt: null },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        product: {
          include: {
            category: { select: { id: true, name: true, slug: true } },
            variants: {
              where: { isActive: true, deletedAt: null },
              orderBy: { priceCents: 'asc' },
            },
            images: { orderBy: { sortOrder: 'asc' }, take: 1 },
          },
        },
      },
    });

    return items.map((item) => item.product);
  }

  async add(userId: string, productId: string): Promise<{ message: string }> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    await this.prisma.wishlistItem.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId },
      update: {},
    });

    return { message: 'Added to wishlist' };
  }

  async remove(
    userId: string,
    productId: string,
  ): Promise<{ message: string }> {
    await this.prisma.wishlistItem.deleteMany({
      where: { userId, productId },
    });
    return { message: 'Removed from wishlist' };
  }
}
