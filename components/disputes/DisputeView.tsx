"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Clock, Gavel, Loader2, Lock, Send, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EvidenceGallery, EvidencePicker } from "@/components/disputes/Evidence";
import {
  MAX_FILES,
  errorMessage,
  formatDateTime,
  formatMoney,
  getDispute,
  isActiveDispute,
  reasonLabel,
  sendDisputeMessage,
  signEvidence,
  statusLabel,
  timeLeft,
  uploadEvidence,
  type DisputeDetail,
  type DisputeMessage,
} from "@/lib/disputes";
import { cn } from "@/lib/utils";

const ROLE_STYLE: Record<DisputeMessage["sender_role"], string> = {
  buyer: "border-neon-blue/30 bg-neon-blue/5",
  seller: "border-neon-purple/30 bg-neon-purple/5",
  admin: "border-amber-400/40 bg-amber-400/10",
  system: "border-white/10 bg-white/[0.03]",
};

export function statusVariant(status: string): "default" | "secondary" | "outline" | "destructive" {
  if (status === "open") return "destructive";
  if (status === "under_review") return "secondary";
  if (status === "closed") return "outline";
  return "default";
}

/** One dispute for its buyer or seller: the claim, proof, deadline, chat and the decision. */
export function DisputeView({ id, backHref }: { id: string; backHref: string }) {
  const [dispute, setDispute] = useState<DisputeDetail | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await getDispute(id);
      setDispute(d);
      setLoadError(null);
      const paths = [...d.evidence, ...d.messages.flatMap((m) => m.attachments)];
      setUrls(await signEvidence(paths));
    } catch (e) {
      setLoadError(errorMessage(e, "Could not load this dispute."));
    }
  }, [id]);

  useEffect(() => {
    load();
    // New messages from the other side or an admin.
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 20_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [dispute?.messages.length]);

  const send = async () => {
    if (!dispute || !body.trim()) return;
    setSending(true);
    setSendError(null);
    try {
      const attachments = await uploadEvidence(files);
      await sendDisputeMessage(dispute.id, body.trim(), attachments);
      setBody("");
      setFiles([]);
      await load();
    } catch (e) {
      setSendError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  if (loadError && !dispute) {
    return (
      <div className="space-y-4">
        <BackLink href={backHref} />
        <p className="rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">{loadError}</p>
      </div>
    );
  }
  if (!dispute) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading dispute…
      </div>
    );
  }

  const isBuyer = dispute.my_role === "buyer";
  const active = isActiveDispute(dispute.status);
  const awaitingSeller = active && !dispute.responded_at && dispute.status === "open";
  const left = timeLeft(dispute.response_due_at);
  const responseHours = dispute.settings?.response_hours ?? 24;

  return (
    <div className="space-y-6">
      <BackLink href={backHref} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Dispute · {dispute.order.order_number}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {dispute.listing.title} · {formatMoney(dispute.order.total_price)} ·{" "}
            {isBuyer ? `Seller @${dispute.seller.username}` : `Buyer @${dispute.buyer.username}`}
          </p>
        </div>
        <Badge variant={statusVariant(dispute.status)} className="w-fit text-xs">
          {statusLabel(dispute.status, dispute.responded_at)}
        </Badge>
      </div>

      {/* Where it stands */}
      {active ? (
        <div className="flex gap-3 rounded-lg border border-neon-green/20 bg-neon-green/5 p-4 text-sm">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
          <div className="space-y-1">
            <p className="font-medium">
              {formatMoney(dispute.escrow?.amount ?? dispute.order.total_price)} is on hold until this is decided.
            </p>
            {awaitingSeller ? (
              <p className="flex items-center gap-1.5 text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                {isBuyer
                  ? `Waiting for the seller to reply (${left ?? ""}). If they don't reply by ${formatDateTime(dispute.response_due_at)}, you are refunded automatically.`
                  : `Reply by ${formatDateTime(dispute.response_due_at)} (${left ?? ""}) with your side and proof, or the buyer is refunded automatically.`}
              </p>
            ) : (
              <p className="text-muted-foreground">
                Both sides can add details and screenshots below. An EZKEY admin will review everything and decide.
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="flex gap-3 rounded-lg border border-white/10 bg-white/[0.03] p-4 text-sm">
          <Gavel className="mt-0.5 h-4 w-4 shrink-0 text-neon-purple" />
          <div className="space-y-1">
            <p className="font-medium">
              {statusLabel(dispute.status)}
              {dispute.auto_resolved && " (automatic)"} · {formatDateTime(dispute.resolved_at)}
            </p>
            {dispute.resolution && <p className="whitespace-pre-wrap text-muted-foreground">{dispute.resolution}</p>}
          </div>
        </div>
      )}

      {/* The claim */}
      <section className="glass-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">
            {isBuyer ? "Your claim" : "Buyer's claim"}: {reasonLabel(dispute.reason)}
          </h2>
          <span className="text-xs text-muted-foreground">Opened {formatDateTime(dispute.created_at)}</span>
        </div>
        {dispute.description && <p className="whitespace-pre-wrap text-sm">{dispute.description}</p>}
        <EvidenceGallery paths={dispute.evidence} urls={urls} />
      </section>

      {/* Chat */}
      <section className="glass-card space-y-4 p-5">
        <h2 className="font-semibold">Dispute chat</h2>
        <div className="max-h-[32rem] space-y-3 overflow-y-auto pr-1">
          {dispute.messages.map((m) => (
            <div
              key={m.id}
              className={cn("rounded-lg border p-3 text-sm", ROLE_STYLE[m.sender_role], m.mine && "ml-auto sm:max-w-[85%]")}
            >
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {m.sender_role === "admin" && <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />}
                <span className="font-medium text-foreground">{m.mine ? "You" : m.sender_name ?? m.sender_role}</span>
                {m.sender_role !== "system" && <span className="capitalize">({m.sender_role === "admin" ? "EZKEY admin" : m.sender_role})</span>}
                <span>· {formatDateTime(m.created_at)}</span>
              </div>
              <p className="whitespace-pre-wrap">{m.body}</p>
              {m.attachments.length > 0 && (
                <div className="mt-2">
                  <EvidenceGallery paths={m.attachments} urls={urls} />
                </div>
              )}
            </div>
          ))}
          <div ref={bottom} />
        </div>

        {dispute.can_reply ? (
          <div className="space-y-2 border-t border-white/10 pt-4">
            {!isBuyer && awaitingSeller && (
              <p className="text-xs text-amber-400">
                Your first reply stops the {responseHours}-hour auto-refund. Explain what you delivered and attach proof
                (for example a screenshot of the key or the delivery).
              </p>
            )}
            <Textarea
              value={body}
              maxLength={2000}
              rows={3}
              disabled={sending}
              onChange={(e) => setBody(e.target.value)}
              placeholder={isBuyer ? "Add more details for the seller and the admin…" : "Your side of the story…"}
              className="border-white/10 bg-white/[0.03]"
            />
            <div className="flex flex-wrap items-start justify-between gap-2">
              <EvidencePicker
                files={files}
                onChange={setFiles}
                onError={(msg) => toast.error(msg)}
                max={MAX_FILES}
                disabled={sending}
              />
              <Button onClick={send} disabled={sending || !body.trim()}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Send
              </Button>
            </div>
            {sendError && <p className="text-sm text-red-400">{sendError}</p>}
          </div>
        ) : (
          <p className="border-t border-white/10 pt-4 text-xs text-muted-foreground">This dispute is closed.</p>
        )}
      </section>
    </div>
  );
}

function BackLink({ href }: { href: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> All disputes
    </Link>
  );
}
