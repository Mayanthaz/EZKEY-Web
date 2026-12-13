"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Pencil } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BILLING_FIELDS, type Billing, type BillingErrors } from "@/components/checkout/payhere";

/**
 * PayHere billing details. When details were saved from an earlier payment they are shown as one
 * line with an Edit button; the full form opens only if the buyer edits or a field is rejected.
 */
export function BillingFields({
  billing,
  setBilling,
  errors,
  saved,
  idPrefix = "",
  compact = false,
}: {
  billing: Billing;
  setBilling: Dispatch<SetStateAction<Billing>>;
  errors: BillingErrors;
  saved: boolean;
  idPrefix?: string;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const hasErrors = Object.values(errors).some(Boolean);

  if (saved && !editing && !hasErrors) {
    return (
      <div className="flex items-start justify-between gap-3 rounded-lg border border-cyber-border bg-cyber-surface/40 p-3 text-sm">
        <div className="min-w-0">
          <p className="font-medium">
            {billing.first_name} {billing.last_name}
          </p>
          <p className="truncate text-muted-foreground">
            {billing.phone} · {billing.address}, {billing.city}, {billing.country}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="inline-flex shrink-0 items-center gap-1 text-xs text-neon-blue hover:underline"
        >
          <Pencil className="h-3 w-3" /> Edit
        </button>
      </div>
    );
  }

  return (
    <div className={compact ? "grid grid-cols-2 gap-3" : "grid grid-cols-2 gap-4"}>
      {BILLING_FIELDS.map((f) => (
        <div key={f.key} className={f.half ? "col-span-2 sm:col-span-1" : "col-span-2"}>
          <Label htmlFor={`${idPrefix}${f.key}`}>{f.label}</Label>
          <Input
            id={`${idPrefix}${f.key}`}
            name={f.key}
            autoComplete={f.autoComplete}
            required
            maxLength={f.key === "address" ? 100 : 50}
            value={billing[f.key]}
            onChange={(e) => setBilling((b) => ({ ...b, [f.key]: e.target.value }))}
            aria-invalid={errors[f.key] ? true : undefined}
            className="mt-1.5"
          />
          {errors[f.key] && <p className="text-xs text-red-400 mt-1">{errors[f.key]}</p>}
        </div>
      ))}
    </div>
  );
}
