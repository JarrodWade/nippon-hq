import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/messages/route";
import { chatMessageSchema, type ChatMessage } from "@/lib/contract";
import { listMessages } from "@/lib/store";
import { listWalletTickets } from "@/lib/wallet-tickets";
import * as xai from "@/lib/xai";
import { mutateHeaders, openTestSession } from "./helpers";

const fields = { name: "teamLab Borderless", date: "2027-02-16", time: "14:00", live: false };
const call = (args: object, name = "preview_ticket") => ({ name, arguments: JSON.stringify(args), callId: name });
const reply = { text: "", output: [], citations: [], searched: false };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

async function send(caption = "", photo = true) {
  const headers = new Headers(mutateHeaders(await openTestSession()));
  headers.delete("content-type");
  const body = new FormData();
  if (caption) body.set("text", caption);
  if (photo) body.set("image", new File([new Uint8Array([255, 216, 255])], "entry.jpg"));
  vi.stubEnv("XAI_API_KEY", "synthetic");
  const res = await POST(new Request("http://local/api/messages", { method: "POST", headers, body }));
  expect(res.status).toBe(200);
  return (await res.json()).messages as ChatMessage[];
}

it("previews an uncaptioned ticket in the normal photo turn without writing, extra calls or code disclosure", async () => {
  const model = vi.spyOn(xai, "xaiRespond").mockResolvedValue({ ...reply, text: "unsafe code 123456789", toolCalls: [call(fields)] });
  const [photo, answer] = await send();
  expect(model).toHaveBeenCalledTimes(1);
  expect(model.mock.calls[0][0].input).toHaveLength(2);
  expect(model.mock.calls[0][0].tools).toMatchObject([{ name: "preview_ticket" }, { name: "preview_bookings" }, { name: "preview_receipt" }]);
  expect(answer).toMatchObject({ requestId: photo.requestId, actions: [], ticketDraft: fields });
  expect(answer.text).not.toContain("123456789");
  expect(chatMessageSchema.parse((await listMessages()).find(m => m.id === answer.id)).ticketDraft).toEqual(fields);
  expect(await listWalletTickets()).toEqual([]);
});

it("keeps captions such as save this ticket out of trip mutations and flags rotating passes", async () => {
  const model = vi.spyOn(xai, "xaiRespond").mockResolvedValue({ ...reply, toolCalls: [call({ ...fields, live: true })] });
  const [, replyMessage] = await send("Save this ticket please");
  expect(replyMessage.ticketDraft?.live).toBe(true);
  expect(replyMessage.text).toMatch(/live code/);
  expect(model.mock.calls[0][0].tools).toMatchObject([{ name: "preview_ticket" }, { name: "preview_bookings" }, { name: "preview_receipt" }]);
});

it("rejects invalid dates, extra recipients, mixed writes and ticket calls with no current image", async () => {
  const model = vi.spyOn(xai, "xaiRespond");
  for (const toolCalls of [
    [call({ ...fields, date: "2027-02-31" })],
    [call({ ...fields, viewerIds: ["someone"] })],
    [call(fields), call({ title: "Museum", category: "events" }, "add_idea")],
  ]) {
    model.mockResolvedValueOnce({ ...reply, toolCalls });
    const [, answer] = await send();
    expect(answer.ticketDraft).toBeUndefined();
    expect(answer.actions).toEqual([]);
    expect(answer.text).toContain("Add as ticket");
  }
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call(fields)] });
  const [, answer] = await send("What is the weather like tomorrow?", false);
  expect(answer.ticketDraft).toBeUndefined();
  expect(model.mock.calls.at(-1)![0].tools).not.toContainEqual(expect.objectContaining({ name: "preview_ticket" }));
});

it("leaves ordinary photos conversational", async () => {
  vi.spyOn(xai, "xaiRespond").mockResolvedValue({ ...reply, text: "This menu lists ramen.", toolCalls: [] });
  const [, answer] = await send();
  expect(answer.ticketDraft).toBeUndefined();
  expect(answer.text).toContain("ramen");
});

const reservation = { kind: "food", name: "Hikiniku To Come Shibuya", date: "2027-02-15", time: "13:00",
  endDate: null, endTime: null, origin: null, destination: null, number: null };

it("previews a reservation immediately and persists a private review without writing to Journey", async () => {
  const model = vi.spyOn(xai, "xaiRespond").mockResolvedValue({ ...reply, text: "Already booked for 1.",
    toolCalls: [call({ items: [reservation] }, "preview_bookings")] });
  const [photo, answer] = await send();
  expect(model).toHaveBeenCalledTimes(1);
  expect(model.mock.calls[0][0].input).toHaveLength(2);
  expect(answer).toMatchObject({ requestId: photo.requestId, actions: [], photoReview: { kind: "bookings", items: [reservation] } });
  expect(answer.text).not.toContain("Already booked");
  expect(chatMessageSchema.parse((await listMessages()).find(m => m.id === answer.id)).photoReview).toEqual(answer.photoReview);
  expect(await listWalletTickets()).toEqual([]);
});

it("offers receipt choices without sharing or creating an expense", async () => {
  const fields = { shop: "Coffee Stand", date: "2027-02-15", currency: "JPY", total: "700" };
  vi.spyOn(xai, "xaiRespond").mockResolvedValue({ ...reply, toolCalls: [call(fields, "preview_receipt")] });
  const [, answer] = await send();
  expect(answer).toMatchObject({ actions: [], expenseId: null, photoReview: { kind: "receipt", ...fields } });
});

it("blocks forged targets, malformed dates, mixed writes and reviews without the current image", async () => {
  const model = vi.spyOn(xai, "xaiRespond");
  const review = (item: object) => call({ items: [item] }, "preview_bookings");
  for (const toolCalls of [[review({ ...reservation, id: "wrong" })], [review({ ...reservation, time: "25:00" })],
    [review({ ...reservation, date: "2027-02-30" })], [review(reservation), call({}, "add_idea")]]) {
    model.mockResolvedValueOnce({ ...reply, toolCalls });
    const [, answer] = await send();
    expect(answer.photoReview).toBeUndefined();
    expect(answer.actions).toEqual([]);
  }
  model.mockResolvedValueOnce({ ...reply, toolCalls: [review(reservation)] });
  expect((await send("Check the restaurant please", false))[1].photoReview).toBeUndefined();
});

it("lets a routed boarding pass offer both schedule review and a private wallet copy", async () => {
  const leg = { ...reservation, name: "Air", kind: "flight", origin: "HND", destination: "CTS", number: "NH101" };
  vi.spyOn(xai, "xaiRespond").mockResolvedValue({ ...reply,
    toolCalls: [call({ items: [leg], pass: "static" }, "preview_bookings")] });
  const [, answer] = await send();
  expect(answer.ticketDraft).toEqual({ name: leg.name, date: leg.date, time: leg.time, live: false });
  expect(answer.photoReview).toMatchObject({ kind: "bookings", items: [leg] });
  expect(await listWalletTickets()).toEqual([]);
});
