"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2, Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CheckoutDialog } from "@/components/buyer/CheckoutDialog";
import { formatUsd } from "@/lib/buyer";
import { errorMessage } from "@/lib/disputes";
import {
  type CartItem,
  clearCart,
  isCartItemAvailable,
  removeFromCart,
  setCartQuantity,
  useCart,
} from "@/lib/cart";

const run = (p: Promise<unknown>, fallback: string) =>
  p.catch((e) => toast.error(errorMessage(e, fallback)));

export default function CartPage() {
  const { items, loaded } = useCart();
  const [checkout, setCheckout] = useState<CartItem | null>(null);

  const subtotal = items
    .filter(isCartItemAvailable)
    .reduce((sum, i) => sum + Number(i.price) * i.quantity, 0);

  return (
    <div className="ez-soft pt-24 pb-16 min-h-screen bg-cyber-dark">
      <div className="mx-auto max-w-4xl px-4">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <ShoppingCart className="h-6 w-6 text-neon-purple" /> Your cart
          </h1>
          {items.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => run(clearCart(), "Could not clear the cart.")}>
              Clear cart
            </Button>
          )}
        </div>

        {!loaded ? (
          <div className="flex justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-cyber-border bg-cyber-card/40 p-10 text-center">
            <p className="mb-4 text-muted-foreground">Your cart is empty.</p>
            <Button asChild>
              <Link href="/marketplace">Browse marketplace</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const available = isCartItemAvailable(item);
              const reason =
                item.listing_status !== "active" && item.listing_status !== "sold_out"
                  ? "Unavailable"
                  : "Out of stock";
              return (
                <div
                  key={item.cart_item_id}
                  className="flex flex-col gap-3 rounded-xl border border-cyber-border bg-cyber-card/40 p-4 sm:flex-row sm:items-center"
                >
                  {item.thumbnail_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.thumbnail_url} alt="" className="h-14 w-14 rounded-lg object-cover" />
                  )}
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/marketplace/${item.slug}`}
                      className="line-clamp-1 font-medium hover:text-neon-purple"
                    >
                      {item.title}
                    </Link>
                    <p className="text-sm text-muted-foreground">
                      {formatUsd(item.price)}
                      {available ? (
                        <span className="ml-2 text-neon-green">{item.stock_count} in stock</span>
                      ) : (
                        <span className="ml-2 text-red-400">{reason}</span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button size="icon" variant="outline" className="h-8 w-8"
                      disabled={item.quantity <= 1}
                      onClick={() => run(setCartQuantity(item.cart_item_id, item.quantity - 1), "Could not update quantity.")}
                      aria-label="Decrease quantity">
                      <Minus className="h-3.5 w-3.5" />
                    </Button>
                    <span className="w-8 text-center">{item.quantity}</span>
                    <Button size="icon" variant="outline" className="h-8 w-8"
                      disabled={item.quantity >= 100}
                      onClick={() => run(setCartQuantity(item.cart_item_id, item.quantity + 1), "Could not update quantity.")}
                      aria-label="Increase quantity">
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button size="sm" disabled={!available} onClick={() => setCheckout(item)}>
                      Buy now
                    </Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-red-400"
                      onClick={() => run(removeFromCart(item.cart_item_id), "Could not remove the item.")}
                      aria-label="Remove from cart">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}

            <div className="flex justify-end pt-2 text-lg font-semibold">
              Subtotal (in stock): {formatUsd(subtotal)}
            </div>
          </div>
        )}
      </div>

      {checkout && (
        <CheckoutDialog
          open
          onOpenChange={(o) => !o && setCheckout(null)}
          listingId={checkout.listing_id}
          title={checkout.title}
          price={Number(checkout.price)}
          stockCount={checkout.stock_count}
          initialQuantity={checkout.quantity}
          onPaid={() => removeFromCart(checkout.cart_item_id)}
        />
      )}
    </div>
  );
}
