"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { OrderFulfilmentDialog } from "@/components/seller/OrderFulfilmentDialog";
import { KeyVaultModal } from "@/components/seller/KeyVaultModal";
import {
  type Financials,
  ListingStatus,
  MIN_PAYOUT,
  MoneyStrip,
  OrderStatus,
  PageHeader,
  SkeletonRows,
  Thumb,
  money,
  plural,
  shortDate,
  timeAgo,
} from "@/components/seller/dashboard-kit";
import { PLATFORM_LABELS } from "@/lib/constants";

const LOW_STOCK = 2;
const STATUS_ORDER: Record<string, number> = { active: 0, paused: 1, draft: 2 };

async function getJson(url: string) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export default function SellerOverviewPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [listings, setListings] = useState<any[]>([]);
  const [financials, setFinancials] = useState<Financials>({
    availableBalance: 0,
    pendingEscrow: 0,
    totalEarned: 0,
    payouts: [],
  });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [vaultListing, setVaultListing] = useState<{ id: string; title: string } | null>(null);

  const load = async () => {
    setLoading(true);
    const [o, l, p] = await Promise.allSettled([
      getJson("/api/seller/orders"),
      getJson("/api/seller/listings"),
      getJson("/api/seller/payouts"),
    ]);
    const errors: string[] = [];
    if (o.status === "fulfilled") setOrders(o.value.orders || []);
    else errors.push("orders");
    if (l.status === "fulfilled") setListings(l.value.listings || []);
    else errors.push("listings");
    if (p.status === "fulfilled")
      setFinancials({
        availableBalance: Number(p.value.availableBalance) || 0,
        pendingEscrow: Number(p.value.pendingEscrow) || 0,
        totalEarned: Number(p.value.totalEarned) || 0,
        payouts: p.value.payouts || [],
      });
    else errors.push("balances");
    setFailed(errors);
    if (errors.length) toast.error(`Couldn't load your ${errors.join(", ")}.`);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  // Orders a buyer has paid for and that still need a key, oldest first.
  const toDeliver = useMemo(
    () =>
      orders
        .filter((o) => o.status === "paid")
        .sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at)),
    [orders]
  );

  // Live instant-delivery listings that have run out of keys or are about to.
  const stockAlerts = useMemo(
    () =>
      listings
        .filter(
          (l) =>
            l.status === "active" &&
            l.delivery_type === "instant" &&
            Number(l.stock_count) <= LOW_STOCK
        )
        .sort((a, b) => Number(a.stock_count) - Number(b.stock_count)),
    [listings]
  );

  const liveCount = listings.filter((l) => l.status === "active").length;
  const sortedListings = [...listings]
    .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9))
    .slice(0, 5);
  const recentOrders = [...orders]
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
    .slice(0, 5);

  const outOfStock = stockAlerts.filter((l) => Number(l.stock_count) <= 0);
  const finding = loading
    ? "Loading your store…"
    : toDeliver.length > 0
    ? `${plural(toDeliver.length, "order")} waiting for a key. The oldest was paid ${timeAgo(
        toDeliver[0].created_at
      )}.`
    : outOfStock.length > 0
    ? `${outOfStock[0].title} is out of keys, so buyers can't buy it.`
    : stockAlerts.length > 0
    ? `${stockAlerts[0].title} has ${plural(Number(stockAlerts[0].stock_count) || 0, "key")} left.`
    : liveCount === 0
    ? "You have no live listings yet, so there is nothing for buyers to buy."
    : "Nothing is waiting on you.";

  const hasTodo = toDeliver.length + stockAlerts.length > 0;

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={finding}
        action={
          <Link
            href="/dashboard/seller/listings/new"
            className={toDeliver.length > 0 ? "sd-btn" : "sd-btn-primary"}
          >
            <Plus className="h-4 w-4" />
            New listing
          </Link>
        }
      />

      <MoneyStrip
        data={financials}
        loading={loading}
        action={
          financials.availableBalance >= MIN_PAYOUT ? (
            <Link href="/dashboard/seller/payouts" className="sd-btn sd-btn-sm">
              Withdraw
            </Link>
          ) : null
        }
      />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {/* To do */}
        <section className="sd-panel" aria-labelledby="todo-title">
          <div className="sd-panel-head">
            <h2 id="todo-title" className="sd-panel-title">
              To do
            </h2>
            {!loading && hasTodo && (
              <span className="sd-panel-meta num">
                {toDeliver.length + stockAlerts.length}
              </span>
            )}
          </div>
          {loading ? (
            <SkeletonRows rows={3} height={60} />
          ) : failed.includes("orders") && failed.includes("listings") ? (
            <p className="sd-empty">
              Couldn&apos;t load your orders and listings.{" "}
              <button type="button" className="underline" onClick={load}>
                Try again
              </button>
            </p>
          ) : !hasTodo ? (
            <p className="sd-empty pt-0">
              Nothing needs you right now. Paid orders that need a key, and listings
              that are running out of keys, will show up here.
            </p>
          ) : (
            <ul>
              {toDeliver.map((o, i) => (
                <li key={o.id} className={`sd-row ${i === 0 ? "sd-row-first" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{o.product_title}</p>
                    <p className="sd-meta mt-1 truncate">
                      Order {o.order_number} · {o.buyer_name || "Buyer"} · paid{" "}
                      {timeAgo(o.created_at)}
                    </p>
                  </div>
                  <span className="num text-sm">{money(o.total_price)}</span>
                  <button
                    type="button"
                    className="sd-btn-primary sd-btn-sm"
                    onClick={() => setSelectedOrder(o)}
                  >
                    Deliver key
                  </button>
                </li>
              ))}
              {stockAlerts.map((l, i) => {
                const stock = Number(l.stock_count) || 0;
                return (
                  <li
                    key={l.id}
                    className={`sd-row ${i === 0 && toDeliver.length === 0 ? "sd-row-first" : ""}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.title}</p>
                      <p className="sd-meta mt-1">
                        {stock <= 0
                          ? "Out of keys. Buyers can't buy it until you add more."
                          : `${plural(stock, "key")} left`}
                      </p>
                    </div>
                    <span className={`sd-pill ${stock <= 0 ? "sd-pill-bad" : "sd-pill-warn"}`}>
                      {stock <= 0 ? "Out of keys" : "Low stock"}
                    </span>
                    <button
                      type="button"
                      className="sd-btn sd-btn-sm"
                      onClick={() => setVaultListing({ id: l.id, title: l.title })}
                    >
                      Add keys
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Listings */}
        <section className="sd-panel" aria-labelledby="listings-title">
          <div className="sd-panel-head">
            <h2 id="listings-title" className="sd-panel-title">
              Listings
            </h2>
            <div className="flex items-center gap-3">
              {!loading && listings.length > 0 && (
                <span className="sd-panel-meta">
                  {liveCount} live of {listings.length}
                </span>
              )}
              <Link href="/dashboard/seller/listings" className="sd-btn-ghost sd-btn-sm">
                View all
              </Link>
            </div>
          </div>
          {loading ? (
            <SkeletonRows rows={3} height={64} />
          ) : listings.length === 0 ? (
            <div className="sd-empty pt-0">
              <p>You haven&apos;t listed anything yet.</p>
              <Link href="/dashboard/seller/listings/new" className="sd-btn sd-btn-sm mt-3">
                Create your first listing
              </Link>
            </div>
          ) : (
            <ul>
              {sortedListings.map((l, i) => (
                <li key={l.id} className={`sd-row ${i === 0 ? "sd-row-first" : ""}`}>
                  <Thumb src={l.thumbnail_url} alt="" />
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/dashboard/seller/listings/${l.id}/edit`}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {l.title}
                    </Link>
                    <p className="sd-meta mt-1 truncate">
                      {PLATFORM_LABELS[l.platform] || l.platform} ·{" "}
                      {l.delivery_type === "instant"
                        ? `${plural(Number(l.stock_count) || 0, "key")} in stock`
                        : l.delivery_type === "manual"
                        ? "Manual delivery"
                        : "Service"}{" "}
                      · {Number(l.sold_count) || 0} sold
                    </p>
                  </div>
                  <ListingStatus status={l.status} />
                  <span className="num w-20 text-right text-sm">{money(l.price)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recent orders */}
      <section className="sd-panel overflow-hidden" aria-labelledby="orders-title">
        <div className="sd-panel-head">
          <h2 id="orders-title" className="sd-panel-title">
            Recent orders
          </h2>
          <Link href="/dashboard/seller/orders" className="sd-btn-ghost sd-btn-sm">
            View all
          </Link>
        </div>
        {loading ? (
          <SkeletonRows rows={3} />
        ) : recentOrders.length === 0 ? (
          <p className="sd-empty pt-0">
            No orders yet. When a buyer pays for one of your listings it appears here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th style={{ width: "45%" }}>Product</th>
                  <th className="hidden sm:table-cell">Buyer</th>
                  <th className="hidden sm:table-cell">Status</th>
                  <th className="r">Amount</th>
                  <th className="r hidden md:table-cell">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentOrders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <div className="max-w-[48vw] sm:max-w-[280px]">
                        <button
                          type="button"
                          className="block max-w-full truncate text-left font-medium hover:underline"
                          onClick={() => setSelectedOrder(o)}
                        >
                          {o.product_title}
                        </button>
                        <p className="sd-meta mt-1 truncate">
                          <span className="font-mono">{o.order_number}</span> · {shortDate(o.created_at)}
                        </p>
                        <div className="mt-1.5 sm:hidden">
                          <OrderStatus status={o.status} />
                        </div>
                      </div>
                    </td>
                    <td className="hidden sm:table-cell" style={{ color: "var(--sd-muted)" }}>
                      {o.buyer_name || "—"}
                    </td>
                    <td className="hidden sm:table-cell">
                      <OrderStatus status={o.status} />
                    </td>
                    <td className="r">
                      <p className="num">{money(o.total_price)}</p>
                      <p className="sd-meta num mt-1">you get {money(o.net_earnings)}</p>
                    </td>
                    <td className="r hidden md:table-cell">
                      <button
                        type="button"
                        className="sd-btn-ghost sd-btn-sm"
                        onClick={() => setSelectedOrder(o)}
                      >
                        {o.status === "paid" ? "Deliver" : "Details"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <OrderFulfilmentDialog
        order={selectedOrder}
        isOpen={!!selectedOrder}
        onClose={() => setSelectedOrder(null)}
        onOrderFulfilled={(updated) => {
          setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        }}
      />

      <KeyVaultModal
        listingId={vaultListing?.id || null}
        listingTitle={vaultListing?.title || ""}
        isOpen={!!vaultListing}
        onClose={() => setVaultListing(null)}
        onStockUpdated={(newStock) => {
          if (vaultListing) {
            setListings((prev) =>
              prev.map((l) => (l.id === vaultListing.id ? { ...l, stock_count: newStock } : l))
            );
          }
        }}
      />
    </>
  );
}

