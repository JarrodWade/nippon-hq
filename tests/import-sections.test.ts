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
    items.push({
      line,
      title,
      type,
      city: heading.includes("Northport") ? "Northport" : "",
      optional: false,
    });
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
  expect(result?.items.find((i) => i.title === "Gallery 0")).toMatchObject({
    optionalPlan: true,
    checkIn: null,
  });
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
      items: [
        { title: "Injected", line: 1, city: "", type: "sites", optional: false, url: "https://invalid.test" },
      ],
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

function proposal(line: number, title: string, type = "sites") {
  return { line, title, type, optional: false, city: "" };
}

test("mixed rows survive schema, evidence and coverage failures with only bad positions retried", async () => {
  const text = [
    "Day 1 Harbor 5/1",
    "Gate",
    "Bridge",
    "Tower",
    "Pier",
    "Day 2 Harbor 5/2",
    "Lookout",
    "Booked train: Harbor to Hill",
    "Day 3 Harbor 5/3",
    "Lake",
    "# ORIGINAL",
  ].join("\n");
  let previous: SectionCheckpoint | undefined;
  const checkpoint = async (value: SectionCheckpoint) => {
    previous = JSON.parse(JSON.stringify(value));
  };
  call.mockResolvedValueOnce(
    response({
      items: [
        proposal(2, "Gate"),
        proposal(3, "X".repeat(181)),
        proposal(4, "Unrelated"),
        proposal(7, "Lookout"),
        proposal(8, "Harbor to Hill", "sites"),
        proposal(10, "Lake"),
      ],
      skip: [1, 6, 9],
    }),
  );
  const first = await extractSections({ ...input, text, checkpoint });
  expect(first?.progress).toEqual({ total: 1, failed: 1, completed: 0, pending: 0 });
  expect(first?.failureCounts).toEqual({ schema: 1, evidence: 1, coverage: 1, booking: 1 });
  expect(first?.items.map((i) => i.title)).toEqual(["Gate", "Lookout", "Lake"]);
  call.mockRejectedValueOnce(new Error("xAI timed out with private detail"));
  const timed = await extractSections({ ...input, text, checkpoint, previous });
  expect(timed?.items).toEqual(first?.items);
  expect(timed?.failureCounts).toEqual({ timeout: 1 });
  expect(JSON.stringify([timed, previous])).not.toMatch(/private detail|Unrelated|XXXXX/);
  const retry = await extractSections({ ...input, text, checkpoint, previous });
  expect(rows(call.mock.calls.at(-1)![0]).map((r) => r[1])).toEqual([
    "Bridge",
    "Tower",
    "Pier",
    "Booked train: Harbor to Hill",
  ]);
  expect(retry?.progress).toEqual({ total: 1, failed: 0, completed: 1, pending: 0 });
  expect(retry?.items.map((i) => i.title)).toEqual([
    "Gate",
    "Bridge",
    "Tower",
    "Pier",
    "Lookout",
    "Harbor to Hill",
    "Lake",
  ]);
  expect(retry?.items.every((i) => i.sectionKey === "section-1")).toBe(true);
  expect(retry?.items[5]).toMatchObject({
    kind: "train",
    fromPlace: "Harbor",
    toPlace: "Hill",
    departAt: "2026-05-02",
  });
  await extractSections({ ...input, text, previous });
  expect(call).toHaveBeenCalledTimes(3);
});

test("mixed proposals on a single line retain accepted siblings without replay duplicates", async () => {
  const text = "Day 1 Harbor 5/1\nBay and Fort\nDay 2 Harbor 5/2\nPier\n# ORIGINAL";
  let previous: SectionCheckpoint | undefined;
  call.mockResolvedValueOnce(
    response({ items: [proposal(2, "Bay"), proposal(2, "Bad"), proposal(4, "Pier")], skip: [1, 3] }),
  );
  const first = await extractSections({
    ...input,
    text,
    checkpoint: async (value) => {
      previous = value;
    },
  });
  expect(first?.items.map((i) => i.title)).toEqual(["Bay", "Pier"]);
  call.mockResolvedValueOnce(response({ items: [proposal(1, "Bay"), proposal(1, "Fort")], skip: [] }));
  const retry = await extractSections({ ...input, text, previous });
  expect(retry?.items.map((i) => i.title)).toEqual(["Bay", "Fort", "Pier"]);
  expect(rows(call.mock.calls.at(-1)![0])).toHaveLength(1);
});

