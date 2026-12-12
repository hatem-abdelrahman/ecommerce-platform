'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';
import {
  Category,
  formatPrice,
  PaginatedProducts,
  Product,
} from '@/lib/catalog';

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const limit = 12;

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (selectedCategory) params.set('category', selectedCategory);
      if (search.trim()) params.set('search', search.trim());

      const data = await apiRequest<PaginatedProducts>(
        `/products?${params.toString()}`,
      );
      setProducts(data.items);
      setTotal(data.total);
    } catch {
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [page, selectedCategory, search]);

  useEffect(() => {
    apiRequest<Category[]>('/categories')
      .then(setCategories)
      .catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-semibold">Products</h1>
        <div className="flex gap-2">
          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.slug}>
                {cat.name}
              </option>
            ))}
          </select>
          <input
            type="search"
            placeholder="Search products..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
          />
        </div>
      </div>

      {loading ? (
        <p className="mt-12 text-center text-sm text-zinc-500">
          Loading products...
        </p>
      ) : products.length === 0 ? (
        <p className="mt-12 text-center text-sm text-zinc-500">
          No products found.
        </p>
      ) : (
        <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => {
            const primaryImg =
              product.images.find((i) => i.isPrimary) ?? product.images[0];
            const minPrice = product.variants[0]?.priceCents ?? 0;
            const totalStock = product.variants.reduce(
              (acc, v) => acc + v.stock,
              0,
            );

            return (
              <Link
                key={product.id}
                href={`/products/${product.slug}`}
                className="group rounded-lg border border-zinc-200 bg-white p-4 shadow-sm transition hover:border-zinc-400"
              >
                <div className="aspect-square w-full overflow-hidden rounded-md bg-zinc-100">
                  {primaryImg ? (
                    <img
                      src={primaryImg.url}
                      alt={primaryImg.altText ?? product.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-zinc-400">
                      No image
                    </div>
                  )}
                </div>
                <p className="mt-3 text-xs text-zinc-500">
                  {product.category.name}
                </p>
                <h2 className="mt-1 font-medium text-zinc-900 group-hover:underline">
                  {product.name}
                </h2>
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="font-semibold">
                    {minPrice > 0 ? formatPrice(minPrice) : 'N/A'}
                  </span>
                  <span
                    className={
                      totalStock > 0 ? 'text-emerald-700' : 'text-red-600'
                    }
                  >
                    {totalStock > 0 ? 'In stock' : 'Out of stock'}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="mt-8 flex items-center justify-center gap-4 text-sm">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded border border-zinc-300 px-3 py-1.5 disabled:opacity-40"
          >
            Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded border border-zinc-300 px-3 py-1.5 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
