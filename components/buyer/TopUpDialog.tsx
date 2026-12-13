"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Lock, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { backendFetch } from "@/lib/backend-fetch";
import { formatUsd } from "@/lib/buyer";
import { cn } from "@/lib/utils";
import {
  BILLING_FIELDS,
  billingErrors,
  submitToPayHere,
  useBilling,
  type BillingErrors,
  type PayHereForm,
} from "@/components/checkout/payhere";

const PRESETS = [10, 25, 50, 100];
const AMOUNT = /^\d{1,3}(\.\d{1,2})?$/;

/**
 * Adds funds to the buyer's balance through PayHere. The browser is sent to PayHere's payment
 * page; the balance is credited by the backend only after PayHere confirms the payment, and the
 * buyer comes back to /payment/topup.
 */
export function TopUpDialog({
  open,
  onOpenChange,
  suggested,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-filled amount, e.g. what is missing for a checkout. */
  suggested?: number;
}) {
  const [amount, setAmount] = useState("");
  const [billing, setBilling] = useBilling();
  const [errors, setErrors] = useState<BillingErrors & { amount?: string }>({});
  const [busy, setBusy] = useState(false);

  const shown = amount || (suggested ? Math.max(1, Math.ceil(suggested)).toString() : "");
  const value = Number(shown);
  const valid = AMOUNT.test(shown.trim()) && value >= 1 && value <= 500;
  const billingComplete = BILLING_FIELDS.every((f) => billing[f.key].trim() !== "");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setErrors({});
    try {
      const res = await backendFetch("/api/checkout/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: value, ...billing }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (body?.details) {
          setErrors({
            ...billingErrors(body.details),
            amount: Array.isArray(body.details.amount) ? body.details.amount[0] : undefined,
          });
        }
        toast.error(
          res.status >= 500 && !body?.error
            ? "The payment service is not reachable right now. Please try again shortly."
            : body?.error || "Could not start the payment. Please try again.",
        );
        setBusy(false);
        return;
      }
      submitToPayHere(body as PayHereForm);
      // Keep the dialog busy while the browser leaves for PayHere.
    } catch {
      toast.error("Could not start the payment. Please try again.");
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wallet className="h-5 w-5 text-neon-green" /> Add funds
            </DialogTitle>
            <DialogDescription>
              Pay securely with PayHere (card, bank or mobile wallet). The amount is added to your
              balance as soon as PayHere confirms the payment.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            <div className="space-y-2">
              <div className="grid grid-cols-4 gap-2">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setAmount(String(p))}
                    className={cn(
                      "rounded-lg border py-2 text-sm font-medium transition-colors",
                      value === p
                        ? "border-neon-green/60 bg-neon-green/10 text-neon-green"
                        : "border-cyber-border hover:border-neon-green/30",
                    )}
                  >
                    ${p}
                  </button>
                ))}
              </div>
              <Label htmlFor="topup-amount">Amount (USD)</Label>
              <Input
                id="topup-amount"
                type="number"
                min={1}
                max={500}
                step="0.01"
                inputMode="decimal"
                value={shown}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Between $1 and $500"
                aria-invalid={(shown && !valid) || errors.amount ? true : undefined}
              />
              {shown && !valid ? (
                <p className="text-xs text-red-400">Enter an amount between $1 and $500.</p>
              ) : (
                errors.amount && <p className="text-xs text-red-400">{errors.amount}</p>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <p className="text-sm font-medium">Billing details</p>
                <p className="text-xs text-muted-foreground">
                  Required by PayHere. Your receipt goes to your account e-mail.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {BILLING_FIELDS.map((f) => (
                  <div key={f.key} className={f.half ? "col-span-2 sm:col-span-1" : "col-span-2"}>
                    <Label htmlFor={`topup-${f.key}`}>{f.label}</Label>
                    <Input
                      id={`topup-${f.key}`}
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
            </div>

            <p className="text-xs text-muted-foreground">
              Up to $500 per top-up and $1000 per 24 hours. You will be redirected to PayHere to
              complete the payment.
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || !billingComplete || busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              {busy ? "Redirecting to PayHere…" : `Pay ${valid ? formatUsd(value) : ""} with PayHere`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
