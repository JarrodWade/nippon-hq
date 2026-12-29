import { beforeEach, expect, test, vi } from "vitest";
import { extractSections, type SectionCheckpoint } from "../src/lib/import-sections";
import { xaiRespond, type XaiResult } from "../src/lib/xai";
import { reserveLlmCall } from "../src/lib/llm-budget";

vi.mock("../src/lib/xai", () => ({ xaiRespond: vi.fn() }));
vi.mock("../src/lib/llm-budget", () => ({ reserveLlmCall: vi.fn(), LLM_LIMIT_MESSAGE: "Budget exhausted" }));
const call = vi.mocked(xaiRespond);
const reserve = vi.mocked(reserveLlmCall);
type Request = Parameters<typeof xaiRespond>[0];
const rows = (request: Request): [number, string, string][] =>
  JSON.parse((request.input[1] as { content: string }).content);
const response = (value: unknown) => ({ text: JSON.stringify(value) }) as XaiResult;
function classify(request: Request) {
  const items = [],
    skip = [];
  for (const [line, text, heading] of rows(request)) {
    if (/^Day |^Backup|^Bad weather|^8\/|^9\//.test(text)) {
      skip.push(line);
      continue;
    }
    const type = /Hotel/.test(text)
      ? "hotel"
      : /train/i.test(text)
        ? "train"
        : /Cafe/.test(text)
          ? "coffee"
          : /Lunch/.test(text)
            ? "food"
            : /Transfer/.test(text)
              ? "travel"
              : "sites";
    const title = text.replace(/^(Booked train: |Optional |Confirmed |09:30 )/, "");
    items.push({ line, title, type, city: heading.includes("Northport") ? "Northport" : "", optional: false });
  }
  return response({ items, skip });
}
beforeEach(() => {
  call.mockReset().mockImplementation(async (req) => classify(req));
  reserve.mockReset().mockResolvedValue(true);
});

// 17 synthetic days with 187 paragraphs and a five-line obsolete appendix.
// 153 named plans. The original notes, attachments and names are never used.
function itinerary() {
  const lines = [];
  for (let d = 0; d < 17; d++) {
    lines.push(
      `Day ${d + 1} Northport ${d < 4 ? "8/" + (28 + d) : "9/" + (d - 3)}`,
      "Hotel (TBD)",
      "09:30 Garden",
      "Morning Market and Lighthouse",
      "Cafe River Terrace",
      "Lunch at Docks and Marina",
      "Transfer via Lake Village",
      "Lake Park Walkway",
      "Town Hall Observation Deck",
      "Optional Gallery " + d,
      "Evening Show",
    );
  }
  lines.push("# ORIGINAL ITINERARY", "Day 1 Lostcity 8/28", "Obsolete", "Old cafe", "Old museum");
  return lines.join("\n");
}
const input = {
  text: itinerary(),
  name: "Sample trip 2026.docx",
  dates: {},
  feature: "document" as const,
  sessionHash: "fixture",
  userId: "pilot",
};

test("192 paragraphs remain in source order beyond 40 with inherited dates, optional plans and no old version", async () => {
  const result = await extractSections(input);
  expect(input.text.split("\n")).toHaveLength(192);
  expect(result?.items).toHaveLength(153);
  expect(result?.items[0]).toMatchObject({
    title: "Garden",
    city: "Northport",
    checkIn: "2026-08-28",
    startTime: "09:30",
  });
  expect(result?.items.at(-1)).toMatchObject({ title: "Evening Show", checkIn: "2026-09-13" });
  expect(result?.items.find((i) => i.title === "Gallery 0")).toMatchObject({ optionalPlan: true, checkIn: null });
  expect(result?.items[2].category).toBe("coffee");
  expect(result?.items[3].category).toBe("food");
  expect(result?.items[4].category).toBe("travel");
  expect(result?.progress).toMatchObject({ pending: 0, failed: 0, completed: call.mock.calls.length });
  expect(call.mock.calls.length).toBeLessThanOrEqual(12);
  expect(reserve).toHaveBeenCalledTimes(call.mock.calls.length);
  expect(reserve).toHaveBeenCalledWith("fixture", "pilot");
  for (const [req] of call.mock.calls) {
    expect(req.feature).toBe("document");
    expect(req.tools).toEqual([]);
    expect(rows(req).length).toBeLessThanOrEqual(24);
    expect(JSON.stringify(req.input)).not.toMatch(/Obsolete|Lostcity|TBD|fixture|pilot|\.docx/);
  }
});

