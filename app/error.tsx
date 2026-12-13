"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

/** Shown when a page crashes, instead of a blank screen. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="pt-32 pb-20 bg-cyber-dark min-h-screen">
      <div className="section-container max-w-lg text-center">
        <AlertTriangle className="w-14 h-14 text-neon-purple mx-auto mb-6" />
        <h1 className="font-display text-2xl font-bold mb-3">Something went wrong</h1>
        <p className="text-muted-foreground mb-8">
          This page hit an unexpected problem. Your orders and balance are safe. Try again, or go back
          to the marketplace.
          {error.digest && <span className="block mt-2 text-xs">Reference: {error.digest}</span>}
        </p>
        <div className="flex justify-center gap-3">
          <button type="button" onClick={reset} className="btn-neon text-sm">
            <span className="relative z-10">Try again</span>
          </button>
          <Link href="/marketplace" className="rounded-lg border border-cyber-border px-4 py-2 text-sm hover:border-neon-purple/50">
            Marketplace
          </Link>
        </div>
      </div>
    </div>
  );
}
