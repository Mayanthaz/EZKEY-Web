"use client";

import { useState } from "react";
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
import { adminAction, can, dateTime, money, useAdminList } from "@/lib/admin/api";

type WithdrawalRow = {
  id: string;
  seller_id: string;
  amount: number;
  payment_method: string;
  destination: string;
  status: string;
  created_at: string;
  processed_at: string | null;
  seller: { username: string; display_name: string | null; email: string | null; status: string; balance: number } | null;
  vendor: { business_name: string | null; pending_payout: number | null } | null;
  processor: { admin_name: string } | null;
};

const STATUSES = ["pending", "approved", "processing", "paid", "rejected", "cancelled"];

export default function AdminWithdrawalsPage() {
  const me = useAdmin();
  const canProcess = can(me, "withdrawals");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const { data, loading, error, reload } = useAdminList<WithdrawalRow>("/withdrawals", { page, status });
  const [action, setAction] = useState<PendingAction | null>(null);

  const who = (w: WithdrawalRow) => `@${w.seller?.username ?? "seller"}`;

  const approve = (w: WithdrawalRow) =>
    setAction({
      title: `Approve ${money(w.amount)} for ${who(w)}?`,
      description: `Send the money by ${w.payment_method.replace(/_/g, " ")} to ${w.destination || "the saved destination"}, then mark it paid.`,
      confirmLabel: "Approve",
      note: "optional",
      run: (note) => adminAction(`/withdrawals/${w.id}/process`, { action: "approve", note: note || null }),
      successMessage: "Withdrawal approved",
    });

  const markPaid = (w: WithdrawalRow) =>
    setAction({
      title: `Mark ${money(w.amount)} to ${who(w)} as paid?`,
      description: "Do this only after the transfer has left. The seller is notified and their pending payout goes down.",
      confirmLabel: "Mark paid",
      note: "optional",
      notePlaceholder: "Transfer reference (optional)",
      run: (note) => adminAction(`/withdrawals/${w.id}/process`, { action: "mark_paid", note: note || null }),
      successMessage: "Withdrawal marked paid",
    });

  const reject = (w: WithdrawalRow) =>
    setAction({
      title: `Reject ${money(w.amount)} for ${who(w)}?`,
      description: "The amount goes back to the seller's available balance, and they see your reason.",
      confirmLabel: "Reject and refund balance",
      destructive: true,
      note: "required",
      run: (note) => adminAction(`/withdrawals/${w.id}/process`, { action: "reject", note }),
      successMessage: "Withdrawal rejected; balance returned",
    });

  return (
    <>
      <PageHeader
        title="Withdrawals"
        description={
          canProcess
            ? "Seller payout requests. Approve, send the money, then mark paid, or reject to return it to the seller's balance."
            : "Read-only for your admin role. Destinations are masked."
        }
      />
      <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Seller</th>
                <th className={thClass}>Amount</th>
                <th className={thClass}>Send to</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Requested</th>
                <th className={thClass}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!data?.rows.length} colSpan={6} />
              {data?.rows.map((w) => (
                <tr key={w.id} className="hover:bg-white/[0.02]">
                  <td className={tdClass}>
                    <p className="font-medium">{w.vendor?.business_name || w.seller?.display_name || w.seller?.username}</p>
                    <p className="text-xs text-muted-foreground">
                      {who(w)}
                      {w.seller?.status && w.seller.status !== "active" && (
                        <span className="text-red-400"> · {w.seller.status}</span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground/80">Balance now {money(w.seller?.balance)}</p>
                  </td>
                  <td className={`${tdClass} font-medium`}>{money(w.amount)}</td>
                  <td className={tdClass}>
                    <p className="capitalize">{w.payment_method.replace(/_/g, " ")}</p>
                    <p className="break-all font-mono text-xs text-muted-foreground">{w.destination || "—"}</p>
                  </td>
                  <td className={tdClass}>
                    <StatusBadge value={w.status} />
                    {w.processor && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {w.processor.admin_name}
                        {w.processed_at && ` · ${dateTime(w.processed_at)}`}
                      </p>
                    )}
                  </td>
                  <td className={`${tdClass} whitespace-nowrap text-muted-foreground`}>{dateTime(w.created_at)}</td>
                  <td className={tdClass}>
                    {canProcess && (
                      <div className="flex flex-wrap gap-2">
                        {w.status === "pending" && (
                          <Button size="sm" variant="outline" onClick={() => approve(w)}>Approve</Button>
                        )}
                        {(w.status === "approved" || w.status === "processing") && (
                          <Button size="sm" variant="outline" className="border-neon-green/30 text-neon-green hover:bg-neon-green/10" onClick={() => markPaid(w)}>
                            Mark paid
                          </Button>
                        )}
                        {["pending", "approved", "processing"].includes(w.status) && (
                          <Button size="sm" variant="ghost" className="text-red-400" onClick={() => reject(w)}>Reject</Button>
                        )}
                      </div>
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
