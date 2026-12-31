import sharp from "sharp";
import { z } from "zod";
import { sql, transaction } from "@/lib/db";
import { error, json, readJson, withTrip } from "@/lib/http";
import { sniffImage, sniffPdf } from "@/lib/photos";
import { ticketUrl } from "@/lib/ticket-suggestions";
import { currentTrip, TRIP_HEADER } from "@/lib/trip-context";
import { listWalletTickets, ticketFile } from "@/lib/wallet-tickets";

const key = z.strictObject({ id: z.uuid(), revision: z.uuid() });
const identifier = z.string().trim().min(1).max(256).regex(/^[^\x00-\x1f]+$/);
const details = z.strictObject({
  name: z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f]+$/),
  date: z.iso.date().refine(value => !value.startsWith("0000")).nullable(),
  ideaId: identifier.nullable(),
  viewerIds: z.array(identifier).max(100),
  url: z.string().trim().refine(value => !!ticketUrl(value)).nullable(),
});
const create = details.extend({ documentId: identifier.nullable(), chatMessageId: identifier.nullish() });
const edit = details.extend(key.shape);
type FileData = { bytes: Buffer; mime: string; preview: Buffer | null };
const invalid = () => error("Check your ticket details and who can view it.", 400);
const missing = () => error("Ticket unavailable. Refresh Wallet.", 404);
const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
};

function tickets(request: Request, run: () => Promise<Response>) {
  return withTrip(request, { mutate: request.method !== "GET" }, async () => {
    const { tripId, user } = currentTrip();
    const headers = request.headers;
    if ((headers.has("x-wallet-owner") && headers.get("x-wallet-owner") !== user.id) ||
        (headers.has("x-offline-owner") && (headers.get("x-offline-owner") !== user.id || headers.get(TRIP_HEADER) !== tripId))) {
      return error("Account changed. Refresh the trip.", 403);
    }
    return run();
  });
}

export function GET(request: Request) {
  return tickets(request, async () => {
    const params = new URL(request.url).searchParams;
    if (!params.has("id")) return json({ tickets: await listWalletTickets() });
    const id = z.uuid().safeParse(params.get("id"));
    if (!id.success) return missing();
    const file = await ticketFile(id.data, params.get("preview") === "1");
    if (!file) return missing();
    const disposition = params.get("download") === "1" ? "attachment" : "inline";
    return new Response(new Blob([new Uint8Array(file.bytes)]).stream(), { headers: {
      "cache-control": "private, no-store",
      "content-type": file.mime,
      "content-disposition": `${disposition}; filename="ticket.${extensions[file.mime]}"`,
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    } });
  });
}

async function ticketSource(data: z.infer<typeof create>, file?: File): Promise<FileData | null> {
  const { tripId, user } = currentTrip();
  let bytes: Buffer;
  if (data.chatMessageId) {
    // Lock until the wallet has its copy. A concurrent Clear Chat either
    // removes the source first or clears only the reference after saving.
    const [photo] = await sql<{ bytes: Uint8Array }>(
      `select i.bytes from chat_messages m join images i on i.id=m.image_id and i.trip_id=m.trip_id
       where m.trip_id=$1 and m.thread_user_id=$2 and m.author_id=$2 and m.role='user'
         and m.id=$3 and i.private_chat and i.private_owner_id=$2
       for share of m, i`,
      [tripId, user.id, data.chatMessageId],
    );
    if (!photo) throw Object.assign(new Error("Chat screenshot unavailable."), { status: 404 });
    bytes = Buffer.from(photo.bytes);
  } else if (data.documentId) {
    // The source must be the owner's actual folder document. An image ID,
    // booking grant or ticket share cannot be used to copy someone else's file.
    const [doc] = await sql<{ kind: string; bytes: Uint8Array | null }>(
      `select d.kind, i.bytes from trip_documents d left join images i
         on d.image_id=i.id and i.trip_id=d.trip_id and i.file_scope='original'
       where d.trip_id=$1 and d.created_by=$2 and d.id=$3 and d.deleted_at is null`,
      [tripId, user.id, data.documentId],
    );
    if (!doc || (data.url ? doc.kind !== "email" : doc.kind !== "file" || !doc.bytes)) {
      throw Object.assign(new Error("Document unavailable."), { status: 404 });
    }
    if (data.url) return null;
    bytes = Buffer.from(doc.bytes!);
  } else if (file) {
    bytes = Buffer.from(await file.arrayBuffer());
  } else {
    return null;
  }
  if (!data.chatMessageId && sniffPdf(bytes) && bytes.length <= 8 * 1024 * 1024) return { bytes, mime: "application/pdf", preview: null };
  const mime = sniffImage(bytes);
  if (mime) {
    const preview = await sharp(bytes, { limitInputPixels: 25_000_000 })
      .rotate().resize(144, 168, { position: "top" }).flatten({ background: "white" })
      .jpeg({ quality: 80 }).toBuffer().catch(() => null);
    if (preview) return { bytes, mime, preview };
  }
  throw Object.assign(new Error("Choose a PDF, JPEG, PNG or WebP ticket."), { status: 400 });
}

