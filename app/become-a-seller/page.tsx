import type { Metadata } from "next";
import Link from "next/link";
import { Check, ChevronDown, Headphones } from "lucide-react";
import { BecomeSellerWizard } from "@/components/seller/BecomeSellerWizard";
import "@/app/dashboard/dashboard.css";
import { SellerAccessRedirect } from "@/components/seller/SellerAccessRedirect";

export const metadata: Metadata = {
  title: "Merchant Application & KYC Verification | EZKEY Marketplace",
  description:
    "Apply to become a verified EZKEY seller. Fill your merchant profile, connect payouts, and verify identity with Didit biometric scanning.",
};

const requiredDocuments = [
  { title: "A government ID", desc: "National ID (NIC), driver's license or passport." },
  { title: "A camera", desc: "Phone or webcam for a short selfie video." },
  { title: "A payout account", desc: "Local bank account, PayPal or Stripe in your name." },
  { title: "Legitimate stock", desc: "Keys, licenses or accounts you obtained legally." },
];

const reviewStages = [
  { label: "Fill in this form", time: "About 5 min" },
  { label: "Didit identity check", time: "1 to 5 min" },
  { label: "EZKEY admin review", time: "Usually same day" },
  { label: "Seller dashboard unlocks", time: "On approval" },
];

const faqs = [
  {
    q: "How fast is seller verification approved?",
    a: "Didit performs automated real-time biometric and document checks. Most applications complete within 2 to 5 minutes.",
  },
  {
    q: "Do I need a registered company to sell?",
    a: "No. Individual sellers are fully supported. Choose ‘Individual’ under ‘Selling as’ in the first step.",
  },
  {
    q: "How does the key vault inventory work?",
    a: "Once approved, you can batch-upload encrypted keys to your inventory vault. When a buyer completes payment, keys are delivered instantly without manual intervention.",
  },
  {
    q: "When are sales funds released from escrow?",
    a: "Escrow funds are released to your seller balance once the buyer confirms key activation or after the auto-completion window (usually 24 hours).",
  },
];

export default function BecomeSellerPage() {
  return (
    <div className="sd-soft min-h-screen bg-[var(--sd-ground)] pt-24 pb-24 text-white">
      <SellerAccessRedirect />
      <div className="section-container mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-muted-foreground">
          <Link href="/" className="hover:text-foreground transition-colors">
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-foreground">Become a seller</span>
        </nav>

        <header className="mt-4 max-w-2xl">
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Become a seller on EZKEY
          </h1>
          <p className="mt-3 text-base leading-relaxed text-muted-foreground">
            Three short steps, then a quick identity check with Didit. Once an admin approves you,
            your seller dashboard and key vault unlock.
          </p>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
            {["No listing fees", "Escrow-protected payouts", "Automatic key delivery"].map((item) => (
              <li key={item} className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-neon-green" />
                {item}
              </li>
            ))}
          </ul>
        </header>

        {/* Form + side panel */}
        <div className="mt-10 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            <BecomeSellerWizard />
          </div>

          <aside className="space-y-8 rounded-2xl bg-white/[0.02] p-6 lg:sticky lg:top-28">
            <section>
              <h2 className="text-sm font-semibold text-foreground">Before you start</h2>
              <ul className="mt-4 space-y-4">
                {requiredDocuments.map((doc) => (
                  <li key={doc.title} className="flex items-start gap-3">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div>
                      <p className="text-sm font-medium text-foreground">{doc.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{doc.desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-foreground">How long it takes</h2>
              <dl className="mt-4 space-y-3">
                {reviewStages.map((stage) => (
                  <div key={stage.label} className="flex items-baseline justify-between gap-3 text-sm">
                    <dt className="text-muted-foreground">{stage.label}</dt>
                    <dd className="shrink-0 text-right text-foreground">{stage.time}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <Link
              href="/contact"
              className="flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <Headphones className="h-4 w-4" />
              Need help? <span className="font-medium text-neon-purple">Contact support</span>
            </Link>
          </aside>
        </div>

        {/* FAQ */}
        <section className="mt-20 max-w-3xl">
          <h2 className="font-display text-xl font-semibold text-foreground">Seller questions</h2>
          <div className="mt-5 divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08]">
            {faqs.map((faq) => (
              <details key={faq.q} className="group px-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
                  {faq.q}
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-4 text-sm leading-relaxed text-muted-foreground">{faq.a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}