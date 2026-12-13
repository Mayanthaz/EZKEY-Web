"use client";

import { createClient } from "@/lib/supabase/client";
import type { DisputeReason, DisputeStatus } from "@/lib/types";

/** Private bucket created by migration 010. Files live under `<user id>/`. */
export const EVIDENCE_BUCKET = "dispute-evidence";
export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const FILE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export const REASONS: { value: DisputeReason; label: string; hint: string }[] = [
  { value: "not_delivered", label: "Not delivered", hint: "I paid but did not receive the item." },
  { value: "invalid_key", label: "Key doesn't work", hint: "The key is invalid, already used or region-locked." },
  { value: "wrong_item", label: "Wrong item", hint: "I received a different product, edition or platform." },
  { value: "fraud", label: "Fraud / scam", hint: "The seller is trying to scam me or asked to pay outside EZKEY." },
  { value: "other", label: "Something else", hint: "Another problem with this order." },
];

export const reasonLabel = (r: string) => REASONS.find((x) => x.value === r)?.label ?? r.replace(/_/g, " ");

export const STATUS_LABEL: Record<DisputeStatus, string> = {
  open: "Waiting for seller",
  under_review: "Under review",
  resolved_buyer: "Refunded to buyer",
  resolved_seller: "Paid to seller",
  closed: "Closed",
};

/**
 * Badge text. An open dispute waits for the seller only until they reply; after that an admin
 * reviews it. Pass `respondedAt` when known (null = no reply yet); without it an open dispute
 * shows a neutral "Open".
 */
export const statusLabel = (s: string, respondedAt?: string | null) => {
  if (s === "open") {
    if (respondedAt === undefined) return "Open";
    if (respondedAt) return "Admin reviewing";
  }
  return STATUS_LABEL[s as DisputeStatus] ?? s;
};
export const isActiveDispute = (s: string) => s === "open" || s === "under_review";

export type BuyerOrderRow = {
  id: string;
  order_number: string;
  quantity: number;
  total_price: number;
  status: string;
  created_at: string;
  delivered_at: string | null;
  listing: { title: string | null; platform: string | null };
  seller: { username: string | null };
  escrow_status: string | null;
  dispute: { id: string; status: string } | null;
  can_confirm: boolean;
  can_dispute: boolean;
  dispute_deadline: string | null;
};

export type DisputeListRow = {
  id: string;
  reason: string;
  status: string;
  created_at: string;
  response_due_at: string | null;
  responded_at: string | null;
  resolution: string | null;
  resolved_at: string | null;
  order: { order_number: string; total_price: number };
  listing: { title: string | null };
  other_party: string | null;
  last_message_at: string | null;
};

export type DisputeMessage = {
  id: string;
  sender_role: "buyer" | "seller" | "admin" | "system";
  sender_name: string | null;
  body: string;
  attachments: string[];
  created_at: string;
  mine: boolean;
};

export type DisputeDetail = {
  id: string;
  reason: string;
  description: string | null;
  status: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
  response_due_at: string | null;
  responded_at: string | null;
  auto_resolved: boolean;
  assigned_admin_id: string | null;
  evidence: string[];
  order: {
    id: string;
    order_number: string;
    quantity: number;
    total_price: number;
    platform_fee: number;
    status: string;
    created_at: string;
    delivered_at: string | null;
  };
  listing: { title: string | null; platform: string | null; delivery_type: string | null };
  buyer: { id: string; username: string | null };
  seller: { id: string; username: string | null };
  escrow: { status: string; amount: number; payment_method: string | null } | null;
  messages: DisputeMessage[];
  my_role?: "buyer" | "seller";
  can_reply?: boolean;
  settings?: { window_hours: number; response_hours: number; max_files: number };
};

/** Turns a Supabase/PostgREST error into the message the database function chose. */
export function errorMessage(e: unknown, fallback = "Something went wrong. Please try again.") {
  if (e && typeof e === "object" && "message" in e && typeof (e as { message: unknown }).message === "string") {
    const err = e as { message: string; code?: string };
    if (err.code === "PGRST202") return "This feature is not available yet. Please try again later.";
    return err.message || fallback;
  }
  return fallback;
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await createClient().rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const listBuyerOrders = () => rpc<{ rows: BuyerOrderRow[] }>("buyer_list_orders").then((r) => r.rows);
export const confirmDelivery = (orderId: string) => rpc<void>("confirm_delivery", { p_order_id: orderId });
export const listMyDisputes = (role: "buyer" | "seller") =>
  rpc<{ rows: DisputeListRow[] }>("dispute_list_mine", { p_role: role }).then((r) => r.rows);
export const getDispute = (id: string) => rpc<DisputeDetail>("dispute_get", { p_id: id });

export const openDispute = (orderId: string, reason: DisputeReason, description: string, evidence: string[]) =>
  rpc<{ id: string; response_due_at: string }>("dispute_open", {
    p_order_id: orderId,
    p_reason: reason,
    p_description: description,
    p_evidence: evidence,
  });

export const sendDisputeMessage = (disputeId: string, body: string, attachments: string[]) =>
  rpc<{ ok: boolean }>("dispute_send_message", { p_dispute_id: disputeId, p_body: body, p_attachments: attachments });

/** Checks a picked screenshot before upload. Returns an error message or null. */
export function checkFile(file: File): string | null {
  if (!FILE_TYPES.includes(file.type)) return `${file.name}: only PNG, JPG or WebP images.`;
  if (file.size > MAX_FILE_BYTES) return `${file.name}: larger than 5 MB.`;
  return null;
}

/** Uploads screenshots to the caller's own folder and returns their storage paths. */
export async function uploadEvidence(files: File[]): Promise<string[]> {
  if (!files.length) return [];
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) throw new Error("Please sign in again.");

  return Promise.all(
    files.map(async (file) => {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${userId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage
        .from(EVIDENCE_BUCKET)
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error(`Could not upload ${file.name}: ${error.message}`);
      return path;
    }),
  );
}

/** Ten-minute links for private evidence files the caller may see. */
export async function signEvidence(paths: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(paths)].filter(Boolean);
  if (!unique.length) return {};
  const { data, error } = await createClient().storage.from(EVIDENCE_BUCKET).createSignedUrls(unique, 600);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const item of data) {
    if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  }
  return out;
}

export function formatMoney(n: number | null | undefined) {
  return `$${Number(n ?? 0).toFixed(2)}`;
}

export function formatDateTime(s: string | null | undefined) {
  if (!s) return "—";
  return new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** "5h 20m left" / "overdue" for a deadline. */
export function timeLeft(deadline: string | null | undefined, now = Date.now()) {
  if (!deadline) return null;
  const ms = new Date(deadline).getTime() - now;
  if (ms <= 0) return "overdue";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}
