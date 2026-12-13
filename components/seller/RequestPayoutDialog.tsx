"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { MIN_PAYOUT, money } from "@/components/seller/dashboard-kit";
import { toast } from "sonner";
import { payoutRequestSchema } from "@/lib/validations/seller";

type RequestPayoutDialogProps = {
  isOpen: boolean;
  availableBalance: number;
  onClose: () => void;
  onPayoutRequested?: (payout: any) => void;
};

export function RequestPayoutDialog({
  isOpen,
  availableBalance,
  onClose,
  onPayoutRequested,
}: RequestPayoutDialogProps) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"stripe" | "paypal" | "bank_transfer">("stripe");
  const [destination, setDestination] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleMaxClick = () => {
    setAmount(availableBalance.toFixed(2));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(amount);

    const validation = payoutRequestSchema.safeParse({
      amount: parsedAmount,
      method,
      destination,
    });

    if (!validation.success) {
      toast.error(validation.error.issues[0]?.message || "Validation failed");
      return;
    }

    if (parsedAmount > availableBalance) {
      toast.error(`Amount exceeds available balance ($${availableBalance.toFixed(2)})`);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/seller/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parsedAmount,
          method,
          destination,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Payout request failed");
      }

      toast.success(data.message || "Payout request submitted!");
      if (onPayoutRequested) {
        onPayoutRequested(data.payout);
      }
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Failed to submit payout");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sd-light bg-white backdrop-blur-none sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Request a payout</DialogTitle>
          <DialogDescription className="text-[13px]" style={{ color: "var(--sd-muted)" }}>
            You have <span className="num" style={{ color: "var(--sd-money)" }}>{money(availableBalance)}</span> available.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="payout-amount" className="sd-field-label mb-0">
                Amount (USD)
              </label>
              <button
                type="button"
                onClick={handleMaxClick}
                className="text-[13px] underline-offset-2 hover:underline"
                style={{ color: "var(--sd-muted)" }}
              >
                Use full balance
              </button>
            </div>
            <div className="relative">
              <span
                className="absolute left-3 top-1/2 -translate-y-1/2 text-sm"
                style={{ color: "var(--sd-faint)" }}
              >
                $
              </span>
              <Input
                id="payout-amount"
                type="number"
                step="0.01"
                min={MIN_PAYOUT}
                max={availableBalance}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="num pl-7"
                required
              />
            </div>
            <p className="sd-field-help">Minimum {money(MIN_PAYOUT)}.</p>
          </div>

          <div>
            <label className="sd-field-label">Method</label>
            <Select value={method} onValueChange={(v) => setMethod(v as any)}>
              <SelectTrigger>
                <SelectValue placeholder="Choose a method" />
              </SelectTrigger>
              <SelectContent className="sd-light">
                <SelectItem value="stripe">Stripe</SelectItem>
                <SelectItem value="paypal">PayPal</SelectItem>
                <SelectItem value="bank_transfer">Local bank transfer</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <label htmlFor="payout-destination" className="sd-field-label">
              {method === "paypal"
                ? "PayPal email"
                : method === "stripe"
                ? "Stripe account ID or email"
                : "Bank details"}
            </label>
            <Input
              id="payout-destination"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder={
                method === "paypal"
                  ? "The email on your PayPal account"
                  : method === "stripe"
                  ? "Starts with acct_, or your Stripe email"
                  : "Account holder, IBAN or account number, SWIFT"
              }
              required
            />
            <p className="sd-field-help">Stored encrypted, and shown masked in your payout history.</p>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || availableBalance < MIN_PAYOUT}
            className="sd-btn-primary w-full"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSubmitting ? "Sending request…" : "Request payout"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
