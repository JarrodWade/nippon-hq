import { beforeAll, expect, it, vi } from "vitest";
import { put, get, del } from "@vercel/blob";
import { GET, POST, PATCH, DELETE } from "@/app/api/wallet/route";
import { parseAmount, runningTotal, type Purchase } from "@/lib/wallet";
import { openTestSession, mutateHeaders } from "./helpers";
import { sql } from "@/lib/db";

vi.mock("@vercel/blob", () => ({ put: vi.fn(), get: vi.fn(), del: vi.fn() }));
const info = { shop: "Sample Shop", amount: 1200, currency: "JPY", taxFree: true, purchased: "2027-02-16" };
const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
let mine: Headers, other: Headers;
beforeAll(async () => {
  mine = new Headers(mutateHeaders(await openTestSession("Joel")));
  other = new Headers(mutateHeaders(await openTestSession("Jarrod")));
  mine.set("x-wallet-owner", "m-joel");
  other.set("x-wallet-owner", "m-jarrod");
});

const url = "https://nipponhq.app/api/wallet";
function req(method: string, headers = mine, body?: unknown, suffix = "") {
  const copy = new Headers(headers);
  if (body instanceof FormData) copy.delete("content-type");
  return new Request(url + suffix, { method, headers: copy, body: body instanceof FormData ? body : JSON.stringify(body) });
}
function form(details: object = info, count = 2) {
  const data = new FormData();
  data.set("details", JSON.stringify(details));
  for (let i = 0; i < count; i++) data.append("photo", new Blob([png], { type: "image/png" }), "private.png");
  return data;
}
async function save(): Promise<Purchase> {
  const response = await POST(req("POST", mine, form()));
  expect(response.status).toBe(201);
  return response.json();
}

it("keeps photos, amounts and edits private even from the trip owner", async () => {
  const row = await save();
  const photo = "?id=" + row.id + "&photo=0";
  const key = { id: row.id, revision: row.revision };
  expect(row).toMatchObject({ ...info, photos: 2 });
  const preview = "?id=" + row.id + "&photo=preview";
  expect(put).toHaveBeenCalledTimes(3);
  expect(put).toHaveBeenCalledWith("wallet/" + row.id + "/preview", expect.any(Buffer),
    expect.objectContaining({ access: "private", contentType: "image/jpeg" }));
  expect(put).toHaveBeenCalledWith("wallet/" + row.id + "/0", expect.anything(), expect.objectContaining({ access: "private" }));
  expect(await (await GET(req("GET", other))).json()).toMatchObject({ receipts: [] });
  expect((await GET(req("GET", other, undefined, photo))).status).toBe(404);
  expect((await GET(req("GET", other, undefined, preview))).status).toBe(404);
  expect((await GET(req("GET", mine, undefined, preview + "1"))).status).toBe(404);
  expect((await PATCH(req("PATCH", other, { ...info, ...key }))).status).toBe(404);
  expect((await DELETE(req("DELETE", other, [key]))).status).toBe(404);
  expect(del).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
  const wrong = new Headers(other);
  wrong.set("x-wallet-owner", "m-joel");
  expect((await POST(req("POST", wrong, form()))).status).toBe(403);
  wrong.set("x-nippon-trip", "another");
  expect((await GET(req("GET", wrong))).status).toBe(404);
  expect((await GET(req("GET", new Headers()))).status).toBe(401);
  vi.mocked(get).mockResolvedValueOnce({ statusCode: 200, stream: new Blob([png]).stream(), blob: { contentType: "image/png" } } as Awaited<ReturnType<typeof get>>);
  const result = await GET(req("GET", mine, undefined, photo));
  expect(Buffer.from(await result.arrayBuffer())).toEqual(png);
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(get).toHaveBeenCalledWith("wallet/" + row.id + "/0", { access: "private", useCache: false });
  const jpeg = vi.mocked(put).mock.calls[2][1] as Buffer;
  expect(jpeg.subarray(0, 3).toString("hex")).toBe("ffd8ff");
  vi.mocked(get).mockResolvedValueOnce({ statusCode: 200, stream: new Blob([new Uint8Array(jpeg)]).stream(), blob: { contentType: "image/jpeg" } } as Awaited<ReturnType<typeof get>>);
  const thumb = await GET(req("GET", mine, undefined, preview));
  expect(Buffer.from(await thumb.arrayBuffer())).toEqual(jpeg);
  expect(thumb.headers.get("cache-control")).toBe("private, no-store");
  expect(get).toHaveBeenCalledWith("wallet/" + row.id + "/preview", { access: "private", useCache: false });
  const list = await (await GET(req("GET"))).json();
  expect(list.receipts).toEqual([row]);
  const updated = await (await PATCH(req("PATCH", mine, { ...key, ...info, amount: null }))).json();
  expect(updated.amount).toBeNull();
  const check = await (await GET(req("GET", mine, undefined, "?check=1"))).json();
  expect(Object.keys(check)).toEqual(["version"]);
  expect(check.version).not.toBe(list.version);
  expect((await DELETE(req("DELETE", mine, [key]))).status).toBe(404);
  const second = await save();
  const removed = await DELETE(req("DELETE", mine, [
    { id: row.id, revision: updated.revision }, { id: second.id, revision: second.revision },
  ]));
  expect(await removed.json()).toEqual({ removed: 2, pending: false });
  expect(del).toHaveBeenCalledWith(expect.arrayContaining(["wallet/" + row.id + "/1", "wallet/" + second.id + "/0",
    "wallet/" + row.id + "/preview", "wallet/" + second.id + "/preview"]));
  expect((await GET(req("GET", mine, undefined, preview))).status).toBe(404);
  expect((await GET(req("GET", mine, undefined, photo))).status).toBe(404);
});

