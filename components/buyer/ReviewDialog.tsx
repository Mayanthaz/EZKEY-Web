"use client";

import { useEffect, useState } from "react";
import { Loader2, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/disputes";
import { cn } from "@/lib/utils";

export type MyReview = { order_id: string; rating: number; comment: string | null };

const LABELS = ["", "Terrible", "Poor", "Okay", "Good", "Excellent"];

/** Loads the signed-in buyer's reviews, keyed by order id. */
export async function loadMyReviews(): Promise<Map<string, MyReview>> {
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Map();
  const { data } = await supabase
    .from("reviews")
    .select("order_id, rating, comment")
    .eq("reviewer_id", auth.user.id);
  return new Map((data ?? []).map((r) => [r.order_id as string, r as MyReview]));
}

/** Star rating + comment for a completed order (submit_review, migration 019). */
export function ReviewDialog({
  order,
  existing,
  onClose,
  onSaved,
}: {
  order: { id: string; order_number: string; title?: string | null } | null;
  existing?: MyReview | null;
  onClose: () => void;
  onSaved: (review: MyReview) => void;
}) {
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!order) return;
    setRating(existing?.rating ?? 0);
    setComment(existing?.comment ?? "");
    setHover(0);
  }, [order, existing]);

  const save = async () => {
    if (!order || rating < 1) return;
    setBusy(true);
    try {
      const { error } = await createClient().rpc("submit_review", {
        p_order_id: order.id,
        p_rating: rating,
        p_comment: comment.trim() || null,
      });
      if (error) throw error;
      toast.success(existing ? "Review updated" : "Thanks for your review!");
      onSaved({ order_id: order.id, rating, comment: comment.trim() || null });
      onClose();
    } catch (e) {
      toast.error(errorMessage(e, "Could not save your review."));
    } finally {
      setBusy(false);
    }
  };

  const shown = hover || rating;

  return (
    <Dialog open={!!order} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit your review" : "Rate your purchase"}</DialogTitle>
          <DialogDescription className="line-clamp-2">
            {order?.title ? `${order.title} · ` : ""}Order {order?.order_number}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-col items-center gap-2">
            <div className="flex gap-1" onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`${n} star${n > 1 ? "s" : ""}`}
                  onMouseEnter={() => setHover(n)}
                  onClick={() => setRating(n)}
                  className="p-1"
                >
                  <Star
                    className={cn(
                      "h-8 w-8 transition-colors",
                      n <= shown ? "fill-yellow-400 text-yellow-400" : "text-cyber-border",
                    )}
                  />
                </button>
              ))}
            </div>
            <span className="h-5 text-sm text-muted-foreground">{LABELS[shown]}</span>
          </div>

          <div className="space-y-2">
            <Label htmlFor="review-comment">Your review (optional)</Label>
            <Textarea
              id="review-comment"
              rows={4}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Did the key work? How fast was delivery?"
            />
            <p className="text-xs text-muted-foreground">Shown publicly on the product and the seller&apos;s store.</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={rating < 1 || busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {existing ? "Update review" : "Submit review"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
