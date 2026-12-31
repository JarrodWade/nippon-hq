import type { NextConfig } from "next";

// PDF.js resolves the worker and native canvas binding at runtime. File tracing
// otherwise misses both, leaving serverless routes with only the basic text scanner.
const pdfRuntime = [
  "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
  "./node_modules/@napi-rs/canvas/*.js",
  "./node_modules/@napi-rs/canvas/package.json",
  "./node_modules/@napi-rs/canvas-*/package.json",
  "./node_modules/@napi-rs/canvas-*/*.node",
];

const nextConfig: NextConfig = {
  async headers() {
    return ["/offline-sw.js", "/field-guide.html", "/field-guide.js", "/guide-reader.js", "/offline.html", "/reader-theme.js", "/vault.js", "/reader.js"].map(source => ({
      source,
      headers: [
        { key: "Cache-Control", value: "no-cache, must-revalidate" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }));
  },
  // Both hosted environments require Postgres. Only the local fallback in db.ts
  // loads PGlite, so local builds and tests retain it.
  outputFileTracingExcludes: process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview"
    ? { "/*": ["./node_modules/@electric-sql/pglite/**/*", "./.next/node_modules/@electric-sql/pglite-*"] }
    : {},
  outputFileTracingIncludes: {
    "/api/friends": ["./public/avatars/*.jpg"],
    // Turbopack matches entry paths by substring. Include /route so child routes
    // that only save, render, or download documents do not inherit native canvas.
    "/api/import/route": pdfRuntime,
    "/api/inbound/route": pdfRuntime,
    "/api/documents/route": pdfRuntime,
    "/api/documents/extract/route": pdfRuntime,
    "/api/documents/*/extract/route": pdfRuntime,
  },
  serverExternalPackages: ["@electric-sql/pglite", "pdfjs-dist"],
};

export default nextConfig;
