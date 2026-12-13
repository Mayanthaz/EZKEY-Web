"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ShoppingCart,
  Package,
  Key,
  ArrowUpRight,
  Shield,
  Store,
  Sparkles,
  Wallet,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSellerAccess } from "@/lib/use-seller-access";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TopUpDialog } from "@/components/buyer/TopUpDialog";
import { formatUsd, getBuyerSummary, type BuyerSummary } from "@/lib/buyer";
import { errorMessage } from "@/lib/disputes";

export default function BuyerDashboard() {
  const isSeller = useSellerAccess();
  const sellerHref = isSeller ? "/dashboard/seller" : "/become-a-seller";
  const [summary, setSummary] = useState<BuyerSummary | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);

  const load = useCallback(() => {
    getBuyerSummary()
      .then(setSummary)
      .catch((e) => toast.error(errorMessage(e, "Could not load your dashboard.")));
  }, []);

  useEffect(load, [load]);

  const show = (v: number | undefined) => (summary ? String(v ?? 0) : "…");
  const stats = [
    {
      label: "Total Purchases",
      value: show(summary?.total_orders),
      icon: ShoppingCart,
      colorClass: "text-neon-blue",
      bgClass: "bg-neon-blue/10 border-neon-blue/20",
      href: "/dashboard/buyer/orders",
    },
    {
      label: "Active Orders",
      value: show(summary?.active_orders),
      icon: Package,
      colorClass: "text-neon-purple",
      bgClass: "bg-neon-purple/10 border-neon-purple/20",
      href: "/dashboard/buyer/orders",
    },
    {
      label: "Digital Keys in Vault",
      value: show(summary?.keys_count),
      icon: Key,
      colorClass: "text-neon-green",
      bgClass: "bg-neon-green/10 border-neon-green/20",
      href: "/dashboard/buyer/keys",
    },
  ];
  const recent = summary?.recent_orders ?? [];

  return (
    <div className="space-y-8">
      {/* Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge className="bg-neon-blue/20 text-neon-blue border-neon-blue/30 font-semibold text-xs">
              Buyer Portal
            </Badge>
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Shield className="w-3.5 h-3.5 text-neon-green" /> Escrow Protected
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1 text-foreground">
            Welcome back to your Dashboard
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage your purchases, redeem license keys, and track live order deliveries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link href="/marketplace">
            <Button className="bg-neon-purple hover:bg-neon-purple/90 text-white font-semibold text-xs h-9">
              <ShoppingCart className="w-3.5 h-3.5 mr-1.5" />
              Browse Games
            </Button>
          </Link>
          <Link href={sellerHref}>
            <Button
              variant="outline"
              className="text-xs h-9 border-cyber-border hover:border-white/20"
            >
              <Store className="w-3.5 h-3.5 mr-1.5 text-neon-purple" />
              {isSeller ? "Seller Dashboard" : "Become a Seller"}
            </Button>
          </Link>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card p-5 border-neon-green/30">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 rounded-xl bg-neon-green/10 border border-neon-green/20 flex items-center justify-center">
              <Wallet className="w-5 h-5 text-neon-green" />
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs border-neon-green/40 text-neon-green hover:bg-neon-green/10"
              onClick={() => setTopUpOpen(true)}
            >
              <Plus className="w-3.5 h-3.5" /> Add funds
            </Button>
          </div>
          <p className="font-display text-2xl font-bold text-foreground">
            {summary ? formatUsd(summary.balance) : "…"}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Balance{summary ? ` · ${formatUsd(summary.total_spent)} spent` : ""}
          </p>
        </div>
        {stats.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="glass-card p-5 group hover:border-cyber-border transition-all block"
          >
            <div className="flex items-center justify-between mb-3">
              <div
                className={`w-10 h-10 rounded-xl ${stat.bgClass} border flex items-center justify-center`}
              >
                <stat.icon className={`w-5 h-5 ${stat.colorClass}`} />
              </div>
              <ArrowUpRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
            </div>
            <p className="font-display text-2xl font-bold text-foreground">
              {stat.value}
            </p>
            <p className="text-xs text-muted-foreground mt-1">{stat.label}</p>
          </Link>
        ))}
      </div>

      <TopUpDialog open={topUpOpen} onOpenChange={setTopUpOpen} onDone={load} />

      {/* Recent Purchases Table */}
      <div className="glass-card overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-cyber-border">
          <div>
            <h2 className="font-display text-base font-bold">Recent Purchases</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Your latest orders and instant digital deliveries
            </p>
          </div>
          <Link
            href="/dashboard/buyer/orders"
            className="text-xs text-neon-purple hover:text-neon-blue transition-colors flex items-center gap-1 font-medium"
          >
            View All Purchases
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="border-cyber-border">
              <TableHead>Order ID</TableHead>
              <TableHead>Product</TableHead>
              <TableHead className="hidden sm:table-cell">Platform</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary && recent.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                  No purchases yet.
                </TableCell>
              </TableRow>
            )}
            {recent.map((order) => {
              const hasKeys = ["delivered", "completed", "disputed"].includes(order.status);
              return (
                <TableRow key={order.id} className="border-cyber-border/40 hover:bg-white/[0.02]">
                  <TableCell className="font-mono text-xs font-semibold text-neon-purple">
                    {order.order_number}
                  </TableCell>
                  <TableCell className="font-medium text-foreground max-w-[200px] truncate">
                    {order.title ?? "Listing removed"}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden sm:table-cell text-xs capitalize">
                    {order.platform ?? "—"}
                  </TableCell>
                  <TableCell className="font-bold text-neon-green">{formatUsd(order.total_price)}</TableCell>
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
                      {order.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link href={hasKeys ? "/dashboard/buyer/keys" : "/dashboard/buyer/orders"}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-xs h-8 text-neon-green hover:bg-neon-green/10"
                      >
                        {hasKeys ? <Key className="w-3.5 h-3.5 mr-1" /> : <Package className="w-3.5 h-3.5 mr-1" />}
                        {hasKeys ? "View Key" : "Track"}
                      </Button>
                    </Link>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Quick Action Highlights */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link
          href="/marketplace"
          className="glass-card p-5 group hover:border-neon-purple/40 transition-all block space-y-2"
        >
          <div className="w-9 h-9 rounded-xl bg-neon-purple/10 border border-neon-purple/20 flex items-center justify-center text-neon-purple">
            <Sparkles className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-foreground">Explore New Deals</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Browse verified digital keys, game gifts, and software licenses.
          </p>
        </Link>

        <Link
          href="/dashboard/buyer/keys"
          className="glass-card p-5 group hover:border-neon-green/40 transition-all block space-y-2"
        >
          <div className="w-9 h-9 rounded-xl bg-neon-green/10 border border-neon-green/20 flex items-center justify-center text-neon-green">
            <Key className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-foreground">My Digital Keys Vault</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Access your permanent library of redeemed activation codes.
          </p>
        </Link>

        <Link
          href={sellerHref}
          className="glass-card p-5 group hover:border-neon-blue/40 transition-all block space-y-2"
        >
          <div className="w-9 h-9 rounded-xl bg-neon-blue/10 border border-neon-blue/20 flex items-center justify-center text-neon-blue">
            <Store className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-foreground">{isSeller ? "Go to Your Seller Store" : "Open a Seller Store"}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {isSeller
              ? "Manage your listings, key vault, orders and payouts."
              : "Apply to list your own digital inventory and automate key delivery."}
          </p>
        </Link>
      </div>
    </div>
  );
}
