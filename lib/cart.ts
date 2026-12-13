"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { hasEnvVars } from "@/lib/utils";

// Shopping cart backed by public.cart_items (supabase/migrations/013).
// Works for any signed-in user: buyers and sellers (sellers cannot cart their own listings).

export interface CartItem {
  cart_item_id: string;
  listing_id: string;
  slug: string;
  title: string;
  thumbnail_url: string | null;
  platform: string | null;
  price: number;
  stock_count: number;
  listing_status: string;
  seller_id: string;
  quantity: number;
  added_at: string;
}

type CartState = { items: CartItem[]; loading: boolean; loaded: boolean };

let state: CartState = { items: [], loading: false, loaded: false };
const listeners = new Set<() => void>();
const SERVER_STATE: CartState = { items: [], loading: false, loaded: false };
let authWatching = false;

function setState(next: Partial<CartState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

const client = () => createClient();

/** Reloads the cart from the database (empty when signed out). */
export async function refreshCart() {
  if (!hasEnvVars) return;
  setState({ loading: true });
  const supabase = client();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    setState({ items: [], loading: false, loaded: true });
    return;
  }
  const { data, error } = await supabase.rpc("cart_list");
  if (error) {
    setState({ loading: false, loaded: true });
    throw error;
  }
  setState({ items: (data as CartItem[]) ?? [], loading: false, loaded: true });
}

function watchAuth() {
  if (authWatching || !hasEnvVars) return;
  authWatching = true;
  client().auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
      // Defer: calling Supabase inside this callback deadlocks the client's auth lock,
      // which leaves every later request (like the checkout balance) hanging.
      setTimeout(() => refreshCart().catch(() => {}), 0);
    }
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCart(): CartState {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
  useEffect(() => {
    watchAuth();
    if (!state.loaded && !state.loading) refreshCart().catch(() => {});
  }, []);
  return snapshot;
}

export function useCartCount(): number {
  return useCart().items.reduce((n, i) => n + i.quantity, 0);
}

/** Adds one (or adds to the quantity if already in the cart). */
export async function addToCart(listingId: string, quantity = 1) {
  const { data, error } = await client().rpc("cart_add", {
    p_listing_id: listingId,
    p_quantity: quantity,
  });
  if (error) throw error;
  await refreshCart();
  return data as { cart_item_id: string; quantity: number; is_new: boolean };
}

export async function setCartQuantity(cartItemId: string, quantity: number) {
  const q = Math.max(1, Math.min(100, Math.floor(quantity)));
  setState({ items: state.items.map((i) => (i.cart_item_id === cartItemId ? { ...i, quantity: q } : i)) });
  const { error } = await client().from("cart_items").update({ quantity: q }).eq("cart_item_id", cartItemId);
  if (error) {
    await refreshCart();
    throw error;
  }
}

export async function removeFromCart(cartItemId: string) {
  setState({ items: state.items.filter((i) => i.cart_item_id !== cartItemId) });
  const { error } = await client().from("cart_items").delete().eq("cart_item_id", cartItemId);
  if (error) {
    await refreshCart();
    throw error;
  }
}

export async function clearCart() {
  const ids = state.items.map((i) => i.cart_item_id);
  if (!ids.length) return;
  setState({ items: [] });
  const { error } = await client().from("cart_items").delete().in("cart_item_id", ids);
  if (error) {
    await refreshCart();
    throw error;
  }
}

/** True when the listing can be checked out right now. */
export const isCartItemAvailable = (i: CartItem) =>
  i.listing_status === "active" && i.stock_count > 0;
