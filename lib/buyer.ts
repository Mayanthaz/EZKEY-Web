import { createClient } from "@/lib/supabase/client";

// Buyer-side database functions (supabase/migrations/010 and 012).

export type BuyerSummary = {
  balance: number;
  total_orders: number;
  active_orders: number;
  total_spent: number;
  keys_count: number;
  recent_orders: {
    id: string;
    order_number: string;
    title: string | null;
    platform: string | null;
    total_price: number;
    status: string;
    created_at: string;
  }[];
  recent_top_ups: { reference: string; amount: number; method: string; created_at: string }[];
};

export type BuyerKey = {
  id: string;
  order_id: string;
  order_number: string;
  title: string | null;
  platform: string | null;
  key: string;
  note: string | null;
  status: string;
  delivered_at: string | null;
};

export type PlaceOrderResult = {
  order_id: string;
  escrow_id: string;
  total_price: number;
  platform_fee: number;
  status: string;
};

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await createClient().rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const getBuyerSummary = () => rpc<BuyerSummary>("buyer_summary");

export const listBuyerKeys = () => rpc<{ rows: BuyerKey[] }>("buyer_list_keys").then((r) => r.rows);

export const topUpBalance = (amount: number, method: "card" | "paypal" = "card") =>
  rpc<{ balance: number; amount: number; reference: string }>("buyer_top_up", {
    p_amount: amount,
    p_method: method,
  });

/** Pays from the buyer's balance; the money is held in escrow until delivery is confirmed. */
export const placeOrder = (listingId: string, quantity: number) =>
  rpc<PlaceOrderResult>("place_order", {
    p_listing_id: listingId,
    p_quantity: quantity,
    p_payment_method: "balance",
  });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Demo listings from lib/constants use ids like "demo-…" and cannot be bought. */
export const isPurchasable = (listingId?: string) => !!listingId && UUID_RE.test(listingId);

export const formatUsd = (n: number | string | null | undefined) =>
  `$${Number(n ?? 0).toFixed(2)}`;
