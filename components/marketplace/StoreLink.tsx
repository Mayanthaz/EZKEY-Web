"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { storeHref, storeName, type StoreLinkable } from "@/lib/store";

/**
 * Store name that opens the seller's storefront.
 *
 * Listing cards are already wrapped in a <Link> to the product, and an <a>
 * can't sit inside another <a>, so this renders a span with link behaviour
 * that stops the click from also opening the product.
 */
export default function StoreLink({
  listing,
  className,
  showSeller = false,
  children,
}: {
  listing: StoreLinkable;
  className?: string;
  /** Also show "by <seller>" when the store name differs from the seller name. */
  showSeller?: boolean;
  children?: ReactNode;
}) {
  const router = useRouter();
  const href = storeHref(listing);
  const name = storeName(listing);

  const open = (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    router.push(href);
  };

  return (
    <span
      role="link"
      tabIndex={0}
      title={`View ${name}'s store`}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter") open(e);
      }}
      className={cn(
        "min-w-0 truncate cursor-pointer hover:text-neon-purple hover:underline underline-offset-2 transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-purple/40 rounded-sm",
        className
      )}
    >
      {children ?? name}
      {showSeller && name !== listing.seller_name && (
        <span className="text-muted-foreground/70"> · {listing.seller_name}</span>
      )}
    </span>
  );
}
