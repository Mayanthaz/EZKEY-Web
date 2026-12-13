"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import {
  ActionDialog,
  PageHeader,
  StatusBadge,
  TableCard,
  TableState,
  tdClass,
  thClass,
  type PendingAction,
} from "@/components/admin/AdminKit";
import { useAdmin } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { adminAction, adminFetch, can } from "@/lib/admin/api";
import { toast } from "sonner";

type CategoryRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  image_url: string | null;
  sort_order: number;
  is_active: boolean;
  listings: number;
  active_listings: number;
};

type Draft = {
  id: string | null;
  name: string;
  slug: string;
  description: string;
  icon: string;
  image_url: string;
  sort_order: string;
  is_active: boolean;
};

const emptyDraft: Draft = {
  id: null,
  name: "",
  slug: "",
  description: "",
  icon: "",
  image_url: "",
  sort_order: "0",
  is_active: true,
};

export default function AdminCategoriesPage() {
  const me = useAdmin();
  const canEdit = can(me, "categories");
  const [rows, setRows] = useState<CategoryRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [action, setAction] = useState<PendingAction | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await adminFetch<{ rows: CategoryRow[] }>("/categories");
      setRows(result.rows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load categories");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const edit = (c: CategoryRow) => {
    setDraftError(null);
    setDraft({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description ?? "",
      icon: c.icon ?? "",
      image_url: c.image_url ?? "",
      sort_order: String(c.sort_order ?? 0),
      is_active: c.is_active,
    });
  };

  const save = async () => {
    if (!draft) return;
    const sortOrder = Number.parseInt(draft.sort_order, 10);
    setSaving(true);
    setDraftError(null);
    try {
      const body = {
        name: draft.name,
        slug: draft.slug.trim() || null,
        description: draft.description || null,
        icon: draft.icon || null,
        image_url: draft.image_url || null,
        sort_order: Number.isFinite(sortOrder) ? sortOrder : 0,
        is_active: draft.is_active,
      };
      if (draft.id) await adminAction(`/categories/${draft.id}`, body, "PUT");
      else await adminAction("/categories", body);
      toast.success(draft.id ? "Category updated" : "Category created");
      setDraft(null);
      await load();
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = (c: CategoryRow) =>
    setAction({
      title: c.is_active ? `Hide "${c.name}" from the marketplace?` : `Show "${c.name}" on the marketplace?`,
      description: c.is_active
        ? `${c.active_listings} active listings stay live but the category is no longer offered.`
        : undefined,
      confirmLabel: c.is_active ? "Deactivate" : "Activate",
      run: () =>
        adminAction(`/categories/${c.id}`, {
          name: c.name,
          slug: c.slug,
          description: c.description,
          icon: c.icon,
          image_url: c.image_url,
          sort_order: c.sort_order,
          is_active: !c.is_active,
        }, "PUT"),
      successMessage: c.is_active ? "Category deactivated" : "Category activated",
    });

  const remove = (c: CategoryRow) =>
    setAction({
      title: `Delete "${c.name}"?`,
      description: "Only categories without listings can be deleted. This cannot be undone.",
      confirmLabel: "Delete",
      destructive: true,
      run: () => adminAction(`/categories/${c.id}`, undefined, "DELETE"),
      successMessage: "Category deleted",
    });

  const field = (key: keyof Draft, label: string, placeholder?: string) => (
    <label className="block space-y-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input
        value={String(draft?.[key] ?? "")}
        placeholder={placeholder}
        onChange={(e) => setDraft((d) => (d ? { ...d, [key]: e.target.value } : d))}
        className="border-white/10 bg-white/[0.03]"
      />
    </label>
  );

  return (
    <>
      <PageHeader title="Categories" description="The categories sellers list products under.">
        {canEdit && (
          <Button onClick={() => { setDraftError(null); setDraft({ ...emptyDraft }); }}>
            <Plus className="h-4 w-4" /> New category
          </Button>
        )}
      </PageHeader>

      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-cyber-border">
              <tr>
                <th className={thClass}>Order</th>
                <th className={thClass}>Category</th>
                <th className={thClass}>Listings</th>
                <th className={thClass}>Status</th>
                <th className={thClass}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyber-border">
              <TableState loading={loading} error={error} empty={!rows?.length} colSpan={5} />
              {rows?.map((c) => (
                <tr key={c.id} className="hover:bg-white/[0.02]">
                  <td className={`${tdClass} text-muted-foreground`}>{c.sort_order}</td>
                  <td className={tdClass}>
                    <p className="font-medium">{c.icon ? `${c.icon} ` : ""}{c.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">/{c.slug}</p>
                    {c.description && <p className="max-w-[24rem] truncate text-xs text-muted-foreground">{c.description}</p>}
                  </td>
                  <td className={`${tdClass} text-muted-foreground`}>{c.active_listings} active / {c.listings}</td>
                  <td className={tdClass}><StatusBadge value={c.is_active ? "active" : "inactive"} /></td>
                  <td className={tdClass}>
                    {canEdit && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => edit(c)}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => toggleActive(c)}>
                          {c.is_active ? "Deactivate" : "Activate"}
                        </Button>
                        {c.listings === 0 && (
                          <Button size="sm" variant="ghost" className="text-red-400" onClick={() => remove(c)}>Delete</Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TableCard>

      <Dialog open={!!draft} onOpenChange={(open) => !open && !saving && setDraft(null)}>
        <DialogContent className="border-cyber-border bg-cyber-card">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit category" : "New category"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("name", "Name", "Steam Keys")}
            {field("slug", "Slug (optional)", "steam-keys")}
            {field("icon", "Icon (optional)", "🎮")}
            {field("sort_order", "Sort order", "0")}
            <div className="sm:col-span-2">{field("image_url", "Image URL (optional)", "https://…")}</div>
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs text-muted-foreground">Description</span>
              <Textarea
                value={draft?.description ?? ""}
                maxLength={500}
                onChange={(e) => setDraft((d) => (d ? { ...d, description: e.target.value } : d))}
                className="border-white/10 bg-white/[0.03]"
              />
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={draft?.is_active ?? true}
                onChange={(e) => setDraft((d) => (d ? { ...d, is_active: e.target.checked } : d))}
              />
              Active (shown on the marketplace)
            </label>
          </div>
          {draftError && (
            <p className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{draftError}</p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
            <Button onClick={save} disabled={saving || !draft?.name.trim()}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ActionDialog action={action} onClose={() => setAction(null)} onDone={load} />
    </>
  );
}
