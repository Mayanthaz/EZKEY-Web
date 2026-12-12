import type { Metadata } from "next";
import { Suspense } from "react";

import { KycResultStatus } from "@/components/seller/KycResultStatus";
import "@/app/dashboard/dashboard.css";

export const metadata: Metadata = {
  title: "Seller KYC Result",
  description: "Review your live Didit seller verification result on EZKEY.",
};

function KycResultFallback() {
  return (
    <div className="mx-auto max-w-2xl sd-panel p-6 text-center">
      <div className="mx-auto h-14 w-14 animate-pulse rounded-2xl bg-neon-purple/10" />
      <div className="mx-auto mt-5 h-7 w-56 animate-pulse rounded sd-bar" />
      <div className="mx-auto mt-3 h-4 w-80 max-w-full animate-pulse rounded sd-bar" />
    </div>
  );
}

export default function SellerKycResultPage() {
  return (
    <div className="sd-soft min-h-screen bg-[var(--sd-ground)] pt-28 pb-20 text-white">
      <section className="section-container">
        <Suspense fallback={<KycResultFallback />}>
          <KycResultStatus />
        </Suspense>
      </section>
    </div>
  );
}
