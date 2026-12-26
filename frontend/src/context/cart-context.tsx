'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';

export interface CartItem {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  variantName: string;
  sku: string;
  imageUrl: string | null;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  stock: number;
  available: boolean;
  unavailableReason: string | null;
}

interface BackendCartResponse {
  id: string;
  items: CartItem[];
  totalItems: number;
  subtotalCents: number;
  hasUnavailableItems: boolean;
}

export interface GuestCartMeta {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  variantName: string;
  sku: string;
  imageUrl: string | null;
  unitPriceCents: number;
  stock: number;
  quantity: number;
}

interface CartContextValue {
  items: CartItem[];
  totalItems: number;
  subtotalCents: number;
  hasUnavailableItems: boolean;
  isLoading: boolean;
  addItem: (item: GuestCartMeta) => Promise<void>;
  updateQuantity: (variantId: string, quantity: number) => Promise<void>;
  removeItem: (variantId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  refreshCart: () => Promise<void>;
}

const GUEST_CART_KEY = 'guest_cart_v1';
const CartContext = createContext<CartContextValue | undefined>(undefined);

function readGuestCart(): GuestCartMeta[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_CART_KEY);
    return raw ? (JSON.parse(raw) as GuestCartMeta[]) : [];
  } catch {
    return [];
  }
}

function writeGuestCart(items: GuestCartMeta[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
}

function mapGuestToView(guestItems: GuestCartMeta[]): CartItem[] {
  return guestItems.map((g) => ({
    variantId: g.variantId,
    productId: g.productId,
    productName: g.productName,
    productSlug: g.productSlug,
    variantName: g.variantName,
    sku: g.sku,
    imageUrl: g.imageUrl,
    quantity: g.quantity,
    unitPriceCents: g.unitPriceCents,
    lineTotalCents: g.unitPriceCents * g.quantity,
    stock: g.stock,
    available: g.stock >= g.quantity,
    unavailableReason:
      g.stock < g.quantity ? `Only ${g.stock} left in stock` : null,
  }));
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user, accessToken, isLoading: authLoading } = useAuth();
  const [items, setItems] = useState<CartItem[]>([]);
  const [subtotalCents, setSubtotalCents] = useState(0);
  const [totalItems, setTotalItems] = useState(0);
  const [hasUnavailableItems, setHasUnavailableItems] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const applyBackendCart = (data: BackendCartResponse) => {
    setItems(data.items);
    setSubtotalCents(data.subtotalCents);
    setTotalItems(data.totalItems);
    setHasUnavailableItems(data.hasUnavailableItems);
  };

  const applyGuestCart = (guestItems: GuestCartMeta[]) => {
    const mapped = mapGuestToView(guestItems);
    setItems(mapped);
    setSubtotalCents(mapped.reduce((sum, i) => sum + i.lineTotalCents, 0));
    setTotalItems(mapped.reduce((sum, i) => sum + i.quantity, 0));
    setHasUnavailableItems(mapped.some((i) => !i.available));
  };

  const refreshCart = useCallback(async () => {
    if (authLoading) return;
    if (user && accessToken) {
      const guestItems = readGuestCart();
      if (guestItems.length > 0) {
        const merged = await apiRequest<BackendCartResponse>('/cart/merge', {
          method: 'POST',
          accessToken,
          body: JSON.stringify({
            items: guestItems.map((g) => ({
              variantId: g.variantId,
              quantity: g.quantity,
            })),
          }),
        });
        window.localStorage.removeItem(GUEST_CART_KEY);
        applyBackendCart(merged);
      } else {
        const data = await apiRequest<BackendCartResponse>('/cart', {
          accessToken,
        });
        applyBackendCart(data);
      }
    } else {
      applyGuestCart(readGuestCart());
    }
  }, [authLoading, user, accessToken]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    Promise.resolve()
      .then(() => refreshCart())
      .catch(() => undefined)
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, refreshCart]);

  const addItem = async (item: GuestCartMeta) => {
    if (user && accessToken) {
      const data = await apiRequest<BackendCartResponse>('/cart/items', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          variantId: item.variantId,
          quantity: item.quantity,
        }),
      });
      applyBackendCart(data);
      return;
    }

    const current = readGuestCart();
    const existing = current.find((c) => c.variantId === item.variantId);
    const nextQty = (existing?.quantity ?? 0) + item.quantity;
    if (nextQty > item.stock) {
      throw new Error(`Requested quantity exceeds stock (${item.stock})`);
    }
    const updated = existing
      ? current.map((c) =>
          c.variantId === item.variantId ? { ...c, quantity: nextQty } : c,
        )
      : [...current, item];
    writeGuestCart(updated);
    applyGuestCart(updated);
  };

  const updateQuantity = async (variantId: string, quantity: number) => {
    if (user && accessToken) {
      const data = await apiRequest<BackendCartResponse>(
        `/cart/items/${variantId}`,
        {
          method: 'PATCH',
          accessToken,
          body: JSON.stringify({ quantity }),
        },
      );
      applyBackendCart(data);
      return;
    }

    const updated = readGuestCart().map((c) =>
      c.variantId === variantId ? { ...c, quantity } : c,
    );
    writeGuestCart(updated);
    applyGuestCart(updated);
  };

  const removeItem = async (variantId: string) => {
    if (user && accessToken) {
      const data = await apiRequest<BackendCartResponse>(
        `/cart/items/${variantId}`,
        {
          method: 'DELETE',
          accessToken,
        },
      );
      applyBackendCart(data);
      return;
    }

    const updated = readGuestCart().filter((c) => c.variantId !== variantId);
    writeGuestCart(updated);
    applyGuestCart(updated);
  };

  const clearCart = async () => {
    if (user && accessToken) {
      const data = await apiRequest<BackendCartResponse>('/cart', {
        method: 'DELETE',
        accessToken,
      });
      applyBackendCart(data);
      return;
    }

    window.localStorage.removeItem(GUEST_CART_KEY);
    applyGuestCart([]);
  };

  return (
    <CartContext.Provider
      value={{
        items,
        totalItems,
        subtotalCents,
        hasUnavailableItems,
        isLoading,
        addItem,
        updateQuantity,
        removeItem,
        clearCart,
        refreshCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}
