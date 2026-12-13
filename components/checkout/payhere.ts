"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// The backend decides where the form goes; refuse anything that is not PayHere.
const PAYHERE_ORIGINS = ["https://sandbox.payhere.lk", "https://www.payhere.lk"];

/** Billing details PayHere requires for every payment. */
export type Billing = {
  first_name: string;
  last_name: string;
  phone: string;
  address: string;
  city: string;
  country: string;
};

export type BillingErrors = Partial<Record<keyof Billing, string>>;

/** Signed form returned by the backend (checkout or top-up). */
export type PayHereForm = {
  action: string;
  fields: Record<string, string>;
};

export const BILLING_FIELDS: {
  key: keyof Billing;
  label: string;
  autoComplete: string;
  half?: boolean;
}[] = [
  { key: "first_name", label: "First name", autoComplete: "given-name", half: true },
  { key: "last_name", label: "Last name", autoComplete: "family-name", half: true },
  { key: "phone", label: "Mobile number", autoComplete: "tel" },
  { key: "address", label: "Address", autoComplete: "street-address" },
  { key: "city", label: "City", autoComplete: "address-level2", half: true },
  { key: "country", label: "Country", autoComplete: "country-name", half: true },
];

export const isBillingComplete = (b: Billing) =>
  BILLING_FIELDS.every((f) => b[f.key].trim() !== "");

/**
 * Billing state. Loads the details the buyer last paid with (saved by the backend when a PayHere
 * payment starts, table buyer_billing_details); otherwise pre-fills the name from the account.
 * `saved` is true when complete saved details were loaded, so the form can stay collapsed.
 */
export function useBilling() {
  const [billing, setBilling] = useState<Billing>({
    first_name: "",
    last_name: "",
    phone: "",
    address: "",
    city: "",
    country: "Sri Lanka",
  });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user || cancelled) return;

      const { data: row } = await supabase
        .from("buyer_billing_details")
        .select("first_name,last_name,phone,address,city,country")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      if (row) {
        const stored: Billing = {
          first_name: row.first_name ?? "",
          last_name: row.last_name ?? "",
          phone: row.phone ?? "",
          address: row.address ?? "",
          city: row.city ?? "",
          country: row.country ?? "Sri Lanka",
        };
        setBilling(stored);
        setSaved(isBillingComplete(stored));
        return;
      }

      const meta = user.user_metadata ?? {};
      const full: string = meta.full_name || meta.display_name || "";
      const [first, ...rest] = full.trim().split(/\s+/);
      if (first) {
        setBilling((b) => ({
          ...b,
          first_name: b.first_name || first,
          last_name: b.last_name || rest.join(" "),
        }));
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return [billing, setBilling, saved] as const;
}

/** Field errors from the backend's VALIDATION_ERROR details. */
export function billingErrors(details: unknown): BillingErrors {
  const out: BillingErrors = {};
  if (details && typeof details === "object") {
    for (const [k, v] of Object.entries(details as Record<string, string[]>)) {
      out[k as keyof Billing] = Array.isArray(v) ? v[0] : undefined;
    }
  }
  return out;
}

/** Posts the signed PayHere form as a top-level navigation. */
export function submitToPayHere({ action, fields }: PayHereForm) {
  const url = new URL(action);
  if (!PAYHERE_ORIGINS.includes(url.origin)) {
    throw new Error("Unexpected payment address");
  }
  const form = document.createElement("form");
  form.method = "POST";
  form.action = url.toString();
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}
