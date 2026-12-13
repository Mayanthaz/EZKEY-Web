import { createClient } from "@/lib/supabase/server";

export type MarketListing = {
    id: string;
    title: string;
    slug: string;
    price: number;
    currency: string;
    original_price: number | null;
    platform: string;
    category_slug: string;
    category_name: string;
    seller_name: string;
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
  id, title, slug, price, currency, original_price, platform, thumbnail_url,
  stock_count, sold_count, featured, delivery_type, tags, created_at,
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
        category_slug: row.category?.slug ?? "",
        category_name: row.category?.name ?? "",
        seller_name: row.seller?.display_name || row.seller?.username || "Seller",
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
    return (data ?? []).map(toMarketListing);
}

export async function getListingBySlug(slug: string): Promise<MarketListing | null> {
    const supabase = await createClient();
    const { data } = await supabase
        .from("listings")
        .select(SELECT)
        .eq("slug", slug)
        .eq("status", "active")
        .maybeSingle();
    return data ? toMarketListing(data) : null;
}