import { randomUUID } from "node:crypto";
import pg from "pg";
import { isPlaceholderAllowlistEmail, parseProfileEmails } from "../src/lib/allowlist.ts";
import { databaseTarget } from "../src/lib/database-target.ts";
import type { Query } from "../src/lib/db.ts";

const original = {
  Jarrod: "m-jarrod", Joel: "m-joel", Robby: "m-robby", Sam: "m-sam", Sean: "m-fifth",
};

// The slot alone never establishes identity. Require a separate, operator-verified
// Clerk subject for each person plus the matching allowlisted account and cutoff.
export async function setupFriends(q: Query, env: Record<string, string | undefined>, apply: boolean) {
  const profiles = parseProfileEmails(env.ALLOWED_EMAILS);
  const expected = Object.entries(original);
  const subs = expected.map(([name]) => env["FRIENDS_" + name.toUpperCase() + "_SUB"]?.trim());
  if (!profiles || subs.some(sub => !sub?.startsWith("user_") || sub.length < 10) ||
      new Set(subs).size !== 5) throw new Error("Verify all five Clerk identities.");
  const [setup] = await q<{ applied: boolean }>(
    "select applied_at is not null as applied from friend_setup where singleton" + (apply ? " for update" : ""));
  if (!setup || setup.applied) throw new Error("Setup unavailable or already completed.");
  const users = await q<{id:string; auth_sub:string; auth_email:string}>(
    `select id, auth_sub, auth_email from users where id = any($1::text[])
     and profile_ready_at <= (select installed_at from friend_setup where singleton)` + (apply ? " for update" : ""),
    [Object.values(original)]);
  for (const [index, [, id]] of expected.entries()) {
    const user = users.find(row => row.id === id);
    if (!user || user.auth_sub !== subs[index] || !profiles[id] || isPlaceholderAllowlistEmail(profiles[id]) ||
        user.auth_email?.trim().toLowerCase() !== profiles[id]) throw new Error("Original accounts do not match.");
  }
  if (!apply) return;
  for (const [i, a] of users.entries()) for (const b of users.slice(i + 1)) {
    await q(`insert into friendships (id, first_user, second_user)
      values ($1, least($2::text,$3::text), greatest($2,$3)) on conflict (first_user, second_user) do nothing`,
      [randomUUID(), a.id, b.id]);
  }
  await q("update friend_setup set applied_at = now() where singleton");
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.length === 1 && args[0] === "--apply";
  const url = databaseTarget(process.env).migrationUrl;
  if (!url || (args.length && !apply)) throw new Error();
  const client = new pg.Client({connectionString: url});
  await client.connect();
  try {
    await client.query(apply ? "begin" : "begin read only");
    await setupFriends(async (text, values) => (await client.query(text, values)).rows, process.env, apply);
    await client.query(apply ? "commit" : "rollback");
    console.log(apply ? "Original friend group linked." : "Dry run passed. Five verified accounts, ten pairs. No writes.");
  } finally {
    // Closing the session rolls back any incomplete transaction.
    await client.end();
  }
}
if (import.meta.main) main().catch(() => {
  console.error("No setup confirmed. Check database, migration, one-time status and original account bindings.");
  process.exitCode = 1;
});
