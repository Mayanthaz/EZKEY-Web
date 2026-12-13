"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Copy } from "lucide-react";
import { OrderStatus, money } from "@/components/seller/dashboard-kit";
import { toast } from "sonner";

type OrderFulfilmentDialogProps = {
  order: any | null;
  isOpen: boolean;
  onClose: () => void;
  onOrderFulfilled?: (updatedOrder: any) => void;
};

export function OrderFulfilmentDialog({
  order,
  isOpen,
  onClose,
  onOrderFulfilled,
}: OrderFulfilmentDialogProps) {
  const [keysInput, setKeysInput] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!order) return null;

  const isFulfilled =
    order.status === "delivered" || order.status === "completed";

  const handleDeliver = async () => {
    const keys = keysInput
      .split("\n")
      .map((k) => k.trim())
      .filter((k) => k.length > 0);

    if (keys.length === 0) {
      toast.error("Please enter the license key(s) or redemption link to deliver.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/seller/orders/${order.id}/deliver`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          keys,
          delivery_note: deliveryNote || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to dispatch order");
      }

      toast.success(data.message || `Order ${order.order_number} dispatched!`);
      if (onOrderFulfilled) {
        onOrderFulfilled(data.order);
      }
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Fulfillment failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Copied");
  };

  const ESCROW: Record<string, string> = {
    pending: "Pending",
    held: "Held until the buyer confirms",
    released: "Released to you",
    completed: "Released to you",
    refunded: "Refunded to the buyer",
    disputed: "Frozen while the dispute is open",
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sd-light bg-white backdrop-blur-none sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{order.product_title}</DialogTitle>
          <DialogDescription className="text-[13px]" style={{ color: "var(--sd-faint)" }}>
            Order <span className="font-mono">{order.order_number}</span> · {order.buyer_name || "Buyer"}
          </DialogDescription>
        </DialogHeader>

        <dl className="sd-well space-y-2 p-4 text-sm">
          <div className="flex items-center justify-between">
            <dt style={{ color: "var(--sd-muted)" }}>Status</dt>
            <dd>
              <OrderStatus status={order.status} />
            </dd>
          </div>
          <div className="flex justify-between">
            <dt style={{ color: "var(--sd-muted)" }}>Buyer paid</dt>
            <dd className="num">{money(order.total_price)}</dd>
          </div>
          <div className="flex justify-between">
            <dt style={{ color: "var(--sd-muted)" }}>You get, after the 5% fee</dt>
            <dd className="num" style={{ color: "var(--sd-money)" }}>
              {money(order.net_earnings ?? Number(order.total_price) * 0.95)}
            </dd>
          </div>
          <div className="flex justify-between border-t pt-2" style={{ borderColor: "var(--sd-line)" }}>
            <dt style={{ color: "var(--sd-muted)" }}>Escrow</dt>
            <dd>{ESCROW[order.escrow_status] || order.escrow_status || "—"}</dd>
          </div>
        </dl>

        {isFulfilled ? (
          <div className="space-y-3">
            <p className="text-sm" style={{ color: "var(--sd-muted)" }}>
              Delivered. The money stays in escrow until the buyer confirms the key works.
            </p>

            {order.delivery_data?.method === "instant" &&
              Array.isArray(order.delivery_data.masked_keys) && (
                <div>
                  <p className="sd-field-label">Delivered automatically from your key vault</p>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">
                    {order.delivery_data.masked_keys.map((k: string, idx: number) => (
                      <div key={idx} className="sd-well px-3 py-2.5 font-mono text-xs">
                        <span className="truncate">{k}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {order.delivery_data?.keys && order.delivery_data.keys.length > 0 && (
              <div>
                <p className="sd-field-label">Delivered keys</p>
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {order.delivery_data.keys.map((k: string, idx: number) => (
                    <div
                      key={idx}
                      className="sd-well flex items-center justify-between px-3 py-2.5 font-mono text-xs"
                    >
                      <span className="truncate">{k}</span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(k)}
                        className="sd-btn-ghost sd-btn-sm"
                        aria-label="Copy key"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label htmlFor="deliver-keys" className="sd-field-label">
                Key or access details
              </label>
              <Textarea
                id="deliver-keys"
                rows={3}
                value={keysInput}
                onChange={(e) => setKeysInput(e.target.value)}
                placeholder="One key per line if the order has more than one"
                className="font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="deliver-note" className="sd-field-label">
                Note for the buyer
              </label>
              <Textarea
                id="deliver-note"
                rows={2}
                value={deliveryNote}
                onChange={(e) => setDeliveryNote(e.target.value)}
                placeholder="How to redeem it, for example where to enter the key"
                className="text-sm"
              />
              <p className="sd-field-help">Optional.</p>
            </div>

            <button
              type="button"
              onClick={handleDeliver}
              disabled={isSubmitting || !keysInput.trim()}
              className="sd-btn-primary w-full"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSubmitting ? "Delivering…" : "Deliver to buyer"}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
