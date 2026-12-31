import { AsyncLocalStorage } from "node:async_hooks";
import { readdir, readFile } from "node:fs/promises";
import type { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { databaseTarget } from "./database-target";

const { url: databaseUrl, persistent } = databaseTarget(process.env);
const cache = globalThis as unknown as { dbPool?: pg.Pool; dbLocal?: Promise<PGlite> };

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

function pool(): pg.Pool {
  cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
  return cache.dbPool;
}

const activeQuery = new AsyncLocalStorage<Query>();

/** Detached observers must never join a stale or uncommitted business query. */
export function outsideTransaction<T>(run: () => Promise<T>): Promise<T> {
  return activeQuery.exit(run);
}

export const sql: Query = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
  const q = activeQuery.getStore();
  if (q) return q<T>(text, params);
  if (databaseUrl !== "") return (await pool().query(text, params)).rows as T[];
  return (await (await local()).query<T>(text, params)).rows;
};

/** sql and nested transactions join the outer transaction. Let errors propagate to roll it back. */
export async function transaction<R>(run: (q: Query) => Promise<R>): Promise<R> {
  const active = activeQuery.getStore();
  if (active) return run(active);
  const execute = (q: Query) => activeQuery.run(q, run, q);
  if (databaseUrl === "") {
    const db = await local();
    return (await db.transaction((tx) =>
      execute(async <T>(text: string, params: unknown[] = []) => (await tx.query<T>(text, params)).rows),
    )) as R;
  }
  const client = await pool().connect();
  let broken = false;
  try {
    await client.query("begin");
    const result = await execute(async <T>(text: string, params: unknown[] = []) => (await client.query(text, params)).rows as T[]);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {
      broken = true;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}

async function local(): Promise<PGlite> {
  if (persistent) {
    throw new Error("A dedicated database is required for this deployment.");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return cache.dbLocal;
}

async function startLocal(): Promise<PGlite> {
  const { PGlite } = await import("@electric-sql/pglite");
  const memory =
    process.env.NODE_ENV === "production" || process.env.VITEST === "true" || process.env.PGLITE_MEMORY === "1";
  const db = new PGlite(memory ? undefined : ".pglite");
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files.filter((f) => !done.has(f))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}
