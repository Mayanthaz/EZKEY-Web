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
  const method = "bank_transfer" as const;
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
            <label htmlFor="payout-method" className="sd-field-label">Method</label>
            <Input id="payout-method" value="Local bank transfer" readOnly />
          </div>

          <p className="sd-field-help">
            Paid to the bank account saved in Settings. Only earnings from completed orders can be paid out.
          </p>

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
