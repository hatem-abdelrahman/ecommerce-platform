import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { OrderStatus, Role } from '@prisma/client';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuditService } from '../audit/audit.service';
import { CreateCheckoutDto } from './dto/checkout.dto';
import {
  CancelOrderDto,
  UpdateOrderStatusDto,
} from './dto/order-actions.dto';
import { OrdersService } from './orders.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly auditService: AuditService,
  ) {}

  @Get('orders/checkout-preview')
  getCheckoutPreview(@CurrentUser() user: AuthenticatedUser) {
    return this.ordersService.getCheckoutPreview(user.id);
  }

  @Post('orders/checkout')
  checkout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCheckoutDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.ordersService.checkout(user.id, dto, idempotencyKey);
  }

  @Get('orders')
  listMyOrders(@CurrentUser() user: AuthenticatedUser) {
    return this.ordersService.listMyOrders(user.id);
  }

  @Get('orders/:id')
  getMyOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.ordersService.getMyOrder(user.id, id);
  }

  @Post('orders/:id/cancel')
  cancelMyOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
  ) {
    return this.ordersService.cancelMyOrder(user.id, id, dto.reason);
  }

  @Roles(Role.ADMIN)
  @Get('admin/orders')
  listAllAdmin(@Query('status') status?: OrderStatus) {
    return this.ordersService.listAllOrdersAdmin(status);
  }

  @Roles(Role.ADMIN)
  @Patch('admin/orders/:id/status')
  async updateStatusAdmin(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    const order = await this.ordersService.updateOrderStatusAdmin(id, dto);
    await this.auditService.log({
      actorId: admin.id,
      action: 'ORDER_STATUS_UPDATED',
      targetType: 'Order',
      targetId: id,
      metadata: {
        status: dto.status,
        trackingCarrier: dto.trackingCarrier ?? null,
        trackingNumber: dto.trackingNumber ?? null,
      },
    });
    return order;
  }
}
