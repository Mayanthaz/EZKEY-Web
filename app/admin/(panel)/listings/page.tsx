"use client";

import { useCallback, useState } from "react";
import { Star } from "lucide-react";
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
import { adminAction, can, dateTime, money, useAdminList } from "@/lib/admin/api";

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
  seller: { username: string; status: string } | null;
  category: { name: string } | null;
  open_reports: number;
};

const STATUSES = ["draft", "active", "paused", "sold_out", "removed"];

export default function AdminListingsPage() {
  const me = useAdmin();
  const canModerate = can(me, "listings");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const { data, loading, error, reload } = useAdminList<ListingRow>("/listings", { page, q, status });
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
      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchBox placeholder="Search title…" onSearch={onSearch} />
        <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />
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
                    @{l.seller?.username ?? "unknown"}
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

      <ActionDialog action={action} onClose={() => setAction(null)} onDone={reload} />
    </>
  );
}
