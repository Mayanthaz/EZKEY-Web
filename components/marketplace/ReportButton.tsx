"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Flag, Loader2 } from "lucide-react";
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

type Reason = { label: string; type: "user" | "listing" | "scam" | "abuse" | "other" };

const LISTING_REASONS: Reason[] = [
  { label: "Item not as described", type: "listing" },
  { label: "Fake, used or stolen key", type: "scam" },
  { label: "Prohibited or illegal item", type: "listing" },
  { label: "Misleading price or title", type: "listing" },
  { label: "Spam or duplicate listing", type: "listing" },
  { label: "Something else", type: "other" },
];

const SELLER_REASONS: Reason[] = [
  { label: "Scam or fraud", type: "scam" },
  { label: "Did not deliver after payment", type: "user" },
  { label: "Abusive or threatening messages", type: "abuse" },
  { label: "Asked to pay outside EZKEY", type: "scam" },
  { label: "Fake reviews or impersonation", type: "user" },
  { label: "Something else", type: "other" },
];

/**
 * "Report" link that opens a dialog, like other resale marketplaces. Reporting a listing
 * also attaches its seller; reporting a seller leaves the listing empty. Reports go to
 * public.reports through submit_report (migration 019) and show up in Admin → Reports.
 */
export default function ReportButton({
  sellerId,
  listingId,
  targetName,
  redirectPath,
  className,
}: {
  sellerId?: string;
  listingId?: string;
  targetName: string;
  /** Where to come back to after signing in. */
  redirectPath: string;
  className?: string;
}) {
  const router = useRouter();
  const isListing = Boolean(listingId);
  const reasons = isListing ? LISTING_REASONS : SELLER_REASONS;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  const start = async () => {
    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      toast.info("Please log in", { description: "You must be logged in to send a report." });
      router.push(`/auth/login?redirectedFrom=${encodeURIComponent(redirectPath)}`);
      return;
    }
    if (sellerId && data.user.id === sellerId) {
      toast.info(isListing ? "This is your own listing" : "This is your own store");
      return;
    }
    setReason(null);
    setDetails("");
    setOpen(true);
  };

  const submit = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      const { error } = await createClient().rpc("submit_report", {
        p_report_type: reason.type,
        p_reason: reason.label,
        p_description: details.trim() || null,
        p_reported_user_id: sellerId ?? null,
        p_listing_id: listingId ?? null,
      });
      if (error) throw error;
      toast.success("Report sent", {
        description: "Thanks. Our team will review it and notify you of the outcome.",
      });
      setOpen(false);
    } catch (e) {
      toast.error(errorMessage(e, "Could not send the report."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={start}
        className={cn(
          "inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-red-400",
          className,
        )}
      >
        <Flag className="h-3.5 w-3.5" />
        {isListing ? "Report this listing" : "Report seller"}
      </button>

      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{isListing ? "Report listing" : "Report seller"}</DialogTitle>
            <DialogDescription className="line-clamp-2">{targetName}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>What is the problem?</Label>
              <div className="grid gap-2">
                {reasons.map((r) => (
                  <button
                    key={r.label}
                    type="button"
                    onClick={() => setReason(r)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                      reason?.label === r.label
                        ? "border-red-400/60 bg-red-500/10 text-foreground"
                        : "border-cyber-border text-muted-foreground hover:border-white/20 hover:text-foreground",
                    )}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="report-details">Details (optional)</Label>
              <Textarea
                id="report-details"
                value={details}
                maxLength={2000}
                rows={4}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Order number, what happened, links to messages…"
              />
              <p className="text-xs text-muted-foreground">
                Reports are private. The seller is not told who reported them.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={submit} disabled={!reason || busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Send report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
