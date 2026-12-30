import Link from "next/link";
import { Suspense } from "react";
import StoreLink from "@/components/marketplace/StoreLink";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import {
  Zap,
  Shield,
  Star,
  TrendingUp,
  ArrowRight,
  ChevronRight,
  Sparkles,
  Clock,
  Users,
  ShoppingBag,
  BadgeCheck,
  Gamepad2,
} from "lucide-react";
import { PLATFORM_LABELS } from "@/lib/constants";
import { getCategories, getFeaturedListings } from "@/lib/listings";
import HeroVideoBackground from "@/components/layout/HeroVideoBackground";
import MarqueeBanner from "@/components/layout/MarqueeBanner";
import { ProductThumbnail } from "@/components/marketplace/ProductThumbnail";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

export default function HomePage() {
  return (
    <Suspense fallback={<div className="min-h-svh bg-cyber-dark" />}>
      <HomeContent />
    </Suspense>
  );
}

async function HomeContent() {
  const [featuredListings, allCategories] = await Promise.all([getFeaturedListings(8), getCategories()]);
  // Busiest categories first; the full list is on /categories.
  const categories = [...allCategories].sort((a, b) => b.listing_count - a.listing_count).slice(0, 6);

  return (
    <div className="relative">
      {/* ============================================================
          HERO SECTION
          ============================================================ */}
      <section className="relative min-h-svh flex items-center overflow-hidden">
        {/* Background Effects */}
        <div className="absolute inset-0 bg-cyber-dark">
          {/* Fallback glow (visible while video loads, or when video is disabled) */}
          <div className="absolute inset-0 bg-grid opacity-40" />
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[80vw] max-w-[600px] aspect-square bg-neon-purple/[0.08] rounded-full blur-[120px]" />
          {/* Background videos: play one after another, then loop */}
          <HeroVideoBackground />
          {/* Dark overlay for text readability (stronger on small screens) */}
          <div className="absolute inset-0 bg-cyber-dark/65 sm:bg-cyber-dark/55" />
          {/* Radial focus behind the centered copy */}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.45)_0%,transparent_70%)]" />
          {/* Vignette: fade into the page below */}
          <div className="absolute inset-0 bg-gradient-to-b from-cyber-dark/70 via-transparent to-cyber-dark" />
        </div>

        <div className="section-container relative z-10 pt-28 pb-16 sm:pt-36 sm:pb-20">
          <div className="max-w-4xl mx-auto text-center">
            {/* Badge */}
            <div className="inline-flex items-center gap-2 mb-6 sm:mb-8 animate-fade-in">
              <Badge
                variant="outline"
                className="px-3 sm:px-4 py-1.5 bg-white/[0.04] border-white/10 text-muted-foreground rounded-full text-xs sm:text-sm font-normal gap-2 backdrop-blur-sm"
              >
                <Sparkles className="w-3.5 h-3.5 text-neon-purple" />
                A marketplace for digital buyers and sellers
              </Badge>
            </div>

            {/* Heading */}
            <h1 className="font-display text-[2.5rem] sm:text-5xl md:text-6xl lg:text-7xl font-extrabold
                         leading-[1.05] tracking-tight mb-6 animate-slide-up">
              <span className="text-foreground">Your Premium</span>
              <br />
              <span className="text-gradient">Digital Marketplace</span>
            </h1>

            {/* Subtitle */}
            <p className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto mb-8 sm:mb-10
                        leading-relaxed animate-slide-up" style={{ animationDelay: "0.1s" }}>
              Buy and sell digital apps, vouchers, keys, accounts, and digital assets
              with <span className="text-neon-green font-medium">secure escrow protection</span> and{" "}
              <span className="text-neon-blue font-medium">instant delivery</span>.
            </p>

            {/* CTA Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 sm:gap-4 mb-12 sm:mb-16
                          animate-slide-up" style={{ animationDelay: "0.2s" }}>
              <Button asChild className="btn-neon border-0 !rounded-full text-base !px-9 !py-4 group h-auto w-full sm:w-auto">
                <Link href="/marketplace">
                  <span className="relative z-10 flex items-center gap-2">
                    <ShoppingBag className="w-5 h-5" />
                    Browse Marketplace
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </Link>
              </Button>
              <Button variant="outline" asChild className="btn-ghost-neon !rounded-full !border-white/15 !bg-white/[0.06] text-base !px-9 !py-4 h-auto group w-full sm:w-auto">
                <Link href="/become-a-seller">
                  Become a Seller
                  <ChevronRight className="w-4 h-4 ml-1 transition-transform group-hover:translate-x-1" />
                </Link>
              </Button>
            </div>
          </div>
        </div>

        {/* Bottom fade */}
        <div className="absolute bottom-0 left-0 right-0 h-32 bg-gradient-to-t from-cyber-dark to-transparent" />
      </section>

      {/* ============================================================
          MARQUEE BANNER: what we sell
          ============================================================ */}
      <MarqueeBanner categories={allCategories} />

      {/* ============================================================
          CATEGORIES SECTION
          ============================================================ */}
      <section className="relative py-20 bg-cyber-dark">
        <div className="section-container">
          <div className="flex items-end justify-between mb-12">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold mb-2">
                Browse <span className="text-gradient">Categories</span>
              </h2>
              <p className="text-muted-foreground">
                Find exactly what you&apos;re looking for
              </p>
            </div>
            <Button variant="ghost" asChild className="hidden sm:flex items-center gap-1 text-sm text-neon-purple hover:text-neon-blue hover:bg-transparent group">
              <Link href="/categories">
                View All
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {categories.map((cat, i) => (
              <Link
                key={cat.slug}
                href={`/categories/${cat.slug}`}
                className="glass-card p-5 text-center group transition-all duration-500 hover:-translate-y-1"
                style={{ animationDelay: `${i * 0.1}s` }}
              >
                <div className="mb-3 flex justify-center transition-transform duration-500 group-hover:scale-110">
                  <CategoryIcon slug={cat.slug} size={36} />
                </div>
                <h3 className="text-sm font-semibold mb-1 group-hover:text-neon-purple transition-colors">
                  {cat.name}
                </h3>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ============================================================
          FEATURED LISTINGS SECTION
          ============================================================ */}
      <section className="relative py-20 bg-cyber-darker overflow-hidden">
        {/* Glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[200px] bg-neon-purple/5 rounded-full blur-[100px] pointer-events-none" />

        <div className="section-container relative z-10">
          <div className="flex items-end justify-between mb-12">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <TrendingUp className="w-5 h-5 text-neon-orange" />
                <Badge variant="outline" className="text-neon-orange border-neon-orange/30 bg-neon-orange/10 text-xs">
                  Hot Right Now
                </Badge>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold">
                Featured <span className="text-gradient">Deals</span>
              </h2>
            </div>
            <Button variant="ghost" asChild className="hidden sm:flex items-center gap-1 text-sm text-neon-purple hover:text-neon-blue hover:bg-transparent group">
              <Link href="/marketplace">
                See All Deals
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {featuredListings.length === 0 && (
              <p className="col-span-full py-12 text-center text-sm text-muted-foreground">
                No featured listings yet.
              </p>
            )}
            {featuredListings.map((listing) => (
              <Link
                key={listing.id}
                href={`/marketplace/${listing.slug}`}
                className="glass-card overflow-hidden group transition-all duration-500 hover:-translate-y-1"
              >
                {/* Thumbnail */}
                <div className="relative h-44 bg-gradient-to-br from-cyber-card to-cyber-surface overflow-hidden">
                  <ProductThumbnail
                    src={listing.thumbnail_url}
                    alt={listing.title}
                    className="group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-cyber-dark/80 via-transparent to-transparent pointer-events-none" />
                  {/* Discount badge */}
                  {listing.original_price && (
                    <Badge className="absolute top-3 left-3 bg-neon-green/90 text-black text-xs font-bold hover:bg-neon-green/90">
                      -{Math.round((1 - listing.price / listing.original_price) * 100)}%
                    </Badge>
                  )}
                  {/* Platform badge */}
                  <Badge
                    variant="outline"
                    className="absolute top-3 right-3 bg-black/60 backdrop-blur-sm text-xs font-medium border-white/10 text-foreground"
                  >
                    {PLATFORM_LABELS[listing.platform] || listing.platform}
                  </Badge>
                  {/* Delivery type */}
                  {listing.delivery_type === "instant" && (
                    <Badge
                      variant="outline"
                      className="absolute bottom-3 left-3 bg-neon-blue/20 border-neon-blue/30 text-neon-blue text-xs gap-1"
                    >
                      <Zap className="w-3 h-3" />
                      Instant
                    </Badge>
                  )}
                </div>

                {/* Content */}
                <CardContent className="p-4">
                  <p className="text-xs text-neon-purple font-medium mb-1">
                    {listing.category_name}
                  </p>
                  <h3 className="text-sm font-semibold mb-3 line-clamp-2 group-hover:text-neon-purple transition-colors">
                    {listing.title}
                  </h3>

                  {/* Tags */}
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {listing.tags.slice(0, 2).map((tag) => (
                      <Badge
                        key={tag}
                        variant="outline"
                        className="px-2 py-0.5 text-[10px] bg-cyber-surface border-cyber-border text-muted-foreground rounded-md"
                      >
                        {tag}
                      </Badge>
                    ))}
                  </div>

                  {/* Seller */}
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-5 h-5 rounded-full bg-gradient-to-br from-neon-purple to-neon-blue flex items-center justify-center text-[8px] font-bold text-white">
                        {listing.seller_name[0]}
                      </div>
                      <StoreLink listing={listing} className="text-xs text-muted-foreground" />
                      <BadgeCheck className="w-3 h-3 text-neon-blue" />
                    </div>
                    <div className="flex items-center gap-1">
                      <Star className="w-3 h-3 text-yellow-400 fill-yellow-400" />
                      <span className="text-xs text-muted-foreground">
                        {listing.seller_rating}
                      </span>
                    </div>
                  </div>

                  {/* Divider */}
                  <Separator className="mb-3 bg-white/[0.06]" />

                  {/* Price & Sales */}
                  <div className="flex items-end justify-between">
                    <div>
                      <span className="font-display text-lg font-bold text-neon-green">
                        ${listing.price.toFixed(2)}
                      </span>
                      {listing.original_price && (
                        <span className="ml-2 text-xs text-muted-foreground line-through">
                          ${listing.original_price.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {listing.sold_count.toLocaleString()} sold
                    </span>
                  </div>
                </CardContent>
              </Link>
            ))}
          </div>

          {/* Mobile CTA */}
          <div className="sm:hidden mt-8 text-center">
            <Button asChild className="btn-neon border-0 inline-flex items-center gap-2 text-sm">
              <Link href="/marketplace">
                <span className="relative z-10 flex items-center gap-2">
                  View All Deals
                  <ArrowRight className="w-4 h-4" />
                </span>
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* ============================================================
          HOW IT WORKS SECTION
          ============================================================ */}
      <section className="relative py-20 bg-cyber-dark">
        <div className="section-container">
          <div className="text-center mb-16">
            <h2 className="font-display text-2xl sm:text-3xl font-bold mb-3">
              How <span className="text-gradient">EZKEY</span> Works
            </h2>
            <p className="text-muted-foreground max-w-lg mx-auto">
              Three simple steps to buy or sell digital goods securely
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-4xl mx-auto">
            {[
              {
                step: "01",
                icon: ShoppingBag,
                title: "Browse & Buy",
                description:
                  "Explore thousands of digital apps, vouchers, keys, and accounts from verified sellers. Find the best deals instantly.",
                iconWrapClass: "bg-neon-purple/10 border-neon-purple/20",
                iconClass: "text-neon-purple",
              },
              {
                step: "02",
                icon: Shield,
                title: "Secure Escrow",
                description:
                  "Your payment is held securely in escrow. Funds are only released to the seller after you confirm delivery.",
                iconWrapClass: "bg-neon-blue/10 border-neon-blue/20",
                iconClass: "text-neon-blue",
              },
              {
                step: "03",
                icon: Zap,
                title: "Instant Delivery",
                description:
                  "Receive your digital keys, vouchers, or account details instantly. Automated delivery for supported products.",
                iconWrapClass: "bg-neon-green/10 border-neon-green/20",
                iconClass: "text-neon-green",
              },
            ].map((item, i) => (
              <div key={item.step} className="relative text-center group">
                {/* Connector line */}
                {i < 2 && (
                  <div className="hidden md:block absolute top-12 left-[60%] w-[80%] h-px bg-gradient-to-r from-white/10 to-transparent" />
                )}

                <div
                  className={`w-20 h-20 mx-auto mb-6 rounded-2xl border flex items-center justify-center
                            transition-all duration-500 group-hover:scale-110
                            group-hover:shadow-[0_0_30px_rgba(139,92,246,0.15)] ${item.iconWrapClass}`}
                >
                  <item.icon className={`w-8 h-8 ${item.iconClass}`} />
                </div>

                <Badge variant="outline" className="text-muted-foreground border-white/10 bg-transparent text-xs tracking-widest uppercase mb-3">
                  Step {item.step}
                </Badge>
                <h3 className="font-display text-lg font-bold mb-2">{item.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ============================================================
          CTA SECTION
          ============================================================ */}
      <section className="relative py-24 overflow-hidden">
        {/* Background */}
        <div className="absolute inset-0 bg-gradient-to-br from-neon-purple/[0.06] via-cyber-dark to-neon-blue/[0.06]" />
        <div className="absolute inset-0 bg-grid opacity-40" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] bg-neon-purple/[0.08] rounded-full blur-[150px]" />

        <div className="section-container relative z-10 text-center">
          <div className="max-w-2xl mx-auto">
            <h2 className="font-display text-3xl sm:text-4xl font-bold mb-4">
              Ready to <span className="text-gradient">Start Trading?</span>
            </h2>
            <p className="text-lg text-muted-foreground mb-8">
              Join 50,000+ buyers and sellers on a secure digital marketplace.
              Sign up free and start in minutes.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Button asChild className="btn-neon border-0 text-base !px-8 !py-4 h-auto group">
                <Link href="/auth/sign-up">
                  <span className="relative z-10 flex items-center gap-2">
                    <Sparkles className="w-5 h-5" />
                    Create Free Account
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </Link>
              </Button>
              <Button variant="outline" asChild className="btn-ghost-neon border-white/10 text-base !px-8 !py-4 h-auto">
                <Link href="/marketplace">
                  Explore Marketplace
                </Link>
              </Button>
            </div>

            {/* Trust indicators */}
            <div className="flex flex-wrap items-center justify-center gap-6 mt-10 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-neon-green" />
                256-bit SSL Encryption
              </span>
              <Separator orientation="vertical" className="h-3 bg-white/[0.1]" />
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-neon-blue" />
                24/7 Live Support
              </span>
              <Separator orientation="vertical" className="h-3 bg-white/[0.1]" />
              <span className="flex items-center gap-1.5">
                <BadgeCheck className="w-3.5 h-3.5 text-neon-purple" />
                Verified Sellers
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
