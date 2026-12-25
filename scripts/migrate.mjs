import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

import { databaseTarget } from "../src/lib/database-target.ts";
import { parseProfileEmails } from "../src/lib/allowlist.ts";

const { migrationUrl: url } = databaseTarget(process.env);
if (process.env.VERCEL_ENV === "production") {
  if (!url) throw new Error("Missing production DATABASE_URL");
  if (!parseProfileEmails(process.env.ALLOWED_EMAILS)) throw new Error("Check ALLOWED_EMAILS profile configuration");
  if (!process.env.CLERK_SECRET_KEY?.trim() || !process.env.CLERK_PUBLISHABLE_KEY?.trim()) {
    throw new Error("Missing production Clerk configuration");
  }
}
if (process.env.VERCEL_ENV === "preview" && !url) {
  console.log("Preview has no dedicated database. Skipping migrations.");
  process.exit(0);
}
const files = (await readdir("migrations"))
  .filter((f) => f.endsWith(".sql"))
  .sort();
if (url === "" || files.length === 0) {
  console.log("migrate: nothing to do");
  process.exit(0);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("set lock_timeout = '60s'");
  await client.query("select pg_advisory_lock(7272741)");
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await client.query("select name from schema_migrations")).rows.map((r) => r.name));
  for (const file of files.filter((f) => !done.has(f))) {
    await client.query("begin");
    try {
      await client.query(await readFile(`migrations/${file}`, "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`migrate: applied ${file}`);
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
} finally {
  await client.end();
}
