import { beforeAll, expect, it } from "vitest";
import { DELETE, GET, POST } from "@/app/api/tickets/route";
import { sql } from "@/lib/db";
import { createIdea } from "@/lib/plan";
import { clearPrivateChat, getImage, insertMessage, listMessages, saveImage } from "@/lib/store";
import { currentUser } from "@/lib/trip-context";
import { createTrip } from "@/lib/trips";
import type { WalletTicket } from "@/lib/wallet-ticket";
import { mutateHeaders, openTestSession, TEST_TRIP } from "./helpers";

const endpoint = "https://nipponhq.app/api/tickets";
const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
const owner = "m-jarrod", guest = "m-joel";
const cookies = new Map<string, string>();
beforeAll(async () => {
  cookies.set(owner, await openTestSession("Jarrod"));
  cookies.set(guest, await openTestSession("Joel"));
});

function save(chatMessageId: string, options: {
  user?: string; walletOwner?: string | null; trip?: string; details?: object; file?: boolean;
} = {}) {
  const user = options.user ?? owner;
  const headers = new Headers(mutateHeaders(cookies.get(user), options.trip ?? TEST_TRIP));
  headers.delete("content-type");
  if (options.walletOwner !== null) headers.set("x-wallet-owner", options.walletOwner ?? user);
  const form = new FormData();
  form.set("details", JSON.stringify({
    name: "Museum QR", date: "2027-02-15", ideaId: null, documentId: null,
    viewerIds: [], url: null, chatMessageId, ...options.details,
  }));
  if (options.file) form.set("file", new Blob([png], { type: "image/png" }), "qr.png");
  return POST(new Request(endpoint, { method: "POST", headers, body: form }));
}
const file = (id: string, user = owner, extra = "") =>
  GET(new Request(endpoint + "?id=" + id + extra, { headers: mutateHeaders(cookies.get(user)) }));
const remove = ({ id, revision }: WalletTicket) => DELETE(new Request(endpoint, {
  method: "DELETE", headers: mutateHeaders(cookies.get(owner)), body: JSON.stringify({ id, revision }),
}));

it("copies the original image once, stays private on a shared activity and survives Clear Chat", async () => {
  const { value: idea } = await createIdea({ category: "sites", title: "Museum" }, { name: "Jarrod", via: "app" });
  const imageId = await saveImage("image/png", png, null, "private-chat");
  const { id } = await insertMessage({ role: "user", authorId: owner, text: "Private message", imageId });
  const other = await insertMessage({ role: "user", authorId: owner, text: "Another turn" });
  const source = async () => (await listMessages()).find(m => m.id === id);
  expect(await source()).not.toHaveProperty("ticketSaved");
  const options = { details: { ideaId: idea.id } };
  const result = await save(id, options);
  expect(result.status).toBe(201);
  const ticket: WalletTicket = await result.json();
  expect(ticket).toMatchObject({ ownerId: owner, viewerIds: [], ideaId: idea.id, mime: "image/png", documentId: null });
  expect(JSON.stringify(ticket)).not.toContain(id);
  expect(await source()).toMatchObject({ ticketSaved: true });
  expect((await listMessages()).find(m => m.id === other.id)).not.toHaveProperty("ticketSaved");
  const again = await save(id, options);
  expect(again.status).toBe(409);
  expect((await again.json()).error).toMatch(/already in Wallet/);
  expect((await file(ticket.id, guest)).status).toBe(404);
  expect((await file(ticket.id, guest, "&preview=1")).status).toBe(404);
  expect((await remove(ticket)).status).toBe(200);
  expect(await source()).not.toHaveProperty("ticketSaved");
  expect((await getImage(imageId))?.bytes).toEqual(png);
  const resaved: WalletTicket = await (await save(id, options)).json();
  expect(resaved.id).not.toBe(ticket.id);
  expect(await source()).toMatchObject({ ticketSaved: true });
  await clearPrivateChat();
  expect(await getImage(imageId)).toBeNull();
  expect((await save(id)).status).toBe(404);
  expect(Buffer.from(await (await file(resaved.id)).arrayBuffer())).toEqual(png);
  expect((await file(resaved.id, owner, "&preview=1")).headers.get("content-type")).toBe("image/jpeg");
  expect(await sql("select chat_message_id from wallet_tickets where id=$1", [resaved.id])).toEqual([{ chat_message_id: null }]);
  expect((await remove(resaved)).status).toBe(200);
});

it("requires the exact private user message, current account, trip and image owner", async () => {
  const imageId = await saveImage("image/png", png, null, "private-chat");
  const requestId = crypto.randomUUID();
  const { id } = await insertMessage({ requestId, authorId: owner, role: "user", imageId, text: "Ticket" });
  const assistant = await insertMessage({ authorId: null, role: "assistant", imageId, text: "Response" });
  const otherAuthor = await insertMessage({ authorId: guest, role: "user", imageId, text: "Not mine" });
  const text = await insertMessage({ authorId: owner, role: "user", text: "No screenshot" });
  const trip = await createTrip(currentUser(), { name: "Other trip" });
  expect((await save(id, { walletOwner: null })).status).toBe(403);
  expect((await save(id, { walletOwner: guest })).status).toBe(403);
  expect((await save(id, { user: guest })).status).toBe(404);
  expect((await save(id, { trip: trip.id })).status).toBe(404);
  for (const wrong of [requestId, imageId, assistant.id, otherAuthor.id, text.id]) {
    expect((await save(wrong)).status).toBe(404);
  }
  for (const details of [{ viewerIds: [guest] }, { documentId: "other" }, { url: "https://example.org/ticket" }]) {
    expect((await save(id, { details })).status).toBe(400);
  }
  expect((await save(id, { file: true })).status).toBe(400);
  await sql("update images set private_owner_id=$2 where id=$1", [imageId,guest]);
  expect((await save(id)).status).toBe(404);
  await sql("update images set private_owner_id=$2, private_chat=false where id=$1", [imageId,owner]);
  expect((await save(id)).status).toBe(404);
  await sql("update images set private_chat=true where id=$1", [imageId]);
  await clearPrivateChat();
  expect(await sql("select id from wallet_tickets where chat_message_id=$1", [id])).toEqual([]);
});
