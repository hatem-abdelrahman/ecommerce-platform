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
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCheckoutDto } from './dto/checkout.dto';
import { UpdateOrderStatusDto } from './dto/order-actions.dto';

export const FLAT_SHIPPING_CENTS = 1000; // $10.00
export const FREE_SHIPPING_THRESHOLD_CENTS = 10000; // $100.00

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING_PAYMENT]: [OrderStatus.PAID, OrderStatus.CANCELLED],
  [OrderStatus.PAID]: [OrderStatus.PROCESSING, OrderStatus.CANCELLED],
  [OrderStatus.PROCESSING]: [OrderStatus.SHIPPED, OrderStatus.CANCELLED],
  [OrderStatus.SHIPPED]: [OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED]: [],
  [OrderStatus.CANCELLED]: [],
};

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
    private readonly paymentsService: PaymentsService,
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
      include: {
        items: true,
        payments: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            provider: true,
            providerPaymentIntentId: true,
            amountCents: true,
            currency: true,
            status: true,
            failureReason: true,
            createdAt: true,
          },
        },
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  async cancelMyOrder(userId: string, orderId: string, reason?: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, userId },
        include: { items: true },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }

      const cancellable: OrderStatus[] = [
        OrderStatus.PENDING_PAYMENT,
        OrderStatus.PAID,
        OrderStatus.PROCESSING,
      ];
      if (!cancellable.includes(order.status)) {
        throw new ConflictException(
          `Order cannot be cancelled in status ${order.status}`,
        );
      }

      const updated = await tx.order.updateMany({
        where: {
          id: order.id,
          userId,
          status: { in: cancellable },
        },
        data: {
          status: OrderStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelReason: reason ?? 'Cancelled by customer',
        },
      });
      if (updated.count === 0) {
        throw new ConflictException('Order status changed concurrently');
      }

      await tx.payment.updateMany({
        where: { orderId: order.id, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.CANCELLED },
      });

      if (order.paymentStatus === PaymentStatus.SUCCEEDED) {
        await this.paymentsService.refundOrderPaymentInTx(
          tx,
          order.id,
          reason ?? 'Customer order cancellation',
        );
      }

      await this.inventoryService.restoreStockInTx(
        tx,
        order.items
          .filter((i) => i.variantId !== null)
          .map((i) => ({
            variantId: i.variantId as string,
            sku: i.sku,
            quantity: i.quantity,
          })),
        order.id,
      );

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true },
      });
    });
  }

  async listAllOrdersAdmin(status?: OrderStatus) {
    return this.prisma.order.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: { id: true, email: true, firstName: true, lastName: true },
        },
        items: true,
      },
    });
  }

  async updateOrderStatusAdmin(orderId: string, dto: UpdateOrderStatusDto) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }

      const allowed = ALLOWED_ORDER_TRANSITIONS[order.status] ?? [];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException(
          `Invalid order status transition from ${order.status} to ${dto.status}`,
        );
      }

      if (
        dto.status === OrderStatus.SHIPPED &&
        (!dto.trackingCarrier || !dto.trackingNumber)
      ) {
        throw new BadRequestException(
          'trackingCarrier and trackingNumber are required when shipping an order',
        );
      }

      const updated = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: {
          status: dto.status,
          ...(dto.status === OrderStatus.SHIPPED
            ? {
                trackingCarrier: dto.trackingCarrier,
                trackingNumber: dto.trackingNumber,
                shippedAt: new Date(),
              }
            : {}),
          ...(dto.status === OrderStatus.DELIVERED
            ? { deliveredAt: new Date() }
            : {}),
          ...(dto.status === OrderStatus.CANCELLED
            ? {
                cancelledAt: new Date(),
                cancelReason: dto.reason ?? 'Cancelled by admin',
              }
            : {}),
        },
      });
      if (updated.count === 0) {
        throw new ConflictException('Order status changed concurrently');
      }

      if (dto.status === OrderStatus.CANCELLED) {
        await tx.payment.updateMany({
          where: { orderId: order.id, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.CANCELLED },
        });
        if (order.paymentStatus === PaymentStatus.SUCCEEDED) {
          await this.paymentsService.refundOrderPaymentInTx(
            tx,
            order.id,
            dto.reason ?? 'Admin order cancellation',
          );
        }
        await this.inventoryService.restoreStockInTx(
          tx,
          order.items
            .filter((i) => i.variantId !== null)
            .map((i) => ({
              variantId: i.variantId as string,
              sku: i.sku,
              quantity: i.quantity,
            })),
          order.id,
        );
      }

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true },
      });
    });
  }

  private generateOrderNumber(): string {
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(3).toString('hex').toUpperCase();
    return `ORD-${datePart}-${suffix}`;
  }
}
