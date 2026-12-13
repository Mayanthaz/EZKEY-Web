"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, RefreshCw, X } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { adminFetch, dateTime, useAdminList } from "@/lib/admin/api";

type VerificationRow = {
  id: string;
  user_id: string;
  status: string;
  application_status: string;
  didit_session_id: string | null;
  verification_url: string | null;
  submitted_details: Record<string, unknown> | null;
  created_at: string;
  approved_at: string | null;
  rejected_at: string | null;
  user: { username: string; display_name: string | null; role: string } | null;
};

const STATUSES = ["pending", "submitted", "verified", "rejected"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RefreshResult = { status: string; application_status: string; warnings: string[] };

/** Didit warning codes as readable text, e.g. DOB_MISMATCH_WITH_PROVIDED -> "dob mismatch with provided". */
function readableWarnings(warnings: string[]) {
  return warnings.map((w) => `• ${w.replace(/_/g, " ").toLowerCase()}`).join("\n");
}

export default function AdminVerificationsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const { data, loading, error, reload } = useAdminList<VerificationRow>("/verifications", { page, status });

  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = async (row: VerificationRow) => {
    setBusyId(row.id);
    try {
      const result = await adminFetch<RefreshResult>(`/verifications/${row.id}/refresh`, { method: "POST" });
      toast.success(`Didit status: ${result.status}`);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Refresh failed");
    } finally {
      setBusyId(null);
    }
  };

  const decide = async (row: VerificationRow, decision: "approve" | "reject") => {
    const name = row.user?.username ?? "this user";
    const verb = decision === "approve" ? "Approve seller access for" : "Reject the seller application of";
    // A session Didit sent to manual review is settled in Didit by this same click, after the
    // admin has seen what Didit flagged.
    let settleInDidit = false;
    let message = `${verb} @${name}?`;
    if (row.status === "In Review") {
      setBusyId(row.id);
      let latest: RefreshResult;
      try {
        latest = await adminFetch<RefreshResult>(`/verifications/${row.id}/refresh`, { method: "POST" });
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not load the session from Didit");
        setBusyId(null);
        return;
      } finally {
        setBusyId(null);
      }
      if (latest.status === "In Review") {
        settleInDidit = true;
        const flags = latest.warnings.length
          ? `Didit flagged this identity check for manual review:\n${readableWarnings(latest.warnings)}\n\n`
          : "Didit sent this identity check to manual review.\n\n";
        message =
          flags +
          (decision === "approve"
            ? `Approve it in Didit and give @${name} seller access?`
            : `Decline it in Didit and reject @${name}'s application?`);
      } else if (decision === "approve" && latest.status !== "Approved") {
        toast.error(`Didit status is now "${latest.status}", so it cannot be approved.`);
        await reload();
        return;
      }
    }
    if (!window.confirm(message)) return;
    setBusyId(row.id);
    try {
      await adminFetch(`/verifications/${row.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, settleInDidit }),
      });
      toast.success(decision === "approve" ? `@${name} is now a verified seller` : `Rejected @${name}`);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PageHeader title="Seller KYC" description="Review seller verification applications." />
      <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Applicant</th>
                <th className={thClass}>Application</th>
                <th className={thClass}>Provider status</th>
                <th className={thClass}>Submitted</th>
                <th className={thClass}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!data?.rows.length} colSpan={5} />
              {data?.rows.map((v) => (
                <tr key={v.id} className="hover:bg-white/[0.02]">
                  <td className={tdClass}>
                    <p className="font-medium">{v.user?.display_name || v.user?.username || "Unknown"}</p>
                    <p className="text-xs text-muted-foreground">@{v.user?.username} · {v.user?.role}</p>
                  </td>
                  <td className={tdClass}><StatusBadge value={v.application_status} /></td>
                  <td className={`${tdClass} text-muted-foreground`}>{v.status}</td>
                  <td className={`${tdClass} whitespace-nowrap text-muted-foreground`}>{dateTime(v.created_at)}</td>
                  <td className={tdClass}>
                    <div className="flex gap-2">
                      {/* Two-stage verification: approve only after Didit approved the identity check
                          (the backend enforces this too). */}
                      {v.application_status !== "verified" && (v.status === "Approved" || v.status === "In Review") && (
                        <Button size="sm" variant="outline" disabled={busyId === v.id} className="border-neon-green/30 text-neon-green hover:bg-neon-green/10" onClick={() => decide(v, "approve")}>
                          <Check className="h-3.5 w-3.5" /> {v.status === "In Review" ? "Review & approve" : "Approve"}
                        </Button>
                      )}
                      {v.application_status !== "verified" && v.status !== "Approved" && v.status !== "In Review" && (
                        <span className="self-center text-xs text-muted-foreground">Waiting for Didit</span>
                      )}
                      {v.application_status !== "rejected" && (
                        <Button size="sm" variant="outline" disabled={busyId === v.id} className="border-red-500/30 text-red-400 hover:bg-red-500/10" onClick={() => decide(v, "reject")}>
                          <X className="h-3.5 w-3.5" /> Reject
                        </Button>
                      )}
                      {v.didit_session_id && UUID_RE.test(v.didit_session_id) && (
                        <Button size="sm" variant="ghost" disabled={busyId === v.id} title="Refresh status from Didit" aria-label="Refresh status from Didit" onClick={() => refresh(v)}>
                          <RefreshCw className={`h-3.5 w-3.5 ${busyId === v.id ? "animate-spin" : ""}`} />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={data?.pageSize ?? 20} total={data?.total ?? 0} onPage={setPage} />
      </TableCard>
    </>
  );
}
