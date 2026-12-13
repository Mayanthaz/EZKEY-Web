import type { Metadata } from "next";
import { Suspense } from "react";
import PaymentResult from "@/components/checkout/PaymentResult";

export const metadata: Metadata = {
  title: "Payment cancelled",
  robots: { index: false, follow: false },
};

// PayHere sends the buyer here (cancel_url). The page asks the backend for the real order state.
export default function PaymentCancelPage() {
  return (
    <div className="pt-32 pb-20 bg-cyber-dark min-h-screen">
      <div className="section-container">
        <Suspense fallback={<div className="glass-card max-w-lg mx-auto h-72 animate-pulse" />}>
          <PaymentResult mode="cancel" />
        </Suspense>
      </div>
    </div>
  );
}
