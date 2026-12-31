// Verify the files Next will ship, since a successful compile alone cannot
// detect a missing PDF worker or a native binding on a serverless route.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hosted = ["production", "preview"].includes(process.env.VERCEL_ENV);
const readers = ["import", "inbound", "documents", "documents/extract", "documents/[id]/extract"];
const lightweight = ["trips", "import/save", "import/render", "inbound/resend", "documents/[id]", "wallet", "tickets"];

for (const route of [...readers, ...lightweight]) {
  const trace = `.next/server/app/api/${route}/route.js.nft.json`;
  const { files } = JSON.parse(readFileSync(trace, "utf8"));
  const has = pattern => files.some(file => pattern.test(file));
  if (hosted) {
    assert(!has(/\/node_modules\/@electric-sql\/pglite[/-]/), `Local database bundled with ${route}`);
  }
  if (readers.includes(route)) {
    for (const dependency of [
      /pdfjs-dist\/legacy\/build\/pdf\.worker\.mjs$/,
      /pdfjs-dist\/cmaps\/Adobe-Japan1-UCS2\.bcmap$/,
      /@napi-rs\/canvas\/index\.js$/,
      /@napi-rs\/canvas-[^/]+\/[^/]+\.node$/,
    ]) {
      assert(has(dependency), `Missing PDF dependency ${dependency} in ${route}`);
    }
  } else {
    assert(!has(/\/(?:pdfjs-dist|@napi-rs\/canvas[^/]*)\//), `Unexpected PDF runtime in ${route}`);
  }
}
console.log(`Verified ${readers.length} PDF readers and ${lightweight.length} lightweight routes. Hosted Postgres check: ${hosted}.`);
