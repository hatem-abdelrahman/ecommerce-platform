import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { createHash } from 'crypto';
import { CartService } from '../cart/cart.service';
import { InventoryService } from '../inventory/inventory.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { calculateShippingCents, OrdersService } from './orders.service';

describe('OrdersService', () => {
  let service: OrdersService;
  let tx: {
    idempotencyRecord: { findUnique: jest.Mock; create: jest.Mock };
    address: { findFirst: jest.Mock };
    cart: { findUnique: jest.Mock };
    cartItem: { deleteMany: jest.Mock };
    payment: { updateMany: jest.Mock };
    order: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findUniqueOrThrow: jest.Mock;
      updateMany: jest.Mock;
    };
  };
  let prisma: {
    $transaction: jest.Mock;
    order: { findMany: jest.Mock; findFirst: jest.Mock };
  };
  let inventoryService: {
    deductStockInTx: jest.Mock;
    restoreStockInTx: jest.Mock;
  };
  let cartService: { getCart: jest.Mock };
  let paymentsService: { refundOrderPaymentInTx: jest.Mock };

  beforeEach(() => {
    tx = {
      idempotencyRecord: { findUnique: jest.fn(), create: jest.fn() },
      address: { findFirst: jest.fn() },
      cart: { findUnique: jest.fn() },
      cartItem: { deleteMany: jest.fn() },
      payment: { updateMany: jest.fn() },
      order: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    prisma = {
      $transaction: jest.fn((cb: (client: unknown) => Promise<unknown>) =>
        cb(tx),
      ),
      order: { findMany: jest.fn(), findFirst: jest.fn() },
    };
    inventoryService = {
      deductStockInTx: jest.fn(),
      restoreStockInTx: jest.fn(),
    };
    cartService = { getCart: jest.fn() };
    paymentsService = { refundOrderPaymentInTx: jest.fn() };

    service = new OrdersService(
      prisma as unknown as PrismaService,
      inventoryService as unknown as InventoryService,
      cartService as unknown as CartService,
      paymentsService as unknown as PaymentsService,
    );
  });

  it('calculates flat shipping under $100 and free shipping at/above $100', () => {
    expect(calculateShippingCents(5000)).toBe(1000);
    expect(calculateShippingCents(10000)).toBe(0);
    expect(calculateShippingCents(15000)).toBe(0);
  });

  it('requires Idempotency-Key header on checkout', async () => {
    await expect(
      service.checkout('user-1', { shippingAddressId: 'addr-1' }, ''),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns existing order on duplicate Idempotency-Key without deducting stock', async () => {
    const existingOrder = { id: 'order-1', orderNumber: 'ORD-1', items: [] };
    const hash = createHash('sha256')
      .update(JSON.stringify({ shippingAddressId: 'addr-1' }))
      .digest('hex');
    tx.idempotencyRecord.findUnique.mockResolvedValue({
      orderId: 'order-1',
      requestHash: hash,
    });
    tx.order.findUniqueOrThrow.mockResolvedValue(existingOrder);

    const res = await service.checkout(
      'user-1',
      { shippingAddressId: 'addr-1' },
      'idem-123',
    );

    expect(res).toEqual(existingOrder);
    expect(inventoryService.deductStockInTx).not.toHaveBeenCalled();
  });

  it('rejects Idempotency-Key reused with different payload', async () => {
    tx.idempotencyRecord.findUnique.mockResolvedValue({
      orderId: 'order-1',
      requestHash: 'different-hash',
    });

    await expect(
      service.checkout('user-1', { shippingAddressId: 'addr-1' }, 'idem-123'),
    ).rejects.toThrow(ConflictException);
  });

  it('creates order with server totals, deducts stock, snapshots items, and clears cart', async () => {
    tx.idempotencyRecord.findUnique.mockResolvedValue(null);
    tx.address.findFirst.mockResolvedValue({
      id: 'addr-1',
      fullName: 'Alice',
      phone: '555-0100',
      line1: '123 Main',
      line2: null,
      city: 'Austin',
      state: 'TX',
      postalCode: '78701',
      country: 'US',
    });
    tx.cart.findUnique.mockResolvedValue({
      id: 'cart-1',
      items: [
        {
          variantId: 'v-1',
          quantity: 2,
          variant: {
            sku: 'SKU-1',
            name: 'Black',
            priceCents: 2500,
            isActive: true,
            deletedAt: null,
            product: {
              id: 'p-1',
              name: 'Mouse',
              isActive: true,
              deletedAt: null,
            },
          },
        },
      ],
    });
    tx.order.create.mockResolvedValue({
      id: 'order-1',
      subtotalCents: 5000,
      shippingCents: 1000,
      totalCents: 6000,
      items: [],
    });

    const order = await service.checkout(
      'user-1',
      { shippingAddressId: 'addr-1' },
      'idem-new',
    );

    expect(inventoryService.deductStockInTx).toHaveBeenCalledTimes(1);
    expect(tx.cartItem.deleteMany).toHaveBeenCalledWith({
      where: { cartId: 'cart-1' },
    });
    expect(order.totalCents).toBe(6000);
  });

  it('enforces BOLA ownership check when reading single order', async () => {
    prisma.order.findFirst.mockResolvedValue(null);

    await expect(service.getMyOrder('user-2', 'order-1')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('cancels a PAID order by refunding payment and restoring stock', async () => {
    tx.order.findFirst.mockResolvedValue({
      id: 'ord-1',
      userId: 'u-1',
      status: OrderStatus.PAID,
      paymentStatus: PaymentStatus.SUCCEEDED,
      items: [{ variantId: 'v-1', sku: 'SKU-1', quantity: 2 }],
    });
    tx.order.updateMany.mockResolvedValue({ count: 1 });
    tx.order.findUniqueOrThrow.mockResolvedValue({
      id: 'ord-1',
      status: OrderStatus.CANCELLED,
    });

    const res = await service.cancelMyOrder('u-1', 'ord-1', 'Changed mind');
    expect(res.status).toBe(OrderStatus.CANCELLED);
    expect(paymentsService.refundOrderPaymentInTx).toHaveBeenCalledTimes(1);
    expect(inventoryService.restoreStockInTx).toHaveBeenCalledTimes(1);
  });

  it('rejects customer cancellation once order is SHIPPED', async () => {
    tx.order.findFirst.mockResolvedValue({
      id: 'ord-1',
      status: OrderStatus.SHIPPED,
      items: [],
    });

    await expect(service.cancelMyOrder('u-1', 'ord-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('rejects invalid state transition DELIVERED -> PENDING_PAYMENT', async () => {
    tx.order.findUnique.mockResolvedValue({
      id: 'ord-1',
      status: OrderStatus.DELIVERED,
      items: [],
    });

    await expect(
      service.updateOrderStatusAdmin('ord-1', {
        status: OrderStatus.PENDING_PAYMENT,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('requires tracking carrier and number when shipping order', async () => {
    tx.order.findUnique.mockResolvedValue({
      id: 'ord-1',
      status: OrderStatus.PROCESSING,
      items: [],
    });

    await expect(
      service.updateOrderStatusAdmin('ord-1', {
        status: OrderStatus.SHIPPED,
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
