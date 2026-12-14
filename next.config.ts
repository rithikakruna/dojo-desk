import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Server-only libraries that load their own files at runtime.
  serverExternalPackages: ["@electric-sql/pglite", "pdfkit", "exceljs", "pg"],
  poweredByHeader: false,
  // Read from disk at runtime (migrations on first request, PDF fonts), so the hosted build must include them.
  outputFileTracingIncludes: { "/**": ["./db/migrations/**", "./assets/fonts/**"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
