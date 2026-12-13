import { createClient } from "@/lib/supabase/server";

export type MarketListing = {
    id: string;
    title: string;
    slug: string;
    price: number;
    currency: string;
    original_price: number | null;
    platform: string;
    region?: string;
    category_slug: string;
    category_name: string;
    seller_id?: string;
    seller_name: string;
    seller_username?: string;
    store_name: string;
    seller_rating: number;
    seller_avatar: string;
    thumbnail_url: string;
    stock_count: number;
    sold_count: number;
    featured: boolean;
    delivery_type: string;
    tags: string[];
    created_at: string;
};

export type ListingFilters = {
    q?: string;
    category?: string;
    platform?: string;
    limit?: number;
};

// Strip characters that break PostgREST .or()/ilike syntax.
function sanitize(q: string) {
    return q.replace(/[,()%*\\]/g, " ").trim().slice(0, 100);
}

const SELECT = `
  id, title, slug, price, currency, original_price, platform, region, thumbnail_url,
  stock_count, sold_count, featured, delivery_type, tags, created_at, seller_id,
  category:categories!inner(slug, name),
  seller:profiles!listings_seller_id_fkey(username, display_name, avatar_url, rating)
`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toMarketListing(row: any): MarketListing {
    return {
        id: row.id,
        title: row.title,
        slug: row.slug,
        price: Number(row.price),
        currency: row.currency ?? "USD",
        original_price: row.original_price != null ? Number(row.original_price) : null,
        platform: row.platform ?? "other",
        region: row.region ?? "global",
        category_slug: row.category?.slug ?? "",
        category_name: row.category?.name ?? "",
        seller_id: row.seller_id ?? undefined,
        seller_name: row.seller?.display_name || row.seller?.username || "Seller",
        seller_username: row.seller?.username ?? undefined,
        store_name: row.seller?.display_name || row.seller?.username || "Seller",
        seller_rating: Number(row.seller?.rating ?? 0),
        seller_avatar: row.seller?.avatar_url ?? "",
        thumbnail_url: row.thumbnail_url ?? "",
        stock_count: row.stock_count,
        sold_count: row.sold_count,
        featured: row.featured,
        delivery_type: row.delivery_type,
        tags: row.tags ?? [],
        created_at: row.created_at,
    };
}

export async function getListings(filters: ListingFilters = {}): Promise<MarketListing[]> {
    const supabase = await createClient();
    let query = supabase
        .from("listings")
        .select(SELECT)
        .eq("status", "active")
        .order("sold_count", { ascending: false })
        .limit(filters.limit ?? 200);

    const q = filters.q ? sanitize(filters.q) : "";
    if (q) {
        // Title / short description contain the text, or a tag equals it exactly.
        query = query.or(
            `title.ilike.%${q}%,short_description.ilike.%${q}%,tags.cs.{${q.toLowerCase()}}`
        );
    }
    if (filters.category) query = query.eq("categories.slug", filters.category);
    if (filters.platform) query = query.eq("platform", filters.platform);

    const { data, error } = await query;
    if (error) {
        console.error("getListings failed:", error.message);
        return [];
    }
    return attachStoreNames((data ?? []).map(toMarketListing));
}

export async function getListingBySlug(slug: string): Promise<MarketListing | null> {
    const supabase = await createClient();
    const { data } = await supabase
        .from("listings")
        .select(SELECT)
        .eq("slug", slug)
        .eq("status", "active")
        .maybeSingle();
    if (!data) return null;
    const [listing] = await attachStoreNames([toMarketListing(data)]);
    return listing;
}

/**
 * Fill in each listing's public store name from the seller_stores view
 * (migration 011). If the view is missing or fails, listings keep the
 * seller's profile name as the store name.
 */
async function attachStoreNames(listings: MarketListing[]): Promise<MarketListing[]> {
    const ids = [...new Set(listings.map((l) => l.seller_id).filter((id): id is string => !!id))];
    if (ids.length === 0) return listings;
    const names = await getStoreNames(ids);
    return listings.map((l) =>
        l.seller_id && names.has(l.seller_id) ? { ...l, store_name: names.get(l.seller_id)! } : l
    );
}

async function getStoreNames(sellerIds: string[]): Promise<Map<string, string>> {
    const supabase = await createClient();
    const { data, error } = await supabase
        .from("seller_stores")
        .select("seller_id, store_name")
        .in("seller_id", sellerIds);
    if (error) {
        console.warn("seller_stores lookup failed:", error.message);
        return new Map();
    }
    return new Map(
        (data ?? [])
            .filter((r) => r.store_name)
            .map((r) => [r.seller_id as string, r.store_name as string])
    );
}

