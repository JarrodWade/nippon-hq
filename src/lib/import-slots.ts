import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "./db";
import { newId } from "./ids";

// One short statement claims a slot across Vercel instances. Never hold a
// transaction or a pooled connection open while waiting for the model.
// The lease outlasts even the provider's 60s timeout and recovers on a crash.
export async function claimImportSlot() {
  const token = newId();
  const rows = await sql(
    `update import_slots set token = $1, expires_at = now() + interval '75 seconds'
     where slot = (
       select slot from import_slots
       where expires_at is null or expires_at <= now()
       order by slot limit 1 for update skip locked
     ) returning slot`,
    [token],
  );
  if (!rows.length) return null;
  // A worker returning after expiry must never release its successor's slot.
  return async () => {
    await sql("update import_slots set token = null, expires_at = null where token = $1", [token]);
  };
}

export async function waitForImportSlot(deadline: number, stopped: () => boolean) {
  let delay = 250;
  while (!stopped() && performance.now() < deadline - 2000) {
    const release = await claimImportSlot();
    if (release) return release;
    // Waiting consumes only the batch deadline, never a paid request.
    const remaining = deadline - performance.now() - 2000;
    if (remaining <= 0) break;
    await sleep(Math.min(remaining, delay + Math.random() * 200));
    delay = Math.min(delay * 2, 1500);
  }
  return null;
}
