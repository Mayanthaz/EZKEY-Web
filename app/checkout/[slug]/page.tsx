import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Gamepad2, ShieldCheck, Zap } from "lucide-react";
import { getListingBySlug } from "@/lib/listings";
import { PLATFORM_LABELS } from "@/lib/constants";
import { ProductThumbnail } from "@/components/marketplace/ProductThumbnail";
import PayHereCheckoutForm from "@/components/checkout/PayHereCheckoutForm";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const listing = await getListingBySlug(slug);

  if (!listing) {
    return (
      <div className="pt-32 pb-20 bg-cyber-dark min-h-screen">
        <div className="section-container text-center">
          <Gamepad2 className="w-20 h-20 text-cyber-border mx-auto mb-6" />
          <h1 className="font-display text-2xl font-bold mb-3">Listing not available</h1>
          <p className="text-muted-foreground mb-8">
            This listing doesn&apos;t exist or is no longer for sale.
          </p>
          <Link href="/marketplace" className="btn-neon text-sm">
            <span className="relative z-10">Back to Marketplace</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-24 pb-20 bg-cyber-dark min-h-screen">
      <div className="section-container max-w-5xl">
        <Link
          href={`/marketplace/${listing.slug}`}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-8"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to listing
        </Link>

        <h1 className="font-display text-2xl font-bold mb-6">Checkout</h1>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
          <div className="lg:col-span-3 glass-card p-6">
            <PayHereCheckoutForm
              listingId={listing.id}
              unitPrice={listing.price}
              currency={listing.currency}
              stockCount={listing.stock_count}
            />
          </div>

          <aside className="lg:col-span-2 space-y-4">
            <div className="glass-card overflow-hidden">
              <div className="relative h-40 bg-gradient-to-br from-cyber-card to-cyber-surface">
                <ProductThumbnail src={listing.thumbnail_url} alt={listing.title} />
              </div>
              <div className="p-5 space-y-2">
                <p className="text-xs text-muted-foreground">
                  {listing.category_name} · {PLATFORM_LABELS[listing.platform] || listing.platform}
                </p>
                <h2 className="font-semibold leading-snug">{listing.title}</h2>
                <p className="text-sm text-muted-foreground">Sold by {listing.seller_name}</p>
                <p className="font-display text-xl font-bold text-neon-green">
                  {listing.currency} {listing.price.toFixed(2)}
                </p>
              </div>
            </div>

            <div className="glass-card p-5 space-y-3 text-xs text-muted-foreground">
              <p className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-neon-green shrink-0" />
                Card details are entered on PayHere&apos;s secure page. EZKEY never sees them.
              </p>
              <p className="flex items-start gap-2">
                <Zap className="w-4 h-4 text-neon-blue shrink-0" />
                Your payment is held in escrow and released to the seller only after delivery.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
