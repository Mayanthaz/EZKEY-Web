"use client";

import { useState } from "react";
import Link from "next/link";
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
import { adminAction, can, dateTime, useAdminList } from "@/lib/admin/api";

type ReportRow = {
  id: string;
  report_type: string;
  reason: string;
  description: string | null;
  status: string;
  created_at: string;
  reporter: { username: string | null } | null;
  reported_user: { id: string; username: string; status: string } | null;
  listing: { id: string; title: string; slug: string; status: string } | null;
  reviewer: { admin_name: string } | null;
};

type ReportAction = "start_review" | "dismiss" | "remove_listing" | "suspend_user" | "ban_user";

const STATUSES = ["open", "under_review", "actioned", "dismissed"];

export default function AdminReportsPage() {
  const me = useAdmin();
  const canReview = can(me, "reports");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("open");
  const { data, loading, error, reload } = useAdminList<ReportRow>("/reports", { page, status });
  const [action, setAction] = useState<PendingAction | null>(null);

  const ask = (r: ReportRow, kind: ReportAction) => {
    const run = (note: string) => adminAction(`/reports/${r.id}/review`, { action: kind, note: note || null });
    const target = r.reported_user ? `@${r.reported_user.username}` : "the user";
    const map: Record<ReportAction, Omit<PendingAction, "run">> = {
      start_review: {
        title: "Start reviewing this report?",
        description: "It moves to under review with you as the reviewer.",
        confirmLabel: "Start review",
        successMessage: "Report under review",
      },
      dismiss: {
        title: "Dismiss this report?",
        description: "Nothing changes for the reported user or listing. The reporter is told it was reviewed.",
        confirmLabel: "Dismiss",
        note: "optional",
        successMessage: "Report dismissed",
      },
      remove_listing: {
        title: `Remove "${r.listing?.title}"?`,
        description: "The listing is taken off the marketplace and the seller is told why.",
        confirmLabel: "Remove listing",
        destructive: true,
        note: "required",
        successMessage: "Listing removed; report actioned",
      },
      suspend_user: {
        title: `Suspend ${target}?`,
        description: "Their active listings are paused and they cannot sell until reactivated.",
        confirmLabel: "Suspend",
        destructive: true,
        note: "required",
        successMessage: `${target} suspended; report actioned`,
      },
      ban_user: {
        title: `Ban ${target}?`,
        description: "Their listings are removed and they lose seller access.",
        confirmLabel: "Ban",
        destructive: true,
        note: "required",
        successMessage: `${target} banned; report actioned`,
      },
    };
    setAction({ ...map[kind], run });
  };

  return (
    <>
      <PageHeader
        title="Reports"
        description="Reports from buyers about users and listings. Review each one and act or dismiss it."
      />
      <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Report</th>
                <th className={thClass}>About</th>
                <th className={thClass}>From</th>
                <th className={thClass}>Status</th>
                <th className={thClass}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!data?.rows.length} colSpan={5} />
              {data?.rows.map((r) => {
                const open = r.status === "open" || r.status === "under_review";
                return (
                  <tr key={r.id} className="hover:bg-white/[0.02]">
                    <td className={tdClass}>
                      <p className="font-medium capitalize">{r.report_type} · {r.reason}</p>
                      {r.description && <p className="max-w-[22rem] text-xs text-muted-foreground">{r.description}</p>}
                    </td>
                    <td className={tdClass}>
                      {r.listing && (
                        <p>
                          <Link href={`/marketplace/${r.listing.slug}`} target="_blank" className="hover:underline">
                            {r.listing.title}
                          </Link>{" "}
                          <StatusBadge value={r.listing.status} />
                        </p>
                      )}
                      {r.reported_user && (
                        <p className="text-xs text-muted-foreground">
                          @{r.reported_user.username} <StatusBadge value={r.reported_user.status} />
                        </p>
                      )}
                    </td>
                    <td className={`${tdClass} text-xs text-muted-foreground`}>
                      <p>@{r.reporter?.username ?? "unknown"}</p>
                      <p>{dateTime(r.created_at)}</p>
                    </td>
                    <td className={tdClass}>
                      <StatusBadge value={r.status} />
                      {r.reviewer && <p className="mt-1 text-xs text-muted-foreground">{r.reviewer.admin_name}</p>}
                    </td>
                    <td className={tdClass}>
                      {canReview && open && (
                        <div className="flex flex-wrap gap-2">
                          {r.status === "open" && (
                            <Button size="sm" variant="outline" onClick={() => ask(r, "start_review")}>Review</Button>
                          )}
                          {r.listing && r.listing.status !== "removed" && can(me, "listings") && (
                            <Button size="sm" variant="outline" className="text-red-400" onClick={() => ask(r, "remove_listing")}>
                              Remove listing
                            </Button>
                          )}
                          {r.reported_user && can(me, "users") && (
                            <>
                              <Button size="sm" variant="outline" className="text-neon-orange" onClick={() => ask(r, "suspend_user")}>
                                Suspend user
                              </Button>
                              <Button size="sm" variant="ghost" className="text-red-400" onClick={() => ask(r, "ban_user")}>
                                Ban
                              </Button>
                            </>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => ask(r, "dismiss")}>Dismiss</Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={data?.pageSize ?? 20} total={data?.total ?? 0} onPage={setPage} />
      </TableCard>

      <ActionDialog action={action} onClose={() => setAction(null)} onDone={reload} />
    </>
  );
}
