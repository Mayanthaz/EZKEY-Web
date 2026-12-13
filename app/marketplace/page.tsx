import type { Metadata } from "next";
import { Suspense } from "react";
import MarketplaceClient from "./MarketplaceClient";
import { getCategories, getListings } from "@/lib/listings";

export const metadata: Metadata = {
  title: "Marketplace",
  description:
    "Browse thousands of digital apps, vouchers, keys, accounts, and digital assets from verified sellers. Best prices with secure escrow protection.",
};

type Props = {
  searchParams: Promise<{ q?: string; category?: string; platform?: string }>;
};

async function MarketplaceData({ searchParams }: Props) {
  const { q = "", category, platform } = await searchParams;
  // Fetch all active listings once; the client does instant filtering on top.
  // (For a large catalogue, pass q/category/platform to getListings instead.)
  const [listings, categories] = await Promise.all([getListings(), getCategories()]);
  return (
    <MarketplaceClient
      listings={listings}
      categories={categories.map(({ slug, name }) => ({ slug, name }))}
      initialQuery={q}
      initialCategory={category ?? null}
      initialPlatform={platform ?? null}
    />
  );
}

export default function MarketplacePage(props: Props) {
  return (
    <Suspense fallback={<div className="ez-soft pt-24 min-h-screen bg-cyber-dark" />}>
      <MarketplaceData {...props} />
    </Suspense>
  );
}