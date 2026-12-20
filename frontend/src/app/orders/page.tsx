'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';
import { formatPrice } from '@/lib/catalog';

interface OrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  totalCents: number;
  createdAt: string;
  items: { id: string }[];
}

export default function OrdersPage() {
  const router = useRouter();
  const { user, accessToken, isLoading } = useAuth();
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
      return;
    }
    if (user && accessToken) {
      apiRequest<OrderSummary[]>('/orders', { accessToken })
        .then(setOrders)
        .finally(() => setLoading(false));
    }
  }, [isLoading, user, accessToken, router]);

  if (isLoading || loading) {
    return (
      <div className="mx-auto mt-16 max-w-4xl px-4 text-center text-sm text-zinc-500">
        Loading orders...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-semibold">Your Orders</h1>
      {orders.length === 0 ? (
        <p className="mt-8 text-sm text-zinc-600">No orders placed yet.</p>
      ) : (
        <div className="mt-6 space-y-3">
          {orders.map((order) => (
            <Link
              key={order.id}
              href={`/orders/${order.id}`}
              className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white p-4 hover:border-zinc-400"
            >
              <div>
                <p className="font-medium">{order.orderNumber}</p>
                <p className="text-xs text-zinc-500">
                  {new Date(order.createdAt).toLocaleDateString()} ·{' '}
                  {order.items.length} item(s)
                </p>
              </div>
              <div className="text-right text-sm">
                <p className="font-semibold">{formatPrice(order.totalCents)}</p>
                <p className="text-xs text-zinc-600">{order.status}</p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
