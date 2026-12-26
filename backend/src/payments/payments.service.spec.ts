import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  let service: PaymentsService;
  let tx: {
    webhookEvent: { create: jest.Mock };
    payment: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
    };
    order: { update: jest.Mock };
    refund: { findFirst: jest.Mock; create: jest.Mock };
  };
  let prisma: {
    order: { findFirst: jest.Mock };
    payment: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
    };
    $transaction: jest.Mock;
  };

  beforeEach(() => {
    tx = {
      webhookEvent: { create: jest.fn() },
      payment: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      order: { update: jest.fn() },
      refund: { findFirst: jest.fn(), create: jest.fn() },
    };
    prisma = {
      order: { findFirst: jest.fn() },
      payment: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      $transaction: jest.fn((cb: (client: unknown) => Promise<unknown>) =>
        cb(tx),
      ),
    };
    const configService = {
      get: jest.fn((key: string) => (key === 'NODE_ENV' ? 'test' : undefined)),
    } as unknown as ConfigService;

    service = new PaymentsService(
      prisma as unknown as PrismaService,
      configService,
    );
  });

  it('reuses existing pending payment intent instead of double charging', async () => {
    prisma.order.findFirst.mockResolvedValue({
      id: 'ord-1',
      userId: 'u-1',
      status: OrderStatus.PENDING_PAYMENT,
      totalCents: 5000,
      currency: 'USD',
    });
    prisma.payment.findUnique.mockResolvedValue(null);
    prisma.payment.findFirst.mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      provider: 'DEV_MOCK',
      providerPaymentIntentId: 'pi_mock_1',
      clientSecret: 'sec_1',
      amountCents: 5000,
      currency: 'USD',
      status: PaymentStatus.PENDING,
    });

    const res = await service.createPaymentIntent('u-1', 'ord-1');
    expect(res.paymentIntentId).toBe('pi_mock_1');
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('rejects creating payment intent for non-PENDING_PAYMENT order', async () => {
    prisma.order.findFirst.mockResolvedValue({
      id: 'ord-1',
      status: OrderStatus.PAID,
    });

    await expect(service.createPaymentIntent('u-1', 'ord-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('handles duplicate webhook event idempotently via P2002', async () => {
    const p2002 = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint',
      {
        code: 'P2002',
        clientVersion: '6.19.3',
      },
    );
    tx.webhookEvent.create.mockRejectedValue(p2002);

    const res = await service.processWebhookEvent(
      'evt_dup',
      'payment_intent.succeeded',
      { id: 'pi_1' },
    );
    expect(res).toEqual({ received: true, duplicate: true });
  });

  it('marks order PAID when payment_intent.succeeded matches order amount', async () => {
    tx.webhookEvent.create.mockResolvedValue({});
    tx.payment.findUnique.mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      amountCents: 6000,
      currency: 'USD',
      status: PaymentStatus.PENDING,
      order: { id: 'ord-1', status: OrderStatus.PENDING_PAYMENT },
    });

    const res = await service.processWebhookEvent(
      'evt_1',
      'payment_intent.succeeded',
      { id: 'pi_1', amount_received: 6000, currency: 'usd' },
    );

    expect(res).toEqual({ received: true, duplicate: false });
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: 'ord-1' },
      data: {
        status: OrderStatus.PAID,
        paymentStatus: PaymentStatus.SUCCEEDED,
      },
    });
  });

  it('rejects payment amount mismatch against order total', async () => {
    tx.webhookEvent.create.mockResolvedValue({});
    tx.payment.findUnique.mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      amountCents: 6000,
      currency: 'USD',
      status: PaymentStatus.PENDING,
      order: { id: 'ord-1', status: OrderStatus.PENDING_PAYMENT },
    });

    await expect(
      service.processWebhookEvent('evt_2', 'payment_intent.succeeded', {
        id: 'pi_1',
        amount_received: 100,
        currency: 'usd',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('triggers automatic refund if payment succeeds for already-cancelled order (PAY-022)', async () => {
    tx.webhookEvent.create.mockResolvedValue({});
    tx.payment.findUnique.mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      provider: 'DEV_MOCK',
      providerPaymentIntentId: 'pi_1',
      amountCents: 6000,
      currency: 'USD',
      status: PaymentStatus.PENDING,
      order: { id: 'ord-1', status: OrderStatus.CANCELLED },
    });
    tx.payment.findFirst.mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      provider: 'DEV_MOCK',
      providerPaymentIntentId: 'pi_1',
      amountCents: 6000,
    });
    tx.refund.findFirst.mockResolvedValue(null);

    await service.processWebhookEvent('evt_late', 'payment_intent.succeeded', {
      id: 'pi_1',
      amount_received: 6000,
      currency: 'usd',
    });

    expect(tx.refund.create).toHaveBeenCalledTimes(1);
    const orderUpdateCalls = tx.order.update.mock.calls as Array<
      [{ data: { status?: OrderStatus } }]
    >;
    expect(
      orderUpdateCalls.some((call) => call[0].data.status === OrderStatus.PAID),
    ).toBe(false);
  });
});
