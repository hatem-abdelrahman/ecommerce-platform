'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { ApiError, apiRequest } from '@/lib/api';

interface CustomerRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  isEmailVerified: boolean;
  createdAt: string;
  _count: { orders: number };
}

export default function AdminCustomersPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    if (!accessToken) return;
    const query = search.trim()
      ? `?search=${encodeURIComponent(search.trim())}`
      : '';
    const data = await apiRequest<CustomerRow[]>(
      `/admin/customers${query}`,
      { accessToken },
    );
    setCustomers(data);
  }, [accessToken, search]);

  useEffect(() => {
    if (user?.role === 'ADMIN' && accessToken) {
      Promise.resolve()
        .then(() => loadCustomers())
        .catch(() => undefined);
    }
  }, [user, accessToken, loadCustomers]);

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

  const toggleActive = async (customer: CustomerRow) => {
    if (!accessToken) return;
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/admin/customers/${customer.id}/status`, {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify({ isActive: !customer.isActive }),
      });
      setMessage(
        `${customer.email} ${customer.isActive ? 'suspended' : 'reactivated'}.`,
      );
      await loadCustomers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed');
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Admin Customers</h1>
        <input
          type="search"
          placeholder="Search name or email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded border border-zinc-300 bg-white px-3 py-2 text-sm"
        />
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

      <div className="mt-6 divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white">
        {customers.length === 0 ? (
          <p className="p-6 text-center text-sm text-zinc-500">
            No customers found.
          </p>
        ) : (
          customers.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
            >
              <div>
                <p className="font-medium">
                  {c.firstName} {c.lastName}
                </p>
                <p className="text-xs text-zinc-500">
                  {c.email} · {c._count.orders} order(s) ·{' '}
                  {c.isEmailVerified ? 'Verified' : 'Unverified'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`rounded px-2 py-0.5 text-xs font-medium ${
                    c.isActive
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-red-50 text-red-700'
                  }`}
                >
                  {c.isActive ? 'Active' : 'Suspended'}
                </span>
                <button
                  type="button"
                  onClick={() => void toggleActive(c)}
                  className="rounded border border-zinc-300 px-3 py-1 text-xs font-medium hover:bg-zinc-100"
                >
                  {c.isActive ? 'Suspend' : 'Reactivate'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
