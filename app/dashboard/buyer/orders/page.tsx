"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Key, Loader2, Scale, Search, Star } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OpenDisputeDialog } from "@/components/disputes/OpenDisputeDialog";
import { ReviewDialog, loadMyReviews, type MyReview } from "@/components/buyer/ReviewDialog";
import {
  confirmDelivery,
  errorMessage,
  formatDateTime,
  formatMoney,
  listBuyerOrders,
  statusLabel,
  timeLeft,
  type BuyerOrderRow,
} from "@/lib/disputes";

const TABS = ["all", "paid", "delivered", "completed", "disputed", "refunded"];

const ORDER_STATUS_LABEL: Record<string, string> = {
  pending: "awaiting payment",
  paid: "paid – awaiting delivery",
  processing: "processing",
};

export default function BuyerOrdersPage() {
  const [orders, setOrders] = useState<BuyerOrderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("all");
  const [disputing, setDisputing] = useState<BuyerOrderRow | null>(null);
  const [confirming, setConfirming] = useState<BuyerOrderRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviews, setReviews] = useState<Map<string, MyReview>>(new Map());
  const [reviewing, setReviewing] = useState<BuyerOrderRow | null>(null);

  const load = useCallback(async () => {
    try {
      const [rows, mine] = await Promise.all([listBuyerOrders(), loadMyReviews()]);
      setOrders(rows);
      setReviews(mine);
      setError(null);
    } catch (e) {
      setError(errorMessage(e, "Could not load your orders."));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const confirm = async () => {
    if (!confirming) return;
    setBusy(true);
    try {
      await confirmDelivery(confirming.id);
      toast.success("Thanks! The seller has been paid.");
      const justConfirmed = confirming;
      setConfirming(null);
      await load();
      // Ask for a review right after a confirmed delivery.
      setReviewing(justConfirmed);
    } catch (e) {
      toast.error(errorMessage(e, "Could not confirm the order."));
    } finally {
      setBusy(false);
    }
  };

  const q = searchQuery.toLowerCase();
  const filtered = (orders ?? []).filter((o) => {
    const matches =
      (o.listing.title ?? "").toLowerCase().includes(q) ||
      o.order_number.toLowerCase().includes(q) ||
      (o.seller.username ?? "").toLowerCase().includes(q);
    return matches && (activeTab === "all" || o.status === activeTab);
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">My Order History</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your payment stays in escrow until you confirm the order. If something is wrong, report a problem within 72
          hours of delivery.
        </p>
      </div>

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by product, order ID, or seller..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-fit max-w-full overflow-x-auto">
          <TabsList className="border border-cyber-border bg-cyber-card">
            {TABS.map((t) => (
              <TabsTrigger key={t} value={t} className="capitalize">
                {t === "all" ? `All (${orders?.length ?? 0})` : t}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {error && <p className="rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">{error}</p>}

      <div className="glass-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-cyber-border">
              <TableHead>Order</TableHead>
              <TableHead>Product</TableHead>
              <TableHead className="hidden sm:table-cell">Seller</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!orders && !error && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                  <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                </TableCell>
              </TableRow>
            )}
            {orders && filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                  No orders yet.
                </TableCell>
              </TableRow>
            )}
            {filtered.map((order) => (
              <TableRow key={order.id} className="border-cyber-border/40 hover:bg-white/[0.02]">
                <TableCell>
                  <p className="font-mono text-xs font-semibold text-neon-purple">{order.order_number}</p>
                  <p className="text-[11px] text-muted-foreground">{formatDateTime(order.created_at)}</p>
                </TableCell>
                <TableCell className="max-w-[220px]">
                  <p className="truncate font-medium text-foreground">{order.listing.title ?? "—"}</p>
                  <p className="text-[11px] capitalize text-muted-foreground">
                    {order.listing.platform?.replace(/_/g, " ")} {order.quantity > 1 && `· ×${order.quantity}`}
                  </p>
                </TableCell>
                <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">
                  @{order.seller.username ?? "unknown"}
                </TableCell>
                <TableCell className="font-bold text-neon-green">{formatMoney(order.total_price)}</TableCell>
                <TableCell>
                  <Badge
                    variant={order.status === "disputed" ? "destructive" : order.status === "completed" ? "default" : "outline"}
                    className="text-[10px] font-bold capitalize"
                  >
                    {ORDER_STATUS_LABEL[order.status] ?? order.status}
                  </Badge>
                  {order.status === "delivered" && order.can_dispute && (
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {timeLeft(order.dispute_deadline)} to report
                    </p>
                  )}
                  {order.dispute && (
                    <p className="mt-1 text-[10px] text-muted-foreground">{statusLabel(order.dispute.status)}</p>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex flex-wrap justify-end gap-1">
                    {(order.status === "delivered" || order.status === "completed") && (
                      <Button asChild variant="ghost" size="sm" className="h-8 text-xs text-neon-green hover:bg-neon-green/10">
                        <Link href="/dashboard/buyer/keys">
                          <Key className="h-3.5 w-3.5" /> Key
                        </Link>
                      </Button>
                    )}
                    {order.status === "completed" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs text-yellow-400 hover:bg-yellow-400/10"
                        onClick={() => setReviewing(order)}
                      >
                        <Star className={`h-3.5 w-3.5 ${reviews.has(order.id) ? "fill-yellow-400" : ""}`} />
                        {reviews.has(order.id) ? `${reviews.get(order.id)!.rating}★ Edit review` : "Leave a review"}
                      </Button>
                    )}
                    {order.can_confirm && (
                      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setConfirming(order)}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Confirm
                      </Button>
                    )}
                    {order.can_dispute && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs text-red-400 hover:bg-red-500/10"
                        onClick={() => setDisputing(order)}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" /> Report a problem
                      </Button>
                    )}
                    {order.dispute && (
                      <Button asChild size="sm" variant="ghost" className="h-8 text-xs">
                        <Link href={`/dashboard/buyer/disputes/${order.dispute.id}`}>
                          <Scale className="h-3.5 w-3.5" /> View dispute
                        </Link>
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <OpenDisputeDialog order={disputing} onClose={() => setDisputing(null)} />

      <ReviewDialog
        order={reviewing ? { id: reviewing.id, order_number: reviewing.order_number, title: reviewing.listing.title } : null}
        existing={reviewing ? reviews.get(reviewing.id) ?? null : null}
        onClose={() => setReviewing(null)}
        onSaved={(r) => setReviews((prev) => new Map(prev).set(r.order_id, r))}
      />

      <AlertDialog open={!!confirming} onOpenChange={(open) => !open && !busy && setConfirming(null)}>
        <AlertDialogContent className="border-cyber-border bg-cyber-card">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm order {confirming?.order_number}?</AlertDialogTitle>
            <AlertDialogDescription>
              Only confirm if the key works. {formatMoney(confirming?.total_price)} is released to the seller and you can
              no longer open a dispute for this order.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Not yet</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                confirm();
              }}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Yes, it works
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
