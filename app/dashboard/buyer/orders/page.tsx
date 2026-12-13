"use client";

import { Clock, Search, Key } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { backendFetch } from "@/lib/backend-fetch";
import { ConfirmReceiptButton } from "@/components/buyer/ConfirmReceiptButton";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** GET /api/buyer/orders (no keys in it). */
type ApiOrder = {
  id: string;
  order_number: string;
  status: string;
  total_price: number;
  currency: string;
  title: string;
  platform: string | null;
  seller: string;
  delivered: boolean;
  created_at: string;
};

type BuyerOrder = {
  id: string;
  orderNumber: string;
  title: string;
  seller: string;
  amount: string;
  status: string;
  date: string;
  platform: string;
  delivered: boolean;
};

const STATUS_LABEL: Record<string, string> = {
  pending: "awaiting payment",
  paid: "paid – awaiting delivery",
  processing: "processing",
  delivered: "delivered – please confirm",
};

function toRow(o: ApiOrder): BuyerOrder {
  const d = new Date(o.created_at);
  return {
    id: o.id,
    orderNumber: o.order_number,
    title: o.title,
    seller: o.seller,
    amount: `${o.currency} ${Number(o.total_price).toFixed(2)}`,
    status: o.status,
    date: Number.isNaN(d.getTime())
      ? ""
      : d.toLocaleDateString(undefined, { dateStyle: "medium" }),
    platform: o.platform ? o.platform.replace("_", ".") : "—",
    delivered: o.delivered,
  };
}

export default function BuyerOrdersPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("all");
  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | string>(
    "loading",
  );

  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        const res = await backendFetch("/api/buyer/orders", {
          cache: "no-store",
        });
        const body = await res.json().catch(() => ({}));
        if (stopped) return;
        if (!res.ok) {
          setLoadState(body?.error || "Could not load your orders.");
          return;
        }
        setOrders(((body?.orders ?? []) as ApiOrder[]).map(toRow));
        setLoadState("ready");
      } catch {
        if (!stopped)
          setLoadState("Could not load your orders. Check your connection.");
      }
    })();
    return () => {
      stopped = true;
    };
  }, []);

  const markCompleted = (id: string) =>
    setOrders((list) =>
      list.map((o) => (o.id === id ? { ...o, status: "completed" } : o)),
    );

  const filteredOrders = orders.filter((o) => {
    const matchesSearch =
      o.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      o.orderNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      o.seller.toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;
    if (activeTab === "all") return true;
    return o.status === activeTab;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">My Order History</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Review your purchased items, escrow status, and activation receipts.
        </p>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by product, order ID, or seller..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-fit">
          <TabsList className="bg-cyber-card border border-cyber-border">
            <TabsTrigger value="all">All ({orders.length})</TabsTrigger>
            <TabsTrigger value="paid">Paid</TabsTrigger>
            <TabsTrigger value="delivered">Delivered</TabsTrigger>
            <TabsTrigger value="completed">Completed</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Orders Table */}
      <div className="glass-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-cyber-border">
              <TableHead>Order ID</TableHead>
              <TableHead>Product</TableHead>
              <TableHead className="hidden sm:table-cell">Platform</TableHead>
              <TableHead className="hidden sm:table-cell">Seller</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden md:table-cell">Date</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredOrders.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="py-10 text-center text-sm text-muted-foreground"
                >
                  {loadState === "loading"
                    ? "Loading your orders…"
                    : loadState === "ready"
                      ? "No orders yet."
                      : loadState}
                </TableCell>
              </TableRow>
            )}
            {filteredOrders.map((order) => (
              <TableRow
                key={order.id}
                className="border-cyber-border/40 hover:bg-white/[0.02]"
              >
                <TableCell className="font-mono text-xs font-semibold text-neon-purple">
                  {order.orderNumber}
                </TableCell>
                <TableCell className="font-medium text-foreground max-w-[200px] truncate">
                  {order.title}
                </TableCell>
                <TableCell className="text-muted-foreground hidden sm:table-cell text-xs">
                  {order.platform}
                </TableCell>
                <TableCell className="text-muted-foreground hidden sm:table-cell text-xs">
                  {order.seller}
                </TableCell>
                <TableCell className="font-bold text-neon-green">
                  {order.amount}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      order.status === "completed"
                        ? "default"
                        : order.status === "delivered"
                          ? "secondary"
                          : "outline"
                    }
                    className="text-[10px] capitalize font-bold"
                  >
                    {STATUS_LABEL[order.status] ?? order.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground hidden md:table-cell">
                  {order.date}
                </TableCell>
                <TableCell className="text-right">
                  {order.delivered ? (
                    <div className="flex items-center justify-end gap-1.5">
                      {order.status === "delivered" && (
                        <ConfirmReceiptButton
                          orderId={order.id}
                          orderNumber={order.orderNumber}
                          onConfirmed={() => markCompleted(order.id)}
                        />
                      )}
                      <Link href="/dashboard/buyer/keys">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs text-neon-green hover:bg-neon-green/10 h-8"
                        >
                          <Key className="w-3.5 h-3.5 mr-1" />
                          View Key
                        </Button>
                      </Link>
                    </div>
                  ) : order.status === "paid" ||
                    order.status === "processing" ? (
                    <span className="inline-flex items-center text-xs text-muted-foreground">
                      <Clock className="w-3.5 h-3.5 mr-1" />
                      Awaiting seller
                    </span>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
