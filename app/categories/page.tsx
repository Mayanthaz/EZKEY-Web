import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight } from "lucide-react";
import { getCategories } from "@/lib/listings";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

export const metadata: Metadata = {
  title: "Categories",
  description:
    "Browse all categories on EZKEY — Digital Apps, Vouchers, Digital Keys, Accounts, Digital Credits, and Digital Services.",
};

export default function CategoriesPage() {
  return (
    <Suspense fallback={<div className="pt-24 min-h-screen bg-cyber-dark" />}>
      <CategoriesContent />
    </Suspense>
  );
}

async function CategoriesContent() {
  const categories = await getCategories();
  return (
    <div className="pt-24 pb-20 ez-soft bg-cyber-dark min-h-screen">
      <div className="section-container">
        <div className="mb-12">
          <h1 className="font-display text-3xl sm:text-4xl font-bold mb-2">
            All <span className="text-gradient">Categories</span>
          </h1>
          <p className="text-muted-foreground">
            Browse our marketplace by category
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {categories.length === 0 && (
            <p className="col-span-full py-12 text-center text-sm text-muted-foreground">No categories yet.</p>
          )}
          {categories.map((cat) => (
            <Link
              key={cat.slug}
              href={`/categories/${cat.slug}`}
              className="glass-card p-8 group transition-all duration-500 hover:-translate-y-1"
            >
              <div className="flex items-start justify-between mb-4">
                <div className="transition-transform duration-500 group-hover:scale-110">
                  <CategoryIcon slug={cat.slug} size={44} />
                </div>
                <ArrowRight className="w-5 h-5 text-muted-foreground group-hover:text-neon-purple transition-all duration-300 group-hover:translate-x-1" />
              </div>
              <h2 className="font-display text-lg font-bold mb-2 group-hover:text-neon-purple transition-colors">
                {cat.name}
              </h2>
              <p className="text-sm text-muted-foreground mb-4 leading-relaxed">
                {cat.description}
              </p>
              <div className="flex items-center justify-between pt-4 border-t border-cyber-border">
                <span className="text-xs text-muted-foreground">
                  {cat.listing_count} {cat.listing_count === 1 ? "listing" : "listings"}
                </span>
                <span className="text-xs text-neon-purple font-medium group-hover:text-neon-blue transition-colors">
                  Browse →
                </span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