test("inline optional dates do not move meals, and sensitive log and obsolete lines stay out of requests", async () => {
  const text = [
    "Day 1 Northport 5/1",
    "Hotel (TBD) near station",
    "Optional Lantern Festival (5/9)",
    "Lunch at Fern",
    "Day 2 Northport 5/2",
    "Cafe South",
    "# Email log",
    "Sent | Subject | Sender",
    "5/3 | Hidden message | Hidden sender",
    "# ORIGINAL PLAN",
    "Day 3 Northport 5/4",
    "Hidden visit",
  ].join("\n");
  const result = await extractSections({ ...input, text });
  expect(result?.items.map((i) => [i.title, i.checkIn])).toEqual([
    ["Lantern Festival (5/9)", null],
    ["Lunch at Fern", "2026-05-01"],
    ["Cafe South", "2026-05-02"],
  ]);
  expect(JSON.stringify(call.mock.calls)).not.toMatch(/Hidden|TBD|Sender/);
});

test("table dates stay local, empty columns do not shift private fields, and safe times survive", async () => {
  const text = [
    "Day 1 Northport 5/1",
    "Date | Restaurant | Details | Confirmation",
    "5/4 | Cafe Blue | 7:30 PM | PRIVATE01",
    "5/5 | Cafe Blue | | PRIVATE02",
    "Lunch at Fern",
    "# Document References",
    "Secret memo",
  ].join("\n");
  call.mockImplementationOnce(async (req) => {
    expect(JSON.stringify(req.input)).not.toMatch(/PRIVATE|Secret memo/);
    return response({
      items: [
        proposal(2, "Cafe Blue", "food"),
        proposal(3, "Cafe Blue", "food"),
        proposal(4, "Lunch at Fern", "food"),
      ],
      skip: [1],
    });
  });
  const result = await extractSections({ ...input, text });
  expect(result?.items.map((i) => [i.title, i.checkIn, i.startTime])).toEqual([
    ["Cafe Blue", "2026-05-04", "19:30"],
    ["Cafe Blue", "2026-05-05", null],
    ["Lunch at Fern", "2026-05-01", null],
  ]);
});

test("diagnostic categories for provider, privacy, budget and deadline contain no private strings", async () => {
  const text = "Day 1 Harbor 5/1\nPier\n# ORIGINAL";
  call.mockRejectedValueOnce(new Error("Confidential"));
  expect((await extractSections({ ...input, text }))?.failureCounts).toEqual({ provider: 1 });
  call.mockResolvedValueOnce(response({ items: [proposal(2, "password")], skip: [1] }));
  expect((await extractSections({ ...input, text }))?.failureCounts).toEqual({ privacy: 1 });
  reserve.mockResolvedValueOnce(false);
  expect((await extractSections({ ...input, text }))?.failureCounts).toEqual({ budget: 1 });
  expect((await extractSections({ ...input, text, deadline: 0 }))?.failureCounts).toEqual({ deadline: 1 });
  expect(call).toHaveBeenCalledTimes(2);
});

