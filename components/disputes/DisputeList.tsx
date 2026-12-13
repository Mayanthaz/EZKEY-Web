"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Scale } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { statusVariant } from "@/components/disputes/DisputeView";
import {
  errorMessage,
  formatDateTime,
  formatMoney,
  listMyDisputes,
  reasonLabel,
  statusLabel,
  timeLeft,
  type DisputeListRow,
} from "@/lib/disputes";

/** Disputes the user opened (buyer) or that were opened about their sales (seller). */
export function DisputeList({ role }: { role: "buyer" | "seller" }) {
  const [rows, setRows] = useState<DisputeListRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/dashboard/${role}/disputes`;

  useEffect(() => {
    listMyDisputes(role)
      .then(setRows)
      .catch((e) => setError(errorMessage(e, "Could not load disputes.")));
  }, [role]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Disputes</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {role === "buyer"
            ? "Problems you reported with your orders. To open a new one, use “Report a problem” on the order in My Orders."
            : "Buyers who reported a problem with your orders. Reply in time with your side and proof."}
        </p>
      </div>

      {error && <p className="rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">{error}</p>}
      {!rows && !error && (
        <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      )}
      {rows && rows.length === 0 && (
        <div className="glass-card flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
          <Scale className="h-8 w-8" />
          No disputes.
        </div>
      )}

      <div className="space-y-3">
        {rows?.map((d) => {
          const needsReply = role === "seller" && d.status === "open" && !d.responded_at;
          return (
            <Link
              key={d.id}
              href={`${base}/${d.id}`}
              className="glass-card flex flex-col gap-2 p-4 transition-colors hover:border-neon-purple/40 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{d.listing.title ?? "Order"}</p>
                <p className="text-xs text-muted-foreground">
                  <span className="font-mono">{d.order.order_number}</span> · {formatMoney(d.order.total_price)} ·{" "}
                  {reasonLabel(d.reason)} · {role === "buyer" ? "seller" : "buyer"} @{d.other_party ?? "unknown"} ·{" "}
                  {formatDateTime(d.created_at)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {needsReply && (
                  <span className="text-xs font-medium text-amber-400">Reply needed · {timeLeft(d.response_due_at)}</span>
                )}
                <Badge variant={statusVariant(d.status)} className="text-[10px]">
                  {statusLabel(d.status, d.responded_at)}
                </Badge>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