test("one timeout persists partial work and retries only that section after JSON roundtrip", async () => {
  let previous: SectionCheckpoint | undefined;
  const checkpoint = async (value: SectionCheckpoint) => {
    previous = JSON.parse(JSON.stringify(value));
  };
  call.mockRejectedValueOnce(new Error("secret provider body"));
  const first = await extractSections({ ...input, checkpoint });
  expect(first?.progress.failed).toBe(1);
  expect(first?.items.length).toBeGreaterThan(40);
  expect(JSON.stringify(previous)).not.toMatch(/secret|fixture|pilot|Day 1 Northport/);
  call.mockClear();
  const retry = await extractSections({ ...input, previous, checkpoint });
  expect(call).toHaveBeenCalledTimes(1);
  expect(retry?.items).toHaveLength(153);
  expect(retry?.progress.failed).toBe(0);
  await extractSections({ ...input, previous });
  expect(call).toHaveBeenCalledTimes(1);
  await extractSections({ ...input, previous, name: "Changed 2027.docx" });
  expect(call.mock.calls.length).toBeGreaterThan(1);
});

test("split days retain backup scope and city while genuine bookings keep their own type", async () => {
  const text = [
    "Day 1 Northport 8/28",
    "Bad weather backups:",
    ...Array.from({ length: 32 }, (_, i) => "Museum " + i),
    "Day 2 Northport 8/29",
    "Booked train: Northport to Eastport",
    "Confirmed Hotel Blue 8/29-8/31",
    "Hotel Gold",
    "Shuttle",
    "Shuttle",
  ].join("\n");
  const result = await extractSections({ ...input, text, feature: "import" });
  expect(call.mock.calls[0][0].feature).toBe("import");
  expect(result?.items[31]).toMatchObject({ city: "Northport", checkIn: null, optionalPlan: true });
  expect(result?.items[32]).toMatchObject({
    kind: "train",
    fromPlace: "Northport",
    toPlace: "Eastport",
    departAt: "2026-08-29",
  });
  expect(result?.items[33]).toMatchObject({
    kind: "hotel",
    checkIn: "2026-08-29",
    checkOut: "2026-08-31",
    proposedStay: false,
  });
  expect(result?.items[34]).toMatchObject({ kind: "hotel", proposedStay: true });
  expect(result?.items.filter((i) => i.title === "Shuttle")).toHaveLength(1);
});

test("unsupported input, no budget, missing years and hostile output fail safely", async () => {
  expect(await extractSections({ ...input, text: "short memo" })).toBeNull();
  expect(await extractSections({ ...input, text: "ordinary memo\n".repeat(60) })).toBeNull();
  reserve.mockResolvedValue(false);
  const blocked = await extractSections(input);
  expect(blocked?.progress.pending).toBe(blocked?.progress.total);
  expect(call).not.toHaveBeenCalled();
  reserve.mockResolvedValue(true);
  call.mockResolvedValueOnce(
    response({
      items: [{ title: "Injected", line: 1, city: "", type: "sites", optional: false, url: "https://invalid.test" }],
      skip: [],
    }),
  );
  const result = await extractSections({
    ...input,
    name: "memo.docx",
    text: input.text.replace("Morning Market", "Phone: 123456789"),
  });
  expect(result?.progress.failed).toBe(1);
  expect(result?.items.every((i) => !i.checkIn && !i.url && !i.notes && !i.confirmation)).toBe(true);
  expect(JSON.stringify(call.mock.calls)).not.toMatch(/123456789/);
});

test("cap leaves unstarted sections pending and explicit skips cannot hide missing rows", async () => {
  call.mockResolvedValue(response({ items: [], skip: [] }));
  const result = await extractSections({
    ...input,
    text: Array.from({ length: 40 }, (_, i) => "Day " + i + "\n" + "City Park\n".repeat(13)).join("\n"),
  });
  expect(call).toHaveBeenCalledTimes(12);
  expect(result?.progress.pending).toBeGreaterThan(0);
  expect(result?.progress.failed).toBe(12);
});

test("explicit dates cross New Year and unconfirmed compact stay ranges require a year", async () => {
  const text = [
    "Day 1 Northport 12/30",
    "Confirmed Hotel Snow 12/30-1/2",
    "Day 2 Northport 1/1",
    "New Year Walk",
    ...Array.from({ length: 14 }, (_, i) => "Lake Walk " + i),
  ].join("\n");
  const dated = await extractSections({ ...input, text });
  expect(dated?.items[0]).toMatchObject({ checkIn: "2026-12-30", checkOut: "2027-01-02" });
  expect(dated?.items[1].checkIn).toBe("2027-01-01");
  const unresolved = await extractSections({ ...input, text, name: "Travel AB2026X.docx" });
  expect(unresolved?.items[0]).toMatchObject({ yearRequired: true, stayRange: "12/30-1/2", checkIn: null });
});

test("a lost storage lease stops both workers without starting more requests", async () => {
  await expect(
    extractSections({
      ...input,
      checkpoint: async () => {
        throw new Error("changed");
      },
    }),
  ).rejects.toThrow("changed");
  expect(call).toHaveBeenCalledTimes(2);
});
