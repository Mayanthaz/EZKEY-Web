"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MoreHorizontal, Plus, Search } from "lucide-react";
import { toast } from "sonner";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { KeyVaultModal } from "@/components/seller/KeyVaultModal";
import {
  CountFilter,
  ListingStatus,
  PageHeader,
  SkeletonRows,
  Thumb,
  money,
  plural,
} from "@/components/seller/dashboard-kit";
import { PLATFORM_LABELS } from "@/lib/constants";

type Filter = "all" | "active" | "paused" | "draft" | "empty";

const isOutOfKeys = (l: any) => l.delivery_type === "instant" && Number(l.stock_count) <= 0;

const deliveryLabel = (l: any) =>
  l.delivery_type === "instant"
    ? "Instant key"
    : l.delivery_type === "manual"
    ? "Manual delivery"
    : "Service";

export default function SellerListingsPage() {
  const [listings, setListings] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [vaultListing, setVaultListing] = useState<{ id: string; title: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchListings = async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const res = await fetch("/api/seller/listings");
      const data = await res.json();
      if (res.ok) {
        setListings(data.listings || []);
      } else {
        setLoadError(true);
        toast.error(data.error || "Couldn't load your listings");
      }
    } catch {
      setLoadError(true);
      toast.error("Couldn't reach the server to load your listings");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchListings();
  }, []);

  const handleToggleStatus = async (item: any) => {
    const nextStatus = item.status === "active" ? "paused" : "active";
    try {
      const res = await fetch(`/api/seller/listings/${item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(nextStatus === "active" ? `${item.title} is live again` : `${item.title} is paused`);
        setListings((prev) => prev.map((l) => (l.id === item.id ? { ...l, status: nextStatus } : l)));
      } else {
        toast.error(data.error || "Couldn't change the listing's status");
      }
    } catch {
      toast.error("Couldn't change the listing's status");
    }
  };

  const handleDeleteListing = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/seller/listings/${deleteTarget.id}`, { method: "DELETE" });
      const data = await res.json();
      if (res.ok) {
        toast.success(`${deleteTarget.title} was deleted`);
        setListings((prev) => prev.filter((l) => l.id !== deleteTarget.id));
        setDeleteTarget(null);
      } else {
        toast.error(data.error || "Couldn't delete the listing");
      }
    } catch {
      toast.error("Couldn't delete the listing");
    } finally {
      setIsDeleting(false);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const matchesSearch = (l: any) =>
    !q ||
    String(l.title || "").toLowerCase().includes(q) ||
    String(PLATFORM_LABELS[l.platform] || l.platform || "").toLowerCase().includes(q);

  const searched = listings.filter(matchesSearch);
  const visible = searched.filter((l) =>
    filter === "all" ? true : filter === "empty" ? isOutOfKeys(l) : l.status === filter
  );

  const counts = {
    all: searched.length,
    active: searched.filter((l) => l.status === "active").length,
    paused: searched.filter((l) => l.status === "paused").length,
    draft: searched.filter((l) => l.status === "draft").length,
    empty: searched.filter(isOutOfKeys).length,
  };

  const live = listings.filter((l) => l.status === "active").length;

  return (
    <>
      <PageHeader
        title="Listings"
        subtitle={
          isLoading
            ? "Loading your listings…"
            : listings.length === 0
            ? "Nothing listed yet."
            : `${live} of ${plural(listings.length, "listing")} live`
        }
        action={
          <Link href="/dashboard/seller/listings/new" className="sd-btn-primary">
            <Plus className="h-4 w-4" />
            New listing
          </Link>
        }
      />

      {listings.length > 0 && (
        <div className="flex flex-col gap-3">
          <CountFilter<Filter>
            label="Filter listings"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All", count: counts.all },
              { value: "active", label: "Live", count: counts.active },
              { value: "paused", label: "Paused", count: counts.paused },
              { value: "draft", label: "Drafts", count: counts.draft },
              { value: "empty", label: "Out of keys", count: counts.empty },
            ]}
          />
          <label className="sd-search">
            <Search aria-hidden />
            <span className="sr-only">Search listings</span>
            <input
              type="search"
              placeholder="Search by title or platform"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </label>
        </div>
      )}

      <section className="sd-panel overflow-hidden" aria-label="Your listings">
        {isLoading ? (
          <div className="py-2">
            <SkeletonRows rows={4} height={72} />
          </div>
        ) : loadError ? (
          <p className="sd-empty">
            Couldn&apos;t load your listings.{" "}
            <button type="button" className="underline" onClick={fetchListings}>
              Try again
            </button>
          </p>
        ) : listings.length === 0 ? (
          <div className="sd-empty">
            <p className="text-base font-medium" style={{ color: "var(--sd-text)" }}>
              Create your first listing
            </p>
            <p className="mt-1 max-w-md">
              Add a title, price and cover image, then paste in your keys. Instant-key
              listings sell from the keys you store in your encrypted vault.
            </p>
            <Link href="/dashboard/seller/listings/new" className="sd-btn-primary mt-4">
              <Plus className="h-4 w-4" />
              New listing
            </Link>
          </div>
        ) : visible.length === 0 ? (
          <p className="sd-empty">
            {q ? `No listings match “${searchQuery}”.` : "No listings in this view."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th style={{ paddingTop: 16, width: "50%" }}>Listing</th>
                  <th className="hidden sm:table-cell" style={{ paddingTop: 16 }}>
                    Status
                  </th>
                  <th className="r hidden md:table-cell" style={{ paddingTop: 16 }}>
                    In stock
                  </th>
                  <th className="r hidden md:table-cell" style={{ paddingTop: 16 }}>
                    Sold
                  </th>
                  <th className="r" style={{ paddingTop: 16 }}>
                    Price
                  </th>
                  <th style={{ paddingTop: 16 }}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((l) => {
                  const instant = l.delivery_type === "instant";
                  const stock = Number(l.stock_count) || 0;
                  return (
                    <tr key={l.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <Thumb src={l.thumbnail_url} alt="" size={44} />
                          <div className="min-w-0 max-w-[34vw] sm:max-w-[320px]">
                            <Link
                              href={`/dashboard/seller/listings/${l.id}/edit`}
                              className="block truncate font-medium hover:underline"
                            >
                              {l.title}
                            </Link>
                            <p className="sd-meta mt-1 truncate">
                              {PLATFORM_LABELS[l.platform] || l.platform} · {deliveryLabel(l)}
                              <span className="md:hidden">
                                {" "}
                                · {instant ? `${stock} in stock` : ""}
                                {instant ? " · " : ""}
                                {Number(l.sold_count) || 0} sold
                              </span>
                            </p>
                            <div className="mt-1.5 sm:hidden">
                              <ListingStatus status={l.status} />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden sm:table-cell">
                        <ListingStatus status={l.status} />
                      </td>
                      <td className="r num hidden md:table-cell">
                        {instant ? (
                          <span style={{ color: stock <= 0 ? "var(--sd-bad)" : undefined }}>{stock}</span>
                        ) : (
                          <span style={{ color: "var(--sd-faint)" }}>—</span>
                        )}
                      </td>
                      <td className="r num hidden md:table-cell">{Number(l.sold_count) || 0}</td>
                      <td className="r">
                        <p className="num">{money(l.price)}</p>
                        {l.original_price ? (
                          <p className="sd-meta num mt-1 line-through">{money(l.original_price)}</p>
                        ) : null}
                      </td>
                      <td className="r">
                        <div className="flex items-center justify-end gap-1">
                          {instant && (
                            <button
                              type="button"
                              className="sd-btn sd-btn-sm hidden sm:inline-flex"
                              onClick={() => setVaultListing({ id: l.id, title: l.title })}
                            >
                              Keys
                            </button>
                          )}
                          <Link
                            href={`/dashboard/seller/listings/${l.id}/edit`}
                            className="sd-btn-ghost sd-btn-sm hidden sm:inline-flex"
                          >
                            Edit
                          </Link>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="sd-btn-ghost sd-btn-sm"
                                aria-label={`More actions for ${l.title}`}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              {instant && (
                                <DropdownMenuItem
                                  className="sm:hidden"
                                  onSelect={() => setVaultListing({ id: l.id, title: l.title })}
                                >
                                  Manage keys
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem asChild className="sm:hidden">
                                <Link href={`/dashboard/seller/listings/${l.id}/edit`}>Edit</Link>
                              </DropdownMenuItem>
                              {(l.status === "active" || l.status === "paused") && (
                                <DropdownMenuItem onSelect={() => handleToggleStatus(l)}>
                                  {l.status === "active" ? "Pause listing" : "Make live again"}
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onSelect={() => setDeleteTarget(l)}
                                style={{ color: "var(--sd-bad)" }}
                              >
                                Delete…
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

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

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.title}?</AlertDialogTitle>
            <AlertDialogDescription>
              It comes off the marketplace and you can&apos;t undo this. Orders already placed
              for it are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteListing}
              disabled={isDeleting}
              className="bg-red-600 text-white hover:bg-red-500"
            >
              {isDeleting ? "Deleting…" : "Delete listing"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
