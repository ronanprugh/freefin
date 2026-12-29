import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite loads WASM and data files from node_modules at run time.
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async redirects() {
    return [
      // Transactions used to be a page of its own, showing every month.
      {
        source: "/transactions",
        missing: [{ type: "query", key: "month" }],
        destination: "/?month=all",
        permanent: false,
      },
      { source: "/transactions", destination: "/", permanent: false },
      {
        // The address before the app was renamed. Vercel's daily job doesn't
        // follow redirects, so /api stays reachable on both.
        source: "/:path((?!api/).*)",
        has: [{ type: "host", value: "spend-sorter-three.vercel.app" }],
        destination: "https://freefin-app.vercel.app/:path",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
