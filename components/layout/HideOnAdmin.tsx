"use client";

import { usePathname } from "next/navigation";

const startsWithAny = (pathname: string, prefixes: string[]) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/**
 * Renders its children everywhere except under /admin, so the admin panel
 * gets its own chrome instead of the public Navbar / Footer / chatbot.
 * `alsoHideOn` adds more path prefixes (e.g. the dashboards, which are
 * work screens and do not need the marketing footer).
 */
export default function HideOnAdmin({
  children,
  alsoHideOn = [],
}: {
  children: React.ReactNode;
  alsoHideOn?: string[];
}) {
  const pathname = usePathname() ?? "";
  if (startsWithAny(pathname, ["/admin", ...alsoHideOn])) return null;
  return <>{children}</>;
}
