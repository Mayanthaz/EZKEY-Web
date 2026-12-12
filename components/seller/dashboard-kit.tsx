"use client";

import { useState, type ReactNode } from "react";
import { ImageOff } from "lucide-react";

/* Shared building blocks for the seller dashboard (styles in app/dashboard/dashboard.css). */

export function money(value: unknown): string {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  const sign = safe < 0 ? "-" : "";
  return `${sign}$${Math.abs(safe).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function shortDate(value: unknown): string {
  if (!value) return "—";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function timeAgo(value: unknown): string {
  if (!value) return "";
  const d = new Date(String(value));
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (Number.isNaN(mins)) return "";
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function PageHeader({
  title,
  subtitle,
  action,
  back,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back}
        <h1 className="sd-title">{title}</h1>
        {subtitle && <p className="sd-subtitle">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

/* ---------------- status pills ---------------- */

const ORDER_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Awaiting payment", tone: "" },
  paid: { label: "To deliver", tone: "sd-pill-warn" },
  processing: { label: "Processing", tone: "sd-pill-info" },
  delivered: { label: "Delivered", tone: "sd-pill-info" },
  completed: { label: "Completed", tone: "sd-pill-good" },
  disputed: { label: "Disputed", tone: "sd-pill-bad" },
  refunded: { label: "Refunded", tone: "" },
  cancelled: { label: "Cancelled", tone: "" },
};

export function OrderStatus({ status }: { status: string }) {
  const s = ORDER_STATUS[status] ?? { label: status || "Unknown", tone: "" };
  return <span className={`sd-pill ${s.tone}`}>{s.label}</span>;
}

const LISTING_STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Live", tone: "sd-pill-good" },
  paused: { label: "Paused", tone: "" },
  draft: { label: "Draft", tone: "" },
  sold_out: { label: "Sold out", tone: "sd-pill-warn" },
  suspended: { label: "Suspended", tone: "sd-pill-bad" },
};

export function ListingStatus({ status }: { status: string }) {
  const s = LISTING_STATUS[status] ?? { label: status || "Unknown", tone: "" };
  return <span className={`sd-pill ${s.tone}`}>{s.label}</span>;
}

const PAYOUT_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Requested", tone: "sd-pill-warn" },
  processing: { label: "Processing", tone: "sd-pill-info" },
  completed: { label: "Paid", tone: "sd-pill-good" },
  rejected: { label: "Rejected", tone: "sd-pill-bad" },
  failed: { label: "Failed", tone: "sd-pill-bad" },
};

export function PayoutStatus({ status }: { status: string }) {
  const s = PAYOUT_STATUS[status] ?? { label: status || "Unknown", tone: "" };
  return <span className={`sd-pill ${s.tone}`}>{s.label}</span>;
}

/* ---------------- money strip ---------------- */

export const MIN_PAYOUT = 10;

export type Financials = {
  availableBalance: number;
  pendingEscrow: number;
  totalEarned: number;
  payouts: any[];
};

/**
 * The seller's money in the order it moves: held in escrow, then available
 * to withdraw, then everything earned so far. Available is the lead figure.
 */
export function MoneyStrip({
  data,
  loading,
  action,
}: {
  data: Financials;
  loading: boolean;
  action?: ReactNode;
}) {
  const available = Number(data.availableBalance) || 0;
  const escrow = Number(data.pendingEscrow) || 0;
  const earned = Number(data.totalEarned) || 0;

  const figure = (value: number, lead = false) =>
    loading ? (
      <span className="sd-bar" style={{ width: lead ? 132 : 96, height: lead ? 32 : 24, marginTop: lead ? 4 : 4 }} />
    ) : (
      <p
        className={`sd-figure ${lead ? "sd-figure-lead" : ""}`}
        style={{ color: value > 0 ? (lead ? "var(--sd-money)" : "var(--sd-text)") : "var(--sd-faint)" }}
      >
        {money(value)}
      </p>
    );

  return (
    <section className="sd-panel sd-strip" aria-label="Your money">
      <div>
        <p className="sd-label">Available to withdraw</p>
        {figure(available, true)}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {action}
          {!loading && available < MIN_PAYOUT && (
            <span className="sd-meta">
              {available > 0
                ? `${money(MIN_PAYOUT - available)} more until you can withdraw`
                : `You can withdraw from ${money(MIN_PAYOUT)}`}
            </span>
          )}
        </div>
      </div>
      <div>
        <p className="sd-label">Held in escrow</p>
        {figure(escrow)}
        <p className="sd-meta mt-2">Released when the buyer confirms the key works</p>
      </div>
      <div>
        <p className="sd-label">Earned all time</p>
        {figure(earned)}
        <p className="sd-meta mt-2">After the 5% EZKEY fee</p>
      </div>
    </section>
  );
}

/* ---------------- count filter ---------------- */

export function CountFilter<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; count: number }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="sd-counts" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="sd-count"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          <span className="sd-label">{o.label}</span>
          <strong>{o.count}</strong>
        </button>
      ))}
    </div>
  );
}

export function SkeletonRows({ rows = 3, height = 48 }: { rows?: number; height?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={`sd-row ${i === 0 ? "sd-row-first" : ""}`} style={{ height }}>
          <span className="sd-bar" style={{ width: "38%", height: 14 }} />
          <span className="sd-bar ml-auto" style={{ width: 64, height: 14 }} />
        </div>
      ))}
    </div>
  );
}

export function Thumb({ src, alt, size = 40 }: { src?: string; alt: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg"
      style={{ background: "var(--sd-raised)", width: size, height: size }}
    >
      {src && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="h-full w-full object-cover" onError={() => setBroken(true)} />
      ) : (
        <ImageOff className="h-4 w-4" style={{ color: "var(--sd-faint)" }} />
      )}
    </div>
  );
}
