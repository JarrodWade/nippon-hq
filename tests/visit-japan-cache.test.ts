import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/offline/route";
import { openTestSession, readHeaders, registerTestUser, strangerCookie } from "./helpers";
import { DAY, purgeLegacy, seal, stillAllowed, unlock } from "../public/vault.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("retains offline access on additions, but invalidates legacy and revoked copies on reconnection", () => {
  expect(stillAllowed(["ticket"], ["other", "ticket"])).toBe(true);
  expect(stillAllowed(["ticket", "file"], ["ticket"])).toBe(false);
  expect(stillAllowed(undefined, [])).toBe(false);
});

it("removes every legacy QR without touching other settings", () => {
  const keys = ["nippon-hq:vjw:v2:a:t:entry", "theme", "nippon-hq:vjw:legacy"];
  vi.stubGlobal("localStorage", { length: keys.length, key: (i: number) => keys[i],
    removeItem: (key: string) => keys.splice(keys.indexOf(key), 1) });
  purgeLegacy();
  expect(keys).toEqual(["theme"]);
});

it("binds encrypted snapshots to account, trip and original time, with independent QR expiry", async () => {
  vi.useFakeTimers();
  const saved = Date.now();
  const password = "test phrase only";
  const access = { user: "a", trip: "t", pass: { updatedAt: "1" } };
  const record = await seal(password, access, saved, { name: "hotel" }, ["screenshot"]);
  expect(JSON.stringify(record)).not.toMatch(/hotel|screenshot/);
  expect(await unlock(password, record)).toEqual({ name: "hotel", qr: ["screenshot"] });
  expect(record.deviceKey).toBeUndefined();
  await expect(unlock(null, record)).rejects.toThrow();
  await expect(unlock("another", record)).rejects.toThrow();
  for (const change of [{ trip: "x" }, { user: "x" }, { saved: saved + 1 }]) {
    await expect(unlock(password, { ...record, ...change })).rejects.toThrow();
  }
  vi.setSystemTime(saved + DAY);
  expect(await unlock(password, record)).toEqual({ name: "hotel", qr: null });
  vi.setSystemTime(saved + 7 * DAY);
  await expect(unlock(password, record)).rejects.toThrow();
});

it("persists a fresh nonextractable device key only for explicit personal mode", async () => {
  vi.useFakeTimers();
  const access = { user: "one", trip: "a", pass: { updatedAt: "1" } };
  const saved = Date.now();
  const record = structuredClone(await seal(null, access, saved, { name: "Inn" }, ["QR"]));
  expect(record.mode).toBe("personal");
  expect(record.deviceKey?.extractable).toBe(false);
  await expect(crypto.subtle.exportKey("raw", record.deviceKey!)).rejects.toThrow();
  expect(await unlock(null, record)).toEqual({ name: "Inn", qr: ["QR"] });
  const other = await seal(null, access, saved, {}, null);
  for (const change of [{ user: "two" }, { trip: "b" }, { saved: saved - 1 },
    { deviceKey: undefined }, { deviceKey: other.deviceKey }, { mode: undefined }]) {
    await expect(unlock(null, { ...record, ...change })).rejects.toThrow();
  }
  await expect(seal("", access, saved, {}, null)).rejects.toThrow();
  vi.setSystemTime(saved + DAY);
  expect(await unlock(null, record)).toEqual({ name: "Inn", qr: null });
  vi.setSystemTime(saved + 7 * DAY);
  await expect(unlock(null, record)).rejects.toThrow();
});

it("requires allowlist and membership, and only returns plan data on preparation", async () => {
  const get = (cookie?: string, query = "") => GET(new Request("https://example.test/api/offline" + query,
    { headers: readHeaders(cookie) }));
  expect((await get()).status).toBe(401);
  expect((await get(strangerCookie())).status).toBe(403);
  expect((await get((await registerTestUser("Outsider")).cookie)).status).toBe(404);
  const cookie = await openTestSession();
  expect(await (await get(cookie)).json()).not.toHaveProperty("plan");
  const response = await get(cookie, "?prepare=1");
  expect(response.headers.get("cache-control")).toContain("no-store");
  const body = await response.json();
  expect(Object.keys(body).sort()).toEqual(["choices", "pass", "plan", "scope", "trip", "user"]);
  expect(body.plan.days).toBeInstanceOf(Array);
});
