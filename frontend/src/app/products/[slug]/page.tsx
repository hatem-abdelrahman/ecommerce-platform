'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { useCart } from '@/context/cart-context';
import { ApiError, apiRequest } from '@/lib/api';
import { formatPrice, Product, ProductVariant } from '@/lib/catalog';

function ProductDetailContent() {
  const params = useParams<{ slug: string }>();
  const { user, accessToken } = useAuth();
  const { addItem } = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [selectedVariant, setSelectedVariant] =
    useState<ProductVariant | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!params.slug) return;
    apiRequest<Product>(`/products/${encodeURIComponent(params.slug)}`)
      .then((data) => {
        setProduct(data);
        setSelectedVariant(data.variants[0] ?? null);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Product not found');
      })
      .finally(() => setLoading(false));
  }, [params.slug]);

  if (loading) {
    return (
      <div className="mx-auto mt-16 max-w-4xl px-4 text-center text-sm text-zinc-500">
        Loading product...
      </div>
    );
  }

  if (!product) {
    return (
      <div className="mx-auto mt-16 max-w-4xl px-4 text-center">
        <p className="text-sm text-red-600">{error ?? 'Product not found'}</p>
        <Link
          href="/products"
          className="mt-4 inline-block text-sm font-medium text-zinc-900 hover:underline"
        >
          Back to products
        </Link>
      </div>
    );
  }

  const primaryImg =
    product.images.find((i) => i.isPrimary) ?? product.images[0];

  const handleAddToCart = async () => {
    if (!selectedVariant) return;
    setError(null);
    setFeedback(null);
    try {
      await addItem({
        variantId: selectedVariant.id,
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        variantName: selectedVariant.name,
        sku: selectedVariant.sku,
        imageUrl: primaryImg?.url ?? null,
        unitPriceCents: selectedVariant.priceCents,
        stock: selectedVariant.stock,
        quantity,
      });
      setFeedback('Added to cart.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add to cart');
    }
  };

  const handleSaveWishlist = async () => {
    if (!accessToken) return;
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/wishlist/${product.id}`, {
        method: 'POST',
        accessToken,
      });
      setFeedback('Saved to wishlist.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not save to wishlist',
      );
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <Link href="/products" className="text-sm text-zinc-600 hover:underline">
        ← Back to products
      </Link>

      <div className="mt-6 grid gap-8 md:grid-cols-2">
        <div className="aspect-square overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
          {primaryImg ? (
            <img
              src={primaryImg.url}
              alt={primaryImg.altText ?? product.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-zinc-400">
              No image
            </div>
          )}
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
            {product.category.name}
            {product.brand ? ` · ${product.brand}` : ''}
          </p>
          <h1 className="mt-1 text-3xl font-semibold">{product.name}</h1>

          {selectedVariant && (
            <div className="mt-4">
              <p className="text-2xl font-bold">
                {formatPrice(selectedVariant.priceCents)}
              </p>
              <p
                className={`mt-1 text-sm ${
                  selectedVariant.stock > 0
                    ? 'text-emerald-700'
                    : 'text-red-600'
                }`}
              >
                {selectedVariant.stock > 0
                  ? `${selectedVariant.stock} in stock (SKU: ${selectedVariant.sku})`
                  : 'Out of stock'}
              </p>
            </div>
          )}

          {product.variants.length > 0 && (
            <div className="mt-6">
              <p className="text-sm font-medium text-zinc-700">Variants</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {product.variants.map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => {
                      setSelectedVariant(variant);
                      setQuantity(1);
                    }}
                    className={`rounded-md border px-3 py-1.5 text-sm ${
                      selectedVariant?.id === variant.id
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-300 bg-white text-zinc-800 hover:border-zinc-500'
                    }`}
                  >
                    {variant.name}
                  </button>
                ))}
              </div>
            </div>
          )}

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

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <input
              type="number"
              min={1}
              max={Math.max(1, selectedVariant?.stock ?? 1)}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
              className="w-20 rounded-md border border-zinc-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={!selectedVariant || selectedVariant.stock === 0}
              onClick={() => void handleAddToCart()}
              className="rounded-md bg-zinc-900 px-5 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
            >
              Add to Cart
            </button>
            {user && (
              <button
                type="button"
                onClick={() => void handleSaveWishlist()}
                className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
              >
                Save to Wishlist
              </button>
            )}
          </div>

          {product.description && (
            <p className="mt-6 whitespace-pre-line text-sm leading-relaxed text-zinc-700">
              {product.description}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ProductDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto mt-16 max-w-4xl px-4 text-center text-sm text-zinc-500">
          Loading product...
        </div>
      }
    >
      <ProductDetailContent />
    </Suspense>
  );
}
