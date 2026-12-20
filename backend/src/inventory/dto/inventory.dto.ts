import { IsIn, IsInt, NotEquals } from 'class-validator';
import { InventoryMovementReason } from '@prisma/client';

export class AdjustInventoryDto {
  @IsInt()
  @NotEquals(0)
  delta!: number;

  @IsIn([
    InventoryMovementReason.ADMIN_ADJUSTMENT,
    InventoryMovementReason.RESTOCK,
  ])
  reason!: InventoryMovementReason;
}
