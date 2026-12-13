"use client";

import { useState } from "react";
import { Copy, Eye, EyeOff, Key } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** One delivered key or account login, as returned by GET /api/buyer/keys. */
export type DeliveredItemData = {
  id: string;
  value: string | null;
  source: "vault" | "seller";
  error?: string;
};

/** An order with its delivered items (GET /api/buyer/keys, /api/buyer/orders/{id}/keys). */
export type DeliveredOrder = {
  id: string;
  order_number: string;
  status: string;
  title: string;
  platform: string | null;
  seller: string;
  created_at: string;
  delivered_at: string | null;
  delivery_note: string | null;
  items: DeliveredItemData[];
};

function mask(value: string) {
  if (value.includes("\n")) return "•••• hidden ••••";
  return value.length > 8 ? `${value.slice(0, 4)}-••••-••••-${value.slice(-4)}` : "••••-••••";
}

/** A key / account login, hidden until the buyer reveals it. */
export function DeliveredItem({ item, startRevealed = false }: { item: DeliveredItemData; startRevealed?: boolean }) {
  const [revealed, setRevealed] = useState(startRevealed);

  if (item.value == null) {
    return (
      <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-300">
        {item.error || "This item could not be read. Please contact support."}
      </div>
    );
  }

  const value = item.value;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Could not copy. Reveal it and copy by hand.");
    }
  };

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-cyber-surface/70 border border-cyber-border rounded-xl">
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="p-1.5 rounded-lg bg-neon-purple/10 text-neon-purple shrink-0">
          <Key className="w-4 h-4" />
        </div>
        <code className="text-sm font-mono tracking-wider text-foreground font-semibold whitespace-pre-wrap break-all text-left">
          {revealed ? value : mask(value)}
        </code>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setRevealed((r) => !r)}
          className="text-xs h-8 text-muted-foreground hover:text-foreground"
        >
          {revealed ? (
            <>
              <EyeOff className="w-3.5 h-3.5 mr-1" /> Hide
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5 mr-1" /> Reveal
            </>
          )}
        </Button>
        <Button
          size="sm"
          onClick={copy}
          className="text-xs h-8 bg-neon-green text-black hover:bg-neon-green/90 font-bold"
        >
          <Copy className="w-3.5 h-3.5 mr-1" />
          Copy
        </Button>
      </div>
    </div>
  );
}
