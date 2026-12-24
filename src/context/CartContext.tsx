import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { CartItem, MenuItem, SelectedCartOption } from '../types/database';

const CART_STORAGE_KEY = 'karachi_foods_cart_v1';
const TABLE_STORAGE_KEY = 'karachi_foods_table_v1';

interface CartContextValue {
  items: CartItem[];
  tableCode: string | null;
  setTableCode: (code: string | null) => void;
  addItem: (
    item: MenuItem,
    quantity: number,
    selectedOptions: SelectedCartOption[],
    specialInstructions: string
  ) => void;
  removeItem: (cartKey: string) => void;
  updateQuantity: (cartKey: string, quantity: number) => void;
  updateInstructions: (cartKey: string, instructions: string) => void;
  clearCart: () => void;
  itemCount: number;
  subtotal: number;
  syncAvailability: (latestItems: MenuItem[]) => void;
}

const CartContext = createContext<CartContextValue | null>(null);

function makeCartKey(
  menuItemId: string,
  selectedOptions: SelectedCartOption[],
  specialInstructions: string
): string {
  const optKey = [...selectedOptions]
    .sort((a, b) => `${a.group_id}:${a.choice_id}`.localeCompare(`${b.group_id}:${b.choice_id}`))
    .map((o) => `${o.group_id}:${o.choice_id}`)
    .join('|');
  const noteKey = specialInstructions.trim().toLowerCase();
  return `${menuItemId}__${optKey}__${noteKey}`;
}

function readStoredCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

function readStoredTable(): string | null {
  try {
    return window.localStorage.getItem(TABLE_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => readStoredCart());
  const [tableCode, setTableCodeState] = useState<string | null>(() => readStoredTable());

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [items]);

  const setTableCode = useCallback((code: string | null) => {
    const cleaned = code ? code.trim() : null;
    setTableCodeState(cleaned);
    try {
      if (cleaned) {
        window.localStorage.setItem(TABLE_STORAGE_KEY, cleaned);
      } else {
        window.localStorage.removeItem(TABLE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const addItem = useCallback(
    (
      menuItem: MenuItem,
      quantity: number,
      selectedOptions: SelectedCartOption[],
      specialInstructions: string
    ) => {
      if (!menuItem.is_available || quantity <= 0) return;

      const optionsDelta = selectedOptions.reduce((sum, opt) => sum + (Number(opt.price_delta) || 0), 0);
      const cartKey = makeCartKey(menuItem.id, selectedOptions, specialInstructions);

      setItems((prev) => {
        const existingIndex = prev.findIndex((entry) => entry.cart_key === cartKey);
        if (existingIndex >= 0) {
          const next = [...prev];
          const updatedQty = Math.min(50, next[existingIndex].quantity + quantity);
          next[existingIndex] = { ...next[existingIndex], quantity: updatedQty };
          return next;
        }
        return [
          ...prev,
          {
            cart_key: cartKey,
            menu_item_id: menuItem.id,
            name: menuItem.name,
            image_url: menuItem.image_url,
            unit_price: Number(menuItem.price) || 0,
            selected_options: selectedOptions,
            options_price_delta: optionsDelta,
            quantity: Math.min(50, quantity),
            special_instructions: specialInstructions.trim(),
            is_available: menuItem.is_available,
          },
        ];
      });
    },
    []
  );

  const removeItem = useCallback((cartKey: string) => {
    setItems((prev) => prev.filter((item) => item.cart_key !== cartKey));
  }, []);

  const updateQuantity = useCallback((cartKey: string, quantity: number) => {
    if (quantity <= 0) {
      setItems((prev) => prev.filter((item) => item.cart_key !== cartKey));
      return;
    }
    setItems((prev) =>
      prev.map((item) =>
        item.cart_key === cartKey ? { ...item, quantity: Math.min(50, quantity) } : item
      )
    );
  }, []);

  const updateInstructions = useCallback((cartKey: string, instructions: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.cart_key === cartKey
          ? { ...item, special_instructions: instructions.slice(0, 300) }
          : item
      )
    );
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const syncAvailability = useCallback((latestItems: MenuItem[]) => {
    const map = new Map(latestItems.map((i) => [i.id, i]));
    setItems((prev) =>
      prev
        .filter((cartItem) => map.has(cartItem.menu_item_id))
        .map((cartItem) => {
          const fresh = map.get(cartItem.menu_item_id)!;
          return {
            ...cartItem,
            name: fresh.name,
            unit_price: Number(fresh.price) || 0,
            image_url: fresh.image_url,
            is_available: fresh.is_available,
          };
        })
    );
  }, []);

  const itemCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const subtotal = useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + (item.unit_price + item.options_price_delta) * item.quantity,
        0
      ),
    [items]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      tableCode,
      setTableCode,
      addItem,
      removeItem,
      updateQuantity,
      updateInstructions,
      clearCart,
      itemCount,
      subtotal,
      syncAvailability,
    }),
    [
      items,
      tableCode,
      setTableCode,
      addItem,
      removeItem,
      updateQuantity,
      updateInstructions,
      clearCart,
      itemCount,
      subtotal,
      syncAvailability,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider');
  }
  return ctx;
}
