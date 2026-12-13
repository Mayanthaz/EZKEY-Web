import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  CalendarDays,
  ChevronRight,
  Package,
  ShoppingBag,
  Star,
  Store as StoreIcon,
  Zap,
} from "lucide-react";
import { PLATFORM_LABELS } from "@/lib/constants";
import { getSellerReviews, getStoreByUsername, type Store } from "@/lib/listings";
import ReportButton from "@/components/marketplace/ReportButton";
import { ProductThumbnail } from "@/components/marketplace/ProductThumbnail";
import { cn } from "@/lib/utils";

type Props = {
  params: Promise<{ handle: string }>;
  searchParams: Promise<{ category?: string }>;
};

/** A seller's public store from the database. */
async function loadStore(rawHandle: string): Promise<Store | null> {
  return getStoreByUsername(decodeURIComponent(rawHandle));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  const store = await loadStore(handle);
  if (!store) return { title: "Store Not Found" };
  return {
    title: `${store.store_name} — Store`,
    description: `Browse ${store.listings.length} listings from ${store.store_name} (seller ${store.seller_name}) on EZKEY. Secure escrow & instant delivery.`,
  };
}

export default function StorePage(props: Props) {
  return (
    <Suspense fallback={<div className="pt-24 min-h-screen bg-cyber-dark" />}>
      <StoreContent {...props} />
    </Suspense>
  );
}

