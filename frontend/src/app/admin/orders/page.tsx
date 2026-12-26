'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { ApiError, apiRequest } from '@/lib/api';
import { formatPrice } from '@/lib/catalog';

interface AdminOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  totalCents: number;
  trackingCarrier?: string | null;
  trackingNumber?: string | null;
  createdAt: string;
  user: {
    email: string;
    firstName: string;
    lastName: string;
  };
}

export default function AdminOrdersPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [carrierByOrder, setCarrierByOrder] = useState<Record<string, string>>(
    {},
  );
  const [trackingByOrder, setTrackingByOrder] = useState<
    Record<string, string>
  >({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!accessToken) return;
    const query = statusFilter ? `?status=${statusFilter}` : '';
    const data = await apiRequest<AdminOrder[]>(`/admin/orders${query}`, {
      accessToken,
    });
    setOrders(data);
  }, [accessToken, statusFilter]);

  useEffect(() => {
    if (user?.role === 'ADMIN' && accessToken) {
      Promise.resolve()
        .then(() => loadOrders())
        .catch(() => undefined);
    }
  }, [user, accessToken, loadOrders]);

  if (isLoading) {
    return <div className="p-8 text-center text-sm">Loading...</div>;
  }

  if (!user || user.role !== 'ADMIN') {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-lg border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
        Admin access required.
      </div>
    );
  }

  const updateStatus = async (orderId: string, status: string) => {
    if (!accessToken) return;
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify({
          status,
          ...(status === 'SHIPPED'
            ? {
                trackingCarrier: carrierByOrder[orderId] || 'UPS',
                trackingNumber: trackingByOrder[orderId] || '',
              }
            : {}),
        }),
      });
      setMessage(`Order updated to ${status}.`);
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Status update failed');
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Admin Orders</h1>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded border border-zinc-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="PENDING_PAYMENT">PENDING_PAYMENT</option>
          <option value="PAID">PAID</option>
          <option value="PROCESSING">PROCESSING</option>
          <option value="SHIPPED">SHIPPED</option>
          <option value="DELIVERED">DELIVERED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>
      </div>

      {message && (
        <div className="mt-4 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {message}
        </div>
      )}
      {error && (
        <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="mt-6 space-y-4">
        {orders.map((order) => (
          <div
            key={order.id}
            className="rounded-lg border border-zinc-200 bg-white p-4 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">{order.orderNumber}</p>
                <p className="text-xs text-zinc-500">
                  {order.user.firstName} {order.user.lastName} (
                  {order.user.email}) · {formatPrice(order.totalCents)}
                </p>
              </div>
              <span className="rounded bg-zinc-100 px-2.5 py-1 text-xs font-medium">
                {order.status} · Payment: {order.paymentStatus}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {order.status === 'PAID' && (
                <button
                  type="button"
                  onClick={() => void updateStatus(order.id, 'PROCESSING')}
                  className="rounded bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white"
                >
                  Mark Processing
                </button>
              )}

              {order.status === 'PROCESSING' && (
                <>
                  <input
                    type="text"
                    placeholder="Carrier (e.g. UPS)"
                    value={carrierByOrder[order.id] ?? ''}
                    onChange={(e) =>
                      setCarrierByOrder((p) => ({
                        ...p,
                        [order.id]: e.target.value,
                      }))
                    }
                    className="rounded border border-zinc-300 px-2 py-1 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Tracking number"
                    value={trackingByOrder[order.id] ?? ''}
                    onChange={(e) =>
                      setTrackingByOrder((p) => ({
                        ...p,
                        [order.id]: e.target.value,
                      }))
                    }
                    className="rounded border border-zinc-300 px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void updateStatus(order.id, 'SHIPPED')}
                    className="rounded bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white"
                  >
                    Mark Shipped
                  </button>
                </>
              )}

              {order.status === 'SHIPPED' && (
                <button
                  type="button"
                  onClick={() => void updateStatus(order.id, 'DELIVERED')}
                  className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white"
                >
                  Mark Delivered
                </button>
              )}

              {['PENDING_PAYMENT', 'PAID', 'PROCESSING'].includes(
                order.status,
              ) && (
                <button
                  type="button"
                  onClick={() => void updateStatus(order.id, 'CANCELLED')}
                  className="rounded border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
