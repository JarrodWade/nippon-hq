import type { Member } from "./contract";
import { sql, transaction } from "./db";
import { parseSavedEmail, stripForwardPrefix } from "./email-text";
import { extractEmailAddress } from "./forward-address";
import { newId } from "./ids";
import { sniffImage, sniffPdf } from "./photos";
import { fetchReceivedAttachments, fetchReceivedEmail, listReceivedEmails, type ReceivedAttachment } from "./resend-receiving";
import { getForwardingAddress } from "./forward-address";
import { findVerifiedEmailOwner } from "./profile";
import { MAY_TRIP_ID, runWithTrip } from "./trip-context";
import { addTripEmail, addTripFile, WAITING_DOCUMENT_MAX } from "./trip-documents";
import { getTripMembership, listTripsForUser } from "./trips";

export const UNMATCHED_MAIL_MAX = 100;
const PULL_PAGE_MAX = 3;
const EMAIL_BODY_MAX = 200_000;
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const PDF_MAX_BYTES = 8 * 1024 * 1024;
const TINY_IMAGE_BYTES = 1024;
const ATTACHMENT_MAX = 8;

export type UnmatchedMail = {
  id: string;
  subject: string;
  fromEmail: string;
  createdAt: string;
};

export type PendingMail = UnmatchedMail & {
  returnPath: string;
};

type InboundRow = {
  id: string;
  resend_email_id: string;
  from_email: string;
  return_path: string;
  header_from: string;
  subject: string;
  body: string;
  trip_id: string | null;
  owner_user_id: string | null;
  status: "unmatched" | "pending" | "placed" | "discarded";
  created_at: string;
};

type InboundFileRow = {
  id: string;
  name: string;
  mime: string;
  bytes: Buffer | Uint8Array;
};

export async function receiveResendEmail(emailId: string, webhookFrom = "", webhookSubject = ""): Promise<{ status: "pending" | "unmatched" | "duplicate" }> {
  const existing = await sql<{ id: string }>("select id from inbound_mail where resend_email_id = $1", [emailId]);
  if (existing[0]) return { status: "duplicate" };

  const email = await fetchReceivedEmail(emailId);
  const attachments = await fetchReceivedAttachments(emailId);
  const fromEmail = extractEmailAddress(email.from || email.headerFrom || webhookFrom);
  const headerFrom = extractEmailAddress(email.headerFrom || email.from || webhookFrom);
  const returnPath = extractEmailAddress(email.returnPath);
  const parsed = emailBody(email.subject || webhookSubject, email.text, email.html);
  const files = keptAttachments(attachments);
  const owner = await matchVerifiedSender(fromEmail, headerFrom, returnPath);
  const saved = await rememberInbound({
    resendEmailId: emailId,
    fromEmail: headerFrom || fromEmail,
    returnPath,
    headerFrom,
    subject: parsed.name,
    body: parsed.body,
    tripId: null,
    ownerUserId: owner?.id ?? null,
    status: owner ? "pending" : "unmatched",
    files,
  });
  void saved;
  return { status: owner ? "pending" : "unmatched" };
}

export async function pullReceivedMail(): Promise<{ pulled: number }> {
  const address = await getForwardingAddress();
  if (!address) return { pulled: 0 };
  let after = "";
  let pulled = 0;
  for (let page = 0; page < PULL_PAGE_MAX; page += 1) {
    const listed = await listReceivedEmails(address, after);
    for (const email of listed.emails) {
      try {
        const result = await receiveResendEmail(email.id, email.from, email.subject);
        if (result.status !== "duplicate") pulled += 1;
      } catch (error) {
        const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
        if (status === 429) return { pulled };
      }
    }
    if (!listed.hasMore) break;
    after = listed.lastId;
  }
  return { pulled };
}

export async function pullReceivedMailQuietly(): Promise<void> {
  try {
    await pullReceivedMail();
  } catch {
    // Opening the app should still work if Resend is unavailable.
  }
}

export async function canSeeUnmatchedMail(tripId: string, userId: string): Promise<boolean> {
  const membership = await getTripMembership(tripId, userId);
  if (!membership) return false;
  const rows = await sql<{ ok: number }>(
    `select 1 as ok
     from trips t
     join trip_members owner_on_home
       on owner_on_home.trip_id = $2
      and owner_on_home.user_id = t.owner_id
     where t.id = $1
     limit 1`,
    [tripId, MAY_TRIP_ID],
  );
  return Boolean(rows[0]);
}

export async function listUnmatchedMail(): Promise<UnmatchedMail[]> {
  const rows = await sql<InboundRow>(
    `select id, resend_email_id, from_email, return_path, header_from, subject, body, trip_id, owner_user_id, status, created_at::text
     from inbound_mail
     where status = 'unmatched'
     order by created_at, id`,
  );
  return rows.map((row) => ({
    id: row.id,
    subject: stripForwardPrefix(row.subject) || "Forwarded email",
    fromEmail: row.from_email,
    createdAt: row.created_at,
  }));
}

