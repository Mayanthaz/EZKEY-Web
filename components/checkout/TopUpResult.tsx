"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import { backendFetch } from "@/lib/backend-fetch";
import { formatUsd } from "@/lib/buyer";

type TopUpStatus = {
  top_up_id: string;
  reference: string;
  amount: number;
  currency: string;
  status: "pending" | "succeeded" | "cancelled" | "failed" | "refunded";
  credited: boolean;
  balance: number | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POLL_MS = 3000;
const MAX_POLLS = 40; // about 2 minutes

/**
 * Return / cancel page of an "Add funds" payment. PayHere sends no result with the redirect, so
 * the page asks the backend, which credits the balance only after PayHere confirms the payment.
 */
export default function TopUpResult() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const cancelled = params.get("cancelled") === "1";
  const valid = UUID.test(id);
  const [status, setStatus] = useState<TopUpStatus | null>(null);
  const [error, setError] = useState<string | null>(valid ? null : "Invalid top-up link.");
  const [gaveUp, setGaveUp] = useState(false);
  const polls = useRef(0);

  useEffect(() => {
    if (!valid) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const load = async (first: boolean) => {
      try {
        const res =
          cancelled && first
            ? await backendFetch(`/api/checkout/topups/${id}/cancel`, { method: "POST" })
            : await backendFetch(`/api/checkout/topups/${id}`, { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (stopped) return;
        if (!res.ok) {
          // A failed cancel still shows the top-up's real state.
          if (cancelled && first) return load(false);
          setError(body?.error || "Could not load the payment.");
          return;
        }
        const s = body as TopUpStatus;
        setStatus(s);
        if (!cancelled && s.status === "pending") {
          if (++polls.current >= MAX_POLLS) {
            setGaveUp(true);
            return;
          }
          timer = setTimeout(() => load(false), POLL_MS);
        }
      } catch {
        if (!stopped) setError("Could not load the payment. Check your connection.");
      }
    };

    load(true);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [cancelled, id, valid]);

  let icon = <Loader2 className="w-14 h-14 text-neon-blue animate-spin" />;
  let title = cancelled ? "Cancelling…" : "Confirming your payment…";
  let text = "This usually takes a few seconds. Please keep this page open.";

  if (error) {
    icon = <XCircle className="w-14 h-14 text-red-400" />;
    title = "Something went wrong";
    text = error;
  } else if (status?.credited) {
    icon = <CheckCircle2 className="w-14 h-14 text-neon-green" />;
    title = "Funds added";
    text =
      `${formatUsd(status.amount)} was added to your balance (ref ${status.reference}).` +
      (status.balance != null ? ` Your balance is now ${formatUsd(status.balance)}.` : "");
  } else if (status && (status.status === "cancelled" || status.status === "failed")) {
    icon = <XCircle className="w-14 h-14 text-red-400" />;
    title = status.status === "failed" ? "Payment failed" : "Payment cancelled";
    text = `No funds were added (ref ${status.reference}). You have not been charged.`;
  } else if (status?.status === "refunded") {
    icon = <XCircle className="w-14 h-14 text-red-400" />;
    title = "Payment reversed";
    text = `PayHere reversed this payment (ref ${status.reference}). Contact support if this is unexpected.`;
  } else if (status && (gaveUp || cancelled)) {
    icon = <Clock className="w-14 h-14 text-neon-orange" />;
    title = "Payment still processing";
    text = `We have not received confirmation from PayHere for ${status.reference} yet. If you were charged, the funds will appear in your balance shortly.`;
  }

  return (
    <div className="glass-card max-w-lg mx-auto p-8 text-center space-y-5">
      <div className="flex justify-center">{icon}</div>
      <h1 className="font-display text-2xl font-bold">{title}</h1>
      <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
      <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
        <Link href="/dashboard/buyer" className="btn-neon text-sm">
          <span className="relative z-10">Back to dashboard</span>
        </Link>
        <Link
          href="/marketplace"
          className="px-5 py-2.5 rounded-xl border border-cyber-border text-sm text-muted-foreground hover:text-foreground"
        >
          Browse games
        </Link>
      </div>
    </div>
  );
}
