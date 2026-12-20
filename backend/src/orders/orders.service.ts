import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { CartService } from '../cart/cart.service';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCheckoutDto } from './dto/checkout.dto';

export const FLAT_SHIPPING_CENTS = 1000; // $10.00
export const FREE_SHIPPING_THRESHOLD_CENTS = 10000; // $100.00

export function calculateShippingCents(subtotalCents: number): number {
  if (subtotalCents <= 0) return 0;
  return subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
    ? 0
    : FLAT_SHIPPING_CENTS;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly cartService: CartService,
  ) {}

  async getCheckoutPreview(userId: string) {
    const cart = await this.cartService.getCart(userId);
    const shippingCents = calculateShippingCents(cart.subtotalCents);
    return {
      cart,
      subtotalCents: cart.subtotalCents,
      shippingCents,
      totalCents: cart.subtotalCents + shippingCents,
      freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
    };
  }

  async checkout(
    userId: string,
    dto: CreateCheckoutDto,
    idempotencyKey?: string,
  ) {
    const trimmedKey = idempotencyKey?.trim();
    if (!trimmedKey || trimmedKey.length > 128) {
      throw new BadRequestException(
        'Idempotency-Key header is required (1-128 characters)',
      );
    }

    const requestHash = createHash('sha256')
      .update(JSON.stringify({ shippingAddressId: dto.shippingAddressId }))
      .digest('hex');

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existingIdempotency = await tx.idempotencyRecord.findUnique({
          where: {
            userId_scope_key: {
              userId,
              scope: 'CHECKOUT',
              key: trimmedKey,
            },
          },
        });

        if (existingIdempotency) {
          if (existingIdempotency.requestHash !== requestHash) {
            throw new ConflictException(
              'Idempotency-Key reused with a different checkout payload',
            );
          }
          if (existingIdempotency.orderId) {
            return tx.order.findUniqueOrThrow({
              where: { id: existingIdempotency.orderId },
              include: { items: true },
            });
          }
        }

        const address = await tx.address.findFirst({
          where: {
            id: dto.shippingAddressId,
            userId,
            deletedAt: null,
          },
        });
        if (!address) {
          throw new NotFoundException('Shipping address not found');
        }

        const cart = await tx.cart.findUnique({
          where: { userId },
          include: {
            items: {
              orderBy: { createdAt: 'asc' },
              include: {
                variant: {
                  include: {
                    product: {
                      select: {
                        id: true,
                        name: true,
                        isActive: true,
                        deletedAt: true,
                      },
                    },
                  },
                },
              },
            },
          },
        });

        if (!cart || cart.items.length === 0) {
          throw new BadRequestException('Cannot checkout with an empty cart');
        }

        for (const item of cart.items) {
          if (
            !item.variant.isActive ||
            item.variant.deletedAt ||
            !item.variant.product.isActive ||
            item.variant.product.deletedAt
          ) {
            throw new BadRequestException(
              `Product "${item.variant.product.name}" is no longer available`,
            );
          }
        }

        const subtotalCents = cart.items.reduce(
          (sum, item) => sum + item.variant.priceCents * item.quantity,
          0,
        );
        const shippingCents = calculateShippingCents(subtotalCents);
        const totalCents = subtotalCents + shippingCents;

        const orderId = randomUUID();
        const orderNumber = this.generateOrderNumber();

        await this.inventoryService.deductStockInTx(
          tx,
          cart.items.map((item) => ({
            variantId: item.variantId,
            sku: item.variant.sku,
            quantity: item.quantity,
          })),
          orderId,
        );

        const order = await tx.order.create({
          data: {
            id: orderId,
            orderNumber,
            userId,
            status: OrderStatus.PENDING_PAYMENT,
            paymentStatus: PaymentStatus.PENDING,
            subtotalCents,
            shippingCents,
            totalCents,
            currency: 'USD',
            shippingFullName: address.fullName,
            shippingPhone: address.phone,
            shippingLine1: address.line1,
            shippingLine2: address.line2,
            shippingCity: address.city,
            shippingState: address.state,
            shippingPostalCode: address.postalCode,
            shippingCountry: address.country,
            items: {
              create: cart.items.map((item) => ({
                productId: item.variant.product.id,
                variantId: item.variantId,
                productName: item.variant.product.name,
                variantName: item.variant.name,
                sku: item.variant.sku,
                unitPriceCents: item.variant.priceCents,
                quantity: item.quantity,
                lineTotalCents: item.variant.priceCents * item.quantity,
              })),
            },
          },
          include: { items: true },
        });

        await tx.idempotencyRecord.create({
          data: {
            userId,
            scope: 'CHECKOUT',
            key: trimmedKey,
            requestHash,
            orderId: order.id,
          },
        });

        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

        return order;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const raced = await this.prisma.idempotencyRecord.findUnique({
          where: {
            userId_scope_key: {
              userId,
              scope: 'CHECKOUT',
              key: trimmedKey,
            },
          },
        });
        if (raced?.orderId) {
          if (raced.requestHash !== requestHash) {
            throw new ConflictException(
              'Idempotency-Key reused with a different checkout payload',
            );
          }
          return this.prisma.order.findUniqueOrThrow({
            where: { id: raced.orderId },
            include: { items: true },
          });
        }
      }
      throw error;
    }
  }

  async listMyOrders(userId: string) {
    return this.prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { items: true },
    });
  }

  async getMyOrder(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: { items: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  private generateOrderNumber(): string {
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(3).toString('hex').toUpperCase();
    return `ORD-${datePart}-${suffix}`;
  }
}
