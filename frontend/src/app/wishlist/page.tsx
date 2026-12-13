'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';
import { formatPrice, Product } from '@/lib/catalog';

export default function WishlistPage() {
  const router = useRouter();
  const { user, accessToken, isLoading } = useAuth();
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const loadWishlist = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const data = await apiRequest<Product[]>('/wishlist', { accessToken });
      setItems(data);
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
      return;
    }
    if (user && accessToken) {
      void loadWishlist();
    }
  }, [isLoading, user, accessToken, router, loadWishlist]);

  const remove = async (productId: string) => {
    if (!accessToken) return;
    await apiRequest(`/wishlist/${productId}`, {
      method: 'DELETE',
      accessToken,
    });
    setItems((prev) => prev.filter((p) => p.id !== productId));
  };

  if (isLoading || loading) {
    return (
      <div className="mx-auto mt-16 max-w-4xl px-4 text-center text-sm text-zinc-500">
        Loading wishlist...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-semibold">Your Wishlist</h1>
      {items.length === 0 ? (
        <p className="mt-8 text-sm text-zinc-600">No saved items yet.</p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {items.map((product) => (
            <div
              key={product.id}
              className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white p-4"
            >
              <div>
                <Link
                  href={`/products/${product.slug}`}
                  className="font-medium hover:underline"
                >
                  {product.name}
                </Link>
                <p className="text-xs text-zinc-500">{product.category.name}</p>
                <p className="mt-1 text-sm font-semibold">
                  {product.variants[0]
                    ? formatPrice(product.variants[0].priceCents)
                    : 'N/A'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void remove(product.id)}
                className="text-xs text-red-600 hover:underline"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
