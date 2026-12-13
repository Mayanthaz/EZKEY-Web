"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { backendFetch } from "@/lib/backend-fetch";
import { DeliveredItem, type DeliveredOrder } from "@/components/buyer/DeliveredItem";
import { ConfirmReceiptButton } from "@/components/buyer/ConfirmReceiptButton";

const STATUS_LABEL: Record<string, string> = {
  delivered: "Awaiting your confirmation",
  completed: "Completed",
  disputed: "In dispute",
};

function formatDate(value: string | null) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export default function BuyerKeysPage() {
  const [orders, setOrders] = useState<DeliveredOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        const res = await backendFetch("/api/buyer/keys", { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (stopped) return;
        if (!res.ok) {
          setError(body?.error || "Could not load your keys.");
          return;
        }
        setOrders((body?.orders ?? []) as DeliveredOrder[]);
      } catch {
        if (!stopped) setError("Could not load your keys. Check your connection.");
      }
    })();
    return () => {
      stopped = true;
    };
  }, []);

  const markCompleted = (id: string) =>
    setOrders((list) =>
      list ? list.map((o) => (o.id === id ? { ...o, status: "completed" } : o)) : list,
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">My Digital Keys Vault</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Every key and account login delivered to you. Keep them private.
        </p>
      </div>

      <div className="grid gap-4">
        {error && (
          <p className="py-10 text-center text-sm text-red-400">{error}</p>
        )}
        {!error && orders === null && (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        )}
        {orders?.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No keys in your vault yet.
          </p>
        )}
        {orders?.map((order) => (
          <div
            key={order.id}
            className="glass-card p-5 sm:p-6 space-y-4 hover:border-cyber-border transition-all"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-foreground">{order.title}</h3>
                <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-muted-foreground">
                  <span className="font-mono">{order.order_number}</span>
                  {order.platform && (
                    <>
                      <span>•</span>
                      <span className="font-medium text-foreground/80 capitalize">
                        {order.platform.replace("_", ".")}
                      </span>
                    </>
                  )}
                  <span>•</span>
                  <span>Seller {order.seller}</span>
                  <span>•</span>
                  <span>Delivered {formatDate(order.delivered_at ?? order.created_at)}</span>
                </div>
              </div>
              <Badge
                variant={order.status === "completed" ? "default" : "secondary"}
                className="w-fit text-[10px] font-bold uppercase tracking-wider"
              >
                {STATUS_LABEL[order.status] ?? order.status}
              </Badge>
            </div>

            {order.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {order.delivery_note || "The seller delivered this order without a key."}
              </p>
            ) : (
              <div className="space-y-2">
                {order.items.map((item) => (
                  <DeliveredItem key={item.id} item={item} />
                ))}
              </div>
            )}
            {order.items.length > 0 && order.delivery_note && order.items[0].source === "seller" && (
              <p className="text-xs text-muted-foreground">Seller note: {order.delivery_note}</p>
            )}
            {order.status === "delivered" && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-cyber-border/40">
                <p className="text-xs text-muted-foreground pt-2">
                  Checked that it works? Confirm receipt to release the payment to the seller.
                </p>
                <div className="pt-2">
                  <ConfirmReceiptButton
                    orderId={order.id}
                    orderNumber={order.order_number}
                    onConfirmed={() => markCompleted(order.id)}
                  />
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
