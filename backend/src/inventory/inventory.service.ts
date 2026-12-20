import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InventoryMovementReason, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdjustInventoryDto } from './dto/inventory.dto';

export interface StockDeductionItem {
  variantId: string;
  sku: string;
  quantity: number;
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async deductStockInTx(
    tx: Prisma.TransactionClient,
    items: StockDeductionItem[],
    orderId: string,
  ): Promise<void> {
    // Deterministic ordering prevents PostgreSQL row-lock deadlocks across concurrent checkouts
    const sorted = [...items].sort((a, b) =>
      a.variantId.localeCompare(b.variantId),
    );

    for (const item of sorted) {
      if (item.quantity <= 0) {
        throw new BadRequestException('Quantity must be positive');
      }

      const updated = await tx.$queryRaw<{ id: string; stock: number }[]>`
        UPDATE "ProductVariant"
        SET "stock" = "stock" - ${item.quantity}, "updatedAt" = NOW()
        WHERE "id" = ${item.variantId}
          AND "stock" >= ${item.quantity}
          AND "isActive" = true
          AND "deletedAt" IS NULL
        RETURNING "id", "stock"
      `;

      if (updated.length === 0) {
        throw new ConflictException(
          `Insufficient stock or unavailable variant for SKU ${item.sku}`,
        );
      }

      await tx.inventoryMovement.create({
        data: {
          variantId: item.variantId,
          delta: -item.quantity,
          stockAfter: updated[0].stock,
          reason: InventoryMovementReason.ORDER_DEDUCTION,
          referenceId: orderId,
        },
      });
    }
  }

  async restoreStockInTx(
    tx: Prisma.TransactionClient,
    items: StockDeductionItem[],
    orderId: string,
  ): Promise<void> {
    const sorted = [...items].sort((a, b) =>
      a.variantId.localeCompare(b.variantId),
    );

    for (const item of sorted) {
      const alreadyRestored = await tx.inventoryMovement.findFirst({
        where: {
          variantId: item.variantId,
          referenceId: orderId,
          reason: InventoryMovementReason.ORDER_RESTORE,
        },
        select: { id: true },
      });
      if (alreadyRestored) continue;

      const updated = await tx.$queryRaw<{ id: string; stock: number }[]>`
        UPDATE "ProductVariant"
        SET "stock" = "stock" + ${item.quantity}, "updatedAt" = NOW()
        WHERE "id" = ${item.variantId}
        RETURNING "id", "stock"
      `;

      if (updated.length > 0) {
        await tx.inventoryMovement.create({
          data: {
            variantId: item.variantId,
            delta: item.quantity,
            stockAfter: updated[0].stock,
            reason: InventoryMovementReason.ORDER_RESTORE,
            referenceId: orderId,
          },
        });
      }
    }
  }

  async adjustStockAdmin(variantId: string, dto: AdjustInventoryDto) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productVariant.findFirst({
        where: { id: variantId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException('Variant not found');
      }

      const updated = await tx.$queryRaw<{ id: string; stock: number }[]>`
        UPDATE "ProductVariant"
        SET "stock" = "stock" + ${dto.delta}, "updatedAt" = NOW()
        WHERE "id" = ${variantId}
          AND "stock" + ${dto.delta} >= 0
          AND "deletedAt" IS NULL
        RETURNING "id", "stock"
      `;

      if (updated.length === 0) {
        throw new BadRequestException(
          'Adjustment would result in negative stock',
        );
      }

      await tx.inventoryMovement.create({
        data: {
          variantId,
          delta: dto.delta,
          stockAfter: updated[0].stock,
          reason: dto.reason,
        },
      });

      return updated[0];
    });
  }

  async getMovements(variantId: string) {
    return this.prisma.inventoryMovement.findMany({
      where: { variantId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}
