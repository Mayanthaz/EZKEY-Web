"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { OrderFulfilmentDialog } from "@/components/seller/OrderFulfilmentDialog";
import {
  CountFilter,
  OrderStatus,
  PageHeader,
  SkeletonRows,
  money,
  plural,
  shortDate,
  timeAgo,
} from "@/components/seller/dashboard-kit";

type Filter = "all" | "paid" | "delivered" | "completed";

const ESCROW_LABEL: Record<string, string> = {
  pending: "Escrow pending",
  held: "Escrow held",
  released: "Paid to you",
  completed: "Paid to you",
  refunded: "Refunded to buyer",
  disputed: "Escrow frozen",
};

export default function SellerOrdersPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);

  const fetchOrders = async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const res = await fetch("/api/seller/orders");
      const data = await res.json();
      if (res.ok) {
        setOrders(data.orders || []);
      } else {
        setLoadError(true);
        toast.error(data.error || "Couldn't load your orders");
      }
    } catch {
      setLoadError(true);
      toast.error("Couldn't reach the server to load your orders");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // Links such as /dashboard/seller/orders?status=paid open on that view.
    const s = new URLSearchParams(window.location.search).get("status");
    if (s === "paid" || s === "delivered" || s === "completed") setFilter(s);
    fetchOrders();
  }, []);

  const q = searchQuery.trim().toLowerCase();
  const searched = orders.filter(
    (o) =>
      !q ||
      String(o.order_number || "")
        .toLowerCase()
        .includes(q) ||
      String(o.product_title || "")
        .toLowerCase()
        .includes(q) ||
      String(o.buyer_name || "")
        .toLowerCase()
        .includes(q),
  );
  const visible = searched
    .filter((o) => filter === "all" || o.status === filter)
    .sort((a, b) =>
      filter === "paid"
        ? +new Date(a.created_at) - +new Date(b.created_at) // oldest first when delivering
        : +new Date(b.created_at) - +new Date(a.created_at),
    );

  const count = (s: string) => searched.filter((o) => o.status === s).length;
  const waiting = orders.filter((o) => o.status === "paid").length;

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle={
          isLoading
            ? "Loading your orders…"
            : orders.length === 0
              ? "No orders yet."
              : waiting > 0
                ? `${plural(waiting, "order")} waiting for a key.`
                : "Every paid order has its key."
        }
      />

      {orders.length > 0 && (
        <div className="flex flex-col gap-3">
          <CountFilter<Filter>
            label="Filter orders"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All", count: searched.length },
              { value: "paid", label: "To deliver", count: count("paid") },
              {
                value: "delivered",
                label: "Delivered",
                count: count("delivered"),
              },
              {
                value: "completed",
                label: "Completed",
                count: count("completed"),
              },
            ]}
          />
          <label className="sd-search">
            <Search aria-hidden />
            <span className="sr-only">Search orders</span>
            <input
              type="search"
              placeholder="Search by order, product or buyer"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </label>
        </div>
      )}

      <section className="sd-panel overflow-hidden" aria-label="Orders">
        {isLoading ? (
          <div className="py-2">
            <SkeletonRows rows={4} height={64} />
          </div>
        ) : loadError ? (
          <p className="sd-empty">
            Couldn&apos;t load your orders.{" "}
            <button type="button" className="underline" onClick={fetchOrders}>
              Try again
            </button>
          </p>
        ) : orders.length === 0 ? (
          <div className="sd-empty">
            <p
              className="text-base font-medium"
              style={{ color: "var(--sd-text)" }}
            >
              No orders yet
            </p>
            <p className="mt-1 max-w-md">
              When a buyer pays for one of your listings, the order appears
              here. Deliver the key, and the money moves to your balance once
              the buyer confirms it works.
            </p>
          </div>
        ) : visible.length === 0 ? (
          <p className="sd-empty">
            {q
              ? `No orders match “${searchQuery}”.`
              : "No orders in this view."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th style={{ paddingTop: 16, width: "45%" }}>Product</th>
                  <th
                    className="hidden md:table-cell"
                    style={{ paddingTop: 16 }}
                  >
                    Buyer
                  </th>
                  <th
                    className="hidden sm:table-cell"
                    style={{ paddingTop: 16 }}
                  >
                    Status
                  </th>
                  <th className="r" style={{ paddingTop: 16 }}>
                    Amount
                  </th>
                  <th style={{ paddingTop: 16 }}>
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((o) => {
                  const toDeliver = o.status === "paid";
                  return (
                    <tr key={o.id}>
                      <td>
                        <div className="max-w-[40vw] sm:max-w-[300px]">
                          <button
                            type="button"
                            className="block max-w-full truncate text-left font-medium hover:underline"
                            onClick={() => setSelectedOrder(o)}
                          >
                            {o.product_title}
                          </button>
                          <p className="sd-meta mt-1 truncate">
                            <span className="font-mono">{o.order_number}</span>{" "}
                            ·{" "}
                            {toDeliver
                              ? `paid ${timeAgo(o.created_at)}`
                              : shortDate(o.created_at)}
                            <span className="md:hidden">
                              {" "}
                              · {o.buyer_name || "Buyer"}
                            </span>
                          </p>
                          <div className="mt-1.5 sm:hidden">
                            <OrderStatus status={o.status} />
                          </div>
                        </div>
                      </td>
                      <td
                        className="hidden md:table-cell"
                        style={{ color: "var(--sd-muted)" }}
                      >
                        {o.buyer_name || "—"}
                      </td>
                      <td className="hidden sm:table-cell">
                        <OrderStatus status={o.status} />
                        <p className="sd-meta mt-1">
                          {ESCROW_LABEL[o.escrow_status] ||
                            o.escrow_status ||
                            "—"}
                        </p>
                      </td>
                      <td className="r">
                        <p className="num">{money(o.total_price)}</p>
                        <p className="sd-meta num mt-1">
                          you get {money(o.net_earnings)}
                        </p>
                      </td>
                      <td className="r">
                        {o.status === "disputed" ? (
                          <Link
                            href="/dashboard/seller/disputes"
                            className="sd-btn-ghost sd-btn-sm"
                            style={{ color: "#f87171" }}
                          >
                            View dispute
                          </Link>
                        ) : toDeliver ? (
                          <button
                            type="button"
                            className="sd-btn-primary sd-btn-sm"
                            onClick={() => setSelectedOrder(o)}
                          >
                            Deliver key
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="sd-btn-ghost sd-btn-sm hidden sm:inline-flex"
                            onClick={() => setSelectedOrder(o)}
                          >
                            Details
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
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
          setOrders((prev) =>
            prev.map((o) => (o.id === updated.id ? updated : o)),
          );
        }}
      />
    </>
  );
}
