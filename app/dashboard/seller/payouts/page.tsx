"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { RequestPayoutDialog } from "@/components/seller/RequestPayoutDialog";
import {
  type Financials,
  MIN_PAYOUT,
  MoneyStrip,
  PageHeader,
  PayoutStatus,
  SkeletonRows,
  money,
  shortDate,
} from "@/components/seller/dashboard-kit";

const METHOD_LABEL: Record<string, string> = {
  stripe: "Stripe",
  paypal: "PayPal",
  bank_transfer: "Local bank transfer",
};

export default function PayoutsPage() {
  const [financials, setFinancials] = useState<Financials>({
    availableBalance: 0,
    pendingEscrow: 0,
    totalEarned: 0,
    payouts: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const fetchPayouts = async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const res = await fetch("/api/seller/payouts");
      const data = await res.json();
      if (res.ok) {
        setFinancials({
          availableBalance: Number(data.availableBalance) || 0,
          pendingEscrow: Number(data.pendingEscrow) || 0,
          totalEarned: Number(data.totalEarned) || 0,
          payouts: data.payouts || [],
        });
      } else {
        setLoadError(true);
        toast.error(data.error || "Couldn't load your balances");
      }
    } catch {
      setLoadError(true);
      toast.error("Couldn't reach the server to load your balances");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPayouts();
  }, []);

  const canWithdraw = !isLoading && financials.availableBalance >= MIN_PAYOUT;
  const payouts = [...financials.payouts].sort(
    (a, b) => +new Date(b.created_at) - +new Date(a.created_at)
  );
  const inFlight = payouts.filter((p) => p.status === "pending" || p.status === "processing");
  const inFlightTotal = inFlight.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  return (
    <>
      <PageHeader
        title="Payouts"
        subtitle={
          isLoading
            ? "Loading your balances…"
            : inFlight.length > 0
            ? `${money(inFlightTotal)} is on its way to you.`
            : canWithdraw
            ? `${money(financials.availableBalance)} is ready to withdraw.`
            : "Money from completed orders lands here, after the 5% EZKEY fee."
        }
        action={
          <button
            type="button"
            className="sd-btn-primary"
            onClick={() => setIsDialogOpen(true)}
            disabled={!canWithdraw}
            title={canWithdraw ? undefined : `You can withdraw once you have ${money(MIN_PAYOUT)}`}
          >
            Request payout
          </button>
        }
      />

      <MoneyStrip data={financials} loading={isLoading} />

      <section className="sd-panel overflow-hidden" aria-labelledby="history-title">
        <div className="sd-panel-head">
          <h2 id="history-title" className="sd-panel-title">
            Payout history
          </h2>
          <span className="sd-panel-meta">Minimum payout {money(MIN_PAYOUT)}</span>
        </div>
        {isLoading ? (
          <SkeletonRows rows={3} />
        ) : loadError ? (
          <p className="sd-empty pt-0">
            Couldn&apos;t load your payouts.{" "}
            <button type="button" className="underline" onClick={fetchPayouts}>
              Try again
            </button>
          </p>
        ) : payouts.length === 0 ? (
          <p className="sd-empty pt-0">
            You haven&apos;t requested a payout yet. Each request shows here with its status
            until the money reaches you.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Requested</th>
                  <th>Method</th>
                  <th className="hidden sm:table-cell">To</th>
                  <th>Status</th>
                  <th className="r">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.id}>
                    <td className="num whitespace-nowrap">{shortDate(p.created_at)}</td>
                    <td>{METHOD_LABEL[p.method] || p.method || "—"}</td>
                    <td
                      className="hidden max-w-[220px] truncate sm:table-cell"
                      style={{ color: "var(--sd-muted)" }}
                    >
                      {p.destination || "—"}
                    </td>
                    <td>
                      <PayoutStatus status={p.status} />
                    </td>
                    <td className="r num">{money(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <RequestPayoutDialog
        isOpen={isDialogOpen}
        availableBalance={financials.availableBalance}
        onClose={() => setIsDialogOpen(false)}
        onPayoutRequested={() => fetchPayouts()}
      />
    </>
  );
}
