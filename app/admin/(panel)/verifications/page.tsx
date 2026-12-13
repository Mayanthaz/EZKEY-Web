"use client";

import { useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import {
  ActionDialog,
  FilterSelect,
  PageHeader,
  Pagination,
  StatusBadge,
  TableCard,
  TableState,
  tdClass,
  thClass,
  type PendingAction,
} from "@/components/admin/AdminKit";
import { useAdmin } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { adminAction, adminFetch, can, dateTime, useAdminList } from "@/lib/admin/api";

type VerificationRow = {
  id: string;
  user_id: string;
  status: string;
  application_status: string;
  verification_url: string | null;
  submitted_details: Record<string, unknown> | null;
  created_at: string;
  approved_at: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  admin_notes: string | null;
  didit_approved: boolean;
  user: { username: string; display_name: string | null; role: string; email: string | null; status: string } | null;
  reviewer: { admin_name: string } | null;
};

const STATUSES = ["pending", "submitted", "verified", "rejected"];

/** Didit sends a session here when it needs a person to decide. */
const IN_REVIEW = "In Review";

type DiditRefresh = { status: string; application_status: string | null; warnings: string[] };

/** What Didit flagged, e.g. DOB_MISMATCH_WITH_PROVIDED -> "dob mismatch with provided". */
function DiditFlags({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return <p>Didit did not list a specific reason.</p>;
  return (
    <ul className="list-disc space-y-0.5 pl-5">
      {warnings.map((w) => (
        <li key={w}>{w.replace(/_/g, " ").toLowerCase()}</li>
      ))}
    </ul>
  );
}

/** Shows the business details the applicant entered, if any. */
function Details({ details }: { details: Record<string, unknown> | null }) {
  if (!details) return null;
  const pick = (key: string) => (typeof details[key] === "string" ? (details[key] as string) : null);
  const items = [
    ["Store", pick("store_name") ?? pick("storeName") ?? pick("business_name")],
    ["Country", pick("country") ?? pick("payout_country")],
    ["Payout", pick("payout_method")],
  ].filter(([, v]) => v);
  if (!items.length) return null;
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {items.map(([k, v]) => `${k}: ${v}`).join(" · ")}
    </p>
  );
}

export default function AdminVerificationsPage() {
  const me = useAdmin();
  const canReview = can(me, "kyc");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const { data, loading, error, reload } = useAdminList<VerificationRow>("/verifications", { page, status });
  const [action, setAction] = useState<PendingAction | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  /** Pulls the latest decision from Didit (covers a missed webhook, and local development). */
  const fetchFromDidit = async (v: VerificationRow) => {
    setBusyId(v.id);
    try {
      return await adminFetch<DiditRefresh>(`/verifications/${v.id}/refresh`, { method: "POST" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load the session from Didit");
      return null;
    } finally {
      setBusyId(null);
    }
  };

  const refresh = async (v: VerificationRow) => {
    const latest = await fetchFromDidit(v);
    if (!latest) return;
    toast.success(`Didit status: ${latest.status}`);
    await reload();
  };

  /** Approve or reject a session Didit left "In Review": the same click settles it in Didit. */
  const reviewInDidit = async (v: VerificationRow, decision: "approve" | "reject") => {
    const latest = await fetchFromDidit(v);
    if (!latest) return;
    if (latest.status !== IN_REVIEW) {
      toast.info(`Didit status is now "${latest.status}".`);
      await reload();
      return;
    }
    const who = `@${v.user?.username ?? "applicant"}`;
    const flags = (
      <div className="space-y-2">
        <p>Didit flagged this identity check for manual review:</p>
        <DiditFlags warnings={latest.warnings} />
      </div>
    );
    setAction(
      decision === "approve"
        ? {
            title: `Approve ${who} in Didit and as a seller?`,
            description: (
              <div className="space-y-2">
                {flags}
                <p>Approving marks the check Approved in Didit, makes the account a verified seller, and notifies them.</p>
              </div>
            ),
            confirmLabel: "Approve in Didit and as seller",
            note: "optional",
            notePlaceholder: "Internal note (not shown to the seller)",
            run: (note) =>
              adminAction(`/verifications/${v.id}/decision`, {
                decision: "approve",
                notes: note || null,
                settleInDidit: true,
              }),
            successMessage: `${who} is now a verified seller`,
          }
        : {
            title: `Decline ${who} in Didit and reject the application?`,
            description: (
              <div className="space-y-2">
                {flags}
                <p>The reason is sent to the applicant and saved on the Didit session. They can apply again.</p>
              </div>
            ),
            confirmLabel: "Decline and reject",
            destructive: true,
            note: "required",
            notePlaceholder: "e.g. The date of birth on the document does not match the application.",
            run: (note) =>
              adminAction(`/verifications/${v.id}/decision`, {
                decision: "reject",
                reason: note,
                settleInDidit: true,
              }),
            successMessage: "Declined in Didit and rejected",
          },
    );
  };

  const approve = (v: VerificationRow) =>
    setAction({
      title: `Approve @${v.user?.username ?? "applicant"} as a seller?`,
      description:
        "Didit approved this identity check. Approving makes the account a verified seller, and they are notified.",
      confirmLabel: "Approve seller",
      note: "optional",
      notePlaceholder: "Internal note (not shown to the seller)",
      run: (note) => adminAction(`/verifications/${v.id}/decision`, { decision: "approve", notes: note || null }),
      successMessage: `@${v.user?.username ?? "applicant"} is now a verified seller`,
    });

  const reject = (v: VerificationRow) =>
    setAction({
      title: `Reject @${v.user?.username ?? "applicant"}'s application?`,
      description: "The reason is sent to the applicant. They can submit a new application.",
      confirmLabel: "Reject application",
      destructive: true,
      note: "required",
      notePlaceholder: "e.g. The name on the document does not match the account.",
      run: (note) => adminAction(`/verifications/${v.id}/decision`, { decision: "reject", reason: note }),
      successMessage: "Application rejected",
    });

  return (
    <>
      <PageHeader
        title="Seller KYC"
        description="Two steps: Didit checks the identity document, then an admin approves or rejects the seller."
      />
      <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Applicant</th>
                <th className={thClass}>Application</th>
                <th className={thClass}>Didit check</th>
                <th className={thClass}>Submitted</th>
                <th className={thClass}>Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!data?.rows.length} colSpan={5} />
              {data?.rows.map((v) => (
                <tr key={v.id} className="hover:bg-white/[0.02]">
                  <td className={tdClass}>
                    <p className="font-medium">{v.user?.display_name || v.user?.username || "Unknown"}</p>
                    <p className="text-xs text-muted-foreground">
                      @{v.user?.username} · {v.user?.role}
                      {v.user?.status && v.user.status !== "active" && ` · ${v.user.status}`}
                    </p>
                    <p className="break-all text-xs text-muted-foreground/80">{v.user?.email}</p>
                    <Details details={v.submitted_details} />
                  </td>
                  <td className={tdClass}>
                    <StatusBadge value={v.application_status} />
                    {v.reviewer && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        by {v.reviewer.admin_name} · {dateTime(v.approved_at ?? v.rejected_at)}
                      </p>
                    )}
                    {v.rejection_reason && <p className="mt-1 max-w-[16rem] text-xs text-red-400">{v.rejection_reason}</p>}
                  </td>
                  <td className={tdClass}>
                    <p className={v.didit_approved ? "text-neon-green" : "text-muted-foreground"}>{v.status}</p>
                    {!v.didit_approved && v.status === "Approved" && (
                      <p className="text-xs text-red-400">Not a real Didit check</p>
                    )}
                  </td>
                  <td className={`${tdClass} whitespace-nowrap text-muted-foreground`}>{dateTime(v.created_at)}</td>
                  <td className={tdClass}>
                    {canReview ? (
                      <div className="flex flex-wrap gap-2">
                        {v.application_status !== "verified" && v.didit_approved && (
                          <Button size="sm" variant="outline" className="border-neon-green/30 text-neon-green hover:bg-neon-green/10" onClick={() => approve(v)}>
                            <Check className="h-3.5 w-3.5" /> Approve
                          </Button>
                        )}
                        {v.application_status !== "verified" && !v.didit_approved && v.status === IN_REVIEW && (
                          <Button size="sm" variant="outline" disabled={busyId === v.id} className="border-neon-green/30 text-neon-green hover:bg-neon-green/10" onClick={() => reviewInDidit(v, "approve")}>
                            <Check className="h-3.5 w-3.5" /> Review &amp; approve
                          </Button>
                        )}
                        {v.application_status !== "verified" && !v.didit_approved && v.status !== IN_REVIEW && (
                          <span className="self-center text-xs text-muted-foreground">Waiting for Didit</span>
                        )}
                        {v.application_status !== "rejected" && (
                          <Button size="sm" variant="outline" disabled={busyId === v.id} className="border-red-500/30 text-red-400 hover:bg-red-500/10" onClick={() => (v.status === IN_REVIEW ? reviewInDidit(v, "reject") : reject(v))}>
                            <X className="h-3.5 w-3.5" /> Reject
                          </Button>
                        )}
                        {v.application_status !== "verified" && (
                          <Button size="sm" variant="ghost" disabled={busyId === v.id} title="Refresh status from Didit" aria-label="Refresh status from Didit" onClick={() => refresh(v)}>
                            <RefreshCw className={`h-3.5 w-3.5 ${busyId === v.id ? "animate-spin" : ""}`} />
                          </Button>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">View only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={data?.pageSize ?? 20} total={data?.total ?? 0} onPage={setPage} />
      </TableCard>

      <ActionDialog action={action} onClose={() => setAction(null)} onDone={reload} />
    </>
  );
}