export async function listPendingMailFor(userId: string): Promise<PendingMail[]> {
  const rows = await sql<InboundRow>(
    `select id, resend_email_id, from_email, return_path, header_from, subject, body, trip_id, owner_user_id, status, created_at::text
     from inbound_mail
     where status = 'pending' and owner_user_id = $1
     order by created_at, id`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    subject: stripForwardPrefix(row.subject) || "Forwarded email",
    fromEmail: row.from_email,
    returnPath: row.return_path,
    createdAt: row.created_at,
  }));
}

export async function listUnmatchedMailFor(tripId: string, userId: string): Promise<UnmatchedMail[]> {
  if (!(await canSeeUnmatchedMail(tripId, userId))) return [];
  return listUnmatchedMail();
}

async function requireUnmatchedMailAccess(tripId: string, userId: string): Promise<void> {
  if (!(await canSeeUnmatchedMail(tripId, userId))) {
    throw Object.assign(new Error("That email is not waiting"), { status: 404 });
  }
}

export async function assignUnmatchedMail(id: string, tripId: string, member: Member): Promise<void> {
  const membership = await getTripMembership(tripId, member.id);
  if (!membership) throw Object.assign(new Error("Trip not found"), { status: 404 });
  const rows = await sql<InboundRow>(
    `select id, resend_email_id, from_email, return_path, header_from, subject, body, trip_id, owner_user_id, status, created_at::text
     from inbound_mail where id = $1`,
    [id],
  );
  const mail = rows[0];
  if (!mail || (mail.status !== "unmatched" && mail.status !== "pending")) {
    throw Object.assign(new Error("That email is not waiting"), { status: 404 });
  }
  const files = await sql<InboundFileRow>("select id, name, mime, bytes from inbound_files where inbound_id = $1", [id]);
  const placed = await placeOnTrip(
    tripId,
    member,
    mail.subject,
    mail.body,
    files.map((file) => ({ name: file.name, mime: file.mime, bytes: Buffer.from(file.bytes) })),
  );
  if (!placed) throw Object.assign(new Error("Review the waiting documents first"), { status: 429 });
  await transaction(async (q) => {
    await q("update inbound_mail set status = 'placed', trip_id = $2 where id = $1 and status in ('unmatched', 'pending')", [id, tripId]);
    await q("delete from inbound_files where inbound_id = $1", [id]);
  });
}

export async function assignUnmatchedMailFor(
  id: string,
  tripId: string,
  member: Member,
  viewingTripId: string,
): Promise<void> {
  await requireUnmatchedMailAccess(viewingTripId, member.id);
  await assignUnmatchedMail(id, tripId, member);
}

export async function approvePendingMail(id: string, tripId: string, member: Member): Promise<void> {
  const rows = await sql<{ owner_user_id: string | null; status: string }>(
    "select owner_user_id, status from inbound_mail where id = $1",
    [id],
  );
  if (!rows[0] || rows[0].status !== "pending" || rows[0].owner_user_id !== member.id) {
    throw Object.assign(new Error("That email is not waiting"), { status: 404 });
  }
  await assignUnmatchedMail(id, tripId, member);
}

export async function discardPendingMail(id: string, userId: string): Promise<void> {
  const rows = await sql<{ id: string }>(
    "update inbound_mail set status = 'discarded' where id = $1 and status = 'pending' and owner_user_id = $2 returning id",
    [id, userId],
  );
  if (!rows[0]) throw Object.assign(new Error("That email is not waiting"), { status: 404 });
  await sql("delete from inbound_files where inbound_id = $1", [id]);
}

export async function discardUnmatchedMail(id: string): Promise<void> {
  const rows = await sql<{ id: string }>(
    "update inbound_mail set status = 'discarded' where id = $1 and status = 'unmatched' returning id",
    [id],
  );
  if (!rows[0]) throw Object.assign(new Error("That email is not waiting"), { status: 404 });
  await sql("delete from inbound_files where inbound_id = $1", [id]);
}

export async function discardUnmatchedMailFor(id: string, tripId: string, userId: string): Promise<void> {
  await requireUnmatchedMailAccess(tripId, userId);
  await discardUnmatchedMail(id);
}

export async function matchVerifiedSender(fromEmail: string, headerFrom: string, returnPath: string): Promise<Member | null> {
  const from = extractEmailAddress(fromEmail);
  const header = extractEmailAddress(headerFrom);
  const envelope = extractEmailAddress(returnPath);
  if (!from || !envelope) return null;
  if (from !== envelope) return null;
  if (header && header !== envelope) return null;
  return findVerifiedEmailOwner(envelope);
}

