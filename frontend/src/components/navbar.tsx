'use client';

import Link from 'next/link';
import { useAuth } from '@/context/auth-context';
import { useCart } from '@/context/cart-context';

export function Navbar() {
  const { user, logout, isLoading } = useAuth();
  const { totalItems } = useCart();

  return (
    <header className="border-b border-zinc-200 bg-white">
      <nav className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-6">
          <Link href="/" className="text-lg font-semibold text-zinc-900">
            E-Commerce Store
          </Link>
          <Link
            href="/products"
            className="text-sm font-medium text-zinc-600 hover:text-zinc-900"
          >
            Products
          </Link>
          {user && (
            <>
              <Link
                href="/wishlist"
                className="text-sm font-medium text-zinc-600 hover:text-zinc-900"
              >
                Wishlist
              </Link>
              <Link
                href="/orders"
                className="text-sm font-medium text-zinc-600 hover:text-zinc-900"
              >
                Orders
              </Link>
            </>
          )}
          {user?.role === 'ADMIN' && (
            <>
              <Link
                href="/admin"
                className="text-sm font-medium text-zinc-600 hover:text-zinc-900"
              >
                Admin
              </Link>
              <Link
                href="/admin/catalog"
                className="text-sm font-medium text-zinc-600 hover:text-zinc-900"
              >
                Catalog
              </Link>
              <Link
                href="/admin/orders"
                className="text-sm font-medium text-zinc-600 hover:text-zinc-900"
              >
                Orders
              </Link>
              <Link
                href="/admin/customers"
                className="text-sm font-medium text-zinc-600 hover:text-zinc-900"
              >
                Customers
              </Link>
            </>
          )}
        </div>
        <div className="flex items-center gap-4 text-sm">
          <Link
            href="/cart"
            className="font-medium text-zinc-700 hover:text-zinc-900"
          >
            Cart ({totalItems})
          </Link>
          {isLoading ? (
            <span className="text-zinc-400">Loading...</span>
          ) : user ? (
            <>
              <Link
                href="/profile"
                className="font-medium text-zinc-700 hover:text-zinc-900"
              >
                {user.firstName} ({user.role})
              </Link>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-md border border-zinc-300 px-3 py-1.5 text-zinc-700 hover:bg-zinc-100"
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="text-zinc-700 hover:text-zinc-900"
              >
                Login
              </Link>
              <Link
                href="/register"
                className="rounded-md bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-800"
              >
                Register
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