export type Store = {
    handle: string;
    seller_id?: string;
    store_name: string;
    seller_name: string;
    seller_avatar: string;
    seller_rating: number;
    bio: string;
    joined_at?: string;
    total_sales: number;
    listings: MarketListing[];
};

/** A seller's storefront by username, with all their active listings. */
export async function getStoreByUsername(username: string): Promise<Store | null> {
    const supabase = await createClient();
    const { data: profile, error } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url, bio, rating, total_sales, created_at")
        .eq("username", username)
        .maybeSingle();
    if (error || !profile) return null;

    const { data: rows, error: listingsError } = await supabase
        .from("listings")
        .select(SELECT)
        .eq("seller_id", profile.id)
        .eq("status", "active")
        .order("sold_count", { ascending: false })
        .limit(200);
    if (listingsError) console.error("getStoreByUsername listings failed:", listingsError.message);

    const sellerName = profile.display_name || profile.username;
    const names = await getStoreNames([profile.id]);
    const storeName = names.get(profile.id) ?? sellerName;
    const listings = (rows ?? []).map((row) => ({ ...toMarketListing(row), store_name: storeName }));

    return {
        handle: profile.username,
        seller_id: profile.id,
        store_name: storeName,
        seller_name: sellerName,
        seller_avatar: profile.avatar_url ?? "",
        seller_rating: Number(profile.rating ?? 0),
        bio: profile.bio ?? "",
        joined_at: profile.created_at,
        total_sales: profile.total_sales ?? 0,
        listings,
    };
}

export type ListingReview = {
    id: string;
    reviewer_name: string;
    rating: number;
    comment: string | null;
    created_at: string;
};

export async function getListingReviews(listingId: string): Promise<ListingReview[]> {
    const supabase = await createClient();
    // listing_reviews (migration 019) joins the reviewer's name, which anonymous visitors cannot read directly.
    const { data, error } = await supabase.rpc("listing_reviews", { p_listing_id: listingId });
    if (error || !Array.isArray(data)) {
        if (error) console.warn("listing_reviews failed:", error.message);
        return [];
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.map((row: any) => ({
        id: row.id,
        reviewer_name: row.reviewer_name || "Buyer",
        rating: Number(row.rating),
        comment: row.comment ?? null,
        created_at: row.created_at,
    }));
}

export type SellerReview = ListingReview & { listing_title: string | null; listing_slug: string | null };

export async function getSellerReviews(sellerId: string): Promise<SellerReview[]> {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("seller_reviews", { p_seller_id: sellerId, p_limit: 20 });
    if (error || !Array.isArray(data)) return [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.map((row: any) => ({
        id: row.id,
        reviewer_name: row.reviewer_name || "Buyer",
        rating: Number(row.rating),
        comment: row.comment ?? null,
        created_at: row.created_at,
        listing_title: row.listing_title ?? null,
        listing_slug: row.listing_slug ?? null,
    }));
}

export type Category = {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    listing_count: number;
};

/** Active categories from the database, with how many active listings each has. */
export async function getCategories(): Promise<Category[]> {
    const supabase = await createClient();
    const [{ data, error }, { data: counts }] = await Promise.all([
        supabase
            .from("categories")
            .select("id, name, slug, description, sort_order")
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true }),
        supabase.from("listings").select("category_id").eq("status", "active").limit(5000),
    ]);
    if (error || !data) {
        if (error) console.error("getCategories failed:", error.message);
        return [];
    }
    const perCategory = new Map<string, number>();
    for (const row of counts ?? []) {
        perCategory.set(row.category_id, (perCategory.get(row.category_id) ?? 0) + 1);
    }
    return data.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description ?? null,
        listing_count: perCategory.get(c.id) ?? 0,
    }));
}

export async function getCategoryBySlug(slug: string): Promise<Category | null> {
    const all = await getCategories();
    return all.find((c) => c.slug === slug) ?? null;
}

/** Featured listings for the homepage, falling back to the best sellers. */
export async function getFeaturedListings(limit = 8): Promise<MarketListing[]> {
    const all = await getListings({ limit: 60 });
    const featured = all.filter((l) => l.featured);
    return (featured.length > 0 ? featured : all).slice(0, limit);
}
