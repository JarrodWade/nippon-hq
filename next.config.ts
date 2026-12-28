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
  outputFileTracingIncludes: {
    "/api/friends": ["./public/avatars/*.jpg"],
    "/api/import": pdfRuntime,
    "/api/import/save": pdfRuntime,
    "/api/inbound": pdfRuntime,
    "/api/documents": pdfRuntime,
    "/api/documents/extract": pdfRuntime,
    "/api/documents/*/extract": pdfRuntime,
  },
  serverExternalPackages: ["@electric-sql/pglite", "pdfjs-dist"],
};

export default nextConfig;
