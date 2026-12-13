"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Minus, Plus, ShieldCheck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TopUpDialog } from "@/components/buyer/TopUpDialog";
import { backendFetch } from "@/lib/backend-fetch";
import { formatUsd, getBuyerSummary } from "@/lib/buyer";
import { errorMessage } from "@/lib/disputes";

/** Buy Now: pays from the buyer's balance into escrow through place_order. */
export function CheckoutDialog({
  open,
  onOpenChange,
  listingId,
  title,
  price,
  stockCount,
  initialQuantity = 1,
  onPaid,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  listingId: string;
  title: string;
  price: number;
  stockCount: number;
  initialQuantity?: number;
  /** Runs after the order is placed, before redirecting to the orders page. */
  onPaid?: () => void | Promise<void>;
}) {
  const router = useRouter();
  const [qty, setQty] = useState(initialQuantity);
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [balanceError, setBalanceError] = useState(false);
  const [reload, setReload] = useState(0);
  // One key per purchase attempt, so a retried request cannot charge twice.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    if (!open) return;
    setQty(Math.max(1, Math.min(initialQuantity, Math.max(1, Math.min(stockCount, 10)))));
    setBalance(null);
    setBalanceError(false);
    setIdempotencyKey(crypto.randomUUID());
    let cancelled = false;
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Loading your balance took too long.")), 15000),
    );
    Promise.race([getBuyerSummary(), timeout])
      .then((s) => !cancelled && setBalance(Number(s.balance)))
      .catch((e) => {
        if (cancelled) return;
        setBalanceError(true);
        toast.error(errorMessage(e, "Could not load your balance."));
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialQuantity, stockCount, reload]);

  const maxQty = Math.max(1, Math.min(stockCount, 10));
  const total = Math.round(price * qty * 100) / 100;
  const short = balance === null ? 0 : Math.max(0, total - balance);

  const pay = async () => {
    setBusy(true);
    try {
      // The backend pays from the balance, records the payment and delivers instant keys.
      const res = await backendFetch("/api/checkout/balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listing_id: listingId, quantity: qty, idempotency_key: idempotencyKey }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIdempotencyKey(crypto.randomUUID());
        throw new Error(body?.error || "Could not place the order.");
      }
      toast.success("Order placed", {
        description: body.delivered
          ? "Your key is ready in My keys."
          : `${formatUsd(body.total_price)} is held in escrow until you confirm delivery.`,
      });
      await Promise.resolve(onPaid?.()).catch(() => {});
      onOpenChange(false);
      router.push(body.delivered ? "/dashboard/buyer/keys" : "/dashboard/buyer/orders");
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e, "Could not place the order."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open && !topUpOpen} onOpenChange={(o) => !busy && onOpenChange(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Checkout</DialogTitle>
            <DialogDescription className="line-clamp-2">{title}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Quantity</span>
              <div className="flex items-center gap-2">
                <Button size="icon" variant="outline" className="h-8 w-8" disabled={qty <= 1}
                  onClick={() => setQty((q) => q - 1)} aria-label="Decrease quantity">
                  <Minus className="h-3.5 w-3.5" />
                </Button>
                <span className="w-8 text-center font-medium">{qty}</span>
                <Button size="icon" variant="outline" className="h-8 w-8" disabled={qty >= maxQty}
                  onClick={() => setQty((q) => q + 1)} aria-label="Increase quantity">
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-cyber-border p-3">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Price</span>
                <span>{formatUsd(price)} × {qty}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Total</span>
                <span>{formatUsd(total)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-cyber-border p-3">
              <span className="flex items-center gap-2 text-muted-foreground">
                <Wallet className="h-4 w-4" /> Your balance
              </span>
              {balanceError ? (
                <button type="button" className="text-xs text-neon-blue hover:underline"
                  onClick={() => setReload((n) => n + 1)}>
                  Retry
                </button>
              ) : balance === null ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <span className={short > 0 ? "text-red-400" : "text-neon-green"}>{formatUsd(balance)}</span>
              )}
            </div>

            {short > 0 && (
              <p className="text-xs text-red-400">
                You need {formatUsd(short)} more to pay for this order.
              </p>
            )}

            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
              Your payment is held in escrow. The seller is paid only after you confirm delivery, and you can
              report a problem if something is wrong.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            {short > 0 ? (
              <Button onClick={() => setTopUpOpen(true)}>
                <Wallet className="h-4 w-4" /> Add funds
              </Button>
            ) : (
              <Button onClick={pay} disabled={busy || balance === null}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Pay {formatUsd(total)}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TopUpDialog
        open={topUpOpen}
        onOpenChange={setTopUpOpen}
        suggested={short}
      />
    </>
  );
}
