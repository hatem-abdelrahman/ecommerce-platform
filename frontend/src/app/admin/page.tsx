'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { ApiError, apiRequest } from '@/lib/api';
import { formatPrice } from '@/lib/catalog';

interface DashboardData {
  kpis: {
    totalRevenueCents: number;
    totalOrders: number;
    totalCustomers: number;
    lowStockCount: number;
  };
  ordersByStatus: Record<string, number>;
  bestSellingProducts: {
    productId: string;
    productName: string;
    unitsSold: number;
    revenueCents: number;
  }[];
  lowStockVariants: {
    id: string;
    sku: string;
    name: string;
    stock: number;
    priceCents: number;
    product: { id: string; name: string; slug: string };
  }[];
  salesSeries: {
    date: string;
    revenueCents: number;
    ordersCount: number;
  }[];
}

interface AuditLogEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  createdAt: string;
  actor: { email: string };
}

export default function AdminDashboardPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!accessToken) return;
    const [overview, logs] = await Promise.all([
      apiRequest<DashboardData>('/admin/dashboard', { accessToken }),
      apiRequest<AuditLogEntry[]>('/admin/audit-logs', { accessToken }),
    ]);
    setData(overview);
    setAuditLogs(logs.slice(0, 10));
  }, [accessToken]);

  useEffect(() => {
    if (user?.role === 'ADMIN' && accessToken) {
      Promise.resolve()
        .then(() => loadDashboard())
        .catch(() => undefined);
    }
  }, [user, accessToken, loadDashboard]);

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

  const handleQuickRestock = async (variantId: string) => {
    if (!accessToken) return;
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/admin/inventory/variants/${variantId}/adjust`, {
        method: 'POST',
        accessToken,
        body: JSON.stringify({ delta: 10, reason: 'RESTOCK' }),
      });
      setMessage('Added +10 units to stock.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Restock failed');
    }
  };

  const maxDailyRevenue = Math.max(
    1,
    ...(data?.salesSeries.map((s) => s.revenueCents) ?? [1]),
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Admin Dashboard</h1>
        <div className="flex gap-2 text-xs">
          <Link
            href="/admin/catalog"
            className="rounded border border-zinc-300 bg-white px-3 py-1.5 font-medium hover:bg-zinc-50"
          >
            Manage Catalog
          </Link>
          <Link
            href="/admin/orders"
            className="rounded border border-zinc-300 bg-white px-3 py-1.5 font-medium hover:bg-zinc-50"
          >
            Manage Orders
          </Link>
          <Link
            href="/admin/customers"
            className="rounded border border-zinc-300 bg-white px-3 py-1.5 font-medium hover:bg-zinc-50"
          >
            Manage Customers
          </Link>
        </div>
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

      {data && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <p className="text-xs text-zinc-500">Total Revenue</p>
              <p className="mt-1 text-2xl font-bold">
                {formatPrice(data.kpis.totalRevenueCents)}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <p className="text-xs text-zinc-500">Total Orders</p>
              <p className="mt-1 text-2xl font-bold">
                {data.kpis.totalOrders}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <p className="text-xs text-zinc-500">Customers</p>
              <p className="mt-1 text-2xl font-bold">
                {data.kpis.totalCustomers}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <p className="text-xs text-zinc-500">Low Stock Alerts (&le; 5)</p>
              <p className="mt-1 text-2xl font-bold text-amber-600">
                {data.kpis.lowStockCount}
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <div className="rounded-lg border border-zinc-200 bg-white p-5">
              <h2 className="font-semibold">30-Day Sales Trend</h2>
              {data.salesSeries.length === 0 ? (
                <p className="mt-4 text-sm text-zinc-500">
                  No paid orders in the last 30 days.
                </p>
              ) : (
                <div className="mt-4 space-y-2 text-xs">
                  {data.salesSeries.map((day) => (
                    <div key={day.date} className="flex items-center gap-3">
                      <span className="w-24 text-zinc-500">{day.date}</span>
                      <div className="flex-1 rounded bg-zinc-100">
                        <div
                          className="h-4 rounded bg-zinc-900"
                          style={{
                            width: `${Math.max(
                              6,
                              Math.round(
                                (day.revenueCents / maxDailyRevenue) * 100,
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                      <span className="w-20 text-right font-medium">
                        {formatPrice(day.revenueCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-zinc-200 bg-white p-5">
              <h2 className="font-semibold">Best-Selling Products</h2>
              {data.bestSellingProducts.length === 0 ? (
                <p className="mt-4 text-sm text-zinc-500">No sales data yet.</p>
              ) : (
                <div className="mt-4 divide-y divide-zinc-200 text-sm">
                  {data.bestSellingProducts.map((p) => (
                    <div
                      key={p.productId}
                      className="flex items-center justify-between py-2"
                    >
                      <span>{p.productName}</span>
                      <span className="text-xs text-zinc-600">
                        {p.unitsSold} sold · {formatPrice(p.revenueCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
            <h2 className="font-semibold">Low-Stock Inventory Alerts</h2>
            {data.lowStockVariants.length === 0 ? (
              <p className="mt-3 text-sm text-zinc-500">
                All active variants are above threshold.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-zinc-200 text-sm">
                {data.lowStockVariants.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div>
                      <p className="font-medium">
                        {v.product.name} ({v.name})
                      </p>
                      <p className="text-xs text-zinc-500">
                        SKU: {v.sku} · Stock: {v.stock}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleQuickRestock(v.id)}
                      className="rounded border border-zinc-300 px-3 py-1 text-xs font-medium hover:bg-zinc-100"
                    >
                      +10 Restock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
            <h2 className="font-semibold">Recent Admin Audit Log</h2>
            {auditLogs.length === 0 ? (
              <p className="mt-3 text-sm text-zinc-500">
                No admin actions recorded yet.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-zinc-200 text-xs">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <span>
                      <strong>{log.action}</strong> on {log.targetType} (
                      {log.targetId.slice(0, 8)}…) by {log.actor.email}
                    </span>
                    <span className="text-zinc-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
