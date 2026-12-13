"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Settings,
  MessageSquare,
  Key,
  ChevronLeft,
  ChevronRight,
  ShoppingCart,
  ShoppingBag,
  Wallet,
  Package,
  Scale,
} from "lucide-react";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const buyerLinks = [
  { href: "/dashboard/buyer", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/buyer/orders", label: "My orders", icon: ShoppingCart },
  { href: "/dashboard/buyer/keys", label: "My keys", icon: Key },
  { href: "/dashboard/buyer/disputes", label: "Disputes", icon: Scale },
  { href: "/dashboard/buyer/messages", label: "Messages", icon: MessageSquare },
  { href: "/dashboard/buyer/settings", label: "Settings", icon: Settings },
];

const sellerLinks = [
  { href: "/dashboard/seller", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/seller/listings", label: "Listings", icon: ShoppingBag },
  { href: "/dashboard/seller/orders", label: "Orders", icon: Package },
  { href: "/dashboard/seller/disputes", label: "Disputes", icon: Scale },
  { href: "/dashboard/seller/messages", label: "Messages", icon: MessageSquare },
  { href: "/dashboard/seller/payouts", label: "Payouts", icon: Wallet },
  { href: "/dashboard/seller/settings", label: "Settings", icon: Settings },
];

/** A nav item is active on its own page and, except for the overview, on its sub-pages. */
function isActiveLink(pathname: string, href: string) {
  const isRoot = href === "/dashboard/seller" || href === "/dashboard/buyer";
  return isRoot ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const [collapsed, setCollapsed] = useState(false);

  const isSellerRoute = pathname.startsWith("/dashboard/seller");
  const navLinks = isSellerRoute ? sellerLinks : buyerLinks;

  return (
    <div className="sd sd-soft ez-soft flex min-h-screen pt-16 lg:pt-[4.5rem]">
      {/* Sidebar: on the page ground, divided by one rule */}
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r lg:flex",
          collapsed ? "w-[4.5rem]" : "w-[232px]"
        )}
        style={{ borderColor: "var(--sd-edge)", transition: "width 200ms ease" }}
      >
        {/* Selling / buying switch */}
        <div className={cn("px-3 pb-3 pt-5", collapsed && "px-2")}>
          {!collapsed && <p className="sd-meta mb-2 px-2">Dashboard</p>}
          <div
            className={cn("flex gap-1 rounded-full p-1", collapsed && "flex-col rounded-2xl")}
            style={{ background: "var(--sd-surface)" }}
          >
            {[
              { href: "/dashboard/seller", label: "Selling", on: isSellerRoute, icon: ShoppingBag },
              { href: "/dashboard/buyer", label: "Buying", on: !isSellerRoute, icon: ShoppingCart },
            ].map((opt) => (
              <Tooltip key={opt.href}>
                <TooltipTrigger asChild>
                  <Link
                    href={opt.href}
                    aria-current={opt.on ? "page" : undefined}
                    className="flex flex-1 items-center justify-center gap-2 rounded-full py-1.5 text-[13px] font-medium transition-colors"
                    style={{
                      background: opt.on ? "var(--sd-raised)" : "transparent",
                      color: opt.on ? "var(--sd-text)" : "var(--sd-faint)",
                    }}
                  >
                    {collapsed ? <opt.icon className="h-4 w-4" /> : opt.label}
                  </Link>
                </TooltipTrigger>
                {collapsed && <TooltipContent side="right">{opt.label}</TooltipContent>}
              </Tooltip>
            ))}
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 space-y-0.5 px-3" aria-label="Dashboard">
          {navLinks.map((link) => {
            const active = isActiveLink(pathname, link.href);
            return (
              <Tooltip key={link.href}>
                <TooltipTrigger asChild>
                  <Link
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors hover:text-white",
                      collapsed && "justify-center px-0"
                    )}
                    style={{
                      background: active ? "var(--sd-surface)" : undefined,
                      color: active ? "var(--sd-text)" : "var(--sd-muted)",
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    <link.icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    {!collapsed && link.label}
                  </Link>
                </TooltipTrigger>
                {collapsed && <TooltipContent side="right">{link.label}</TooltipContent>}
              </Tooltip>
            );
          })}
        </nav>

        <div className="border-t p-3" style={{ borderColor: "var(--sd-edge)" }}>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className={cn(
              "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-[13px] transition-colors hover:text-white",
              collapsed && "justify-center px-0"
            )}
            style={{ color: "var(--sd-faint)" }}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                Collapse
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="min-w-0 flex-1">
        {/* Phone and tablet: one row of destinations that scrolls inside itself */}
        <nav
          className="flex items-center gap-1 overflow-x-auto border-b px-4 py-2 lg:hidden"
          style={{ borderColor: "var(--sd-edge)", scrollbarWidth: "none" }}
          aria-label="Dashboard"
        >
          {navLinks.map((link) => {
            const active = isActiveLink(pathname, link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className="flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] transition-colors"
                style={{
                  background: active ? "var(--sd-surface)" : "transparent",
                  color: active ? "var(--sd-text)" : "var(--sd-muted)",
                  fontWeight: active ? 500 : 400,
                }}
              >
                {link.label}
              </Link>
            );
          })}
          <Link
            href={isSellerRoute ? "/dashboard/buyer" : "/dashboard/seller"}
            className="ml-auto flex h-9 shrink-0 items-center px-3 text-[13px]"
            style={{ color: "var(--sd-faint)" }}
          >
            {isSellerRoute ? "Buying" : "Selling"}
          </Link>
        </nav>

        {/* Bottom padding keeps the last rows clear of the floating help button */}
        <div className="mx-auto w-full max-w-[1200px] space-y-6 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pt-8">
          {children}
        </div>
      </main>
    </div>
  );
}