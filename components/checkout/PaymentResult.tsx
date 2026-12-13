"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import { backendFetch } from "@/lib/backend-fetch";
import { DeliveredItem, type DeliveredOrder } from "@/components/buyer/DeliveredItem";

type OrderStatus = {
  order_id: string;
  order_number: string;
  order_status: string;
  payment_status: string | null;
  total_price: number;
  currency: string | null;
  paid: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POLL_MS = 3000;
const MAX_POLLS = 40; // about 2 minutes
const DELIVERY_POLLS = 6; // delivery runs right after "paid"; give it a few seconds

/**
 * PayHere sends no payment result to return_url / cancel_url, so the page never trusts the URL:
 * it asks the backend, which only knows "paid" from PayHere's signed notification or its API.
 */
export default function PaymentResult({ mode }: { mode: "return" | "cancel" }) {
  const params = useSearchParams();
  const orderId = params.get("order_id") ?? "";
  const valid = UUID.test(orderId);
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [error, setError] = useState<string | null>(valid ? null : "Invalid order link.");
  const [gaveUp, setGaveUp] = useState(false);
  const polls = useRef(0);
  const [delivery, setDelivery] = useState<DeliveredOrder | null>(null);
  const [deliveryChecked, setDeliveryChecked] = useState(false);

  useEffect(() => {
    if (!valid) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const load = async (first: boolean) => {
      try {
        const res =
          mode === "cancel" && first
            ? await backendFetch(`/api/checkout/orders/${orderId}/cancel`, { method: "POST" })
            : await backendFetch(`/api/checkout/orders/${orderId}`, { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (stopped) return;
        if (!res.ok) {
          // A failed cancel still shows the order's real state.
          if (mode === "cancel" && first) return load(false);
          setError(body?.error || "Could not load the order.");
          return;
        }
        const s = body as OrderStatus;
        setStatus(s);
        const settled = s.paid || s.order_status === "cancelled" || s.payment_status !== "pending";
        if (mode === "return" && !settled) {
          if (++polls.current >= MAX_POLLS) {
            setGaveUp(true);
            return;
          }
          timer = setTimeout(() => load(false), POLL_MS);
        }
      } catch {
        if (!stopped) setError("Could not load the order. Check your connection.");
      }
    };

    load(true);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [mode, orderId, valid]);

  // Once paid, fetch what was delivered (instant listings are delivered straight away).
  const paid = status?.paid === true;
  useEffect(() => {
    if (!paid) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let tries = 0;

    const load = async () => {
      try {
        const res = await backendFetch(`/api/buyer/orders/${orderId}/keys`, { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (stopped) return;
        const order: DeliveredOrder | undefined = res.ok ? body?.orders?.[0] : undefined;
        if (order && order.items.length > 0) {
          setDelivery(order);
          setDeliveryChecked(true);
          return;
        }
      } catch {
        // fall through to retry
      }
      if (stopped) return;
      if (++tries >= DELIVERY_POLLS) {
        setDeliveryChecked(true);
        return;
      }
      timer = setTimeout(load, 2000);
    };

    load();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [paid, orderId]);

  const amount =
    status && status.currency ? `${status.currency} ${Number(status.total_price).toFixed(2)}` : "";

  let icon = <Loader2 className="w-14 h-14 text-neon-blue animate-spin" />;
  let title = mode === "cancel" ? "Cancelling…" : "Confirming your payment…";
  let text = "This usually takes a few seconds. Please keep this page open.";

  if (error) {
    icon = <XCircle className="w-14 h-14 text-red-400" />;
    title = "Something went wrong";
    text = error;
  } else if (status?.paid) {
    icon = <CheckCircle2 className="w-14 h-14 text-neon-green" />;
    title = delivery ? "Payment received – here is your order" : "Payment received";
    text = delivery
      ? `Order ${status.order_number} is paid (${amount}) and was delivered instantly. It is also saved in your key vault.`
      : deliveryChecked
        ? `Order ${status.order_number} is paid (${amount}). The seller has been notified and will deliver it soon; you will get a notification. The money is held in escrow until you confirm delivery.`
        : `Order ${status.order_number} is paid (${amount}). Preparing your delivery…`;
  } else if (status && (status.order_status === "cancelled" || status.payment_status === "cancelled" || status.payment_status === "failed")) {
    icon = <XCircle className="w-14 h-14 text-red-400" />;
    title = status.payment_status === "failed" ? "Payment failed" : "Payment cancelled";
    text = `Order ${status.order_number} was not paid and has been cancelled. You have not been charged.`;
  } else if (status && (gaveUp || mode === "cancel")) {
    icon = <Clock className="w-14 h-14 text-neon-orange" />;
    title = "Payment still processing";
    text = `We have not received confirmation from PayHere for order ${status.order_number} yet. If you were charged, it will appear in your orders shortly. Unpaid orders are cancelled automatically.`;
  }

  return (
    <div className="glass-card max-w-lg mx-auto p-8 text-center space-y-5">
      <div className="flex justify-center">{icon}</div>
      <h1 className="font-display text-2xl font-bold">{title}</h1>
      <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
      {delivery && (
        <div className="space-y-2 text-left">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {delivery.title}
          </p>
          {delivery.items.map((item) => (
            <DeliveredItem key={item.id} item={item} startRevealed />
          ))}
          <p className="text-xs text-muted-foreground">
            Keep this private. Anyone with it can redeem it.
          </p>
        </div>
      )}
      <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
        <Link
          href={delivery ? "/dashboard/buyer/keys" : "/dashboard/buyer/orders"}
          className="btn-neon text-sm"
        >
          <span className="relative z-10">{delivery ? "My key vault" : "My orders"}</span>
        </Link>
        <Link
          href="/marketplace"
          className="px-5 py-2.5 rounded-xl border border-cyber-border text-sm text-muted-foreground hover:text-foreground"
        >
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
