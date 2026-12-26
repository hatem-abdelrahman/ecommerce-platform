'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { useCart } from '@/context/cart-context';
import { ApiError, apiRequest } from '@/lib/api';
import { formatPrice } from '@/lib/catalog';

interface Address {
  id: string;
  label?: string | null;
  fullName: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state?: string | null;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

interface CheckoutPreview {
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  freeShippingThresholdCents: number;
}

interface CreatedOrder {
  id: string;
  orderNumber: string;
}

export default function CheckoutPage() {
  const router = useRouter();
  const { user, accessToken, isLoading: authLoading } = useAuth();
  const { items, hasUnavailableItems, refreshCart } = useCart();

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [preview, setPreview] = useState<CheckoutPreview | null>(null);
  const [showAddressForm, setShowAddressForm] = useState(false);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('US');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>('');

  useEffect(() => {
    idempotencyKeyRef.current = crypto.randomUUID();
  }, []);

  const loadCheckoutData = useCallback(async () => {
    if (!accessToken) return;
    const [addrs, quote] = await Promise.all([
      apiRequest<Address[]>('/addresses', { accessToken }),
      apiRequest<CheckoutPreview>('/orders/checkout-preview', { accessToken }),
    ]);
    setAddresses(addrs);
    setPreview(quote);
    if (addrs.length > 0 && !selectedAddressId) {
      const def = addrs.find((a) => a.isDefault) ?? addrs[0];
      setSelectedAddressId(def.id);
    }
    if (addrs.length === 0) {
      setShowAddressForm(true);
    }
  }, [accessToken, selectedAddressId]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
      return;
    }
    if (user && accessToken) {
      Promise.resolve()
        .then(() => loadCheckoutData())
        .catch(() => undefined);
    }
  }, [authLoading, user, accessToken, router, loadCheckoutData]);

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    try {
      const created = await apiRequest<Address>('/addresses', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          fullName,
          phone,
          line1,
          city,
          state: state || undefined,
          postalCode,
          country,
          isDefault: true,
        }),
      });
      setAddresses((prev) => [created, ...prev]);
      setSelectedAddressId(created.id);
      setShowAddressForm(false);
      setFullName('');
      setPhone('');
      setLine1('');
      setCity('');
      setState('');
      setPostalCode('');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to save address',
      );
    }
  };

  const handlePlaceOrder = async () => {
    if (!accessToken || !selectedAddressId || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const order = await apiRequest<CreatedOrder>('/orders/checkout', {
        method: 'POST',
        accessToken,
        headers: {
          'Idempotency-Key': idempotencyKeyRef.current,
        },
        body: JSON.stringify({ shippingAddressId: selectedAddressId }),
      });
      await refreshCart();
      router.push(`/orders/${order.id}`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Checkout failed',
      );
      idempotencyKeyRef.current = crypto.randomUUID();
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="mx-auto mt-16 max-w-4xl px-4 text-center text-sm text-zinc-500">
        Loading checkout...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-lg border border-zinc-200 bg-white p-8 text-center">
        <p className="text-sm text-zinc-600">Your cart is empty.</p>
        <Link
          href="/products"
          className="mt-4 inline-block rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
        >
          Browse products
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-semibold">Checkout</h1>

      {error && (
        <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="mt-6 grid gap-8 md:grid-cols-3">
        <div className="space-y-6 md:col-span-2">
          <div className="rounded-lg border border-zinc-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Shipping Address</h2>
              <button
                type="button"
                onClick={() => setShowAddressForm((v) => !v)}
                className="text-xs font-medium text-zinc-700 hover:underline"
              >
                {showAddressForm ? 'Cancel' : '+ Add new address'}
              </button>
            </div>

            {addresses.length > 0 && (
              <div className="mt-4 space-y-2">
                {addresses.map((addr) => (
                  <label
                    key={addr.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm ${
                      selectedAddressId === addr.id
                        ? 'border-zinc-900 bg-zinc-50'
                        : 'border-zinc-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="shippingAddress"
                      checked={selectedAddressId === addr.id}
                      onChange={() => {
                        setSelectedAddressId(addr.id);
                        idempotencyKeyRef.current = crypto.randomUUID();
                      }}
                      className="mt-1"
                    />
                    <div>
                      <p className="font-medium">
                        {addr.fullName}{' '}
                        {addr.label ? (
                          <span className="text-xs text-zinc-500">
                            ({addr.label})
                          </span>
                        ) : null}
                      </p>
                      <p className="text-zinc-600">
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ''}, {addr.city}
                        {addr.state ? `, ${addr.state}` : ''} {addr.postalCode},{' '}
                        {addr.country}
                      </p>
                      <p className="text-xs text-zinc-500">{addr.phone}</p>
                    </div>
                  </label>
                ))}
              </div>
            )}

            {showAddressForm && (
              <form
                onSubmit={(e) => void handleAddAddress(e)}
                className="mt-4 grid gap-3 border-t border-zinc-200 pt-4 text-sm sm:grid-cols-2"
              >
                <input
                  type="text"
                  required
                  placeholder="Full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="rounded border border-zinc-300 px-3 py-2"
                />
                <input
                  type="text"
                  required
                  placeholder="Phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="rounded border border-zinc-300 px-3 py-2"
                />
                <input
                  type="text"
                  required
                  placeholder="Street address"
                  value={line1}
                  onChange={(e) => setLine1(e.target.value)}
                  className="rounded border border-zinc-300 px-3 py-2 sm:col-span-2"
                />
                <input
                  type="text"
                  required
                  placeholder="City"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="rounded border border-zinc-300 px-3 py-2"
                />
                <input
                  type="text"
                  placeholder="State / Province"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="rounded border border-zinc-300 px-3 py-2"
                />
                <input
                  type="text"
                  required
                  placeholder="Postal code"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="rounded border border-zinc-300 px-3 py-2"
                />
                <input
                  type="text"
                  required
                  placeholder="Country (e.g. US)"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="rounded border border-zinc-300 px-3 py-2"
                />
                <button
                  type="submit"
                  className="rounded bg-zinc-900 px-4 py-2 font-medium text-white sm:col-span-2"
                >
                  Save Address
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="h-fit rounded-lg border border-zinc-200 bg-white p-5">
          <h2 className="font-semibold">Order Summary</h2>
          <div className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-zinc-600">Subtotal</span>
              <span>{formatPrice(preview?.subtotalCents ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600">Shipping</span>
              <span>
                {preview?.shippingCents === 0
                  ? 'Free'
                  : formatPrice(preview?.shippingCents ?? 0)}
              </span>
            </div>
            <div className="flex justify-between border-t border-zinc-200 pt-2 font-semibold">
              <span>Total</span>
              <span>{formatPrice(preview?.totalCents ?? 0)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={
              submitting || !selectedAddressId || hasUnavailableItems
            }
            onClick={() => void handlePlaceOrder()}
            className="mt-5 w-full rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
          >
            {submitting ? 'Placing Order...' : 'Place Order'}
          </button>
        </div>
      </div>
    </div>
  );
}
