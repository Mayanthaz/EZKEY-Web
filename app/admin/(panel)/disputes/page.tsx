"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Clock, Loader2, Send, ShieldCheck } from "lucide-react";
import {
  FilterSelect,
  PageHeader,
  Pagination,
  StatusBadge,
  TableCard,
  TableState,
  tdClass,
  thClass,
} from "@/components/admin/AdminKit";
import { useAdmin } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { EvidenceGallery } from "@/components/disputes/Evidence";
import { adminAction, adminFetch, can, dateTime, money, useAdminList } from "@/lib/admin/api";
import { reasonLabel, timeLeft, type DisputeDetail } from "@/lib/disputes";
import { cn } from "@/lib/utils";

type DisputeRow = {
  id: string;
  reason: string;
  description: string | null;
  evidence_urls: string[] | null;
  status: string;
  resolution: string | null;
  opened_by_type: string;
  created_at: string;
  resolved_at: string | null;
  assigned_admin_id: string | null;
  response_due_at: string | null;
  responded_at: string | null;
  auto_resolved: boolean;
  seller_overdue: boolean;
  message_count: number;
  initiator: { username: string | null } | null;
  against: { username: string | null } | null;
  order: { order_number: string; total_price: number; platform_fee: number; status: string } | null;
  escrow: { status: string; amount: number; payment_method: string | null } | null;
  assigned: { id: string; admin_name: string } | null;
  resolver: { admin_name: string } | null;
};

type AdminDispute = DisputeDetail & {
  files: string[];
  file_urls: Record<string, string>;
  assigned: { id: string; admin_name: string } | null;
  resolver: { admin_name: string } | null;
};

type Outcome = "refund_buyer" | "release_seller" | "dismiss";

const STATUSES = ["open", "under_review", "resolved_buyer", "resolved_seller", "closed"];
const SCOPES = ["mine", "unassigned"];

const OUTCOMES: { value: Outcome; label: string; effect: (d: AdminDispute) => string }[] = [
  {
    value: "refund_buyer",
    label: "Refund the buyer",
    effect: (d) =>
      `Escrow of ${money(d.escrow?.amount)} is refunded and the order is marked refunded. Delivered keys are revoked; reserved keys go back to stock.` +
      (d.escrow?.payment_method === "balance"
        ? " The buyer's EZKEY balance is credited."
        : " Refund the card/PayPal payment in the payment provider."),
  },
  {
    value: "release_seller",
    label: "Pay the seller",
    effect: (d) =>
      `Escrow is released: ${money((d.escrow?.amount ?? 0) - (d.order.platform_fee ?? 0))} goes to the seller's balance (after the platform fee) and the order is completed.`,
  },
  {
    value: "dismiss",
    label: "Dismiss",
    effect: () => "No money moves. The escrow is held again and the order continues as before the dispute.",
  },
];

const ROLE_STYLE: Record<string, string> = {
  buyer: "border-neon-blue/30 bg-neon-blue/5",
  seller: "border-neon-purple/30 bg-neon-purple/5",
  admin: "border-amber-400/40 bg-amber-400/10",
  system: "border-white/10 bg-white/[0.03]",
};

const isOpen = (status: string) => status === "open" || status === "under_review";
const fundsHeld = (escrow: { status: string } | null | undefined) =>
  !!escrow && (escrow.status === "held" || escrow.status === "disputed");

