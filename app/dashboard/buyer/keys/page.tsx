"use client";

import { Key, Eye, EyeOff, Copy, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { listBuyerKeys, type BuyerKey } from "@/lib/buyer";
import { errorMessage } from "@/lib/disputes";

/** Shows the first and last 4 characters only. */
const mask = (key: string) =>
  key.length <= 8 ? "•".repeat(key.length) : `${key.slice(0, 4)}${"•".repeat(Math.min(key.length - 8, 12))}${key.slice(-4)}`;

const STATUS_LABEL: Record<string, string> = {
  delivered: "Delivered · confirm in Orders",
  completed: "Completed",
  disputed: "Under dispute",
};

export default function BuyerKeysPage() {
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());
  const [gameKeys, setGameKeys] = useState<BuyerKey[] | null>(null);

  useEffect(() => {
    listBuyerKeys()
      .then(setGameKeys)
      .catch((e) => {
        setGameKeys([]);
        toast.error(errorMessage(e, "Could not load your keys."));
      });
  }, []);

  const toggleReveal = (id: string) => {
    const next = new Set(revealedKeys);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setRevealedKeys(next);
  };

  const copyKey = async (key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      toast.success("License key copied to clipboard!");
    } catch {
      toast.error("Could not copy the key");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">My Digital Keys Vault</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Permanent library of all your purchased activation licenses and redeem codes.
        </p>
      </div>

      <div className="grid gap-4">
        {gameKeys === null && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {gameKeys?.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No keys in your vault yet.
          </p>
        )}
        {gameKeys?.map((item) => {
          const isRevealed = revealedKeys.has(item.id);
          const maskedKey = mask(item.key);

          return (
            <div
              key={item.id}
              className="glass-card p-5 sm:p-6 space-y-4 hover:border-cyber-border transition-all"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-foreground">
                    {item.title ?? "Listing removed"}
                  </h3>
                  <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground/80 capitalize">
                      {item.platform ?? "—"}
                    </span>
                    <span>•</span>
                    <span className="font-mono">{item.order_number}</span>
                    {item.delivered_at && (
                      <>
                        <span>•</span>
                        <span>Delivered {new Date(item.delivered_at).toLocaleDateString()}</span>
                      </>
                    )}
                  </div>
                </div>

                <Badge
                  variant={item.status === "completed" ? "default" : "secondary"}
                  className="w-fit text-[10px] font-bold uppercase tracking-wider"
                >
                  {STATUS_LABEL[item.status] ?? item.status}
                </Badge>
              </div>

              {item.note && (
                <p className="text-xs text-muted-foreground">
                  <span className="font-medium text-foreground/80">Seller note:</span> {item.note}
                </p>
              )}

              {/* Key Box */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-cyber-surface/70 border border-cyber-border rounded-xl">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-neon-purple/10 text-neon-purple">
                    <Key className="w-4 h-4" />
                  </div>
                  <code className="text-sm font-mono tracking-wider text-foreground font-semibold break-all">
                    {isRevealed ? item.key : maskedKey}
                  </code>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => toggleReveal(item.id)}
                    className="text-xs h-8 text-muted-foreground hover:text-foreground"
                  >
                    {isRevealed ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5 mr-1" /> Hide
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5 mr-1" /> Reveal Key
                      </>
                    )}
                  </Button>

                  <Button
                    size="sm"
                    onClick={() => copyKey(item.key)}
                    className="text-xs h-8 bg-neon-green text-black hover:bg-neon-green/90 font-bold"
                  >
                    <Copy className="w-3.5 h-3.5 mr-1" />
                    Copy
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
