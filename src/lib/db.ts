import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
const cache = globalThis as unknown as { dbPool?: pg.Pool; dbLocal?: Promise<PGlite> };

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

function pool(): pg.Pool {
  cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
  return cache.dbPool;
}

export const sql: Query = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
  if (databaseUrl !== "") return (await pool().query(text, params)).rows as T[];
  return (await (await local()).query<T>(text, params)).rows;
};

/** Inside `run`, use only the query it is given: local PGlite has one connection, so `sql` would wait forever. */
export async function transaction<R>(run: (q: Query) => Promise<R>): Promise<R> {
  if (databaseUrl === "") {
    const db = await local();
    return (await db.transaction((tx) =>
      run(async <T>(text: string, params: unknown[] = []) => (await tx.query<T>(text, params)).rows),
    )) as R;
  }
  const client = await pool().connect();
  let broken = false;
  try {
    await client.query("begin");
    const result = await run(async <T>(text: string, params: unknown[] = []) => (await client.query(text, params)).rows as T[]);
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
  const building =
    process.env.npm_lifecycle_event === "build" || process.env.NEXT_PHASE === "phase-production-build";
  if (published && !building) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return cache.dbLocal;
}

async function startLocal(): Promise<PGlite> {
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
