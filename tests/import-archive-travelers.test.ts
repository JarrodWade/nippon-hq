import { expect, it } from "vitest";
import { parseTripArchive } from "../src/lib/import-archive";
import { proposalService, serviceMatch, reviewParticipants } from "../src/lib/import-booking";

const lines = [
  "Island Trip Archive — Apr 1–6, 2031",
  "Archive compiled: May 3, 2032",
  "Itinerary & Planning Docs",
  "Draft: Apr 1–18, 2031",
  "Flights",
  "1. River — Sample Airlines PRIVATE",
  "Outbound — Tue Apr 1, 2031:",
  "AB 123: SEA 08:30 → SFO 10:35",
  "CD 12 (Sky): SFO 12:30 PM → KIX 4:00 PM Apr 2",
  "Return — Sun Apr 6, 2031:",
  "CD 23 (Sky): KIX 18:00 → SFO 10:00 same day",
  "AB 124: SFO 2:30 PM → SEA 4:30 PM",
  "Change history:",
  "Return: Apr 12 AB 456 KIX 09:00 → SEA 13:00",
  "2. Brook — Other Air PRIVATE",
  "Outbound: Apr 1 EF 74 SEA 9:15 AM → LAX; EF 94 LAX 12:50 PM → HND Apr 2 6:15 PM",
  "Return: Apr 18 EF 95 HND 4:10 PM → LAX; EF 75 LAX → SEA 2:30 PM",
  "Trains",
  "Date: Sun Apr 6, 2031 | Route: Hill → Bay",
  "Final booking: Express 21, 08:12 → 09:25, seat PRIVATE",
  "Original booking: Local 8, 12:03 → 15:00",
  "Hotels",
  "No hotel receipts found",
  "Email Log",
  "3. Fake — Not a traveler",
  "Return: Apr 11 GH 326 JFK → LAX",
];
const parse = (text: string) => parseTripArchive(text, "example")!;
const word = lines.join("\n");
const pdf = lines
  .map((line) =>
    /^(?:Outbound|Return|[A-Z]{2} \d|Change history|Date:|Final booking)/.test(line) ? "- " + line : line,
  )
  .join("\n")
  .replace("HND Apr 2", "HND Apr\n2")
  .replace("21,", "21 ,");

it("reads separate final journeys, preserving explicit local dates and incomplete clocks across Word and PDF", () => {
  const result = parse(word);
  expect(parse(pdf)).toEqual(result);
  expect(result.items).toHaveLength(9);
  expect(result.items.slice(0, 4).every((i) => i.travelers === "River")).toBe(true);
  expect(result.items.slice(4, 8).every((i) => i.travelers === "Brook")).toBe(true);
  expect(result.items[1].arriveAt).toBe("2031-04-02T16:00:00");
  expect(result.items[2].departAt).toBe("2031-04-06T18:00:00");
  expect(result.items[5].arriveAt).toBe("2031-04-02T18:15:00");
  expect(result.items[6].arriveAt).toBe("2031-04-18");
  expect(result.items[7]).toMatchObject({ departAt: "2031-04-18", arriveAt: "2031-04-18T14:30:00" });
  expect(result.items[8]).toMatchObject({
    kind: "train",
    trainNumber: "21",
    departAt: "2031-04-06T08:12:00",
    arriveAt: "2031-04-06T09:25:00",
    participantIds: null,
  });
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|Fake|Local 8|hotel|AB 456/);
});

it("uses existing service identity for replay and keeps independent travelers distinct", () => {
  const repeated = word.replace(lines[7], lines[7] + "\n" + lines[7]);
  const items = parse(repeated).items;
  expect(items).toHaveLength(9);
  const second = parse(pdf).items;
  for (const [index, item] of items.entries())
    expect(serviceMatch(proposalService(item), proposalService(second[index]))).toBe("same");
  const members = [
    { id: "1", name: "River" },
    { id: "2", name: "Brook" },
  ];
  expect(reviewParticipants(items[0], members).participantIds).toEqual(["1"]);
  expect(reviewParticipants(items[4], members).participantIds).toEqual(["2"]);
  expect(reviewParticipants(items[4], members.slice(0,1)).participantIds).toEqual([]);
  expect(reviewParticipants(items[8], members).participantIds).toBeNull();
  expect(reviewParticipants(items[0], [...members, { id: "3", name: "River" }]).participantIds).toEqual([]);
  const shared = parse(word.replace(lines[15], lines[6] + "\n" + lines[7]));
  expect(shared.items.filter((i) => i.title === "AB 123").map((i) => i.travelers)).toEqual(["River", "Brook"]);
});

it("never attributes unrecognized passenger blocks to a prior traveler or hijacks ordinary itineraries", () => {
  expect(
    parse(word.replace(lines[14], "2. ? — Other Air")).items.filter((i) => i.kind === "flight"),
  ).toHaveLength(4);
  expect(parseTripArchive(word.replace("Trip Archive", "Plans"), "sample")).toBeNull();
  expect(parse(word.replace("Trains", "Email log")).items).toHaveLength(8);
});
