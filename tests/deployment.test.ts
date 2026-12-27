import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rootCertificates } from "node:tls";
import pg from "pg";
import { describe, expect, it, vi } from "vitest";
import { databaseTarget } from "../src/lib/database-target";

describe("deployment boundaries", () => {
  const env = { DATABASE_URL: "pool", DATABASE_URL_UNPOOLED: "direct" };
  it("never falls back to the shared pool or migration URL in previews", () => {
    const preview = { ...env, VERCEL_ENV: "preview" };
    expect(databaseTarget(preview)).toEqual({ url: "", migrationUrl: "", persistent: true });
    expect(databaseTarget({ ...preview, PREVIEW_DATABASE_URL: "isolated" }))
      .toEqual({ url: "isolated", migrationUrl: "isolated", persistent: true });
    for (const url of Object.values(env)) {
      expect(() => databaseTarget({ ...preview, PREVIEW_DATABASE_URL: url })).toThrow("isolated");
    }
  });
  it("keeps production on Postgres and tests in memory", () => {
    expect(databaseTarget({ ...env, VERCEL_ENV: "production" }))
      .toEqual({ url: "pool", migrationUrl: "direct", persistent: true });
    expect(databaseTarget({ ...env, VITEST: "true" })).toEqual({ url: "", migrationUrl: "", persistent: false });
  });
});

describe("Postgres TLS compatibility", () => {
  const pool = "postgres://demo:p%40ss%23%3F@db-pooler.example.test:6432/app";
  const direct = "postgresql://demo@db.example.test:5432/app";

  it("pins the runtime pool and direct migration without rewriting other fields", () => {
    const options = "&channel_binding=require&options=endpoint%3Dbranch%20-c%20x%3D1";
    const target = databaseTarget({
      VERCEL_ENV: "production",
      DATABASE_URL: pool + "?sslmode=require" + options,
      DATABASE_URL_UNPOOLED: direct + "?application_name=migrate&sslmode=require",
    });
    expect(target.url).toBe(pool + "?sslmode=verify-full" + options);
    expect(target.migrationUrl).toBe(direct + "?application_name=migrate&sslmode=verify-full");
    const warning = vi.spyOn(process, "emitWarning");
    try {
      const runtime = new pg.Client({ connectionString: target.url });
      const migration = new pg.Client({ connectionString: target.migrationUrl });
      expect(runtime).toMatchObject({ host: "db-pooler.example.test", port: 6432 });
      expect(migration.host).toBe("db.example.test");
      for (const client of [runtime, migration]) expect(client.ssl).toEqual({});
      expect(warning.mock.calls.some(([message]) => String(message).includes("The SSL modes"))).toBe(false);
    } finally {
      warning.mockRestore();
    }
  });

  it("retains a supplied CA while keeping the driver's hostname verification", () => {
    const dir = mkdtempSync(join(tmpdir(), "pg-tls-test-"));
    try {
      const ca = join(dir, "test root.pem");
      writeFileSync(ca, rootCertificates[0]);
      const suffix = "&sslrootcert=" + encodeURIComponent(ca);
      const target = databaseTarget({ DATABASE_URL: direct + "?sslmode=verify-ca" + suffix });
      expect(target.migrationUrl).toBe(direct + "?sslmode=verify-full" + suffix);
      expect(new pg.Client({ connectionString: target.url }).ssl).toEqual({ ca: rootCertificates[0] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps preview isolation after normalization and uses the same setting for preview migrations", () => {
    const base = { VERCEL_ENV: "preview", DATABASE_URL: pool + "?sslmode=require" };
    expect(() => databaseTarget({ ...base, PREVIEW_DATABASE_URL: pool + "?sslmode=verify-full" })).toThrow("isolated");
    const preview = databaseTarget({ ...base, PREVIEW_DATABASE_URL: direct + "?sslmode=prefer" });
    expect(preview.url).toBe(direct + "?sslmode=verify-full");
    expect(preview.migrationUrl).toBe(preview.url);
  });

  it("respects explicit libpq compatibility, socket URLs, local plaintext and existing strict settings", () => {
    for (const url of [
      "/tmp/pg app", "postgres://localhost/app", "postgresql://localhost/app?sslmode=disable",
      direct + "?sslmode=verify-full", direct + "?sslmode=require&uselibpqcompat=true",
      direct + "?sslmode=prefer&sslmode=verify-full", direct + "?options=sslmode%3Drequire",
    ]) {
      expect(databaseTarget({ DATABASE_URL: url }).url).toBe(url);
    }
    expect(databaseTarget({ DATABASE_URL: direct + "?sslmode=disable&sslmode=%72equire#tag" }).url)
      .toBe(direct + "?sslmode=disable&sslmode=verify-full#tag");
  });
});
