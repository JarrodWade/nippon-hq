import { del, get, put } from "@vercel/blob";
import sharp from "sharp";
import { z } from "zod";
import { sha256 } from "@/lib/auth";
import { sql } from "@/lib/db";
import { error, json, readJson, withTrip } from "@/lib/http";
import { assertImage } from "@/lib/photos";
import { currentTripId, currentUser } from "@/lib/trip-context";
import type { Purchase } from "@/lib/wallet";

const details = z.strictObject({
  shop: z.string().trim().max(100),
  purchased: z.iso.date(),
  currency: z.enum(["JPY", "USD"]),
  amount: z.number().int().min(0).max(2147483647).nullable(),
  taxFree: z.boolean(),
});
const key = z.strictObject({ id: z.uuid(), revision: z.uuid() });
const columns = 'id, shop, purchased::text, currency, amount, tax_free as "taxFree", photos, revision';
const owned = "user_id=$1 and trip_id=$2";
const path = (id: string, photo: number | "preview") => "wallet/" + id + "/" + photo;
const missing = () => error("Receipt unavailable. Refresh the wallet.", 404);
const unavailable = () => error("Private photo storage is unavailable. Try again.", 503);

function wallet(request: Request, run: (scope: string[]) => Promise<Response>) {
  return withTrip(request, { mutate: request.method !== "GET" }, async () => {
    const owner = currentUser().id;
    if (request.headers.get("x-wallet-owner") !== owner) return error("Account changed. Refresh the trip.", 403);
    return run([owner, currentTripId()]);
  });
}

// Staged and retired rows are never visible. Keep the opaque paths until
// deletion succeeds, so interrupted uploads and deletes can be retried.
async function clean(scope: string[], ids: string[]) {
  if (!ids.length) return true;
  const rows = await sql<Pick<Purchase, "id" | "photos">>(
    "select id, photos from purchase_receipts where " + owned + " and not ready and id=any($3::uuid[])",
    [...scope, ids],
  );
  if (!rows.length) return true;
  try {
    await del(rows.flatMap(r => [path(r.id, "preview"), ...Array.from({ length: r.photos }, (_, i) => path(r.id, i))]));
    await sql("delete from purchase_receipts where " + owned + " and not ready and id=any($3::uuid[])", [...scope, ids]);
    return true;
  } catch {
    return false;
  }
}

export function GET(request: Request) {
  return wallet(request, async scope => {
    const query = new URL(request.url).searchParams;
    if (query.has("id")) {
      const id = query.get("id");
      const index = query.get("photo");
      if (!z.uuid().safeParse(id).success || !index || !/^(?:[0-3]|preview)$/.test(index)) return missing();
      const photo = index === "preview" ? index : Number(index);
      const [record] = await sql("select id from purchase_receipts where " + owned +
        " and ready and id=$3 and photos>$4", [...scope, id, photo === "preview" ? 0 : photo]);
      if (!record) return missing();
      try {
        const file = await get(path(String(record.id), photo), { access: "private", useCache: false });
        if (file?.statusCode !== 200) return unavailable();
        return new Response(file.stream, { headers: {
          "content-type": file.blob.contentType,
          "x-content-type-options": "nosniff",
          "cache-control": "private, no-store",
        } });
      } catch { return unavailable(); }
    }
    const check = query.has("check");
    const receipts = await sql<Purchase>("select " + (check ? "revision" : columns) + " from purchase_receipts where " + owned +
      " and ready order by purchased desc, created_at desc, id", scope);
    const version = sha256(JSON.stringify(receipts.map(r => r.revision)));
    if (check) return json({ version });
    const stale = await sql<{ id: string }>("select id from purchase_receipts where " + owned +
      " and not ready and created_at < now() - interval '1 hour' limit 50", scope);
    await clean(scope, stale.map(r => r.id));
    const [quote] = await sql<{ rate: string }>("select rate from fx_cache where id=1 and fetched_at > now() - interval '48 hours'");
    return json({ receipts, version, usdPerYen: quote ? Number(quote.rate) : null });
  });
}

export function POST(request: Request) {
  return wallet(request, async scope => {
    if (Number(request.headers.get("content-length")) > 4200000) return error("Use smaller photos.", 413);
    const form = await request.formData().catch(() => null);
    const raw = form?.get("details");
    if (typeof raw !== "string" || raw.length > 2048) return error("Missing receipt details.", 400);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return error("Invalid receipt details.", 400); }
    const data = details.safeParse(parsed);
    const files = form?.getAll("photo") ?? [];
    if (!data.success || !files.length || files.length > 4) return error("Check the details and choose 1–4 photos.", 400);
    const images = [];
    let total = 0;
    for (const file of files) {
      if (!(file instanceof File) || (total += file.size) > 4000000) return error("Use up to 4 MB per receipt.", 413);
      const bytes = Buffer.from(await file.arrayBuffer());
      images.push({ bytes, mime: assertImage(bytes) });
    }
    const id = crypto.randomUUID();
    const { shop, purchased, currency, amount, taxFree } = data.data;
    await sql(`insert into purchase_receipts(user_id,trip_id,id,shop,purchased,currency,amount,tax_free,photos,revision)
               values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [...scope, id, shop, purchased, currency, amount, taxFree, images.length, crypto.randomUUID()]);
    try {
      for (const [i, image] of images.entries()) {
        await put(path(id, i), image.bytes, { access: "private", contentType: image.mime, addRandomSuffix: false });
      }
    } catch {
      await clean(scope, [id]);
      return unavailable();
    }
    // The top of a receipt usually identifies the shop. A failed thumbnail
    // should never prevent access to the original photos.
    try {
      const preview = await sharp(images[0].bytes, { limitInputPixels: 25_000_000 })
        .rotate().resize(144, 168, { position: "top" }).flatten({ background: "white" })
        .jpeg({ quality: 80 }).toBuffer();
      await put(path(id, "preview"), preview, { access: "private", contentType: "image/jpeg", addRandomSuffix: false });
    } catch { /* The list falls back to a receipt icon. */ }
    const [saved] = await sql<Purchase>("update purchase_receipts set ready=true where " + owned +
      " and id=$3 returning " + columns, [...scope, id]);
    return json(saved, 201);
  });
}

export function PATCH(request: Request) {
  return wallet(request, async scope => {
    const input = details.extend(key.shape).safeParse(await readJson(request, 2048));
    if (!input.success) return error("Check your receipt details.", 400);
    const { id, revision, shop, purchased, currency, amount, taxFree } = input.data;
    const [saved] = await sql<Purchase>(`update purchase_receipts set shop=$5,purchased=$6,currency=$7,amount=$8,
      tax_free=$9, revision=$10 where ${owned} and ready and id=$3 and revision=$4 returning ${columns}`,
      [...scope, id, revision, shop, purchased, currency, amount, taxFree, crypto.randomUUID()]);
    return saved ? json(saved) : missing();
  });
}

export function DELETE(request: Request) {
  return wallet(request, async scope => {
    const input = z.array(key).min(1).max(500).safeParse(await readJson(request, 60000));
    if (!input.success) return error("Select receipts to delete.", 400);
    const rows = await sql<{ id: string }>(`update purchase_receipts set ready=false, shop='', amount=null, tax_free=false
      where ${owned} and ready and (id,revision) in (select * from unnest($3::uuid[], $4::uuid[])) returning id`,
      [...scope, input.data.map(r => r.id), input.data.map(r => r.revision)]);
    if (!rows.length) return missing();
    const removed = await clean(scope, rows.map(r => r.id));
    return json({ removed: rows.length, pending: !removed });
  });
}