async function StoreContent({ params, searchParams }: Props) {
  const [{ handle }, { category }] = await Promise.all([params, searchParams]);
  const store = await loadStore(handle);
  const reviews = store?.seller_id ? await getSellerReviews(store.seller_id) : [];

  if (!store) {
    return (
      <div className="pt-32 pb-20 ez-soft bg-cyber-dark min-h-screen">
        <div className="section-container text-center">
          <StoreIcon className="w-20 h-20 text-cyber-border mx-auto mb-6" />
          <h1 className="font-display text-2xl font-bold mb-3">Store Not Found</h1>
          <p className="text-muted-foreground mb-8">
            This store doesn&apos;t exist or is no longer selling.
          </p>
          <Link href="/marketplace" className="btn-neon text-sm">
            <span className="relative z-10">Back to Marketplace</span>
          </Link>
        </div>
      </div>
    );
  }

  const categories = Array.from(
    new Map(store.listings.map((l) => [l.category_slug, l.category_name])).entries()
  ).filter(([slug]) => slug);
  const listings = category
    ? store.listings.filter((l) => l.category_slug === category)
    : store.listings;
  const basePath = `/store/${encodeURIComponent(store.handle)}`;
  const joined = store.joined_at
    ? new Date(store.joined_at).toLocaleDateString(undefined, { month: "short", year: "numeric" })
    : null;

  return (
    <div className="pt-24 pb-20 ez-soft bg-cyber-dark min-h-screen">
      <div className="section-container">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-sm text-muted-foreground mb-8">
          <Link
            href="/marketplace"
            className="hover:text-foreground transition-colors flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Marketplace
          </Link>
          <ChevronRight className="w-3 h-3" />
          <span>Stores</span>
          <ChevronRight className="w-3 h-3" />
          <span className="text-foreground truncate">{store.store_name}</span>
        </nav>

        {/* Store header */}
        <div className="glass-card p-6 sm:p-8 mb-8">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            {store.seller_avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={store.seller_avatar}
                alt=""
                className="w-16 h-16 rounded-2xl object-cover shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-neon-purple to-neon-blue flex items-center justify-center text-2xl font-bold text-white shrink-0">
                {store.store_name.charAt(0).toUpperCase() || "S"}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold truncate">
                  {store.store_name}
                </h1>
                <BadgeCheck className="w-5 h-5 text-neon-blue shrink-0" />
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                Seller: <span className="text-foreground">{store.seller_name}</span>
                {store.seller_id && store.handle !== store.seller_name && (
                  <span> (@{store.handle})</span>
                )}
              </p>
              {store.bio && (
                <p className="text-sm text-muted-foreground mt-2 max-w-2xl">{store.bio}</p>
              )}
              {store.seller_id && (
                <ReportButton
                  sellerId={store.seller_id}
                  targetName={`${store.store_name} (seller ${store.seller_name})`}
                  redirectPath={`/store/${encodeURIComponent(store.handle)}`}
                  className="mt-3"
                />
              )}
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <Stat icon={<Star className="w-4 h-4 text-yellow-400 fill-yellow-400" />}>
                {store.seller_rating.toFixed(1)} rating
              </Stat>
              <Stat icon={<Package className="w-4 h-4 text-neon-purple" />}>
                {store.listings.length} listings
              </Stat>
              <Stat icon={<ShoppingBag className="w-4 h-4 text-neon-green" />}>
                {store.total_sales.toLocaleString()} sales
              </Stat>
              {joined && (
                <Stat icon={<CalendarDays className="w-4 h-4 text-neon-blue" />}>
                  Since {joined}
                </Stat>
              )}
            </div>
          </div>
        </div>

        {/* Category filter */}
        {categories.length > 1 && (
          <div className="flex flex-wrap gap-2 mb-6">
            <FilterChip href={basePath} active={!category}>
              All ({store.listings.length})
            </FilterChip>
            {categories.map(([slug, name]) => (
              <FilterChip
                key={slug}
                href={`${basePath}?category=${encodeURIComponent(slug)}`}
                active={category === slug}
              >
                {name} ({store.listings.filter((l) => l.category_slug === slug).length})
              </FilterChip>
            ))}
          </div>
        )}

        {/* Listings */}
        {listings.length === 0 ? (
          <div className="glass-card p-12 text-center">
            <Package className="w-12 h-12 text-cyber-border mx-auto mb-4" />
            <h3 className="font-display text-lg font-semibold mb-2">No listings yet</h3>
            <p className="text-muted-foreground text-sm">
              This store has no active listings right now.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {listings.map((listing) => (
              <Link
                key={listing.id}
                href={`/marketplace/${listing.slug}`}
                className="glass-card overflow-hidden group transition-all duration-500 hover:-translate-y-1"
              >
                <div className="relative h-44 bg-gradient-to-br from-cyber-card to-cyber-surface flex items-center justify-center overflow-hidden">
                  <ProductThumbnail
                    src={listing.thumbnail_url}
                    alt={listing.title}
                    className="group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-cyber-dark/80 via-transparent to-transparent pointer-events-none" />
                  {listing.original_price != null && listing.original_price > listing.price && (
                    <div className="absolute top-3 left-3 px-2 py-1 bg-neon-green/90 text-black text-xs font-bold rounded-md">
                      -{Math.round((1 - listing.price / listing.original_price) * 100)}%
                    </div>
                  )}
                  <div className="absolute top-3 right-3 px-2 py-1 bg-black/60 backdrop-blur-sm text-xs font-medium rounded-md border border-white/10">
                    {PLATFORM_LABELS[listing.platform] || listing.platform}
                  </div>
                  {listing.delivery_type === "instant" && (
                    <div className="absolute bottom-3 left-3 flex items-center gap-1 px-2 py-1 bg-neon-blue/20 border border-neon-blue/30 text-neon-blue text-xs font-medium rounded-md">
                      <Zap className="w-3 h-3" />
                      Instant
                    </div>
                  )}
                </div>
                <div className="p-4">
                  <p className="text-xs text-neon-purple font-medium mb-1">
                    {listing.category_name}
                  </p>
                  <h3 className="text-sm font-semibold mb-3 line-clamp-2 group-hover:text-neon-purple transition-colors">
                    {listing.title}
                  </h3>
                  <div className="divider-glow mb-3" />
                  <div className="flex items-end justify-between">
                    <div>
                      <span className="font-display text-lg font-bold text-neon-green">
                        ${listing.price.toFixed(2)}
                      </span>
                      {listing.original_price != null && listing.original_price > listing.price && (
                        <span className="ml-2 text-xs text-muted-foreground line-through">
                          ${listing.original_price.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {listing.sold_count.toLocaleString()} sold
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* Seller reviews */}
        <section className="mt-12">
          <h2 className="font-display text-xl font-bold mb-4">
            Reviews <span className="text-muted-foreground text-base font-normal">({reviews.length})</span>
          </h2>
          {reviews.length === 0 ? (
            <div className="glass-card p-8 text-center text-sm text-muted-foreground">
              This seller has no reviews yet.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {reviews.map((r) => (
                <div key={r.id} className="glass-card p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">{r.reviewer_name}</span>
                    <span className="flex items-center gap-0.5" aria-label={`${r.rating} out of 5 stars`}>
                      {Array.from({ length: 5 }, (_, i) => (
                        <Star
                          key={i}
                          className={cn("w-3.5 h-3.5", i < r.rating ? "text-yellow-400 fill-yellow-400" : "text-cyber-border")}
                        />
                      ))}
                    </span>
                  </div>
                  {r.comment && <p className="mt-2 text-sm text-muted-foreground">{r.comment}</p>}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {r.listing_slug ? (
                      <Link href={`/marketplace/${r.listing_slug}`} className="hover:text-neon-purple">
                        {r.listing_title}
                      </Link>
                    ) : (
                      r.listing_title
                    )}
                    {" · "}
                    {new Date(r.created_at).toLocaleDateString()}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyber-surface/60 border border-cyber-border/50 text-muted-foreground">
      {icon}
      {children}
    </span>
  );
}

function FilterChip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      className={cn(
        "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
        active
          ? "bg-neon-purple/20 border-neon-purple/40 text-neon-purple"
          : "bg-cyber-surface/50 border-cyber-border/50 text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </Link>
  );
}