it("rejects malformed uploads before storage and cleans up partial saves", async () => {
  vi.clearAllMocks();
  const invalid = form();
  invalid.set("photo", new Blob(["<svg/>"], { type: "image/jpeg" }));
  for (const input of [invalid, form(info, 5), form({ ...info, amount: 3.7 }), form({ ...info, purchased: "2027-02-30" })]) {
    expect((await POST(req("POST", mine, input))).status).toBe(400);
  }
  expect(put).not.toHaveBeenCalled();
  vi.mocked(put).mockResolvedValueOnce({} as Awaited<ReturnType<typeof put>>).mockRejectedValueOnce(Error("provider failure"));
  expect((await POST(req("POST", mine, form()))).status).toBe(503);
  expect(del).toHaveBeenCalledOnce();
  expect(await sql("select id from purchase_receipts")).toEqual([]);
  const { id, revision } = await save();
  vi.mocked(del).mockRejectedValueOnce(Error("provider failure"));
  expect(await (await DELETE(req("DELETE", mine, [{ id, revision }]))).json()).toEqual({ removed: 1, pending: true });
  await sql("update purchase_receipts set created_at=now()-interval '2 hours'");
  expect((await (await GET(req("GET"))).json()).receipts).toEqual([]);
  expect(await sql("select id from purchase_receipts")).toEqual([]);
});

it("keeps the originals when only preview storage fails", async () => {
  vi.mocked(put).mockResolvedValueOnce({} as Awaited<ReturnType<typeof put>>)
    .mockResolvedValueOnce({} as Awaited<ReturnType<typeof put>>).mockRejectedValueOnce(Error("preview failed"));
  const row = await save();
  expect(row.photos).toBe(2);
  expect((await GET(req("GET", mine, undefined, "?id=" + row.id + "&photo=preview"))).status).toBe(503);
  expect((await (await GET(req("GET"))).json()).receipts).toContainEqual(row);
});

it("counts each purchase once, separates currencies and marks missing amounts", () => {
  expect(parseAmount("1,234", "JPY")).toBe(1234);
  expect(parseAmount("1.2", "JPY")).toBeNaN();
  expect(parseAmount("1.20", "USD")).toBe(120);
  expect(parseAmount("1,2", "USD")).toBeNaN();
  expect(parseAmount("", "JPY")).toBeNull();
  const row: Purchase = { ...info, currency: "JPY", photos: 3, id: "1", revision: "a" };
  const wallet = { receipts: [row, { ...row, amount: null }], version: "", usdPerYen: 1/150 };
  expect(runningTotal(wallet)).toBe("¥1,200 · ≈ $8.00 · 1 without an amount");
  wallet.receipts.push({ ...row, currency: "USD" });
  expect(runningTotal(wallet)).toBe("¥1,200 · $12.00 · 1 without an amount");
});
