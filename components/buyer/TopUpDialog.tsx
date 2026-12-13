"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CreditCard, Loader2, Wallet } from "lucide-react";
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
import { formatUsd, topUpBalance } from "@/lib/buyer";
import { errorMessage } from "@/lib/disputes";
import { cn } from "@/lib/utils";

const PRESETS = [10, 25, 50, 100];

/** Adds funds to the buyer's balance (simulated deposit until a gateway is connected). */
export function TopUpDialog({
  open,
  onOpenChange,
  suggested,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-filled amount, e.g. what is missing for a checkout. */
  suggested?: number;
  onDone?: (balance: number) => void;
}) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"card" | "paypal">("card");
  const [busy, setBusy] = useState(false);

  const shown = amount || (suggested ? Math.max(1, Math.ceil(suggested)).toString() : "");
  const value = Number(shown);
  const valid = Number.isFinite(value) && value >= 1 && value <= 500;

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      const res = await topUpBalance(value, method);
      toast.success(`${formatUsd(res.amount)} added`, {
        description: `New balance ${formatUsd(res.balance)} · Ref ${res.reference}`,
      });
      setAmount("");
      onDone?.(Number(res.balance));
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e, "Could not add funds."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-neon-green" /> Add funds
          </DialogTitle>
          <DialogDescription>
            Your balance pays for orders. The money is held in escrow until you confirm delivery.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-2">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setAmount(String(p))}
                className={cn(
                  "rounded-lg border py-2 text-sm font-medium transition-colors",
                  Number(shown) === p
                    ? "border-neon-green/60 bg-neon-green/10 text-neon-green"
                    : "border-cyber-border hover:border-neon-green/30",
                )}
              >
                ${p}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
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
            />
            {shown && !valid && <p className="text-xs text-red-400">Enter an amount between $1 and $500.</p>}
          </div>

          <div className="space-y-1.5">
            <Label>Pay with</Label>
            <div className="grid grid-cols-2 gap-2">
              {(["card", "paypal"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-lg border py-2 text-sm transition-colors",
                    method === m
                      ? "border-neon-blue/60 bg-neon-blue/10 text-neon-blue"
                      : "border-cyber-border hover:border-neon-blue/30",
                  )}
                >
                  <CreditCard className="h-4 w-4" /> {m === "card" ? "Card" : "PayPal"}
                </button>
              ))}
            </div>
          </div>

          <p className="rounded-md border border-yellow-500/30 bg-yellow-500/5 p-2.5 text-xs text-yellow-200/90">
            Demo mode: no payment gateway is connected yet, so no real charge is made. Limit $1000 per 24 hours.
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!valid || busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Add {valid ? formatUsd(value) : "funds"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
