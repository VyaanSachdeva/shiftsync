import type { NextConfig } from "next";

/**
 * Note on caching: Next.js 16 scaffolds new apps with `cacheComponents`.
 * ShiftSync is an authenticated app where almost every page depends on the
 * signed-in user and live roster data, so we use the classic dynamic model
 * (pages that read cookies render per request). This keeps data always fresh
 * and the code simple for a small team to maintain.
 */
const nextConfig: NextConfig = {
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Baseline security headers for every response.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  // Server Actions are used for CSV uploads; allow up to 4 MB.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
