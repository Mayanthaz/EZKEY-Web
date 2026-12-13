"use client";

import { useCallback, useEffect, useState } from "react";
import { Star, Store, X } from "lucide-react";
import {
  ActionDialog,
  FilterSelect,
  PageHeader,
  Pagination,
  SearchBox,
  StatusBadge,
  TableCard,
  TableState,
  tdClass,
  thClass,
  type PendingAction,
} from "@/components/admin/AdminKit";
import { useAdmin } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { adminAction, adminFetch, can, dateTime, money, useAdminList } from "@/lib/admin/api";

type ListingRow = {
  id: string;
  title: string;
  slug: string;
  price: number;
  status: string;
  featured: boolean;
  stock_count: number;
  sold_count: number;
  view_count: number;
  created_at: string;
  seller: { id: string; username: string; status: string; store_name: string | null } | null;
  category: { name: string } | null;
  open_reports: number;
};

const STATUSES = ["draft", "active", "paused", "sold_out", "removed"];

type SellerRow = {
  id: string;
  username: string;
  status: string;
  store_name: string | null;
  rating: number | null;
  total: number;
  active: number;
  paused: number;
  removed: number;
  open_reports: number;
};

type SellerFilter = { id: string; label: string };

/** Sellers / shops with their listing counts. Clicking one shows only that seller's listings. */
function SellersView({ onPick }: { onPick: (s: SellerFilter) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<SellerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    adminFetch<{ rows: SellerRow[] }>(`/listings/sellers${q ? `?q=${encodeURIComponent(q)}` : ""}`)
      .then((r) => !cancelled && (setRows(r.rows), setError(null)))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Failed to load sellers"));
    return () => {
      cancelled = true;
    };
  }, [q]);

  const onSearch = useCallback((value: string) => setQ(value), []);

  return (
    <>
      <SearchBox placeholder="Search shop or seller…" onSearch={onSearch} />
      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Shop</th>
                <th className={thClass}>Seller</th>
                <th className={thClass}>Listings</th>
                <th className={thClass}>Active</th>
                <th className={thClass}>Paused / sold out</th>
                <th className={thClass}>Removed</th>
                <th className={thClass}>Open reports</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={rows === null && !error} error={error} empty={rows?.length === 0} colSpan={7} />
              {rows?.map((s) => (
                <tr
                  key={s.id}
                  className="cursor-pointer hover:bg-white/[0.03]"
                  onClick={() => onPick({ id: s.id, label: `${s.store_name ?? s.username} (@${s.username})` })}
                >
                  <td className={tdClass}>
                    <span className="flex items-center gap-2 font-medium text-neon-purple hover:underline">
                      <Store className="h-4 w-4 shrink-0" />
                      {s.store_name ?? "No store name"}
                    </span>
                  </td>
                  <td className={tdClass}>
                    @{s.username}
                    {s.status !== "active" && <p className="text-xs text-red-400">{s.status}</p>}
                  </td>
                  <td className={tdClass}>{s.total}</td>
                  <td className={tdClass}>{s.active}</td>
                  <td className={tdClass}>{s.paused}</td>
                  <td className={tdClass}>{s.removed}</td>
                  <td className={tdClass}>
                    {s.open_reports > 0 ? <span className="text-red-400">{s.open_reports}</span> : 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TableCard>
    </>
  );
}

export default function AdminListingsPage() {
  const me = useAdmin();
  const canModerate = can(me, "listings");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [view, setView] = useState<"listings" | "sellers">("listings");
  const [seller, setSeller] = useState<SellerFilter | null>(null);
  const { data, loading, error, reload } = useAdminList<ListingRow>("/listings", {
    page,
    q,
    status,
    sellerId: seller?.id,
  });

  const pickSeller = (s: SellerFilter | null) => {
    setSeller(s);
    setPage(1);
    setView("listings");
  };
  const [action, setAction] = useState<PendingAction | null>(null);

  const onSearch = useCallback((value: string) => {
    setQ(value);
    setPage(1);
  }, []);

  const moderate = (l: ListingRow, next: "active" | "paused" | "removed") =>
    setAction({
      title:
        next === "active" ? `Put "${l.title}" back on sale?` : next === "paused" ? `Pause "${l.title}"?` : `Remove "${l.title}"?`,
      description:
        next === "active"
          ? "Only works when the seller's account is active and the listing has stock."
          : "The seller is notified with your reason. Featured status is cleared.",
      confirmLabel: next === "active" ? "Reactivate" : next === "paused" ? "Pause" : "Remove",
      destructive: next === "removed",
      note: next === "active" ? undefined : "required",
      run: (note) => adminAction(`/listings/${l.id}`, { status: next, reason: note || null }, "PATCH"),
      successMessage: `Listing ${next === "active" ? "reactivated" : next}`,
    });

  const toggleFeatured = (l: ListingRow) =>
    setAction({
      title: l.featured ? `Stop featuring "${l.title}"?` : `Feature "${l.title}" on the marketplace?`,
      confirmLabel: l.featured ? "Unfeature" : "Feature",
      run: () => adminAction(`/listings/${l.id}`, { featured: !l.featured }, "PATCH"),
      successMessage: l.featured ? "Listing unfeatured" : "Listing featured",
    });

  return (
    <>
      <PageHeader title="Listings" description="Moderate marketplace listings. Sellers are notified when you pause or remove one." />
      <div className="flex gap-1 rounded-lg border border-white/10 bg-white/[0.02] p-1 w-fit">
        {(["listings", "sellers"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
              view === v ? "bg-neon-purple/20 text-neon-purple" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {v === "listings" ? "All listings" : "By shop / seller"}
          </button>
        ))}
      </div>

      {view === "sellers" ? (
        <SellersView onPick={pickSeller} />
      ) : (
      <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchBox placeholder="Search title…" onSearch={onSearch} />
        <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />
        {seller && (
          <span className="inline-flex items-center gap-2 rounded-full border border-neon-purple/40 bg-neon-purple/10 px-3 py-1 text-xs text-neon-purple">
            <Store className="h-3.5 w-3.5" />
            {seller.label}
            <button type="button" aria-label="Show all sellers" onClick={() => pickSeller(null)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        )}
      </div>

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Listing</th>
                <th className={thClass}>Seller</th>
                <th className={thClass}>Price</th>
                <th className={thClass}>Stock / Sold</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Featured</th>
                <th className={thClass}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!data?.rows.length} colSpan={7} />
              {data?.rows.map((l) => (
                <tr key={l.id} className="hover:bg-white/[0.02]">
                  <td className={tdClass}>
                    <p className="max-w-[18rem] truncate font-medium">{l.title}</p>
                    <p className="text-xs text-muted-foreground">{l.category?.name ?? "—"} · {dateTime(l.created_at)}</p>
                    {l.open_reports > 0 && <p className="text-xs text-red-400">{l.open_reports} open reports</p>}
                  </td>
                  <td className={tdClass}>
                    {l.seller ? (
                      <button
                        type="button"
                        className="text-left hover:text-neon-purple hover:underline"
                        title="Show this seller's listings"
                        onClick={() =>
                          pickSeller({
                            id: l.seller!.id,
                            label: `${l.seller!.store_name ?? l.seller!.username} (@${l.seller!.username})`,
                          })
                        }
                      >
                        {l.seller.store_name && <span className="block font-medium">{l.seller.store_name}</span>}
                        <span className="text-xs text-muted-foreground">@{l.seller.username}</span>
                      </button>
                    ) : (
                      "@unknown"
                    )}
                    {l.seller?.status && l.seller.status !== "active" && (
                      <p className="text-xs text-red-400">{l.seller.status}</p>
                    )}
                  </td>
                  <td className={tdClass}>{money(l.price)}</td>
                  <td className={tdClass}>{l.stock_count} / {l.sold_count}</td>
                  <td className={tdClass}><StatusBadge value={l.status} /></td>
                  <td className={tdClass}>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={!canModerate || l.status !== "active"}
                      className={l.featured ? "text-neon-orange" : "text-muted-foreground"}
                      aria-label={l.featured ? "Unfeature listing" : "Feature listing"}
                      onClick={() => toggleFeatured(l)}
                    >
                      <Star className={`h-4 w-4 ${l.featured ? "fill-current" : ""}`} />
                    </Button>
                  </td>
                  <td className={tdClass}>
                    {canModerate && (
                      <div className="flex flex-wrap gap-2">
                        {l.status !== "active" && l.status !== "draft" && (
                          <Button size="sm" variant="outline" onClick={() => moderate(l, "active")}>Reactivate</Button>
                        )}
                        {l.status === "active" && (
                          <Button size="sm" variant="outline" onClick={() => moderate(l, "paused")}>Pause</Button>
                        )}
                        {l.status !== "removed" && (
                          <Button size="sm" variant="ghost" className="text-red-400" onClick={() => moderate(l, "removed")}>Remove</Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={data?.pageSize ?? 20} total={data?.total ?? 0} onPage={setPage} />
      </TableCard>
      </>
      )}

      <ActionDialog action={action} onClose={() => setAction(null)} onDone={reload} />
    </>
  );
}
