"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, Loader2, Lock, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { backendFetch } from "@/lib/backend-fetch";
import { formatUsd, getBuyerSummary } from "@/lib/buyer";
import { cn } from "@/lib/utils";
import { TopUpDialog } from "@/components/buyer/TopUpDialog";
import { BillingFields } from "@/components/checkout/BillingFields";
import {
  billingErrors,
  isBillingComplete,
  submitToPayHere,
  useBilling,
  type BillingErrors,
  type PayHereForm,
} from "@/components/checkout/payhere";

type Props = {
  listingId: string;
  unitPrice: number;
  currency: string;
  stockCount: number;
};

type Method = "balance" | "payhere";

export default function PayHereCheckoutForm({ listingId, unitPrice, currency, stockCount }: Props) {
  const router = useRouter();
  const maxQty = Math.max(1, Math.min(10, stockCount));
  const [quantity, setQuantity] = useState(1);
  const [billing, setBilling, billingSaved] = useBilling();
  const [errors, setErrors] = useState<BillingErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [method, setMethod] = useState<Method | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);
  // One key per purchase attempt, so a retried request cannot charge twice.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const total = Math.round(unitPrice * quantity * 100) / 100;
  const balanceUsable = currency.toUpperCase() === "USD";
  const enoughBalance = balance !== null && balance >= total;

  useEffect(() => {
    if (!balanceUsable) return;
    getBuyerSummary()
      .then((s) => setBalance(Number(s.balance) || 0))
      .catch(() => setBalance(null));
  }, [balanceUsable]);

  // Default to the balance when it covers the order; the buyer can still switch.
  const selected: Method = method ?? (enoughBalance ? "balance" : "payhere");

  const payWithBalance = async () => {
    const res = await backendFetch("/api/checkout/balance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listing_id: listingId, quantity, idempotency_key: idempotencyKey }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setIdempotencyKey(crypto.randomUUID());
      toast.error(body?.error || "Could not complete the payment. Please try again.");
      setSubmitting(false);
      return;
    }
    toast.success(`Paid ${formatUsd(body.total_price)} from your balance`, {
      description: body.delivered
        ? "Your key is ready in My keys."
        : "The seller has been notified and will deliver your order.",
    });
    router.push(body.delivered ? "/dashboard/buyer/keys" : "/dashboard/buyer/orders");
    router.refresh();
  };

  const payWithPayHere = async () => {
    const res = await backendFetch("/api/checkout/payhere", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listing_id: listingId, quantity, ...billing }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (body?.details) setErrors(billingErrors(body.details));
      toast.error(body?.error || "Could not start the payment. Please try again.");
      setSubmitting(false);
      return;
    }
    submitToPayHere(body as PayHereForm);
    // Keep the button disabled while the browser leaves for PayHere.
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (selected === "balance" && !enoughBalance) {
      setTopUpOpen(true);
      return;
    }
    setSubmitting(true);
    setErrors({});
    try {
      await (selected === "balance" ? payWithBalance() : payWithPayHere());
    } catch {
      toast.error("Could not complete the payment. Please try again.");
      setSubmitting(false);
    }
  };

  const options: { key: Method; title: string; detail: string; icon: typeof Wallet }[] = [
    ...(balanceUsable
      ? [{
          key: "balance" as const,
          title: "EZKEY balance",
          detail:
            balance === null
              ? "Loading your balance…"
              : `${formatUsd(balance)} available${enoughBalance ? "" : " · not enough for this order"}`,
          icon: Wallet,
        }]
      : []),
    { key: "payhere", title: "PayHere", detail: "Card, bank transfer or mobile wallet", icon: CreditCard },
  ];

  return (
    <>
      <form onSubmit={onSubmit} className="space-y-6" noValidate>
        <div className="space-y-3">
          <h2 className="font-display text-lg font-bold">Payment method</h2>
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Payment method">
            {options.map((o) => {
              const active = selected === o.key;
              const Icon = o.icon;
              return (
                <button
                  key={o.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMethod(o.key)}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors",
                    active
                      ? "border-neon-purple/70 bg-neon-purple/10"
                      : "border-cyber-border hover:border-neon-purple/40",
                  )}
                >
                  <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", active ? "text-neon-purple" : "text-muted-foreground")} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{o.title}</span>
                    <span className="block text-xs text-muted-foreground">{o.detail}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {selected === "payhere" ? (
          <div className="space-y-3">
            <div>
              <h2 className="font-display text-lg font-bold">Billing details</h2>
              <p className="text-sm text-muted-foreground mt-1">
                {billingSaved
                  ? "Saved from your last payment."
                  : "Required by PayHere. Saved for next time; your receipt goes to your account e-mail."}
              </p>
            </div>
            <BillingFields
              billing={billing}
              setBilling={setBilling}
              errors={errors}
              saved={billingSaved}
            />
          </div>
        ) : (
          !enoughBalance && balance !== null && (
            <p className="rounded-lg border border-red-400/30 bg-red-400/5 p-3 text-sm text-red-300">
              You need {formatUsd(total - balance)} more.{" "}
              <button type="button" onClick={() => setTopUpOpen(true)} className="underline">
                Add funds
              </button>{" "}
              or pay with PayHere.
            </p>
          )
        )}

        <div className="flex items-center justify-between border-t border-cyber-border pt-5">
          <div className="flex items-center gap-3">
            <Label htmlFor="quantity">Quantity</Label>
            <select
              id="quantity"
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className="rounded-lg border border-cyber-border bg-cyber-surface px-3 py-1.5 text-sm"
            >
              {Array.from({ length: maxQty }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="font-display text-2xl font-black text-neon-green">
              {currency} {total.toFixed(2)}
            </p>
          </div>
        </div>

        <button
          type="submit"
          disabled={
            submitting ||
            stockCount <= 0 ||
            (selected === "payhere" && !isBillingComplete(billing)) ||
            (selected === "balance" && balance === null)
          }
          className="btn-neon w-full text-base !py-3.5 disabled:opacity-60"
        >
          <span className="relative z-10 flex items-center justify-center gap-2">
            {submitting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : selected === "balance" ? (
              <Wallet className="w-5 h-5" />
            ) : (
              <Lock className="w-5 h-5" />
            )}
            {submitting
              ? selected === "balance"
                ? "Paying…"
                : "Redirecting to PayHere…"
              : selected === "balance"
              ? enoughBalance
                ? `Pay ${formatUsd(total)} from balance`
                : "Add funds to pay from balance"
              : "Pay securely with PayHere"}
          </span>
        </button>
        <p className="text-xs text-center text-muted-foreground">
          {selected === "balance"
            ? "Paid instantly from your balance and held in escrow until delivery."
            : "Unpaid orders are cancelled automatically after 30 minutes."}
        </p>
      </form>

      <TopUpDialog
        open={topUpOpen}
        onOpenChange={setTopUpOpen}
        suggested={balance !== null ? Math.max(0, total - balance) : undefined}
      />
    </>
  );
}
