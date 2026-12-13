"use client";

import { useState } from "react";
import { Lock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { backendFetch } from "@/lib/backend-fetch";
import {
  BILLING_FIELDS,
  billingErrors,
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

export default function PayHereCheckoutForm({ listingId, unitPrice, currency, stockCount }: Props) {
  const maxQty = Math.max(1, Math.min(10, stockCount));
  const [quantity, setQuantity] = useState(1);
  const [billing, setBilling] = useBilling();
  const [errors, setErrors] = useState<BillingErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const total = unitPrice * quantity;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrors({});
    try {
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
    } catch {
      toast.error("Could not start the payment. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      <div>
        <h2 className="font-display text-lg font-bold">Billing details</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Required by PayHere for card payments. Your receipt goes to your account e-mail.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {BILLING_FIELDS.map((f) => (
          <div key={f.key} className={f.half ? "col-span-2 sm:col-span-1" : "col-span-2"}>
            <Label htmlFor={f.key}>{f.label}</Label>
            <Input
              id={f.key}
              name={f.key}
              autoComplete={f.autoComplete}
              required
              maxLength={f.key === "address" ? 100 : 50}
              value={billing[f.key]}
              onChange={(e) => setBilling((b) => ({ ...b, [f.key]: e.target.value }))}
              aria-invalid={errors[f.key] ? true : undefined}
              className="mt-1.5"
            />
            {errors[f.key] && <p className="text-xs text-red-400 mt-1">{errors[f.key]}</p>}
          </div>
        ))}
      </div>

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
        disabled={submitting || stockCount <= 0}
        className="btn-neon w-full text-base !py-3.5 disabled:opacity-60"
      >
        <span className="relative z-10 flex items-center justify-center gap-2">
          {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Lock className="w-5 h-5" />}
          {submitting ? "Redirecting to PayHere…" : "Pay securely with PayHere"}
        </span>
      </button>
      <p className="text-xs text-center text-muted-foreground">
        Unpaid orders are cancelled automatically after 30 minutes.
      </p>
    </form>
  );
}
