import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, PaymentStatus, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';

export const LOW_STOCK_THRESHOLD = 5;

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getDashboardOverview() {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [
      revenueAgg,
      totalOrders,
      ordersByStatusRaw,
      totalCustomers,
      bestSellersRaw,
      lowStockVariants,
      recentPaidOrders,
    ] = await Promise.all([
      this.prisma.order.aggregate({
        where: {
          paymentStatus: PaymentStatus.SUCCEEDED,
          status: { not: OrderStatus.CANCELLED },
        },
        _sum: { totalCents: true },
      }),
      this.prisma.order.count(),
      this.prisma.order.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.user.count({
        where: { role: Role.CUSTOMER, deletedAt: null },
      }),
      this.prisma.orderItem.groupBy({
        by: ['productId', 'productName'],
        where: {
          order: {
            paymentStatus: PaymentStatus.SUCCEEDED,
            status: { not: OrderStatus.CANCELLED },
          },
        },
        _sum: { quantity: true, lineTotalCents: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 5,
      }),
      this.prisma.productVariant.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          stock: { lte: LOW_STOCK_THRESHOLD },
          product: { deletedAt: null },
        },
        orderBy: { stock: 'asc' },
        take: 20,
        select: {
          id: true,
          sku: true,
          name: true,
          stock: true,
          priceCents: true,
          product: { select: { id: true, name: true, slug: true } },
        },
      }),
      this.prisma.order.findMany({
        where: {
          createdAt: { gte: thirtyDaysAgo },
          paymentStatus: PaymentStatus.SUCCEEDED,
          status: { not: OrderStatus.CANCELLED },
        },
        select: { createdAt: true, totalCents: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const ordersByStatus = ordersByStatusRaw.reduce<Record<string, number>>(
      (acc, row) => {
        acc[row.status] = row._count._all;
        return acc;
      },
      {},
    );

    const bestSellingProducts = bestSellersRaw.map((row) => ({
      productId: row.productId,
      productName: row.productName,
      unitsSold: row._sum.quantity ?? 0,
      revenueCents: row._sum.lineTotalCents ?? 0,
    }));

    const dailyMap = new Map<
      string,
      { revenueCents: number; ordersCount: number }
    >();
    for (const order of recentPaidOrders) {
      const dateKey = order.createdAt.toISOString().slice(0, 10);
      const entry = dailyMap.get(dateKey) ?? {
        revenueCents: 0,
        ordersCount: 0,
      };
      entry.revenueCents += order.totalCents;
      entry.ordersCount += 1;
      dailyMap.set(dateKey, entry);
    }

    const salesSeries = Array.from(dailyMap.entries()).map(([date, stats]) => ({
      date,
      revenueCents: stats.revenueCents,
      ordersCount: stats.ordersCount,
    }));

    return {
      kpis: {
        totalRevenueCents: revenueAgg._sum.totalCents ?? 0,
        totalOrders,
        totalCustomers,
        lowStockCount: lowStockVariants.length,
      },
      ordersByStatus,
      bestSellingProducts,
      lowStockVariants,
      salesSeries,
    };
  }

  async listCustomers(search?: string) {
    const trimmed = search?.trim();
    return this.prisma.user.findMany({
      where: {
        role: Role.CUSTOMER,
        deletedAt: null,
        ...(trimmed
          ? {
              OR: [
                { email: { contains: trimmed, mode: 'insensitive' } },
                { firstName: { contains: trimmed, mode: 'insensitive' } },
                { lastName: { contains: trimmed, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        isActive: true,
        isEmailVerified: true,
        createdAt: true,
        _count: { select: { orders: true } },
      },
    });
  }

  async setCustomerActive(
    actorId: string,
    targetUserId: string,
    isActive: boolean,
  ) {
    if (actorId === targetUserId) {
      throw new BadRequestException('Cannot modify your own active status');
    }

    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: targetUserId, deletedAt: null },
        select: { id: true, role: true, isActive: true },
      });
      if (!target) {
        throw new NotFoundException('Customer not found');
      }
      if (target.role === Role.ADMIN) {
        throw new BadRequestException('Cannot suspend another admin account');
      }

      const updated = await tx.user.update({
        where: { id: targetUserId },
        data: { isActive },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          isActive: true,
          isEmailVerified: true,
          createdAt: true,
        },
      });

      if (!isActive) {
        await tx.refreshToken.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.auditService.log(
        {
          actorId,
          action: isActive ? 'USER_REACTIVATED' : 'USER_SUSPENDED',
          targetType: 'User',
          targetId: targetUserId,
          metadata: { previousActive: target.isActive, newActive: isActive },
        },
        tx,
      );

      return updated;
    });
  }

  async listAuditLogs() {
    return this.auditService.listRecent(50);
  }
}
