import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuditService } from '../audit/audit.service';
import { AdjustInventoryDto } from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('admin/inventory')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly auditService: AuditService,
  ) {}

  @Post('variants/:variantId/adjust')
  async adjustStock(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: AdjustInventoryDto,
  ) {
    const result = await this.inventoryService.adjustStockAdmin(variantId, dto);
    await this.auditService.log({
      actorId: admin.id,
      action: 'STOCK_ADJUSTED',
      targetType: 'ProductVariant',
      targetId: variantId,
      metadata: {
        delta: dto.delta,
        reason: dto.reason,
        stockAfter: result.stock,
      },
    });
    return result;
  }

  @Get('variants/:variantId/movements')
  getMovements(@Param('variantId', ParseUUIDPipe) variantId: string) {
    return this.inventoryService.getMovements(variantId);
  }
}
