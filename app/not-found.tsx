import Link from "next/link";
import { Gamepad2 } from "lucide-react";

export default function NotFound() {
  return (
    <div className="pt-32 pb-20 bg-cyber-dark min-h-screen">
      <div className="section-container max-w-lg text-center">
        <Gamepad2 className="w-16 h-16 text-cyber-border mx-auto mb-6" />
        <h1 className="font-display text-2xl font-bold mb-3">Page not found</h1>
        <p className="text-muted-foreground mb-8">This page doesn&apos;t exist or has moved.</p>
        <Link href="/marketplace" className="btn-neon text-sm">
          <span className="relative z-10">Back to Marketplace</span>
        </Link>
      </div>
    </div>
  );
}
