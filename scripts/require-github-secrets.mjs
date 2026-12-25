#!/usr/bin/env node
/**
 * Fail if required GitHub Actions secrets are missing.
 * Prints names only. Never prints secret values.
 */

const required = ["VERCEL_TOKEN", "VERCEL_PROJECT_ID", "VERCEL_ORG_ID"];

const missing = required.filter((name) => (process.env[name] ?? "").trim() === "");

if (missing.length > 0) {
  console.error("Missing required GitHub secrets:");
  for (const name of missing) console.error(`  ${name}`);
  console.error("Add them under GitHub Settings → Secrets and variables → Actions.");
  console.error("Vercel CLI needs VERCEL_TOKEN, VERCEL_PROJECT_ID, and VERCEL_ORG_ID.");
  process.exit(1);
}

console.log("Required GitHub secrets are present.");
