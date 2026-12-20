'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import { useCart } from '@/context/cart-context';
import { formatPrice } from '@/lib/catalog';

export default function CartPage() {
  const {
    items,
    subtotalCents,
    hasUnavailableItems,
    isLoading,
    updateQuantity,
    removeItem,
    clearCart,
  } = useCart();
  const [error, setError] = useState<string | null>(null);

  const handleQtyChange = async (variantId: string, quantity: number) => {
    setError(null);
    try {
      await updateQuantity(variantId, quantity);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update quantity');
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto mt-16 max-w-4xl px-4 text-center text-sm text-zinc-500">
        Loading cart...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Shopping Cart</h1>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => void clearCart()}
            className="text-sm text-red-600 hover:underline"
          >
            Clear cart
          </button>
        )}
      </div>

      {error && (
        <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <div className="mt-12 rounded-lg border border-zinc-200 bg-white p-8 text-center">
          <p className="text-sm text-zinc-600">Your cart is empty.</p>
          <Link
            href="/products"
            className="mt-4 inline-block rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
          >
            Browse products
          </Link>
        </div>
      ) : (
        <div className="mt-6 grid gap-8 md:grid-cols-3">
          <div className="space-y-4 md:col-span-2">
            {items.map((item) => (
              <div
                key={item.variantId}
                className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white p-4"
              >
                <div>
                  <Link
                    href={`/products/${item.productSlug}`}
                    className="font-medium hover:underline"
                  >
                    {item.productName}
                  </Link>
                  <p className="text-xs text-zinc-500">
                    {item.variantName} · SKU: {item.sku}
                  </p>
                  <p className="mt-1 text-sm font-medium">
                    {formatPrice(item.unitPriceCents)}
                  </p>
                  {!item.available && item.unavailableReason && (
                    <p className="mt-1 text-xs font-medium text-red-600">
                      {item.unavailableReason}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, item.stock)}
                    value={item.quantity}
                    onChange={(e) =>
                      void handleQtyChange(
                        item.variantId,
                        Math.max(1, Number(e.target.value)),
                      )
                    }
                    className="w-16 rounded border border-zinc-300 px-2 py-1 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void removeItem(item.variantId)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="h-fit rounded-lg border border-zinc-200 bg-white p-5">
            <h2 className="font-semibold">Order Summary</h2>
            <div className="mt-4 flex justify-between text-sm">
              <span className="text-zinc-600">Subtotal</span>
              <span className="font-semibold">
                {formatPrice(subtotalCents)}
              </span>
            </div>
            {hasUnavailableItems && (
              <p className="mt-3 text-xs text-red-600">
                Remove or adjust unavailable items before checkout.
              </p>
            )}
            <Link
              href={hasUnavailableItems ? '#' : '/checkout'}
              aria-disabled={hasUnavailableItems}
              className={`mt-5 block w-full rounded-md bg-zinc-900 px-4 py-2 text-center text-sm font-medium text-white ${
                hasUnavailableItems
                  ? 'pointer-events-none opacity-40'
                  : 'hover:bg-zinc-800'
              }`}
            >
              Proceed to Checkout
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
