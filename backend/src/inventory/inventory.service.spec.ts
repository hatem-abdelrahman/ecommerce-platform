import { BadRequestException, ConflictException } from '@nestjs/common';
import { InventoryMovementReason, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from './inventory.service';

describe('InventoryService', () => {
  let service: InventoryService;
  let tx: {
    $queryRaw: jest.Mock;
    productVariant: { findFirst: jest.Mock };
    inventoryMovement: { findFirst: jest.Mock; create: jest.Mock };
  };
  let prisma: {
    $transaction: jest.Mock;
    inventoryMovement: { findMany: jest.Mock };
  };

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn(),
      productVariant: { findFirst: jest.fn() },
      inventoryMovement: { findFirst: jest.fn(), create: jest.fn() },
    };
    prisma = {
      $transaction: jest.fn((cb: (client: unknown) => Promise<unknown>) =>
        cb(tx),
      ),
      inventoryMovement: { findMany: jest.fn() },
    };
    service = new InventoryService(prisma as unknown as PrismaService);
  });

  it('deducts variants in deterministic sorted order and logs movement', async () => {
    tx.$queryRaw
      .mockResolvedValueOnce([{ id: 'v-a', stock: 4 }])
      .mockResolvedValueOnce([{ id: 'v-b', stock: 9 }]);
    tx.inventoryMovement.create.mockResolvedValue({});

    await service.deductStockInTx(
      tx as unknown as Prisma.TransactionClient,
      [
        { variantId: 'v-b', sku: 'SKU-B', quantity: 1 },
        { variantId: 'v-a', sku: 'SKU-A', quantity: 2 },
      ],
      'order-1',
    );

    expect(tx.inventoryMovement.create).toHaveBeenNthCalledWith(1, {
      data: {
        variantId: 'v-a',
        delta: -2,
        stockAfter: 4,
        reason: InventoryMovementReason.ORDER_DEDUCTION,
        referenceId: 'order-1',
      },
    });
    expect(tx.inventoryMovement.create).toHaveBeenNthCalledWith(2, {
      data: {
        variantId: 'v-b',
        delta: -1,
        stockAfter: 9,
        reason: InventoryMovementReason.ORDER_DEDUCTION,
        referenceId: 'order-1',
      },
    });
  });

  it('throws ConflictException when atomic update returns no rows (oversell protection)', async () => {
    tx.$queryRaw.mockResolvedValue([]);

    await expect(
      service.deductStockInTx(
        tx as unknown as Prisma.TransactionClient,
        [{ variantId: 'v-1', sku: 'SKU-1', quantity: 5 }],
        'order-1',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('skips duplicate restoration for the same orderId (idempotent)', async () => {
    tx.inventoryMovement.findFirst.mockResolvedValue({ id: 'mov-1' });

    await service.restoreStockInTx(
      tx as unknown as Prisma.TransactionClient,
      [{ variantId: 'v-1', sku: 'SKU-1', quantity: 2 }],
      'order-1',
    );

    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('prevents admin stock adjustment from going negative', async () => {
    tx.productVariant.findFirst.mockResolvedValue({ id: 'v-1' });
    tx.$queryRaw.mockResolvedValue([]);

    await expect(
      service.adjustStockAdmin('v-1', {
        delta: -10,
        reason: InventoryMovementReason.ADMIN_ADJUSTMENT,
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
