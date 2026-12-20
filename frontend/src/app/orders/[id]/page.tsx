'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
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
  createdAt: string;
  items: OrderItemDetail[];
}

function OrderDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, accessToken, isLoading } = useAuth();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
      return;
    }
    if (user && accessToken && params.id) {
      apiRequest<OrderDetail>(`/orders/${encodeURIComponent(params.id)}`, {
        accessToken,
      })
        .then(setOrder)
        .catch((err) => {
          setError(err instanceof ApiError ? err.message : 'Order not found');
        });
    }
  }, [isLoading, user, accessToken, params.id, router]);

  if (error) {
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

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link href="/orders" className="text-sm text-zinc-600 hover:underline">
        ← Back to orders
      </Link>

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