export default function AdminDisputesPage() {
  const me = useAdmin();
  const canHandle = can(me, "disputes");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [scope, setScope] = useState("");
  const { data, loading, error, reload } = useAdminList<DisputeRow>("/disputes", { page, status, scope });
  const [openId, setOpenId] = useState<string | null>(null);

  const assignToMe = async (id: string, orderNumber?: string) => {
    try {
      await adminAction(`/disputes/${id}/assign`, {});
      toast.success(`You are handling dispute ${orderNumber ?? ""}`);
      await reload();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not assign");
      return false;
    }
  };

  return (
    <>
      <PageHeader
        title="Disputes"
        description="Open a case to read both sides, look at the screenshots and ask questions in the chat. Then refund the buyer, pay the seller, or dismiss. Cases the seller did not answer in 24 hours are refunded automatically unless an admin has taken them."
      />
      <div className="flex flex-col gap-3 sm:flex-row">
        <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />
        <FilterSelect label="disputes" value={scope} onChange={(v) => { setScope(v); setPage(1); }} options={SCOPES} />
      </div>

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Order</th>
                <th className={thClass}>Parties</th>
                <th className={thClass}>Reason</th>
                <th className={thClass}>Seller reply</th>
                <th className={thClass}>Escrow</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Handled by</th>
                <th className={thClass}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!data?.rows.length} colSpan={8} />
              {data?.rows.map((d) => {
                const mine = d.assigned_admin_id === me.id;
                return (
                  <tr key={d.id} className="hover:bg-white/[0.02]">
                    <td className={tdClass}>
                      <p className="font-mono text-xs">{d.order?.order_number ?? "—"}</p>
                      <p className="text-xs text-muted-foreground">{money(d.order?.total_price)} · {dateTime(d.created_at)}</p>
                    </td>
                    <td className={tdClass}>
                      <p>@{d.initiator?.username ?? "unknown"} <span className="text-xs text-muted-foreground">({d.opened_by_type})</span></p>
                      <p className="text-xs text-muted-foreground">vs @{d.against?.username ?? "unknown"}</p>
                    </td>
                    <td className={tdClass}>
                      <p>{reasonLabel(d.reason)}</p>
                      <p className="text-xs text-muted-foreground">
                        {(d.evidence_urls?.length ?? 0)} screenshot(s) · {d.message_count} message(s)
                      </p>
                    </td>
                    <td className={`${tdClass} text-xs`}>
                      {d.responded_at ? (
                        <span className="text-neon-green">Replied {dateTime(d.responded_at)}</span>
                      ) : !isOpen(d.status) ? (
                        <span className="text-muted-foreground">No reply</span>
                      ) : d.seller_overdue ? (
                        <span className="font-medium text-red-400">Overdue</span>
                      ) : (
                        <span className="text-amber-400">{timeLeft(d.response_due_at) ?? "—"}</span>
                      )}
                    </td>
                    <td className={tdClass}>
                      {d.escrow ? (
                        <>
                          <StatusBadge value={d.escrow.status} />
                          <p className="mt-1 text-xs text-muted-foreground">{money(d.escrow.amount)}</p>
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">No escrow</span>
                      )}
                    </td>
                    <td className={tdClass}>
                      <StatusBadge value={d.status} />
                      {d.auto_resolved && <p className="mt-1 text-xs text-muted-foreground">automatic</p>}
                    </td>
                    <td className={`${tdClass} text-xs text-muted-foreground`}>
                      {d.resolver ? `Resolved by ${d.resolver.admin_name}` : d.assigned ? (mine ? "You" : d.assigned.admin_name) : d.auto_resolved ? "System" : "Unassigned"}
                    </td>
                    <td className={tdClass}>
                      <Button size="sm" variant={isOpen(d.status) ? "default" : "outline"} onClick={() => setOpenId(d.id)}>
                        {isOpen(d.status) && canHandle ? "Open case" : "View"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={data?.pageSize ?? 20} total={data?.total ?? 0} onPage={setPage} />
      </TableCard>

      <DisputeCase id={openId} onClose={() => setOpenId(null)} onChanged={reload} assignToMe={assignToMe} />
    </>
  );
}

function DisputeCase({
  id,
  onClose,
  onChanged,
  assignToMe,
}: {
  id: string | null;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
  assignToMe: (id: string, orderNumber?: string) => Promise<boolean>;
}) {
  const me = useAdmin();
  const canHandle = can(me, "disputes");
  const [d, setD] = useState<AdminDispute | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>("refund_buyer");
  const [resolution, setResolution] = useState("");
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return null;
    try {
      const next = await adminFetch<AdminDispute>(`/disputes/${id}`);
      setD(next);
      setLoadError(null);
      return next;
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load the dispute");
      return null;
    }
  }, [id]);

  useEffect(() => {
    setD(null);
    setMessage("");
    setResolution("");
    setDialogError(null);
    setLoadError(null);
    if (!id) return;
    load().then((next) => {
      if (next) setOutcome(fundsHeld(next.escrow) ? "refund_buyer" : "dismiss");
    });
  }, [id, load]);

  const mine = d?.assigned_admin_id === me.id;
  const active = !!d && isOpen(d.status);
  const canAct = canHandle && active && (!d?.assigned_admin_id || mine || me.role === "super_admin");

  const take = async () => {
    if (!d) return;
    if (await assignToMe(d.id, d.order.order_number)) await load();
  };

  const send = async () => {
    if (!d || !message.trim()) return;
    setSending(true);
    try {
      await adminAction(`/disputes/${d.id}/messages`, { body: message.trim() });
      setMessage("");
      await load();
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send");
    } finally {
      setSending(false);
    }
  };

  const resolve = async () => {
    if (!d) return;
    setSaving(true);
    setDialogError(null);
    try {
      await adminAction(`/disputes/${d.id}/resolve`, { outcome, resolution: resolution.trim() });
      toast.success("Dispute resolved");
      await onChanged();
      onClose();
    } catch (e) {
      setDialogError(e instanceof Error ? e.message : "Could not resolve");
    } finally {
      setSaving(false);
    }
  };

  const overdue = d ? timeLeft(d.response_due_at) === "overdue" : false;

  return (
    <Dialog open={!!id} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto border-cyber-border bg-cyber-card sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Dispute {d?.order.order_number ?? ""}</DialogTitle>
          <DialogDescription>
            {d
              ? `${d.listing.title ?? "Order"} · ${money(d.order.total_price)} · buyer @${d.buyer.username} vs seller @${d.seller.username}`
              : "Loading…"}
          </DialogDescription>
        </DialogHeader>

        {loadError && (
          <p className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{loadError}</p>
        )}
        {!d && !loadError && (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading case…
          </div>
        )}

        {d && (
          <div className="space-y-5">
            <div className="grid gap-2 text-xs sm:grid-cols-4">
              <Fact label="Status">
                <StatusBadge value={d.status} />
              </Fact>
              <Fact label="Order">
                <StatusBadge value={d.order.status} />
                <p className="mt-1 text-muted-foreground">Delivered {dateTime(d.order.delivered_at)}</p>
              </Fact>
              <Fact label="Escrow">
                {d.escrow ? <StatusBadge value={d.escrow.status} /> : "None"}
                <p className="mt-1 text-muted-foreground">
                  {money(d.escrow?.amount)} · {d.escrow?.payment_method ?? "—"}
                </p>
              </Fact>
              <Fact label="Seller reply">
                {d.responded_at ? (
                  <span className="text-neon-green">{dateTime(d.responded_at)}</span>
                ) : active ? (
                  <span className={cn("flex items-center gap-1", overdue ? "text-red-400" : "text-amber-400")}>
                    <Clock className="h-3 w-3" /> {timeLeft(d.response_due_at)}
                  </span>
                ) : (
                  "None"
                )}
              </Fact>
            </div>

            <section className="space-y-2 rounded-md border border-cyber-border p-3">
              <p className="text-sm font-medium">
                Buyer&apos;s claim: {reasonLabel(d.reason)}{" "}
                <span className="text-xs font-normal text-muted-foreground">· {dateTime(d.created_at)}</span>
              </p>
              {d.description && <p className="whitespace-pre-wrap text-sm">{d.description}</p>}
              <EvidenceGallery paths={d.evidence} urls={d.file_urls ?? {}} />
            </section>

            <section className="space-y-2">
              <p className="text-sm font-medium">Chat ({d.messages.length})</p>
              <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {d.messages.map((m) => (
                  <div key={m.id} className={cn("rounded-md border p-2.5 text-sm", ROLE_STYLE[m.sender_role])}>
                    <p className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      {m.sender_role === "admin" && <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />}
                      <span className="font-medium capitalize text-foreground">{m.sender_role}</span>
                      {(m.sender_role === "buyer" || m.sender_role === "seller") && <span>@{m.sender_name}</span>}
                      <span>· {dateTime(m.created_at)}</span>
                    </p>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                    {m.attachments.length > 0 && (
                      <div className="mt-2">
                        <EvidenceGallery paths={m.attachments} urls={d.file_urls ?? {}} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {canHandle && active && (
                <div className="flex items-end gap-2">
                  <Textarea
                    value={message}
                    maxLength={2000}
                    rows={2}
                    disabled={sending}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Ask the buyer or seller for more information (both see it). Sending takes the case."
                    className="border-white/10 bg-white/[0.03]"
                  />
                  <Button onClick={send} disabled={sending || !message.trim()} size="icon" aria-label="Send">
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </Button>
                </div>
              )}
            </section>

            {!active ? (
              <section className="rounded-md border border-cyber-border p-3 text-sm">
                <p className="font-medium">
                  Decision{d.auto_resolved ? " (automatic)" : d.resolver ? ` by ${d.resolver.admin_name}` : ""} ·{" "}
                  {dateTime(d.resolved_at)}
                </p>
                {d.resolution && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{d.resolution}</p>}
              </section>
            ) : canAct ? (
              <section className="space-y-3 border-t border-cyber-border pt-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Decision</p>
                  {!mine && (
                    <Button size="sm" variant="outline" onClick={take}>
                      {d.assigned_admin_id ? "Take over" : "Take case"}
                    </Button>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {OUTCOMES.map((o) => {
                    const disabled = o.value !== "dismiss" && !fundsHeld(d.escrow);
                    return (
                      <button
                        key={o.value}
                        type="button"
                        disabled={disabled}
                        onClick={() => setOutcome(o.value)}
                        className={cn(
                          "rounded-md border p-3 text-left text-sm transition-colors disabled:opacity-40",
                          outcome === o.value ? "border-neon-purple/50 bg-neon-purple/10" : "border-white/10 hover:bg-white/[0.03]",
                        )}
                      >
                        <p className="font-medium">{o.label}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{disabled ? "No funds are held in escrow." : o.effect(d)}</p>
                      </button>
                    );
                  })}
                </div>
                <Textarea
                  value={resolution}
                  maxLength={2000}
                  onChange={(e) => setResolution(e.target.value)}
                  placeholder="Explain the decision (sent to both parties)…"
                  className="border-white/10 bg-white/[0.03]"
                />
                {dialogError && (
                  <p className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{dialogError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={onClose} disabled={saving}>
                    Close
                  </Button>
                  <Button onClick={resolve} disabled={saving || resolution.trim() === ""}>
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Confirm decision
                  </Button>
                </div>
              </section>
            ) : (
              <p className="border-t border-cyber-border pt-4 text-xs text-muted-foreground">
                {canHandle
                  ? `${d.assigned?.admin_name ?? "Another admin"} is handling this case.`
                  : "Your admin role can view disputes but not decide them."}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-cyber-border p-2">
      <p className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <div>{children}</div>
    </div>
  );
}
