import { afterEach, expect, it, vi } from "vitest";
import { pruneQrCache, readQrCopy, removeQrCopy, saveQrCopy, watchQrCopy } from "../src/components/visit-japan-cache";

const qr = "data:image/png;base64,YQ==";
const day = 86_400_000;
function browser() {
  const data = new Map<string, string>();
  const storage = {
    get length() { return data.size; },
    key: (i: number) => [...data.keys()][i],
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage: storage }));
  vi.stubGlobal("document", new EventTarget());
  return data;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("never stores on read and scopes snapshots to account, trip and QR kind", () => {
  const data = browser();
  expect(readQrCopy("a", "b", "entry")).toBeNull();
  expect(data.size).toBe(0);
  const saved = saveQrCopy("a", "b", "entry", qr, "revision");
  expect(readQrCopy("a", "b", "entry")).toEqual(saved);
  expect(readQrCopy("a", "b", "taxfree")).toBeNull();
  expect(readQrCopy("a", "c", "entry")).toBeNull();
  expect(readQrCopy("b", "b", "entry")).toBeNull();
  removeQrCopy("a", "b", "entry");
  expect(data.size).toBe(0);
});

it("expires after a day without refreshing on reads, purges legacy copies, other users and sign-out", () => {
  vi.useFakeTimers();
  const data = browser();
  data.set("nippon-hq:vjw:a:b:entry", qr);
  data.set("unrelated", "untouched");
  const first = saveQrCopy("a", "b", "entry", qr, "rev");
  saveQrCopy("a", "c", "entry", qr, "rev");
  pruneQrCache("b");
  expect(data.size).toBe(2);
  vi.advanceTimersByTime(day - 1);
  expect(readQrCopy("a", "b", "entry")).toEqual(first);
  vi.advanceTimersByTime(1);
  expect(readQrCopy("a", "b", "entry")).toBeNull();
  expect(data.size).toBe(1);
  saveQrCopy("x", "b", "entry", qr, "rev");
  saveQrCopy("y", "b", "taxfree", qr, "rev");
  pruneQrCache();
  expect([...data]).toEqual([["unrelated", "untouched"]]);
});

it("handles restricted storage without implying a saved copy", () => {
  vi.stubGlobal("window", { get localStorage() { throw new Error("unavailable"); } });
  expect(saveQrCopy("a", "b", "entry", qr, "revision")).toBeNull();
  expect(readQrCopy("a", "b", "entry")).toBeNull();
  expect(() => pruneQrCache()).not.toThrow();
});

it("invalidates open snapshots on expiry and cross-tab removal, only for the affected kind", () => {
  vi.useFakeTimers();
  const data = browser();
  const entry = saveQrCopy("a", "b", "entry", qr, "rev")!;
  const tax = saveQrCopy("a", "b", "taxfree", qr, "rev")!;
  const dropEntry = vi.fn();
  const dropTax = vi.fn();
  const stop = watchQrCopy("a", "b", "entry", entry.expires, dropEntry);
  watchQrCopy("a", "b", "taxfree", tax.expires, dropTax);
  vi.advanceTimersByTime(day - 1);
  expect(dropEntry).not.toHaveBeenCalled();
  const key = [...data.keys()].find(id => id.endsWith(":taxfree"));
  removeQrCopy("a", "b", "taxfree");
  window.dispatchEvent(Object.assign(new Event("storage"), { key }));
  expect(dropTax).toHaveBeenCalledTimes(1);
  expect(dropEntry).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(dropEntry).toHaveBeenCalledTimes(1);
  expect(data.size).toBe(0);
  stop();
  expect(vi.getTimerCount()).toBe(0);
});

it("checks suspended snapshots on return and detaches listeners on unmount", () => {
  vi.useFakeTimers();
  browser();
  const entry = saveQrCopy("a", "b", "entry", qr, "rev")!;
  const drop = vi.fn();
  watchQrCopy("a", "b", "entry", entry.expires, drop);
  const unmounted = vi.fn();
  watchQrCopy("a", "b", "entry", entry.expires, unmounted)();
  pruneQrCache();
  window.dispatchEvent(new Event("pageshow"));
  document.dispatchEvent(new Event("visibilitychange"));
  expect(drop).toHaveBeenCalledTimes(1);
  expect(unmounted).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
