import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  AddCartItemDto,
  MergeCartDto,
  UpdateCartItemDto,
} from './dto/cart.dto';

export interface CartItemView {
  id: string;
  variantId: string;
  sku: string;
  variantName: string;
  productId: string;
  productName: string;
  productSlug: string;
  imageUrl: string | null;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  stock: number;
  available: boolean;
  unavailableReason: string | null;
}

export interface CartView {
  id: string;
  items: CartItemView[];
  totalItems: number;
  subtotalCents: number;
  hasUnavailableItems: boolean;
}

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  async getCart(userId: string): Promise<CartView> {
    const cart = await this.prisma.cart.upsert({
      where: { userId },
      create: { userId },
      update: {},
      include: {
        items: {
          orderBy: { createdAt: 'asc' },
          include: {
            variant: {
              include: {
                product: {
                  include: {
                    images: { orderBy: { sortOrder: 'asc' }, take: 1 },
                  },
                },
              },
            },
          },
        },
      },
    });

    const items: CartItemView[] = cart.items.map((item) => {
      const { variant } = item;
      const { product } = variant;
      const isProductActive =
        product.isActive &&
        !product.deletedAt &&
        variant.isActive &&
        !variant.deletedAt;

      let available = true;
      let unavailableReason: string | null = null;

      if (!isProductActive) {
        available = false;
        unavailableReason = 'Product is no longer available';
      } else if (variant.stock < item.quantity) {
        available = false;
        unavailableReason =
          variant.stock === 0
            ? 'Out of stock'
            : `Only ${variant.stock} left in stock`;
      }

      const unitPriceCents = variant.priceCents;
      const lineTotalCents = unitPriceCents * item.quantity;

      return {
        id: item.id,
        variantId: variant.id,
        sku: variant.sku,
        variantName: variant.name,
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        imageUrl: product.images[0]?.url ?? null,
        quantity: item.quantity,
        unitPriceCents,
        lineTotalCents,
        stock: variant.stock,
        available,
        unavailableReason,
      };
    });

    const subtotalCents = items
      .filter((i) => i.available)
      .reduce((sum, i) => sum + i.lineTotalCents, 0);

    const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);

    return {
      id: cart.id,
      items,
      totalItems,
      subtotalCents,
      hasUnavailableItems: items.some((i) => !i.available),
    };
  }

  async addItem(userId: string, dto: AddCartItemDto): Promise<CartView> {
    const variant = await this.prisma.productVariant.findFirst({
      where: {
        id: dto.variantId,
        isActive: true,
        deletedAt: null,
        product: { isActive: true, deletedAt: null },
      },
      select: { id: true, stock: true },
    });

    if (!variant) {
      throw new NotFoundException('Product variant not found or unavailable');
    }

    await this.prisma.$transaction(async (tx) => {
      const cart = await tx.cart.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });

      const existing = await tx.cartItem.findUnique({
        where: {
          cartId_variantId: { cartId: cart.id, variantId: dto.variantId },
        },
      });

      const nextQty = (existing?.quantity ?? 0) + dto.quantity;
      if (nextQty > variant.stock) {
        throw new BadRequestException(
          `Requested quantity exceeds available stock (${variant.stock})`,
        );
      }

      if (existing) {
        await tx.cartItem.update({
          where: { id: existing.id },
          data: { quantity: nextQty },
        });
      } else {
        await tx.cartItem.create({
          data: {
            cartId: cart.id,
            variantId: dto.variantId,
            quantity: dto.quantity,
          },
        });
      }
    });

    return this.getCart(userId);
  }

  async updateItem(
    userId: string,
    variantId: string,
    dto: UpdateCartItemDto,
  ): Promise<CartView> {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!cart) {
      throw new NotFoundException('Cart not found');
    }

    const existing = await this.prisma.cartItem.findUnique({
      where: { cartId_variantId: { cartId: cart.id, variantId } },
      include: {
        variant: {
          include: { product: { select: { isActive: true, deletedAt: true } } },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Cart item not found');
    }

    const { variant } = existing;
    if (
      !variant.isActive ||
      variant.deletedAt ||
      !variant.product.isActive ||
      variant.product.deletedAt
    ) {
      throw new BadRequestException('Product is no longer available');
    }

    if (dto.quantity > variant.stock) {
      throw new BadRequestException(
        `Requested quantity exceeds available stock (${variant.stock})`,
      );
    }

    await this.prisma.cartItem.update({
      where: { id: existing.id },
      data: { quantity: dto.quantity },
    });

    return this.getCart(userId);
  }

  async removeItem(userId: string, variantId: string): Promise<CartView> {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (cart) {
      await this.prisma.cartItem.deleteMany({
        where: { cartId: cart.id, variantId },
      });
    }
    return this.getCart(userId);
  }

  async mergeCart(userId: string, dto: MergeCartDto): Promise<CartView> {
    if (dto.items.length === 0) {
      return this.getCart(userId);
    }

    const variantIds = dto.items.map((i) => i.variantId);
    const variants = await this.prisma.productVariant.findMany({
      where: {
        id: { in: variantIds },
        isActive: true,
        deletedAt: null,
        product: { isActive: true, deletedAt: null },
      },
      select: { id: true, stock: true },
    });
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    await this.prisma.$transaction(async (tx) => {
      const cart = await tx.cart.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });

      for (const item of dto.items) {
        const variant = variantMap.get(item.variantId);
        if (!variant || variant.stock <= 0) continue;

        const existing = await tx.cartItem.findUnique({
          where: {
            cartId_variantId: { cartId: cart.id, variantId: item.variantId },
          },
        });

        const mergedQty = Math.min(
          (existing?.quantity ?? 0) + item.quantity,
          variant.stock,
        );

        if (existing) {
          await tx.cartItem.update({
            where: { id: existing.id },
            data: { quantity: mergedQty },
          });
        } else {
          await tx.cartItem.create({
            data: {
              cartId: cart.id,
              variantId: item.variantId,
              quantity: mergedQty,
            },
          });
        }
      }
    });

    return this.getCart(userId);
  }

  async clearCart(userId: string): Promise<CartView> {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (cart) {
      await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    }
    return this.getCart(userId);
  }
}
