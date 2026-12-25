#!/usr/bin/env node
/**
 * Fail if required Vercel Production env vars are missing or empty.
 * Reads names from `vercel env ls` output and, when present, pulled values.
 * Prints names only. Never prints secret values.
 */

import { readFileSync } from "node:fs";

export const REQUIRED_PRODUCTION_ENV = [
  "CLERK_PUBLISHABLE_KEY",
  "CLERK_SECRET_KEY",
  "CLERK_ENCRYPTION_KEY",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "XAI_API_KEY",
  "GOOGLE_PLACES_API_KEY",
];

const PLACEHOLDER = /^(?:\*+|\[?(?:encrypted|sensitive|secret|hidden)\]?)$/i;

function namesFromList(text) {
  const names = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("Vercel CLI") || /^name\b/i.test(line)) continue;
    const match = line.match(/^([A-Z][A-Z0-9_]*)\b/);
    if (match) names.add(match[1]);
  }
  return names;
}

function parseEnvFile(text) {
  const values = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const name = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values.set(name, value);
  }
  return values;
}

const listPath = process.argv[2];
const pullPath = process.argv[3];

if (!listPath) {
  console.error("Usage: node scripts/require-production-env.mjs <vercel-env-ls.txt> [pulled.env]");
  process.exit(1);
}

let listText;
try {
  listText = readFileSync(listPath, "utf8");
} catch {
  console.error("Could not read Vercel Production environment variable list.");
  process.exit(1);
}

const listed = namesFromList(listText);
const pulled = pullPath
  ? (() => {
      try {
        return parseEnvFile(readFileSync(pullPath, "utf8"));
      } catch {
        return null;
      }
    })()
  : null;

const missing = [];
const empty = [];

for (const name of REQUIRED_PRODUCTION_ENV) {
  if (!listed.has(name) && !(pulled && pulled.has(name))) {
    missing.push(name);
    continue;
  }
  if (pulled && pulled.has(name)) {
    const value = pulled.get(name) ?? "";
    if (value.trim() === "") empty.push(name);
    else if (PLACEHOLDER.test(value.trim()) && !listed.has(name)) empty.push(name);
  }
}

if (missing.length > 0 || empty.length > 0) {
  if (missing.length > 0) {
    console.error("Missing required Vercel Production environment variables:");
    for (const name of missing) console.error(`  ${name}`);
  }
  if (empty.length > 0) {
    console.error("Required Vercel Production environment variables are empty:");
    for (const name of empty) console.error(`  ${name}`);
  }
  console.error("Add them on the Vercel project under Settings → Environment Variables → Production.");
  process.exit(1);
}

console.log("Required Vercel Production environment variables are present.");
