"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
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
import { EvidencePicker } from "@/components/disputes/Evidence";
import {
  MAX_FILES,
  REASONS,
  errorMessage,
  formatDateTime,
  formatMoney,
  openDispute,
  uploadEvidence,
  type BuyerOrderRow,
} from "@/lib/disputes";
import type { DisputeReason } from "@/lib/types";
import { cn } from "@/lib/utils";

const MIN_DESCRIPTION = 20;

/** Step 1 of a dispute: the buyer says what went wrong and attaches proof. */
export function OpenDisputeDialog({
  order,
  onClose,
}: {
  order: BuyerOrderRow | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [reason, setReason] = useState<DisputeReason | null>(null);
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setReason(null);
    setDescription("");
    setFiles([]);
    setError(null);
  };

  const close = () => {
    if (saving) return;
    reset();
    onClose();
  };

  const tooShort = description.trim().length < MIN_DESCRIPTION;

  const submit = async () => {
    if (!order || !reason) return;
    setSaving(true);
    setError(null);
    try {
      const evidence = await uploadEvidence(files);
      const result = await openDispute(order.id, reason, description.trim(), evidence);
      toast.success("Dispute opened. The payment is on hold while we look into it.");
      reset();
      onClose();
      router.push(`/dashboard/buyer/disputes/${result.id}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!order} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-cyber-border bg-cyber-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Report a problem</DialogTitle>
          <DialogDescription>
            Order {order?.order_number} · {order?.listing.title} · {formatMoney(order?.total_price)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2 rounded-md border border-neon-green/20 bg-neon-green/5 p-3 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
          <p>
            Your payment stays on hold until the dispute is decided. The seller has 24 hours to reply; if they
            don&apos;t, you are refunded automatically. Keep all communication on EZKEY.
            {order?.dispute_deadline && <> You can report problems until {formatDateTime(order.dispute_deadline)}.</>}
          </p>
        </div>

        <div className="space-y-2">
          <Label>What went wrong?</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {REASONS.map((r) => (
              <button
                key={r.value}
                type="button"
                disabled={saving}
                onClick={() => setReason(r.value)}
                className={cn(
                  "rounded-md border p-2.5 text-left transition-colors",
                  reason === r.value ? "border-neon-purple/60 bg-neon-purple/10" : "border-white/10 hover:bg-white/[0.03]",
                )}
              >
                <p className="text-sm font-medium">{r.label}</p>
                <p className="text-[11px] text-muted-foreground">{r.hint}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="dispute-description">Explain the problem</Label>
          <Textarea
            id="dispute-description"
            value={description}
            maxLength={2000}
            rows={5}
            disabled={saving}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What happened? Include the exact error message when you activated the key, the platform and region, and what you already tried."
            className="border-white/10 bg-white/[0.03]"
          />
          <p className="text-right text-[11px] text-muted-foreground">
            {tooShort ? `At least ${MIN_DESCRIPTION} characters` : `${description.trim().length}/2000`}
          </p>
        </div>

        <div className="space-y-2">
          <Label>Proof (screenshots)</Label>
          <p className="text-[11px] text-muted-foreground">
            For example the activation error, the key page, or the redeem screen. PNG, JPG or WebP, 5 MB each.
          </p>
          <EvidencePicker files={files} onChange={setFiles} onError={setError} max={MAX_FILES} disabled={saving} />
        </div>

        {error && (
          <p className="flex gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving || !reason || tooShort}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Open dispute
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
