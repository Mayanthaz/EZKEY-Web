import type { Metadata } from "next";
import { Suspense } from "react";
import MarketplaceClient from "./MarketplaceClient";
import { getListings } from "@/lib/listings";

export const metadata: Metadata = {
  title: "Marketplace",
  description:
    "Browse thousands of digital apps, vouchers, keys, accounts, and digital assets from verified sellers. Best prices with secure escrow protection.",
};

async function MarketplaceData() {
  const listings = await getListings();
  return <MarketplaceClient listings={listings} />;
}

export default function MarketplacePage() {
  return (
    <Suspense fallback={<div className="pt-24 min-h-screen bg-cyber-dark" />}>
      <MarketplaceData />
    </Suspense>
  );
}
