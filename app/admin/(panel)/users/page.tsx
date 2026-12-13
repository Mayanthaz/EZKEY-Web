"use client";

import { useCallback, useState } from "react";
import {
  ActionDialog,
  FilterSelect,
  InlineSelect,
  PageHeader,
  Pagination,
  SearchBox,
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

type UserRow = {
  id: string;
  username: string;
  display_name: string | null;
  email: string | null;
  phone: string | null;
  role: "buyer" | "seller";
  status: "active" | "suspended" | "banned";
  balance: number;
  is_verified: boolean;
  total_sales: number;
  total_purchases: number;
  created_at: string;
  is_admin: boolean;
  listings: number;
  open_reports: number;
};

const ROLES = ["buyer", "seller"];
const STATUSES = ["active", "suspended", "banned"];

export default function AdminUsersPage() {
  const me = useAdmin();
  const canEdit = can(me, "users");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const { data, loading, error, reload } = useAdminList<UserRow>("/users", { page, q, role, status });
  const [action, setAction] = useState<PendingAction | null>(null);

  const onSearch = useCallback((value: string) => {
    setQ(value);
    setPage(1);
  }, []);

  const changeRole = (u: UserRow, next: string) =>
    setAction({
      title: `Make @${u.username} a ${next}?`,
      description:
        next === "buyer"
          ? "Their active listings will be paused and they lose access to the seller dashboard."
          : "They get seller access without a KYC check. Prefer approving their KYC application instead.",
      confirmLabel: `Make ${next}`,
      run: () => adminAction(`/users/${u.id}`, { role: next }, "PATCH"),
      successMessage: `@${u.username} is now a ${next}`,
    });

  const toggleVerified = (u: UserRow) =>
    setAction({
      title: u.is_verified ? `Remove the verified badge from @${u.username}?` : `Mark @${u.username} as verified?`,
      confirmLabel: u.is_verified ? "Remove badge" : "Mark verified",
      run: () => adminAction(`/users/${u.id}`, { is_verified: !u.is_verified }, "PATCH"),
      successMessage: "Verification badge updated",
    });

  const setAccountStatus = (u: UserRow, next: "active" | "suspended" | "banned") =>
    setAction({
      title:
        next === "active" ? `Reactivate @${u.username}?` : next === "suspended" ? `Suspend @${u.username}?` : `Ban @${u.username}?`,
      description:
        next === "suspended"
          ? "They can't sell while suspended, and their active listings are paused. You can reactivate them later."
          : next === "banned"
            ? "Their listings are removed and they lose seller access. Use this for fraud or repeated abuse."
            : "They can use their account again. Paused listings stay paused until the seller turns them back on.",
      confirmLabel: next === "active" ? "Reactivate" : next === "suspended" ? "Suspend" : "Ban",
      destructive: next !== "active",
      note: next === "active" ? "optional" : "required",
      run: (note) => adminAction(`/users/${u.id}/status`, { status: next, reason: note || null }),
      successMessage: `@${u.username} is now ${next}`,
    });

  return (
    <>
      <PageHeader
        title="Buyers & Sellers"
        description={
          canEdit
            ? "Suspend or ban accounts, change seller access and the verified badge. Every change is logged."
            : "Read-only for your admin role."
        }
      />
      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchBox placeholder="Search username, name or email…" onSearch={onSearch} />
        <FilterSelect label="roles" value={role} onChange={(v) => { setRole(v); setPage(1); }} options={ROLES} />
        <FilterSelect label="statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} />
      </div>

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>User</th>
                <th className={thClass}>Role</th>
                <th className={thClass}>Account</th>
                <th className={thClass}>Balance</th>
                <th className={thClass}>Activity</th>
                <th className={thClass}>Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!data?.rows.length} colSpan={6} />
              {data?.rows.map((u) => {
                const isSelf = u.id === me.id;
                return (
                  <tr key={u.id} className="hover:bg-white/[0.02]">
                    <td className={tdClass}>
                      <p className="font-medium">
                        {u.display_name || u.username}
                        {u.is_admin && <span className="ml-2"><StatusBadge value="admin" /></span>}
                      </p>
                      <p className="text-xs text-muted-foreground">@{u.username}{isSelf && " (you)"}</p>
                      <p className="break-all text-xs text-muted-foreground/80">{u.email ?? "No email"}</p>
                    </td>
                    <td className={tdClass}>
                      <div className="flex flex-col items-start gap-2">
                        {canEdit && !isSelf ? (
                          <InlineSelect
                            label={`Role for ${u.username}`}
                            value={u.role}
                            options={ROLES}
                            onChange={(next) => next !== u.role && changeRole(u, next)}
                          />
                        ) : (
                          <StatusBadge value={u.role} />
                        )}
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => toggleVerified(u)}
                          className="text-xs text-muted-foreground underline-offset-2 hover:underline disabled:no-underline"
                        >
                          {u.is_verified ? "✓ Verified" : "Not verified"}
                        </button>
                      </div>
                    </td>
                    <td className={tdClass}>
                      <div className="flex flex-col items-start gap-2">
                        <StatusBadge value={u.status} />
                        {canEdit && !isSelf && (
                          <div className="flex gap-1">
                            {u.status !== "active" && (
                              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAccountStatus(u, "active")}>
                                Reactivate
                              </Button>
                            )}
                            {u.status === "active" && (
                              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAccountStatus(u, "suspended")}>
                                Suspend
                              </Button>
                            )}
                            {u.status !== "banned" && (
                              <Button size="sm" variant="ghost" className="h-7 text-xs text-red-400" onClick={() => setAccountStatus(u, "banned")}>
                                Ban
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className={tdClass}>{money(u.balance)}</td>
                    <td className={`${tdClass} text-xs text-muted-foreground`}>
                      <p>{u.total_sales} sales · {u.total_purchases} purchases</p>
                      <p>{u.listings} listings</p>
                      {u.open_reports > 0 && <p className="text-red-400">{u.open_reports} open reports</p>}
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-muted-foreground`}>{dateTime(u.created_at)}</td>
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
