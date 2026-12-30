import { setTimeout as sleep } from "node:timers/promises";
import { expect, test, vi } from "vitest";
import { sql } from "../src/lib/db";
import { extractSections } from "../src/lib/import-sections";
import { claimImportSlot } from "../src/lib/import-slots";
import { xaiRespond, type XaiResult } from "../src/lib/xai";

vi.mock("../src/lib/xai", () => ({ xaiRespond: vi.fn() }));
const call = vi.mocked(xaiRespond);

function trip(pdf: boolean) {
  const label = pdf ? "Harbor" : "Valley";
  const days = Array.from({ length: 6 }, (_, i) => [
    `5/${i + 1}`,
    ...Array.from({ length: 30 }, (_, j) => `${label} Garden ${i * 30 + j}`),
  ]).flat();
  return {
    pdf,
    name: label + (pdf ? " 2031.pdf" : " 2031.docx"),
    text: days.join("\n"),
    sessionHash: "two-tabs",
    userId: "m-jarrod",
    feature: "import" as const,
    dates: {},
    autoRetry: true,
  };
}

async function usage() {
  return (await sql<{ n: number }>("select count(*)::int as n from llm_usage where session_hash='two-tabs'"))[0].n;
}

test("simultaneous six-section previews share two slots, preserve separate results and pay once per call", async () => {
  const before = await usage();
  let active = 0, peak = 0;
  call.mockImplementation(async req => {
    const labels = JSON.parse((req.input[1] as { content: string }).content);
    peak = Math.max(peak, ++active);
    await sleep(10);
    active--;
    return { text: JSON.stringify(Object.fromEntries(Object.keys(labels).map(k => [k, "sites"]))) } as XaiResult;
  });
  const [pdf, word] = await Promise.all([extractSections(trip(true)), extractSections(trip(false))]);
  expect(peak).toBe(2);
  expect(call).toHaveBeenCalledTimes(12);
  expect(await usage()).toBe(before + 12);
  for (const result of [pdf, word]) {
    expect(result?.progress).toEqual({ total: 6, completed: 6, pending: 0, failed: 0 });
    expect(result?.items).toHaveLength(180);
    expect(result?.items.every(item => item.title.startsWith(result === pdf ? "Harbor" : "Valley"))).toBe(true);
  }
  expect(await sql("select slot from import_slots where token is not null")).toEqual([]);
});

test("queued work respects deadlines without billing and expired workers cannot free new leases", async () => {
  const first = await claimImportSlot();
  const other = await claimImportSlot();
  expect(first && other).toBeTruthy();
  expect(await claimImportSlot()).toBeNull();
  const before = await usage();
  const result = await extractSections({ ...trip(true), deadline: performance.now() + 2150 });
  expect(result?.failureCounts).toEqual({ deadline: 1 });
  expect(result?.progress.pending).toBe(6);
  expect(await usage()).toBe(before);
  await sql("update import_slots set expires_at = now() - interval '1 second' where slot = 1");
  const successor = await claimImportSlot();
  expect(successor).toBeTruthy();
  await first!();
  expect(await claimImportSlot()).toBeNull();
  await successor!();
  await other!();
});

test("a provider failure releases capacity and retries only the affected section", async () => {
  const before = await usage();
  const calls: string[] = [];
  call.mockImplementation(async req => {
    const text = (req.input[1] as { content: string }).content;
    calls.push(text);
    if (calls.length === 1) throw new Error("xAI timed out");
    const labels = Object.fromEntries(Object.keys(JSON.parse(text)).map(k => [k, "sites"]));
    return { text: JSON.stringify(labels) } as XaiResult;
  });
  const recovered = await extractSections(trip(true));
  expect(recovered?.failureCounts).toEqual({ timeout: 1 });
  expect(recovered?.progress.completed).toBe(6);
  expect(new Set(calls).size).toBe(6);
  expect(calls).toHaveLength(7);
  expect(calls.at(-1)).toBe(calls[0]);
  expect(await usage()).toBe(before + 7);
  expect(await sql("select slot from import_slots where token is not null")).toEqual([]);
});