export async function matchSenderTrip(fromEmail: string): Promise<{ tripId: string; member: Member } | null> {
  const owner = await findVerifiedEmailOwner(extractEmailAddress(fromEmail));
  if (!owner) return null;
  const trips = await listTripsForUser(owner.id);
  if (trips.length !== 1) return null;
  return { tripId: trips[0]!.id, member: owner };
}

function emailBody(subject: string, text: string, html: string): { name: string; body: string } {
  subject = stripForwardPrefix(subject) || "Forwarded email";
  const raw = text.trim()
    ? `Subject: ${subject}\n\n${text}`
    : html.trim()
      ? `Subject: ${subject}\nContent-Type: text/html\n\n${html}`
      : `Subject: ${subject}\n\n(No plain text in this email)`;
  const parsed = parseSavedEmail(raw);
  const body = (parsed.body.trim() || "(No plain text in this email)").slice(0, EMAIL_BODY_MAX);
  return { name: subject.slice(0, 160), body };
}

function keptAttachments(attachments: ReceivedAttachment[]): { name: string; mime: string; bytes: Buffer }[] {
  const kept: { name: string; mime: string; bytes: Buffer }[] = [];
  for (const attachment of attachments.slice(0, ATTACHMENT_MAX)) {
    const mime = acceptedAttachment(attachment.bytes);
    if (!mime) continue;
    kept.push({
      name: attachment.name.trim().slice(0, 160) || (mime === "application/pdf" ? "Document.pdf" : "Photo"),
      mime,
      bytes: attachment.bytes,
    });
  }
  return kept;
}

function acceptedAttachment(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  if (sniffPdf(bytes)) {
    return bytes.length > 0 && bytes.length <= PDF_MAX_BYTES ? "application/pdf" : null;
  }
  const image = sniffImage(bytes);
  if (!image) return null;
  if (bytes.length < TINY_IMAGE_BYTES || bytes.length > IMAGE_MAX_BYTES) return null;
  if (!completeImage(bytes, image)) return null;
  return image;
}

function completeImage(bytes: Buffer, mime: "image/jpeg" | "image/png" | "image/webp"): boolean {
  if (mime === "image/jpeg") return bytes.length >= 4 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
  if (mime === "image/png") {
    return bytes.length >= 12 && bytes.toString("ascii", bytes.length - 8, bytes.length - 4) === "IEND";
  }
  return bytes.length >= 12;
}

async function placeOnTrip(
  tripId: string,
  member: Member,
  name: string,
  body: string,
  files: { name: string; mime: string; bytes: Buffer }[],
): Promise<boolean> {
  const membership = await getTripMembership(tripId, member.id);
  if (!membership) return false;
  const waiting = await sql<{ n: string }>(
    "select count(*)::text as n from trip_documents where trip_id = $1 and deleted_at is null and status = 'waiting'",
    [tripId],
  );
  const needed = 1 + files.length;
  if (Number(waiting[0]?.n ?? 0) + needed > WAITING_DOCUMENT_MAX) return false;
  try {
    await runWithTrip({ tripId, user: member, role: membership.role }, async () => {
      await addTripEmail({ name, text: `Subject: ${name}\n\n${body}` });
      for (const file of files) {
        await addTripFile({ bytes: file.bytes, mime: file.mime, name: file.name });
      }
    });
    return true;
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
    if (status === 429) return false;
    throw error;
  }
}

async function rememberInbound(input: {
  resendEmailId: string;
  fromEmail: string;
  returnPath: string;
  headerFrom: string;
  subject: string;
  body: string;
  tripId: string | null;
  ownerUserId: string | null;
  status: "unmatched" | "pending" | "placed";
  files: { name: string; mime: string; bytes: Buffer }[];
}): Promise<{ id: string }> {
  if (input.status === "unmatched" || input.status === "pending") {
    const count = await sql<{ n: string }>(
      "select count(*)::text as n from inbound_mail where status in ('unmatched', 'pending')",
    );
    if (Number(count[0]?.n ?? 0) >= UNMATCHED_MAIL_MAX) {
      throw Object.assign(new Error("Waiting mail is full"), { status: 429 });
    }
  }
  const id = newId();
  await transaction(async (q) => {
    await q(
      `insert into inbound_mail (id, resend_email_id, from_email, return_path, header_from, subject, body, trip_id, owner_user_id, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        input.resendEmailId,
        input.fromEmail,
        input.returnPath,
        input.headerFrom,
        input.subject,
        input.body,
        input.tripId,
        input.ownerUserId,
        input.status,
      ],
    );
    for (const file of input.files) {
      await q("insert into inbound_files (id, inbound_id, name, mime, bytes) values ($1, $2, $3, $4, $5)", [
        newId(),
        id,
        file.name,
        file.mime,
        file.bytes,
      ]);
    }
  });
  return { id };
}
