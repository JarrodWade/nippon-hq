import { afterEach, expect, it, vi } from "vitest";
import type { ImportItem } from "../src/lib/contract";
import { blankImportItem, eventFromEvidence, stayDatesFromEvidence } from "../src/lib/import-evidence";
import { importModelSchema } from "../src/lib/import-model";
import { previewImport } from "../src/lib/import-plan";
import { suggestedCheckouts } from "../src/lib/import-review";
import { addTripEmail } from "../src/lib/trip-documents";
import { extractDocumentUnit } from "../src/lib/document-extract";
import { saveImport } from "../src/lib/import-save";
import { listIdeas } from "../src/lib/plan";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const trip = { cities: [], stays: [], flights: [], trains: [], ideas: [] };
const first = blankImportItem({ kind: "hotel", title: "Maple Inn", checkIn: "2030-03-09", proposedStay: true });
const next = { ...first, title: "River Lodge", checkIn: "2030-03-14", checkOut: "2030-03-16" };
const rows = (...items: ImportItem[]) => items.map((item, i) => ({ item, key: String(i), docId: "file" + i }));

it("uses the next local check-in regardless of upload order, without editing the original", () => {
  const proposed = suggestedCheckouts(trip, rows(next, first));
  expect([...proposed]).toEqual([["1", { date: next.checkIn, hotel: next.title,
    reason: "Checkout inferred from check-in at River Lodge." }]]);
  expect(first.checkOut).toBeNull();
  expect(suggestedCheckouts(trip, rows(first, next, first, next)).size).toBe(2);
  expect(suggestedCheckouts(trip, rows(first, next), new Set(), {"0":true}).size).toBe(1);
  expect(suggestedCheckouts(trip, rows(first, next), new Set(), {"1":true}).size).toBe(0);
  expect(suggestedCheckouts(trip, rows(first, next), new Set(["1"])).size).toBe(0);
});

it("never changes a known date or guesses across a gap, split group or competing stay", () => {
  const overnight = blankImportItem({ kind:"flight", title:"Overnight", departAt:"2030-03-13T23:00:00", arriveAt:"2030-03-14T08:00:00" });
  for (const items of [
    [first], [{ ...first, checkOut:"2030-03-12" }, next], [first, { ...next, optionalPlan:true }],
    [first, { ...next, checkIn:"2030-04-14", checkOut:"2030-04-15" }],
    [{ ...first, travelers:"Aki" }, { ...next, travelers:"Mina" }],
    [{ ...first, participantIds:["a"] }, { ...next, participantIds:["b"] }],
    [first, next, { ...next, title:"Other option" }], [first, next, overnight],
    [first, next, { ...overnight, kind:"train" as const }],
    [first, next, { ...next, checkIn:null, checkOut:"2030-03-11" }],
  ]) expect(suggestedCheckouts(trip, rows(...items)).size).toBe(0);
});

it("rejects administrative dates and shared fallback times across hotel blocks", () => {
  expect(stayDatesFromEvidence("Check-in: 15:00\nPayment date: 2031-04-03", {}).checkIn).toBeNull();
  const input = "Hotel: A\nCheck-in: 15:00\nHotel: B\nCheckout: 11:00\n2030-01-07 - 2030-01-09";
  expect(stayDatesFromEvidence(input, {})).toEqual({checkIn:null,checkOut:null,checkInTime:null,checkOutTime:null});
});

it("keeps codes in the original ticket and out of shared notes, including legacy waiting items", async () => {
  const codes = "Pickup code:\nQX1234\n座席 9B\n引換票番号 987654321";
  const raw = "ローソンチケット\n公演名: Test Concert\n公演日: 2030年3月10日 開場 17:00 開演 18:30\n" + codes;
  const event = eventFromEvidence(raw, {})!;
  expect(event).toMatchObject({ title:"Test Concert", checkIn:"2030-03-10", startTime:"18:30", notes:"" });
  const doc = await addTripEmail({name:"Show ticket",text:raw});
  await saveImport({ documentIds:[doc.id], waiting:true, approved:[], items:[
    {...event, notes:codes, sourceDocumentId:doc.id},
  ]});
  const saved = (await listIdeas(null)).find(i=>i.title===event.title);
  expect(saved).toBeDefined();
  expect(JSON.stringify(saved)).not.toMatch(/QX1234|9B|987654321/);
});

