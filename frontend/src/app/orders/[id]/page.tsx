'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { ApiError, apiRequest } from '@/lib/api';
import { formatPrice } from '@/lib/catalog';

interface OrderItemDetail {
  id: string;
  productName: string;
  variantName: string;
  sku: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

interface OrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  shippingFullName: string;
  shippingPhone: string;
  shippingLine1: string;
  shippingLine2?: string | null;
  shippingCity: string;
  shippingState?: string | null;
  shippingPostalCode: string;
  shippingCountry: string;
  trackingCarrier?: string | null;
  trackingNumber?: string | null;
  createdAt: string;
  items: OrderItemDetail[];
}

interface PaymentIntentResponse {
  id: string;
  provider: string;
  paymentIntentId: string;
  clientSecret: string | null;
  amountCents: number;
  status: string;
}

function OrderDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, accessToken, isLoading } = useAuth();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [intent, setIntent] = useState<PaymentIntentResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (!accessToken || !params.id) return;
    const data = await apiRequest<OrderDetail>(
      `/orders/${encodeURIComponent(params.id)}`,
      { accessToken },
    );
    setOrder(data);
  }, [accessToken, params.id]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
      return;
    }
    if (user && accessToken && params.id) {
      Promise.resolve()
        .then(() => loadOrder())
        .catch((err) => {
          setError(err instanceof ApiError ? err.message : 'Order not found');
        });
    }
  }, [isLoading, user, accessToken, params.id, router, loadOrder]);

  const handleCreatePaymentIntent = async () => {
    if (!accessToken || !order || busy) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const created = await apiRequest<PaymentIntentResponse>(
        '/payments/intent',
        {
          method: 'POST',
          accessToken,
          body: JSON.stringify({ orderId: order.id }),
        },
      );
      setIntent(created);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not initiate payment',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateDev = async (outcome: 'succeeded' | 'failed') => {
    if (!accessToken || !intent || busy) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest('/payments/dev/simulate', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          paymentIntentId: intent.paymentIntentId,
          outcome,
          ...(outcome === 'failed'
            ? { failureReason: 'Simulated card decline' }
            : {}),
        }),
      });
      setIntent(null);
      setFeedback(
        outcome === 'succeeded'
          ? 'Payment confirmed.'
          : 'Simulated payment failure recorded.',
      );
      await loadOrder();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Simulation failed',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!accessToken || !order || busy) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const updated = await apiRequest<OrderDetail>(
        `/orders/${order.id}/cancel`,
        {
          method: 'POST',
          accessToken,
          body: JSON.stringify({ reason: 'Cancelled by customer' }),
        },
      );
      setOrder(updated);
      setIntent(null);
      setFeedback('Order cancelled and stock restored.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not cancel order',
      );
    } finally {
      setBusy(false);
    }
  };

  if (error && !order) {
    return (
      <div className="mx-auto mt-16 max-w-3xl px-4 text-center text-sm text-red-600">
        {error}
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto mt-16 max-w-3xl px-4 text-center text-sm text-zinc-500">
        Loading order...
      </div>
    );
  }

  const canCancel = ['PENDING_PAYMENT', 'PAID', 'PROCESSING'].includes(
    order.status,
  );

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link href="/orders" className="text-sm text-zinc-600 hover:underline">
        ← Back to orders
      </Link>

      {feedback && (
        <div className="mt-4 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {feedback}
        </div>
      )}
      {error && (
        <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="mt-4 rounded-lg border border-zinc-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-4">
          <div>
            <h1 className="text-xl font-semibold">
              Order {order.orderNumber}
            </h1>
            <p className="text-xs text-zinc-500">
              Placed on {new Date(order.createdAt).toLocaleString()}
            </p>
          </div>
          <span className="rounded bg-zinc-100 px-3 py-1 text-xs font-medium">
            {order.status} · Payment: {order.paymentStatus}
          </span>
        </div>

        <div className="mt-4 text-sm">
          <p className="font-medium">Shipping To</p>
          <p className="text-zinc-600">
            {order.shippingFullName} ({order.shippingPhone})
          </p>
          <p className="text-zinc-600">
            {order.shippingLine1}
            {order.shippingLine2 ? `, ${order.shippingLine2}` : ''},{' '}
            {order.shippingCity}
            {order.shippingState ? `, ${order.shippingState}` : ''}{' '}
            {order.shippingPostalCode}, {order.shippingCountry}
          </p>
          {order.trackingNumber && (
            <p className="mt-2 text-xs font-medium text-emerald-700">
              Tracking: {order.trackingCarrier} — {order.trackingNumber}
            </p>
          )}
        </div>

        <div className="mt-6 divide-y divide-zinc-200 border-t border-zinc-200 text-sm">
          {order.items.map((item) => (
            <div key={item.id} className="flex justify-between py-3">
              <div>
                <p className="font-medium">{item.productName}</p>
                <p className="text-xs text-zinc-500">
                  {item.variantName} · SKU: {item.sku} · Qty: {item.quantity}
                </p>
              </div>
              <p className="font-medium">{formatPrice(item.lineTotalCents)}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 space-y-1 border-t border-zinc-200 pt-4 text-sm">
          <div className="flex justify-between">
            <span className="text-zinc-600">Subtotal</span>
            <span>{formatPrice(order.subtotalCents)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-600">Shipping</span>
            <span>
              {order.shippingCents === 0
                ? 'Free'
                : formatPrice(order.shippingCents)}
            </span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Total</span>
            <span>{formatPrice(order.totalCents)}</span>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-zinc-200 pt-4">
          {order.status === 'PENDING_PAYMENT' && !intent && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreatePaymentIntent()}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {busy ? 'Preparing...' : 'Pay Now'}
            </button>
          )}

          {intent && intent.provider === 'DEV_MOCK' && (
            <div className="flex flex-wrap items-center gap-2 rounded border border-zinc-200 bg-zinc-50 p-3 text-xs">
              <span className="font-medium text-zinc-700">
                Dev Payment Simulator ({intent.paymentIntentId}):
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSimulateDev('succeeded')}
                className="rounded bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-600"
              >
                Simulate Success
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSimulateDev('failed')}
                className="rounded bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-500"
              >
                Simulate Failure
              </button>
            </div>
          )}

          {intent && intent.provider === 'STRIPE' && (
            <p className="text-xs text-zinc-600">
              Stripe PaymentIntent created: <code>{intent.paymentIntentId}</code>
            </p>
          )}

          {canCancel && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCancelOrder()}
              className="rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              Cancel Order
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OrderDetailPage() {
  return (
    <Suspense
      fallback={<div className="p-8 text-center text-sm">Loading...</div>}
    >
      <OrderDetailContent />
    </Suspense>
  );
}
