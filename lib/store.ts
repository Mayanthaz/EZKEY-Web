// Client-safe helpers for store (seller storefront) links.

export type StoreLinkable = {
  seller_name: string;
  seller_username?: string;
  store_name?: string;
};

export function slugifyStore(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The URL segment that identifies a store: the seller's username, or a slug for demo sellers. */
export function storeHandle(listing: StoreLinkable): string {
  return listing.seller_username || slugifyStore(listing.store_name || listing.seller_name);
}

export function storeHref(listing: StoreLinkable): string {
  return `/store/${encodeURIComponent(storeHandle(listing))}`;
}

export function storeName(listing: StoreLinkable): string {
  return listing.store_name || listing.seller_name;
}