test("time labels and explicit clocks survive without prices, seat details or model-invented cities", async () => {
  const text = [
    "Day 1 Harbor 5/1",
    "Morning Cafe Fern | Price: 100",
    "Cafe May at 7 PM | Seat: Sensitive",
    "Hotel (TBD)",
    "# ORIGINAL",
  ].join("\n");
  call.mockResolvedValueOnce(
    response({
      items: [{ ...proposal(2, "Cafe Fern", "coffee"), city: "Guess" }, proposal(3, "Cafe May", "food")],
      skip: [1],
    }),
  );
  const result = await extractSections({ ...input, text });
  expect(result?.items[0]).toMatchObject({
    title: "Cafe Fern",
    city: null,
    notes: "Morning",
    startTime: null,
  });
  expect(result?.items[1]).toMatchObject({ title: "Cafe May", startTime: "19:00" });
  expect(JSON.stringify(call.mock.calls)).not.toMatch(/Sensitive|100|TBD/);
});

test("fully checked legacy checkpoints resume without adding a paid request", async () => {
  let previous: SectionCheckpoint | undefined;
  const first = await extractSections({
    ...input,
    checkpoint: async (value) => {
      previous = structuredClone(value);
    },
  });
  for (const result of Object.values(previous!.done)) {
    delete result.positions;
    delete result.retry;
  }
  call.mockClear();
  const resumed = await extractSections({ ...input, previous });
  expect(call).not.toHaveBeenCalled();
  expect(resumed?.items).toEqual(first?.items);
});

function outline(pdf: boolean) {
  const lines = [
    "Overview",
    "Assumptions: Depart 5/08/32, return 5/12",
    "Itinerary",
    "Take-off from Harbor",
    "5/8",
    "Lose 8 hours",
    "Land in Lake City @3:00PM",
    "5/9 (West)",
    "Pine Inn (2 nights)",
    "700 yen",
    "Coffee stand",
    "Backups",
    "Rain Gallery",
    "5/10",
    ...Array.from({ length: 34 }, (_, i) => "Garden " + i),
    "5/11",
    "Hotel Birch",
    "Pier",
    "5/12",
    "Depart from Lake City Airport @6:00PM",
    "Things to Bring",
    "Hiking shoes",
    "Other Places",
    "South Park",
  ];
  return {
    ...input,
    name: pdf ? "Itinerary.pdf" : "Itinerary.docx",
    autoRetry: true,
    pdf,
    text: lines.map((line, i) => (pdf ? (i % 2 ? "● " : "○ ") + line : line)).join("\n"),
  };
}

function labelRequest(req: Request) {
  expect(req.format?.name).toBe("plan_labels");
  return JSON.parse((req.input[1] as { content: string }).content) as Record<string, string>;
}

test.each([false, true])(
  "daily outlines preserve travel dates, stays and alternatives, PDF=%s",
  async (pdf) => {
    call.mockImplementation(async (req) => {
      const labels = labelRequest(req);
      return response(
        Object.fromEntries(
          Object.entries(labels).map(([k, v]) => [k, v === "Coffee stand" ? "coffee" : "sites"]),
        ),
      );
    });
    const result = await extractSections(outline(pdf));
    expect(result?.progress).toMatchObject({ failed: 0, pending: 0 });
    expect(result?.coverage).toEqual({ start: "2032-05-08", end: "2032-05-12", uncertain: false });
    expect(result?.items.slice(0, 5)).toMatchObject([
      { title: "Take-off from Harbor", kind: "idea", category: "travel", checkIn: "2032-05-08" },
      { title: "Land in Lake City", checkIn: "2032-05-09", startTime: "15:00" },
      { title: "Pine Inn", kind: "hotel", checkIn: "2032-05-09", checkOut: "2032-05-11", proposedStay: true },
      { title: "Coffee stand", checkIn: "2032-05-09", category: "coffee" },
      { title: "Rain Gallery", optionalPlan: true, checkIn: null },
    ]);
    expect(result?.items.find((i) => i.title === "Hotel Birch")).toMatchObject({
      checkIn: "2032-05-11",
      checkOut: null,
    });
    expect(result?.items.at(-2)).toMatchObject({ startTime: "18:00", checkIn: "2032-05-12" });
    expect(result?.items.at(-1)).toMatchObject({ title: "South Park", optionalPlan: true, checkIn: null });
    expect(JSON.stringify(call.mock.calls)).not.toMatch(/Hiking shoes|700 yen|Take-off|Pine Inn|Airport/);
  },
);

