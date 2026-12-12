import { Suspense } from "react";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import "./dashboard.css";

function DashboardLayoutFallback() {
  return (
    <div className="sd sd-soft ez-soft flex min-h-screen pt-16 lg:pt-[4.5rem]">
      <div className="hidden w-[232px] border-r lg:block" style={{ borderColor: "var(--sd-edge)" }} />
      <main className="flex-1 space-y-6 px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
        <span className="sd-bar block" style={{ width: 160, height: 32 }} />
        <div className="sd-panel" style={{ height: 140 }} />
      </main>
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<DashboardLayoutFallback />}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}
