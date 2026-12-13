"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { backendFetch } from "@/lib/backend-fetch";

/**
 * "Confirm receipt" for a delivered order. Confirming releases the escrowed payment to the seller
 * and completes the order, so the buyer is asked to check the key first.
 */
export function ConfirmReceiptButton({
  orderId,
  orderNumber,
  onConfirmed,
  size = "sm",
}: {
  orderId: string;
  orderNumber: string;
  onConfirmed: () => void;
  size?: "sm" | "default";
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await backendFetch(`/api/buyer/orders/${orderId}/confirm`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.error || "Could not confirm the order. Please try again.");
        return;
      }
      toast.success(`Order ${orderNumber} completed. Thank you!`);
      setOpen(false);
      onConfirmed();
    } catch {
      toast.error("Could not confirm the order. Check your connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size={size}
        variant="outline"
        onClick={() => setOpen(true)}
        className="text-xs h-8 border-neon-green/40 text-neon-green hover:bg-neon-green/10"
      >
        <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
        Confirm receipt
      </Button>

      <AlertDialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm you received order {orderNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              Only confirm after you have checked that the key or account works. Confirming
              releases your payment to the seller and completes the order. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Not yet</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault(); // keep the dialog open until the request finishes
                confirm();
              }}
            >
              {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Yes, it works
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