test("automatic recovery only sends missing labels and cannot substitute new model titles", async () => {
  const batches: string[][] = [];
  call.mockImplementation(async (req) => {
    const labels = labelRequest(req);
    batches.push(Object.values(labels));
    return response(
      Object.fromEntries(
        Object.entries(labels).map(([k, v]) => [
          k,
          v === "Coffee stand" && batches.length === 1 ? "fabricated" : "sites",
        ]),
      ),
    );
  });
  const result = await extractSections(outline(true));
  expect(batches.at(-1)).toEqual(["Coffee stand"]);
  expect(result?.progress.completed).toBe(result?.progress.total);
  expect(result?.items.filter((i) => i.title === "Coffee stand")).toHaveLength(1);
  expect(result?.items.map((i) => i.title)).not.toContain("fabricated");
  expect(result?.failureCounts.schema).toBe(1);
});

test("timeout recovery is bounded and retains local rows without re-requesting successful sections", async () => {
  const requests: string[][] = [];
  call.mockImplementation(async (req) => {
    const labels = labelRequest(req);
    requests.push(Object.values(labels));
    if (Object.values(labels).includes("Coffee stand")) throw new Error("xAI timed out");
    return response(Object.fromEntries(Object.keys(labels).map((k) => [k, "sites"])));
  });
  let previous: SectionCheckpoint | undefined;
  const result = await extractSections({
    ...outline(false),
    checkpoint: async (cp) => {
      previous = structuredClone(cp);
    },
  });
  expect(result?.progress.failed).toBe(1);
  expect(result?.failureCounts.timeout).toBe(2);
  expect(requests.filter((r) => r.includes("Pier"))).toHaveLength(1);
  expect(result?.items[0].checkIn).toBe("2032-05-08");
  expect(result?.items.filter((i) => i.kind === "hotel")).toHaveLength(2);
  call
    .mockClear()
    .mockImplementation(async (req) =>
      response(Object.fromEntries(Object.keys(labelRequest(req)).map((k) => [k, "sites"]))),
    );
  const resumed = await extractSections({ ...outline(false), previous });
  expect(call).toHaveBeenCalledTimes(1);
  expect(resumed?.progress.failed).toBe(0);
  expect(resumed?.items.filter((i) => i.kind === "hotel")).toHaveLength(2);
});

test("keep ticket PDFs out of the outline reader and never guess the year of an incomplete outline", async () => {
  const original = outline(true);
  expect(await extractSections({ ...original, text: "Boarding pass\n" + original.text })).toBeNull();
  const undated = await extractSections({
    ...original,
    offline: true,
    text: original.text.replace("5/08/32", "5/8"),
  });
  expect(undated?.coverage.uncertain).toBe(true);
  expect(undated?.items.every((i) => !i.checkIn && !i.checkOut)).toBe(true);
  expect(call).not.toHaveBeenCalled();
});

test("a bare place labeled as lodging and a named guide stay dated for manual review", async () => {
  const plan = outline(true);
  const text = plan.text.replace("Coffee stand", "Lake Suisen\n○ Harbor Premade Guide");
  call.mockImplementation(async (req) => {
    const labels = labelRequest(req);
    return response(
      Object.fromEntries(
        Object.entries(labels).map(([k, v]) => [k, v === "Lake Suisen" ? "hotel" : "sites"]),
      ),
    );
  });
  const result = await extractSections({ ...plan, text });
  expect(result?.items.filter((i) => i.notes.startsWith("Check original:"))).toMatchObject([
    { kind: "idea", title: "Lake Suisen", checkIn: "2032-05-09", checkOut: null },
    { kind: "idea", title: "Harbor", checkIn: "2032-05-09" },
  ]);
  expect(result?.items.filter((i) => i.kind === "hotel")).toHaveLength(2);
  expect(result?.progress.failed).toBe(0);
  expect(call).toHaveBeenCalledTimes(result!.progress.total);
});