it("uses the same reduced fields in a screenshot and email, retaining routes, local times, names and references", async () => {
  const flight = blankImportItem({kind:"flight",title:"JL 99",airline:"JAL",flightNumber:"JL99",
    fromPlace:"LAX", toPlace:"HND", departAt:"2031-03-09T22:45:00", arriveAt:"2031-03-11T05:00:00",
    confirmation:"LXM456", travelers:"Jarrod"});
  vi.stubEnv("XAI_API_KEY","mock");
  const fetch = vi.fn(async (_url:string, req:RequestInit) => {
    const {input,text} = JSON.parse(String(req.body));
    const image = input[1].content.some((c:{type:string})=>c.type==="input_image");
    const expected = importModelSchema(image?"sourceIndex":"attachmentIndex", image);
    expect(text.format.schema).toEqual(expected);
    const keys = expected.properties.items.items.required;
    for (const field of ["assignments","seat","car","notes","url"]) expect(keys).not.toContain(field);
    expect(keys.includes("bookingEvidence")).toBe(image);
    const result = Object.fromEntries(keys.map(k=>[k,k==="intent"?"booking":flight[k as keyof ImportItem]??null]));
    return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({items:[result]})}]}]});
  });
  vi.stubGlobal("fetch",fetch);
  const draft = await previewImport({text:"",imageDataUrl:"data:image/png;base64,AA==",sessionHash:"simple"});
  const primary = await addTripEmail({text:"Flight confirmation JL99 LAX → HND",name:"Flight"});
  const mail = await extractDocumentUnit({primary,siblings:[]},{sessionHash:"simple"});
  for(const items of [draft.items, mail?.extractedItems]) expect(items).toMatchObject([flight]);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps hotel dates local to one stay even with only one set of labels in a multi-stay source", async () => {
  const text = "Maple Inn\nCheck-in: 2030-03-09\nCheckout: 2030-03-14\nNext property on the itinerary";
  const items = [first, { ...next, checkOut: null }];
  vi.stubEnv("XAI_API_KEY", "mock");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({status:"completed", output:[
    {type:"message",content:[{type:"output_text", text:JSON.stringify({items})}]},
  ]})));
  const preview = await previewImport({text,sessionHash:"dates"});
  const primary = await addTripEmail({text,name:"Hotel reservation"});
  const mail = await extractDocumentUnit({primary,siblings:[]},{sessionHash:"dates"});
  for (const results of [preview.items, mail?.extractedItems]) {
    expect(results?.map(i=>[i.checkIn,i.checkOut])).toEqual([[first.checkIn,null],[next.checkIn,null]]);
  }
});

it("doesn't lose an unrelated stop when a correction returns only the missing booking", async () => {
  const primary = await addTripEmail({text:"Hotel reservation: River Lodge\nCheck-in: 2030-03-14\nCheckout: 2030-03-16\nLunch at Soup House",name:"Lodging"});
  const lunch = blankImportItem({kind:"idea",title:"Soup House", category:"food"});
  vi.stubEnv("XAI_API_KEY","mock");
  const reply = (items: ImportItem[]) => Response.json({status:"completed",output:[
    {type:"message",content:[{type:"output_text",text:JSON.stringify({items})}]},
  ]});
  const fetch = vi.fn().mockResolvedValueOnce(reply([lunch])).mockResolvedValueOnce(reply([next]));
  vi.stubGlobal("fetch",fetch);
  const mail = await extractDocumentUnit({primary,siblings:[]},{sessionHash:"retry"});
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(mail?.extractedItems).toContainEqual(expect.objectContaining({title:"Soup House"}));
  expect(mail?.extractionStatus).toBe("needs_attention");
});
