import type { NextConfig } from "next";

const ONE_YEAR_IMMUTABLE = "public, max-age=31536000, immutable";

const nextConfig: NextConfig = {
  cacheComponents: true,

  async rewrites() {
    // These paths are served by the Spring Boot backend. The browser keeps calling the same
    // same-origin URLs, so login cookies work without any CORS setup.
    const backend = (process.env.BACKEND_URL ?? "http://localhost:8080").replace(/\/$/, "");
    return {
      // beforeFiles: checked before Next.js's own routes, so Java always answers these.
      beforeFiles: [
        // Seller dashboard API (listings, key vault, orders, payouts, settings, uploads).
        { source: "/api/seller/:path*", destination: `${backend}/api/seller/:path*` },
        // Seller identity verification (Didit) and Didit's webhook.
        { source: "/api/kyc/:path*", destination: `${backend}/api/kyc/:path*` },
        { source: "/api/webhooks/didit", destination: `${backend}/api/webhooks/didit` },
        // Buyer checkout (PayHere) and PayHere's server-to-server payment notification.
        { source: "/api/checkout/:path*", destination: `${backend}/api/checkout/:path*` },
        { source: "/api/webhooks/payhere", destination: `${backend}/api/webhooks/payhere` },
        // Buyer orders and delivered keys / accounts (decrypted from the seller's vault).
        { source: "/api/buyer/:path*", destination: `${backend}/api/buyer/:path*` },
        // Listing images uploaded by sellers. Next.js only serves public/ files that existed
        // at build time, so images uploaded later are served by the backend.
        { source: "/uploads/:path*", destination: `${backend}/uploads/:path*` },
      ],
      afterFiles: [
        // Admin panel API.
        { source: "/admin-api/:path*", destination: `${backend}/api/admin/:path*` },
      ],
      fallback: [],
    };
  },

  async headers() {
    return [
      {
        // Security headers on every page. frame-ancestors/X-Frame-Options stop other sites from
        // framing checkout, the dashboards or the admin panel (clickjacking).
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
      {
        // Hero background videos. Browsers and CDNs keep them for a year.
        // To ship a new version of a clip, rename the file or bump
        // VIDEO_VERSION in components/layout/HeroVideoBackground.tsx.
        source: "/videos/:path*",
        headers: [{ key: "Cache-Control", value: ONE_YEAR_IMMUTABLE }],
      },
      {
        // Static product images rarely change; cache for a week and allow
        // serving a stale copy while revalidating in the background.
        source: "/images/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
