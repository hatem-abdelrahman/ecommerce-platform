import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OrderStatus,
  PaymentStatus,
  Prisma,
  RefundStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import Stripe from 'stripe';
import { PrismaService } from '../prisma/prisma.service';
import { SimulateDevPaymentDto } from './dto/payment.dto';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly stripe: Stripe | null;
  private readonly webhookSecret: string | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    const secretKey = this.configService.get<string>('STRIPE_SECRET_KEY');
    this.webhookSecret = this.configService.get<string>(
      'STRIPE_WEBHOOK_SECRET',
    );
    this.stripe = secretKey ? new Stripe(secretKey) : null;
  }

  async createPaymentIntent(
    userId: string,
    orderId: string,
    idempotencyKey?: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status !== OrderStatus.PENDING_PAYMENT) {
      throw new ConflictException(
        `Order cannot be paid in status ${order.status}`,
      );
    }

    const effectiveKey =
      idempotencyKey?.trim() || `order-${order.id}-attempt-1`;

    const existingByKey = await this.prisma.payment.findUnique({
      where: {
        orderId_idempotencyKey: {
          orderId: order.id,
          idempotencyKey: effectiveKey,
        },
      },
    });
    if (existingByKey) {
      return this.toSafePaymentResponse(existingByKey);
    }

    const existingPending = await this.prisma.payment.findFirst({
      where: { orderId: order.id, status: PaymentStatus.PENDING },
      orderBy: { createdAt: 'desc' },
    });
    if (existingPending) {
      return this.toSafePaymentResponse(existingPending);
    }

    let provider = 'DEV_MOCK';
    let providerPaymentIntentId = `pi_mock_${randomUUID()}`;
    let clientSecret = `mock_secret_${randomUUID()}`;

    if (this.stripe) {
      provider = 'STRIPE';
      const intent = await this.stripe.paymentIntents.create(
        {
          amount: order.totalCents,
          currency: order.currency.toLowerCase(),
          metadata: { orderId: order.id, userId },
        },
        { idempotencyKey: effectiveKey },
      );
      providerPaymentIntentId = intent.id;
      clientSecret = intent.client_secret ?? '';
    }

    const payment = await this.prisma.payment.create({
      data: {
        orderId: order.id,
        provider,
        providerPaymentIntentId,
        clientSecret,
        amountCents: order.totalCents,
        currency: order.currency,
        status: PaymentStatus.PENDING,
        idempotencyKey: effectiveKey,
      },
    });

    return this.toSafePaymentResponse(payment);
  }

  async handleStripeWebhook(rawBody: Buffer, signature?: string) {
    if (!this.stripe || !this.webhookSecret) {
      throw new BadRequestException('Stripe webhook is not configured');
    }
    if (!signature) {
      throw new BadRequestException('Missing stripe-signature header');
    }

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.webhookSecret,
      );
    } catch {
      throw new BadRequestException('Invalid webhook signature');
    }

    return this.processWebhookEvent(
      event.id,
      event.type,
      event.data.object as unknown as {
        id?: string;
        amount?: number;
        amount_received?: number;
        currency?: string;
        last_payment_error?: { message?: string | null } | null;
      },
    );
  }

  async simulateDevPayment(userId: string, dto: SimulateDevPaymentDto) {
    if (
      this.configService.get<string>('NODE_ENV') === 'production' ||
      this.stripe !== null
    ) {
      throw new ForbiddenException(
        'Payment simulation is only available in local dev mock mode',
      );
    }

    const payment = await this.prisma.payment.findUnique({
      where: { providerPaymentIntentId: dto.paymentIntentId },
      include: { order: { select: { userId: true } } },
    });

    if (!payment || payment.order.userId !== userId) {
      throw new NotFoundException('Payment intent not found');
    }

    const eventId = `evt_mock_${dto.paymentIntentId}_${dto.outcome}`;
    const eventType =
      dto.outcome === 'succeeded'
        ? 'payment_intent.succeeded'
        : 'payment_intent.payment_failed';

    return this.processWebhookEvent(
      eventId,
      eventType,
      {
        id: payment.providerPaymentIntentId,
        amount_received: payment.amountCents,
        amount: payment.amountCents,
        currency: payment.currency.toLowerCase(),
        last_payment_error: dto.failureReason
          ? { message: dto.failureReason }
          : undefined,
      },
      'DEV_MOCK',
    );
  }

  async processWebhookEvent(
    eventId: string,
    eventType: string,
    payload: {
      id?: string;
      amount?: number;
      amount_received?: number;
      currency?: string;
      last_payment_error?: { message?: string | null } | null;
    },
    provider = 'STRIPE',
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.webhookEvent.create({
          data: { provider, eventId, eventType },
        });

        if (eventType === 'payment_intent.succeeded' && payload.id) {
          await this.reconcilePaymentSucceededInTx(
            tx,
            payload.id,
            payload.amount_received ?? payload.amount ?? 0,
            payload.currency ?? 'usd',
          );
        } else if (
          eventType === 'payment_intent.payment_failed' &&
          payload.id
        ) {
          await this.reconcilePaymentFailedInTx(
            tx,
            payload.id,
            payload.last_payment_error?.message ?? 'Payment failed',
          );
        }

        return { received: true, duplicate: false };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return { received: true, duplicate: true };
      }
      throw error;
    }
  }

  async refundOrderPaymentInTx(
    tx: Prisma.TransactionClient,
    orderId: string,
    reason: string,
  ): Promise<void> {
    const payment = await tx.payment.findFirst({
      where: { orderId, status: PaymentStatus.SUCCEEDED },
      orderBy: { createdAt: 'desc' },
    });

    if (!payment) {
      return;
    }

    const existingRefund = await tx.refund.findFirst({
      where: { paymentId: payment.id, status: RefundStatus.SUCCEEDED },
      select: { id: true },
    });
    if (existingRefund) {
      return;
    }

    let providerRefundId = `re_mock_${randomUUID()}`;
    if (payment.provider === 'STRIPE' && this.stripe) {
      const stripeRefund = await this.stripe.refunds.create(
        {
          payment_intent: payment.providerPaymentIntentId,
          amount: payment.amountCents,
        },
        { idempotencyKey: `refund-${payment.id}` },
      );
      providerRefundId = stripeRefund.id;
    }

    await tx.refund.create({
      data: {
        paymentId: payment.id,
        providerRefundId,
        amountCents: payment.amountCents,
        reason,
        status: RefundStatus.SUCCEEDED,
      },
    });

    await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.REFUNDED },
    });

    await tx.order.update({
      where: { id: orderId },
      data: { paymentStatus: PaymentStatus.REFUNDED },
    });
  }

  private async reconcilePaymentSucceededInTx(
    tx: Prisma.TransactionClient,
    providerPaymentIntentId: string,
    amountReceived: number,
    currency: string,
  ): Promise<void> {
    const payment = await tx.payment.findUnique({
      where: { providerPaymentIntentId },
      include: { order: true },
    });

    if (!payment) {
      this.logger.warn(
        `Received payment_intent.succeeded for unknown intent ${providerPaymentIntentId}`,
      );
      return;
    }

    if (
      amountReceived !== payment.amountCents ||
      currency.toUpperCase() !== payment.currency.toUpperCase()
    ) {
      throw new BadRequestException(
        'Payment amount or currency mismatch against order',
      );
    }

    if (payment.status === PaymentStatus.SUCCEEDED) {
      return;
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.SUCCEEDED },
    });

    // Handle late payment webhook if order was already cancelled (PAY-022)
    if (payment.order.status === OrderStatus.CANCELLED) {
      await this.refundOrderPaymentInTx(
        tx,
        payment.orderId,
        'Late payment captured after order cancellation',
      );
      return;
    }

    await tx.order.update({
      where: { id: payment.orderId },
      data: {
        status: OrderStatus.PAID,
        paymentStatus: PaymentStatus.SUCCEEDED,
      },
    });
  }

  private async reconcilePaymentFailedInTx(
    tx: Prisma.TransactionClient,
    providerPaymentIntentId: string,
    failureReason: string,
  ): Promise<void> {
    const payment = await tx.payment.findUnique({
      where: { providerPaymentIntentId },
      include: { order: true },
    });

    if (!payment || payment.status === PaymentStatus.SUCCEEDED) {
      return;
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.FAILED, failureReason },
    });

    if (payment.order.status === OrderStatus.PENDING_PAYMENT) {
      await tx.order.update({
        where: { id: payment.orderId },
        data: { paymentStatus: PaymentStatus.FAILED },
      });
    }
  }

  private toSafePaymentResponse(payment: {
    id: string;
    orderId: string;
    provider: string;
    providerPaymentIntentId: string;
    clientSecret: string | null;
    amountCents: number;
    currency: string;
    status: PaymentStatus;
  }) {
    return {
      id: payment.id,
      orderId: payment.orderId,
      provider: payment.provider,
      paymentIntentId: payment.providerPaymentIntentId,
      clientSecret: payment.clientSecret,
      amountCents: payment.amountCents,
      currency: payment.currency,
      status: payment.status,
    };
  }
}
