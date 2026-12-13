"use client";

import { useCallback, useState } from "react";
import { Copy, Check } from "lucide-react";
import { toast } from "sonner";
import {
  FilterSelect,
  PageHeader,
  Pagination,
  SearchBox,
  StatusBadge,
  TableCard,
  TableState,
  tdClass,
  thClass,
} from "@/components/admin/AdminKit";
import { dateTime, money, useAdminList } from "@/lib/admin/api";

type PaymentRow = {
  kind: "order" | "wallet_top_up" | "balance_top_up";
  id: string;
  reference: string | null;
  internal_ref: string | null;
  amount: number;
  currency: string;
  method: string | null;
  gateway: string | null;
  status: string;
  paid_at: string | null;
  created_at: string;
  username: string | null;
  email: string | null;
  item: string | null;
};

const KINDS = ["order", "wallet_top_up", "balance_top_up"];
const STATUSES = ["pending", "succeeded", "credited", "failed", "refunded", "cancelled", "expired"];
const KIND_LABEL: Record<PaymentRow["kind"], string> = {
  order: "Order payment",
  wallet_top_up: "Top-up (PayHere)",
  balance_top_up: "Top-up (simulated)",
};

function CopyRef({ value }: { value: string | null }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="text-muted-foreground">—</span>;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Reference copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy");
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      title="Copy reference"
      className="group inline-flex max-w-[16rem] items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-xs hover:border-neon-purple/40"
    >
      <span className="truncate">{value}</span>
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-neon-green" />
      ) : (
        <Copy className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-foreground" />
      )}
    </button>
  );
}

/**
 * Every payment reference in one place: order payments (gateway transaction id + order
 * number) and wallet top-ups. Admins copy a reference to match it with PayHere or a
 * buyer's receipt.
 */
export default function AdminPaymentsPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const { data, loading, error } = useAdminList<PaymentRow>("/payments", { page, q, kind, status });

  const onSearch = useCallback((value: string) => {
    setQ(value);
    setPage(1);
  }, []);

  return (
    <>
      <PageHeader
        title="Payments"
        description="Payment references for orders and wallet top-ups. Click a reference to copy it."
      />
      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchBox placeholder="Search reference, order or user…" onSearch={onSearch} />
        <FilterSelect label="types" value={kind} onChange={(v) => { setKind(v); setPage(1); }} options={KINDS} />
        <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />
      </div>

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Type</th>
                <th className={thClass}>Payment reference</th>
                <th className={thClass}>Order / internal ref</th>
                <th className={thClass}>User</th>
                <th className={thClass}>Amount</th>
                <th className={thClass}>Method</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!data?.rows.length} colSpan={8} />
              {data?.rows.map((p) => (
                <tr key={`${p.kind}-${p.id}`} className="hover:bg-white/[0.02]">
                  <td className={tdClass}>
                    <p className="font-medium">{KIND_LABEL[p.kind] ?? p.kind}</p>
                    {p.item && <p className="max-w-[14rem] truncate text-xs text-muted-foreground">{p.item}</p>}
                  </td>
                  <td className={tdClass}><CopyRef value={p.reference} /></td>
                  <td className={tdClass}><CopyRef value={p.internal_ref} /></td>
                  <td className={tdClass}>
                    @{p.username ?? "unknown"}
                    {p.email && <p className="text-xs text-muted-foreground">{p.email}</p>}
                  </td>
                  <td className={tdClass}>{money(p.amount)}</td>
                  <td className={tdClass}>
                    <span className="capitalize">{(p.method ?? "—").replace(/_/g, " ")}</span>
                    {p.gateway && <p className="text-xs text-muted-foreground">{p.gateway}</p>}
                  </td>
                  <td className={tdClass}><StatusBadge value={p.status} /></td>
                  <td className={tdClass}>
                    {dateTime(p.paid_at ?? p.created_at)}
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