async function save(data: z.infer<typeof create> | z.infer<typeof edit>, source?: FileData | null) {
  const { tripId, user } = currentTrip();
  const viewers = [...new Set(data.viewerIds)];
  if (viewers.includes(user.id)) return invalid();
  return transaction(async q => {
    // Coordinate membership changes and the per-wallet cap with concurrent saves.
    const [member] = await q(
      `select 1 from trips t join trip_members m on m.trip_id=t.id
       where t.id=$1 and t.deleted_at is null and m.user_id=$2 for update of t`,
      [tripId, user.id],
    );
    if (!member) return missing();
    if (viewers.length) {
      const members = await q("select user_id from trip_members where trip_id=$1 and user_id=any($2::text[])", [tripId, viewers]);
      if (members.length !== viewers.length) return invalid();
    }
    if (data.ideaId) {
      const [idea] = await q(`select 1 from ideas i left join cities c on c.id=i.city_id
        where i.trip_id=$1 and i.id=$2 and i.deleted_at is null and c.deleted_at is null`, [tripId, data.ideaId]);
      if (!idea) return error("Choose an activity on this trip.", 400);
    }
    const values = [tripId, user.id, data.name, data.date, data.ideaId, data.url];
    let id: string;
    if ("id" in data) {
      const [updated] = await q(
        `update wallet_tickets set name=$3, ticket_date=$4, idea_id=$5, url=$6, revision=gen_random_uuid()
         where trip_id=$1 and owner_id=$2 and id=$7 and revision=$8 and (url is null)=($6::text is null)
         returning id`,
        [...values, data.id, data.revision],
      );
      if (!updated) return missing();
      id = data.id;
      await q("delete from wallet_ticket_viewers where ticket_id=$1", [id]);
    } else {
      const [count] = await q<{ total: number }>("select count(*)::int as total from wallet_tickets where trip_id=$1 and owner_id=$2", [tripId, user.id]);
      if (count.total >= 100) return error("You can save up to 100 tickets per trip.", 429);
      const [added] = await q<{ id: string }>(
        `insert into wallet_tickets(trip_id,owner_id,name,ticket_date,idea_id,url,document_id,chat_message_id,mime,bytes,preview)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         on conflict do nothing returning id`,
        [...values, data.documentId, data.chatMessageId ?? null, source?.mime ?? null, source?.bytes ?? null, source?.preview ?? null],
      );
      if (!added) return error(data.chatMessageId ? "This screenshot is already in Wallet." : "This document is already in Wallet.", 409);
      id = added.id;
    }
    if (viewers.length) await q(
      `insert into wallet_ticket_viewers(ticket_id,trip_id,owner_id,viewer_id)
       select $1,$2,$3,unnest($4::text[])`, [id, tripId, user.id, viewers],
    );
    return json((await listWalletTickets(id))[0], "id" in data ? 200 : 201);
  });
}

export function POST(request: Request) {
  return tickets(request, async () => {
    if (Number(request.headers.get("content-length")) > 4_200_000) return error("Use a file up to 4 MB.", 413);
    const form = await request.formData().catch(() => null);
    const raw = form?.get("details");
    if (!form || typeof raw !== "string" || raw.length > 16_384) return invalid();
    let value: unknown;
    try { value = JSON.parse(raw); } catch { return invalid(); }
    const input = create.safeParse(value);
    if (!input.success) return invalid();
    const data = input.data;
    const file = form.get("file");
    if (data.chatMessageId) {
      if (request.headers.get("x-wallet-owner") !== currentTrip().user.id) return error("Account changed. Refresh the trip.", 403);
      if (file !== null || data.documentId || data.url || data.viewerIds.length) return invalid();
      return transaction(async () => save(data, await ticketSource(data)));
    }
    if (file !== null && (!(file instanceof File) || form.getAll("file").length !== 1 || data.documentId || data.url)) return invalid();
    if (file && file.size > 4_000_000) return error("Use a file up to 4 MB.", 413);
    if (!file && !data.documentId && !data.url) return invalid();
    return save(data, await ticketSource(data, file ?? undefined));
  });
}

export function PATCH(request: Request) {
  return tickets(request, async () => {
    const input = edit.safeParse(await readJson(request, 16_384));
    return input.success ? save(input.data) : invalid();
  });
}

export function DELETE(request: Request) {
  return tickets(request, async () => {
    const input = key.safeParse(await readJson(request, 512));
    if (!input.success) return invalid();
    const { tripId, user } = currentTrip();
    const [removed] = await sql(
      "delete from wallet_tickets where trip_id=$1 and owner_id=$2 and id=$3 and revision=$4 returning id",
      [tripId, user.id, input.data.id, input.data.revision],
    );
    return removed ? json({ removed: true }) : missing();
  });
}
