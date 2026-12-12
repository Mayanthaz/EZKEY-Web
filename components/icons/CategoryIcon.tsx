import type { ReactNode, SVGProps } from "react";

/*
 * EZKEY category icons. Line icons in the current text colour, each with one
 * detail in the EZKEY green. Drawn on a 24x24 grid; size them with `size`.
 */

const GREEN = "#22C55E";

const PATHS: Record<string, ReactNode> = {
  // A license-key card with a row of code segments; the last segment is green.
  "digital-keys": (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M7 12h1.5M10.5 12H12M14.5 12H16" />
      <path d="M18 12h1" stroke={GREEN} />
    </>
  ),
  // A 2x2 app grid; the top-right tile is green.
  "digital-apps": (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" fill={GREEN} stroke={GREEN} />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  // A notched ticket with a green perforation.
  vouchers: (
    <>
      <path d="M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6V5Z" />
      <path d="M12 7v1.5M12 10.5V12M12 14v1.5M12 17.5V18" stroke={GREEN} />
    </>
  ),
  // A stack of coins with a green plus (a top-up).
  "digital-credits": (
    <>
      <ellipse cx="9" cy="8" rx="6" ry="2.5" />
      <path d="M3 8v4c0 1.4 2.7 2.5 6 2.5M3 12v4c0 1.4 2.7 2.5 6 2.5M15 8v4c0 1.4-2.7 2.5-6 2.5M15 12v4c0 1.4-2.7 2.5-6 2.5M3 16v1c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5" />
      <path d="M19 3v6M16 6h6" stroke={GREEN} />
    </>
  ),
  // An ID badge with a green check.
  accounts: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="M5.5 16c0-2 1.5-3 3.5-3s3.5 1 3.5 3M15 9h3M15 12h3" />
      <path d="m15 17 1.5 1.5L20 15" stroke={GREEN} />
    </>
  ),
  // A gear with a green pointer (setup done for you).
  "digital-services": (
    <>
      <path d="M10 3h4l.6 2.2a7 7 0 0 1 1.6.9l2.2-.7 2 3.5-1.6 1.7a7 7 0 0 1 0 1.8l1.6 1.7-2 3.5-2.2-.7a7 7 0 0 1-1.6.9L14 20h-4l-.6-2.2a7 7 0 0 1-1.6-.9l-2.2.7-2-3.5 1.6-1.7a7 7 0 0 1 0-1.8L3.6 8.9l2-3.5 2.2.7a7 7 0 0 1 1.6-.9L10 3Z" />
      <circle cx="12" cy="11.5" r="2.5" />
      <path d="m16 14 4.5 5-2.5.5-.8 2-3.2-7.5Z" stroke={GREEN} fill={GREEN} />
    </>
  ),
};

type CategoryIconProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
  slug: string;
  size?: number;
};

export function CategoryIcon({ slug, size = 24, ...props }: CategoryIconProps) {
  const paths = PATHS[slug];
  if (!paths) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {paths}
    </svg>
  );
}
