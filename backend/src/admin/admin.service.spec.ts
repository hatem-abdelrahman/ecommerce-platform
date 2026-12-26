import { BadRequestException, NotFoundException } from '@nestjs/common';
import { OrderStatus, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';

describe('AdminService', () => {
  let service: AdminService;
  let tx: {
    user: { findFirst: jest.Mock; update: jest.Mock };
    refreshToken: { updateMany: jest.Mock };
  };
  let prisma: {
    order: {
      aggregate: jest.Mock;
      count: jest.Mock;
      groupBy: jest.Mock;
      findMany: jest.Mock;
    };
    user: { count: jest.Mock; findMany: jest.Mock };
    orderItem: { groupBy: jest.Mock };
    productVariant: { findMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let auditService: { log: jest.Mock; listRecent: jest.Mock };

  beforeEach(() => {
    tx = {
      user: { findFirst: jest.fn(), update: jest.fn() },
      refreshToken: { updateMany: jest.fn() },
    };
    prisma = {
      order: {
        aggregate: jest.fn(),
        count: jest.fn(),
        groupBy: jest.fn(),
        findMany: jest.fn(),
      },
      user: { count: jest.fn(), findMany: jest.fn() },
      orderItem: { groupBy: jest.fn() },
      productVariant: { findMany: jest.fn() },
      $transaction: jest.fn((cb: (client: unknown) => Promise<unknown>) =>
        cb(tx),
      ),
    };
    auditService = { log: jest.fn(), listRecent: jest.fn() };
    service = new AdminService(
      prisma as unknown as PrismaService,
      auditService as unknown as AuditService,
    );
  });

  it('aggregates dashboard KPIs, best-sellers, low-stock alerts, and sales series', async () => {
    prisma.order.aggregate.mockResolvedValue({ _sum: { totalCents: 25000 } });
    prisma.order.count.mockResolvedValue(4);
    prisma.order.groupBy.mockResolvedValue([
      { status: OrderStatus.PAID, _count: { _all: 3 } },
      { status: OrderStatus.CANCELLED, _count: { _all: 1 } },
    ]);
    prisma.user.count.mockResolvedValue(12);
    prisma.orderItem.groupBy.mockResolvedValue([
      {
        productId: 'p-1',
        productName: 'Keyboard',
        _sum: { quantity: 5, lineTotalCents: 15000 },
      },
    ]);
    prisma.productVariant.findMany.mockResolvedValue([
      { id: 'v-1', sku: 'SKU-1', stock: 2 },
    ]);
    prisma.order.findMany.mockResolvedValue([
      { createdAt: new Date('2026-12-20T10:00:00Z'), totalCents: 10000 },
      { createdAt: new Date('2026-12-20T14:00:00Z'), totalCents: 15000 },
    ]);

    const dashboard = await service.getDashboardOverview();
    expect(dashboard.kpis).toEqual({
      totalRevenueCents: 25000,
      totalOrders: 4,
      totalCustomers: 12,
      lowStockCount: 1,
    });
    expect(dashboard.salesSeries).toEqual([
      { date: '2026-12-20', revenueCents: 25000, ordersCount: 2 },
    ]);
  });

  it('prevents admin from suspending themselves', async () => {
    await expect(
      service.setCustomerActive('admin-1', 'admin-1', false),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when customer does not exist', async () => {
    tx.user.findFirst.mockResolvedValue(null);

    await expect(
      service.setCustomerActive('admin-1', 'cust-missing', false),
    ).rejects.toThrow(NotFoundException);
  });

  it('suspends customer, revokes refresh tokens, and writes audit log', async () => {
    tx.user.findFirst.mockResolvedValue({
      id: 'cust-1',
      role: Role.CUSTOMER,
      isActive: true,
    });
    tx.user.update.mockResolvedValue({
      id: 'cust-1',
      isActive: false,
    });
    tx.refreshToken.updateMany.mockResolvedValue({ count: 2 });

    const res = await service.setCustomerActive('admin-1', 'cust-1', false);
    expect(res.isActive).toBe(false);
    expect(tx.refreshToken.updateMany).toHaveBeenCalledTimes(1);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'USER_SUSPENDED',
        targetId: 'cust-1',
      }),
      tx,
    );
  });
});
