import type { Metadata } from "next";
import { Suspense } from "react";
import TopUpResult from "@/components/checkout/TopUpResult";

export const metadata: Metadata = {
  title: "Add funds",
  robots: { index: false, follow: false },
};

// PayHere sends the buyer here after "Add funds" (return_url and cancel_url).
export default function TopUpReturnPage() {
  return (
    <div className="pt-32 pb-20 bg-cyber-dark min-h-screen">
      <div className="section-container">
        <Suspense fallback={<div className="glass-card max-w-lg mx-auto h-72 animate-pulse" />}>
          <TopUpResult />
        </Suspense>
      </div>
    </div>
  );
}
