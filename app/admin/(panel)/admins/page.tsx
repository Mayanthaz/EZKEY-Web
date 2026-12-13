"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  InlineSelect,
  PageHeader,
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { adminAction, adminFetch, can, dateTime, roleLabel } from "@/lib/admin/api";

type AdminRow = {
  id: string;
  admin_name: string;
  email: string;
  phone: string | null;
  role: string;
  status: string;
  last_login_at: string | null;
  created_at: string;
  open_disputes: number;
};

const ROLES = ["super_admin", "moderator", "finance", "support"];
const STATUSES = ["active", "suspended", "disabled"];

const ROLE_HELP: Record<string, string> = {
  super_admin: "Everything, including managing admins",
  moderator: "Users, seller KYC, listings, categories, reports",
  finance: "Withdrawals and disputes",
  support: "Disputes and reports",
};

export default function AdminAdminsPage() {
  const me = useAdmin();
  const canManage = can(me, "admins");
  const [rows, setRows] = useState<AdminRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ email: "", admin_name: "", phone: "", role: "moderator" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows((await adminFetch<{ rows: AdminRow[] }>("/admins")).rows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load admins");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = async (a: AdminRow, patch: { role?: string; status?: string }) => {
    const what = patch.role ? `role to ${roleLabel(patch.role)}` : `status to ${patch.status}`;
    if (!window.confirm(`Change ${a.admin_name}'s ${what}?`)) return;
    try {
      await adminAction("/admins", { email: a.email, ...patch });
      toast.success(`${a.admin_name} updated`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
    await load();
  };

  const add = async () => {
    setSaving(true);
    setFormError(null);
    try {
      await adminAction("/admins", {
        email: form.email.trim(),
        admin_name: form.admin_name.trim() || null,
        phone: form.phone.trim() || null,
        role: form.role,
        status: "active",
      });
      toast.success("Admin added");
      setAdding(false);
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Could not add admin");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Admins" description="Who can sign in to this panel, and what each role may change.">
        {canManage && (
          <Button
            onClick={() => {
              setForm({ email: "", admin_name: "", phone: "", role: "moderator" });
              setFormError(null);
              setAdding(true);
            }}
          >
            <Plus className="h-4 w-4" /> Add admin
          </Button>
        )}
      </PageHeader>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ROLES.map((r) => (
          <div key={r} className="glass-card p-4 text-sm">
            <StatusBadge value={r} />
            <p className="mt-2 text-xs text-muted-foreground">{ROLE_HELP[r]}</p>
          </div>
        ))}
      </div>

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Admin</th>
                <th className={thClass}>Role</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Last login</th>
                <th className={thClass}>Open disputes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!rows?.length} colSpan={5} />
              {rows?.map((a) => {
                const isSelf = a.id === me.id;
                const editable = canManage && !isSelf;
                return (
                  <tr key={a.id} className="hover:bg-white/[0.02]">
                    <td className={tdClass}>
                      <p className="font-medium">{a.admin_name}{isSelf && " (you)"}</p>
                      <p className="break-all text-xs text-muted-foreground">{a.email}</p>
                      {a.phone && <p className="text-xs text-muted-foreground">{a.phone}</p>}
                    </td>
                    <td className={tdClass}>
                      {editable ? (
                        <InlineSelect label={`Role of ${a.admin_name}`} value={a.role} options={ROLES} onChange={(role) => role !== a.role && update(a, { role })} />
                      ) : (
                        <StatusBadge value={a.role} />
                      )}
                    </td>
                    <td className={tdClass}>
                      {editable ? (
                        <InlineSelect label={`Status of ${a.admin_name}`} value={a.status} options={STATUSES} onChange={(status) => status !== a.status && update(a, { status })} />
                      ) : (
                        <StatusBadge value={a.status} />
                      )}
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-muted-foreground`}>{dateTime(a.last_login_at)}</td>
                    <td className={`${tdClass} text-muted-foreground`}>{a.open_disputes}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </TableCard>

      <Dialog open={adding} onOpenChange={(open) => !open && !saving && setAdding(false)}>
        <DialogContent className="border-cyber-border bg-cyber-card">
          <DialogHeader>
            <DialogTitle>Add an admin</DialogTitle>
            <DialogDescription>
              The person needs an EZKEY account first (normal sign-up). They then sign in at /admin/login with the
              same email and password.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input placeholder="Email of their EZKEY account" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="border-white/10 bg-white/[0.03]" />
            <Input placeholder="Admin name (optional)" value={form.admin_name} onChange={(e) => setForm({ ...form, admin_name: e.target.value })} className="border-white/10 bg-white/[0.03]" />
            <Input placeholder="Phone (optional)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="border-white/10 bg-white/[0.03]" />
            <div className="flex items-center gap-3">
              <InlineSelect label="Role" value={form.role} options={ROLES} onChange={(role) => setForm({ ...form, role })} />
              <span className="text-xs text-muted-foreground">{ROLE_HELP[form.role]}</span>
            </div>
          </div>
          {formError && (
            <p className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{formError}</p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAdding(false)} disabled={saving}>Cancel</Button>
            <Button onClick={add} disabled={saving || !form.email.trim()}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Add admin
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
