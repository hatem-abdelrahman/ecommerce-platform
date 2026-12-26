process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5433/ecommerce?schema=public';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ??
  'test-access-secret-value-minimum-32-chars!!';
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET ??
  'test-refresh-secret-value-minimum-32-chars!';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { OrderStatus, Role } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { LoggingInterceptor } from '../src/common/interceptors/logging.interceptor';
import { PrismaService } from '../src/prisma/prisma.service';

describe('API Security, Validation & Core Flows (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let prismaMock: {
    $queryRaw: jest.Mock;
    $connect: jest.Mock;
    $disconnect: jest.Mock;
    $transaction: jest.Mock;
    user: { findUnique: jest.Mock; count: jest.Mock };
    order: {
      aggregate: jest.Mock;
      count: jest.Mock;
      groupBy: jest.Mock;
      findMany: jest.Mock;
    };
    orderItem: { groupBy: jest.Mock };
    productVariant: { findMany: jest.Mock };
  };

  beforeAll(async () => {
    prismaMock = {
      $queryRaw: jest.fn().mockResolvedValue([1]),
      $connect: jest.fn().mockResolvedValue(undefined),
      $disconnect: jest.fn().mockResolvedValue(undefined),
      $transaction: jest.fn((ops: unknown) =>
        Array.isArray(ops)
          ? Promise.all(ops)
          : (ops as (tx: unknown) => unknown)(prismaMock),
      ),
      user: {
        findUnique: jest.fn(),
        count: jest.fn().mockResolvedValue(1),
      },
      order: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { totalCents: 0 } }),
        count: jest.fn().mockResolvedValue(0),
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([]),
      },
      orderItem: { groupBy: jest.fn().mockResolvedValue([]) },
      productVariant: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalInterceptors(new LoggingInterceptor());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    jwtService = moduleFixture.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns ok and attaches X-Request-Id header', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    const body = res.body as { status: string; database: string };
    expect(body.status).toBe('ok');
    expect(body.database).toBe('up');
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('POST /api/v1/auth/register rejects mass-assignment role field', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'attacker@example.com',
        password: 'Password123!',
        firstName: 'Bad',
        lastName: 'Actor',
        role: 'ADMIN',
      })
      .expect(400);

    const body = res.body as { message: string | string[] };
    expect(JSON.stringify(body.message)).toContain('role');
  });

  it('GET /api/v1/admin/dashboard enforces 401 -> 403 -> 200 RBAC', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard')
      .expect(401);

    const customerToken = await jwtService.signAsync(
      { sub: 'cust-1', email: 'c@example.com', role: Role.CUSTOMER },
      { secret: process.env.JWT_ACCESS_SECRET },
    );
    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: 'cust-1',
      email: 'c@example.com',
      role: Role.CUSTOMER,
      isActive: true,
      deletedAt: null,
    });

    await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    const adminToken = await jwtService.signAsync(
      { sub: 'admin-1', email: 'a@example.com', role: Role.ADMIN },
      { secret: process.env.JWT_ACCESS_SECRET },
    );
    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: 'admin-1',
      email: 'a@example.com',
      role: Role.ADMIN,
      isActive: true,
      deletedAt: null,
    });

    const okRes = await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const okBody = okRes.body as { kpis: { totalOrders: number } };
    expect(okBody.kpis.totalOrders).toBe(0);
  });

  it('POST /api/v1/orders/checkout requires Idempotency-Key header', async () => {
    const token = await jwtService.signAsync(
      { sub: 'cust-1', email: 'c@example.com', role: Role.CUSTOMER },
      { secret: process.env.JWT_ACCESS_SECRET },
    );
    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: 'cust-1',
      email: 'c@example.com',
      role: Role.CUSTOMER,
      isActive: true,
      deletedAt: null,
    });

    await request(app.getHttpServer())
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${token}`)
      .send({ shippingAddressId: '00000000-0000-0000-0000-000000000001' })
      .expect(400);
  });

  it('POST /api/v1/payments/webhook rejects requests without configured signature', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/payments/webhook')
      .send({ id: 'evt_1', type: 'payment_intent.succeeded' })
      .expect(400);
  });

  it('exposes OrderStatus enum cleanly', () => {
    expect(OrderStatus.PAID).toBe('PAID');
  });
});
