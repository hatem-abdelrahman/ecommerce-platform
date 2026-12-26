'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { ApiError, apiRequest } from '@/lib/api';
import { Category, formatPrice, Product } from '@/lib/catalog';

export default function AdminCatalogPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [catName, setCatName] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodCategoryId, setProdCategoryId] = useState('');
  const [sku, setSku] = useState('');
  const [variantName, setVariantName] = useState('Default');
  const [priceCents, setPriceCents] = useState('1999');
  const [stock, setStock] = useState('10');
  const [imageUrl, setImageUrl] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!accessToken) return;
    const [cats, prods] = await Promise.all([
      apiRequest<Category[]>('/admin/categories', { accessToken }),
      apiRequest<Product[]>('/admin/products', { accessToken }),
    ]);
    setCategories(cats);
    setProducts(prods);
    if (!prodCategoryId && cats[0]) setProdCategoryId(cats[0].id);
  }, [accessToken, prodCategoryId]);

  useEffect(() => {
    if (user?.role === 'ADMIN' && accessToken) {
      Promise.resolve()
        .then(() => loadData())
        .catch(() => undefined);
    }
  }, [user, accessToken, loadData]);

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

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/admin/categories', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({ name: catName }),
      });
      setCatName('');
      setMessage('Category created.');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/admin/products', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          name: prodName,
          categoryId: prodCategoryId,
          variants: [
            {
              sku,
              name: variantName,
              priceCents: Number(priceCents),
              stock: Number(stock),
            },
          ],
          ...(imageUrl.trim() ? { images: [{ url: imageUrl.trim() }] } : {}),
        }),
      });
      setProdName('');
      setSku('');
      setImageUrl('');
      setMessage('Product created.');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const toggleProductActive = async (prod: Product) => {
    await apiRequest(`/admin/products/${prod.id}`, {
      method: 'PATCH',
      accessToken,
      body: JSON.stringify({ isActive: !prod.isActive }),
    });
    await loadData();
  };

  const archiveProduct = async (id: string) => {
    await apiRequest(`/admin/products/${id}`, {
      method: 'DELETE',
      accessToken,
    });
    await loadData();
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-semibold">Admin Catalog Management</h1>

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

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <form
          onSubmit={(e) => void handleCreateCategory(e)}
          className="rounded-lg border border-zinc-200 bg-white p-5 space-y-3"
        >
          <h2 className="font-semibold">New Category</h2>
          <input
            type="text"
            required
            placeholder="Category name"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            className="w-full rounded border border-zinc-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
          >
            Create Category
          </button>
        </form>

        <form
          onSubmit={(e) => void handleCreateProduct(e)}
          className="rounded-lg border border-zinc-200 bg-white p-5 space-y-3"
        >
          <h2 className="font-semibold">New Product</h2>
          <input
            type="text"
            required
            placeholder="Product name"
            value={prodName}
            onChange={(e) => setProdName(e.target.value)}
            className="w-full rounded border border-zinc-300 px-3 py-2 text-sm"
          />
          <select
            required
            value={prodCategoryId}
            onChange={(e) => setProdCategoryId(e.target.value)}
            className="w-full rounded border border-zinc-300 px-3 py-2 text-sm"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              required
              placeholder="SKU (e.g. SKU-001)"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="rounded border border-zinc-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              placeholder="Variant name"
              value={variantName}
              onChange={(e) => setVariantName(e.target.value)}
              className="rounded border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              required
              min={1}
              placeholder="Price (cents)"
              value={priceCents}
              onChange={(e) => setPriceCents(e.target.value)}
              className="rounded border border-zinc-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              required
              min={0}
              placeholder="Stock"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              className="rounded border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <input
            type="url"
            placeholder="Image URL (optional)"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            className="w-full rounded border border-zinc-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
          >
            Create Product
          </button>
        </form>
      </div>

      <div className="mt-8 rounded-lg border border-zinc-200 bg-white p-5">
        <h2 className="font-semibold">Products ({products.length})</h2>
        <div className="mt-4 divide-y divide-zinc-200 text-sm">
          {products.map((prod) => (
            <div
              key={prod.id}
              className="flex items-center justify-between py-3"
            >
              <div>
                <p className="font-medium">{prod.name}</p>
                <p className="text-xs text-zinc-500">
                  {prod.category.name} ·{' '}
                  {prod.variants[0]
                    ? formatPrice(prod.variants[0].priceCents)
                    : 'No variants'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void toggleProductActive(prod)}
                  className="rounded border border-zinc-300 px-2.5 py-1 text-xs"
                >
                  {prod.isActive ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  type="button"
                  onClick={() => void archiveProduct(prod.id)}
                  className="rounded border border-red-200 px-2.5 py-1 text-xs text-red-600"
                >
                  Archive
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
