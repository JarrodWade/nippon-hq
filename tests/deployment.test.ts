import { describe, expect, it } from "vitest";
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
