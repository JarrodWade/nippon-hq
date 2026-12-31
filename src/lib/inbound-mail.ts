import { officeMime } from "./office";
import { extractOfficeText } from "./office-text";
import { audit } from "./document-audit";
import { lookupAirport } from "./airports";
import type { Member } from "./contract";
import { addDays, dateText, extractImportDates, tripDateContext } from "./dates";
import { sql, transaction } from "./db";
import { parseSavedEmail, stripForwardPrefix } from "./email-text";
import { plainTicketLink, redactTicketLinks, ticketLink } from "./ticket-suggestions";
import { extractEmailAddress, getForwardingAddress } from "./forward-address";
import { newId } from "./ids";
import { sniffImage, sniffPdf } from "./photos";
import { findVerifiedEmailOwner } from "./profile";
import { fetchReceivedAttachments, fetchReceivedEmail, listReceivedEmails, type ReceivedAttachment } from "./resend-receiving";
import { runWithTrip } from "./trip-context";
import { addTripEmail, addTripFile } from "./trip-documents";
import { listTripCardsForUser, type TripCardSummary, type TripMembership } from "./trips";

const PENDING_PER_PERSON = 100;
const PULL_PAGE_MAX = 3;
const EMAIL_BODY_MAX = 200_000;
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const PDF_MAX_BYTES = 8 * 1024 * 1024;
const TINY_IMAGE_BYTES = 1024;
const ATTACHMENT_MAX = 8;

const MONTH_NAMES = [
  "",
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const MONTH_SHORT = ["", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export type UnmatchedMail = {
  id: string;
  subject: string;
  fromEmail: string;
  createdAt: string;
  suggestedTripId?: string | null;
  matchReason?: string | null;
};

export type PendingMail = UnmatchedMail & {
  returnPath: string;
};

export type PlacedMailResult = {
  tripId: string;
  role: "owner" | "member";
  documentIds: string[];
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

export type SuggestTripInput = Pick<TripCardSummary, "id" | "name" | "startDate" | "endDate" | "month" | "cityNames">;

/**
 * Pure server heuristic that matches a pending email's dates, airports, and city mentions
 * against the user's trips so approval selectors default to the right trip instead of trips[0].
 */
export function suggestTripForPendingMail(
  mail: { subject: string; body: string },
  trips: SuggestTripInput[],
  tripCitiesByTripId?: Map<string, { name: string; startDate: string | null; endDate: string | null }[]>,
): { suggestedTripId: string | null; matchReason: string | null } {
  if (trips.length === 0) return { suggestedTripId: null, matchReason: null };
  if (trips.length === 1) return { suggestedTripId: trips[0]!.id, matchReason: null };

  const text = `${mail.subject}\n${mail.body.slice(0, 12_000)}`;
  const lower = text.toLowerCase();

  // Extract explicit airport cities mentioned in the email (e.g. NRT/HND -> Tokyo, CTS -> Sapporo).
  const mentionedCities = new Set<string>();
  for (const match of text.matchAll(/\b([A-Z]{3})\b/g)) {
    const airport = lookupAirport(match[1]!);
    if (airport && airport.country === "JP") {
      mentionedCities.add(airport.city.toLowerCase());
      if (airport.municipality) mentionedCities.add(airport.municipality.toLowerCase());
    }
  }

  let best: { tripId: string; score: number; reason: string | null } | null = null;
  let tied = false;

  for (const trip of trips) {
    let score = 0;
    const reasons: string[] = [];
    const cityRows = tripCitiesByTripId?.get(trip.id) ?? [];
    const cityNames = (trip.cityNames && trip.cityNames.length > 0 ? trip.cityNames : cityRows.map((c) => c.name))
      .map((name) => name.trim())
      .filter(Boolean);

    // Date context for this candidate trip
    const context = tripDateContext({
      cities: cityRows,
      tripMonth: trip.month,
      tripStartDate: trip.startDate,
      tripEndDate: trip.endDate,
    });
    const dates = extractImportDates(text, context);
    const windowStart = trip.startDate ?? context.windowStart;
    const windowEnd = trip.endDate ?? context.windowEnd ?? windowStart;

    if (windowStart && windowEnd && dates.length > 0) {
      const padStart = addDays(windowStart, -2);
      const padEnd = addDays(windowEnd, 2);
      const inRange = dates.some((d) => d >= padStart && d <= padEnd);
      if (inRange) {
        score += 12;
        reasons.push("Dates match trip");
      }
    }

    // Month match against trip.month, trip.startDate month, or month word in trip name
    const tripMonths = new Set<number>();
    if (trip.month && trip.month >= 1 && trip.month <= 12) tripMonths.add(trip.month);
    if (windowStart) tripMonths.add(Number(windowStart.slice(5, 7)));
    const tripNameLower = trip.name.toLowerCase();
    for (let m = 1; m <= 12; m += 1) {
      const full = MONTH_NAMES[m]!;
      const short = MONTH_SHORT[m]!;
      if (
        new RegExp(`\\b${full}\\b`, "i").test(tripNameLower) ||
        new RegExp(`\\b${short}\\b`, "i").test(tripNameLower)
      ) {
        tripMonths.add(m);
      }
    }

    if (dates.length > 0 && tripMonths.size > 0) {
      const dateMonths = new Set(dates.map((d) => Number(d.slice(5, 7))));
      const monthHit = [...tripMonths].find((m) => dateMonths.has(m));
      if (monthHit) {
        score += 6;
        if (reasons.length === 0) {
          const label = MONTH_NAMES[monthHit]!;
          reasons.push(`${label[0]!.toUpperCase()}${label.slice(1)} dates`);
        }
      }
    }

    // City/airport match (reward cities unique or relevant to this trip)
    const matchedCities: string[] = [];
    for (const city of cityNames) {
      const cityLower = city.toLowerCase();
      if (
        mentionedCities.has(cityLower) ||
        new RegExp(`\\b${cityLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lower)
      ) {
        if (!matchedCities.includes(city)) matchedCities.push(city);
      }
    }
    if (matchedCities.length > 0) {
      score += matchedCities.length * 3;
      if (reasons.length === 0) reasons.push(`Mentions ${matchedCities[0]}`);
    }

    if (score > 0) {
      if (!best || score > best.score) {
        best = { tripId: trip.id, score, reason: reasons[0] ?? null };
        tied = false;
      } else if (score === best.score) {
        tied = true;
      }
    }
  }

  if (!best || tied) return { suggestedTripId: null, matchReason: null };
  return { suggestedTripId: best.tripId, matchReason: best.reason };
}

function intendedMailbox(recipients: unknown, address: string) {
  const values = Array.isArray(recipients) ? recipients : [recipients];
  const addresses = values.map(value => typeof value === "string" ? extractEmailAddress(value) : "").filter(Boolean);
  if (!addresses.length) throw Object.assign(new Error("Missing booking email recipient. Retry delivery."), { status: 503 });
  return addresses.includes(address);
}

export async function receiveResendEmail(emailId: string, webhookFrom: string, webhookSubject: string, to: unknown) {
  const address = await getForwardingAddress();
  if (!address) throw Object.assign(new Error("Booking mailbox unavailable. Check Resend receiving and BOOKING_FORWARD_ADDRESS."), { status: 503 });
  return receiveBooking(address, emailId, webhookFrom, webhookSubject, to);
}

async function receiveBooking(address: string, emailId: string, webhookFrom: string, webhookSubject: string,
  to: unknown): Promise<{ status: "pending" | "duplicate" | "ignored" }> {
  // Verify the signed event (or listing) before reading any message. Verify
  // again against the fetched envelope before downloading or storing files.
  if (!intendedMailbox(to, address)) return { status: "ignored" };
  const existing = await sql<{ id: string }>("select id from inbound_mail where resend_email_id = $1", [emailId]);
  if (existing[0]) return { status: "duplicate" };

  const email = await fetchReceivedEmail(emailId);
  if (email.id !== emailId) throw Object.assign(new Error("Could not verify received email"), { status: 502 });
  if (!intendedMailbox(email.to, address)) return { status: "ignored" };
  const owner = await matchVerifiedSender(email.from, email.headerFrom, email.returnPath, webhookFrom, email.receivedAt);
  if (!owner) return { status: await ignoreDelivery(emailId) };
  const fromEmail = extractEmailAddress(email.from);
  const headerFrom = extractEmailAddress(email.headerFrom);
  const returnPath = extractEmailAddress(email.returnPath);
  const attachments = await fetchReceivedAttachments(emailId);
  const parsed = emailBody(email.subject || webhookSubject, email.text, email.html);
  const files = await keptAttachments(attachments, parsed.name + "\n" + parsed.body);
  const status = await rememberInbound({
    resendEmailId: emailId,
    receivedAt: email.receivedAt,
    fromEmail: headerFrom || fromEmail,
    returnPath,
    headerFrom,
    subject: parsed.name,
    body: parsed.body,
    ticketUrl: parsed.ticketUrl,
    ownerUserId: owner.id,
    files,
  });
  return { status };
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
        const result = await receiveBooking(address, email.id, email.from, email.subject, email.to);
        if (result.status === "pending") pulled += 1;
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

export async function listPendingMailFor(userId: string): Promise<PendingMail[]> {
  const rows = await sql<InboundRow>(
    `select id, resend_email_id, from_email, return_path, header_from, subject, body, trip_id, owner_user_id, status, created_at::text
     from inbound_mail
     where status = 'pending' and owner_user_id = $1
     order by created_at, id`,
    [userId],
  );
  if (rows.length === 0) return [];

  const trips = await listTripCardsForUser(userId);
  const tripIds = trips.map((t) => t.id);
  const cityRows =
    tripIds.length > 0
      ? await sql<{ tripId: string; name: string; startDate: string | Date | null; dayCount: number }>(
          `select trip_id as "tripId", name, start_date::text as "startDate", day_count as "dayCount"
           from cities
           where trip_id = any($1::text[]) and deleted_at is null
           order by sort_order, created_at, id`,
          [tripIds],
        )
      : [];
  const citiesByTrip = new Map<string, { name: string; startDate: string | null; endDate: string | null }[]>();
  for (const row of cityRows) {
    const list = citiesByTrip.get(row.tripId) ?? [];
    const startDate = row.startDate ? dateText(row.startDate) : null;
    const endDate = startDate ? addDays(startDate, Math.max(0, (Number(row.dayCount) || 1) - 1)) : null;
    list.push({ name: row.name, startDate, endDate });
    citiesByTrip.set(row.tripId, list);
  }

  return rows.map((row) => {
    const subject = stripForwardPrefix(row.subject) || "Forwarded email";
    const suggestion = suggestTripForPendingMail({ subject, body: row.body }, trips, citiesByTrip);
    return {
      id: row.id,
      subject,
      fromEmail: row.from_email,
      returnPath: row.return_path,
      createdAt: row.created_at,
      suggestedTripId: suggestion.suggestedTripId,
      matchReason: suggestion.matchReason,
    };
  });
}

async function placeOnTrip(
  id: string,
  tripId: string,
  member: Member,
): Promise<PlacedMailResult> {
  return transaction(async (q) => {
    // Keep membership and the destination live through document creation.
    const [membership] = await q<Pick<TripMembership, "role">>(
      `select m.role from trip_members m join trips t on t.id = m.trip_id
       where t.id = $1 and m.user_id = $2 and t.deleted_at is null for share of t, m`,
      [tripId, member.id],
    );
    if (!membership) throw Object.assign(new Error("Trip not found"), { status: 404 });
    // Claim once. A competing placement or discard rechecks the predicate after this transaction finishes.
    const [mail] = await q<InboundRow>(
      `update inbound_mail set status = 'placed', trip_id = $2
       where id = $1 and status = 'pending' and owner_user_id = $3
       returning subject, body`,
      [id, tripId, member.id],
    );
    if (!mail) throw Object.assign(new Error("That email is not waiting"), { status: 404 });
    const files = await q<InboundFileRow>("select name, mime, bytes from inbound_files where inbound_id = $1", [id]);
    const documentIds: string[] = [];
    await runWithTrip({ tripId, user: member, role: membership.role }, async () => {
      await audit(null, "inbound_approved", {
        traceId: id, inboundId: id,
      });
      const emailDoc = await addTripEmail({
        name: mail.subject,
        text: `Subject: ${mail.subject}\n\n${mail.body}`,
        sourceInboundId: id,
        extractionStatus: "queued",
      });
      documentIds.push(emailDoc.id);
      for (const file of files) {
        const fileDoc = await addTripFile({
          bytes: Buffer.from(file.bytes),
          mime: file.mime,
          name: file.name,
          sourceInboundId: id,
          extractionStatus: "queued",
        });
        documentIds.push(fileDoc.id);
      }
    });
    await q("delete from inbound_files where inbound_id = $1", [id]);
    return { tripId, role: membership.role, documentIds };
  });
}

export async function approvePendingMail(id: string, tripId: string, member: Member): Promise<PlacedMailResult> {
  return placeOnTrip(id, tripId, member);
}

export async function approvePendingMailBatch(
  ids: string[],
  tripId: string,
  member: Member,
): Promise<PlacedMailResult> {
  const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  if (uniqueIds.length === 0) throw Object.assign(new Error("Pick at least one email to approve"), { status: 400 });
  return transaction(async () => {
    const documentIds: string[] = [];
    let role: "owner" | "member" = "member";
    for (const id of uniqueIds) {
      const placed = await placeOnTrip(id, tripId, member);
      role = placed.role;
      documentIds.push(...placed.documentIds);
    }
    return { tripId, role, documentIds };
  });
}

export async function discardPendingMail(id: string, userId: string): Promise<void> {
  await transaction(async (q) => {
    const rows = await q(
      `update inbound_mail set status = 'discarded', ticket_url = null
       where id = $1 and status = 'pending' and owner_user_id = $2 returning id`,
      [id, userId],
    );
    if (!rows[0]) throw Object.assign(new Error("That email is not waiting"), { status: 404 });
    await q("delete from inbound_files where inbound_id = $1", [id]);
  });
}

function singleMailbox(value: string) {
  // Reject ambiguous lists and malformed headers instead of using the first
  // address embedded anywhere in the sender's display text.
  if (/[\r\n]/.test(value) || !/^(?:[^@<>]*<[^<>@,\s]+@[^<>@,\s]+>|[^<>@,\s]+@[^<>@,\s]+)$/.test(value.trim())) return "";
  return extractEmailAddress(value);
}

export async function matchVerifiedSender(
  fromEmail: string, headerFrom: string, returnPath: string, eventFrom = "", receivedAt = "",
): Promise<Member | null> {
  const from = singleMailbox(fromEmail);
  if (!from || singleMailbox(returnPath) !== from) return null;
  if (headerFrom && singleMailbox(headerFrom) !== from) return null;
  if (eventFrom && singleMailbox(eventFrom) !== from) return null;
  return findVerifiedEmailOwner(from, receivedAt);
}

// Read only explicit ticket buttons. Never render email HTML or download
// hosted images. A link can grant admission, so keep it out of model input.
function ticketButton(html: string) {
  const markup = html.slice(0, EMAIL_BODY_MAX).replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  for (const match of markup.matchAll(/<a\s+([^<>]{1,3072})>([\s\S]{1,512}?)<\/a\s*>/gi)) {
    const href = match[1].match(/(?:^|\s)href\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    if (!href) continue;
    const label = match[2].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (!/ticket|boarding pass|voucher|qr|barcode|チケット|電子券|入場券/i.test(label)) continue;
    const url = ticketLink((href[1] || href[2]).replace(/&(?:amp|#38|#x26);/ig, "&"), label);
    if (url) return url;
  }
  return null;
}

function emailBody(subject: string, text: string, html: string) {
  subject = stripForwardPrefix(subject) || "Forwarded email";
  const raw = text.trim()
    ? `Subject: ${subject}\n\n${text}`
    : html.trim()
      ? `Subject: ${subject}\nContent-Type: text/html\n\n${html}`
      : `Subject: ${subject}\n\n(No plain text in this email)`;
  const parsed = parseSavedEmail(raw);
  const body = (parsed.body.trim() || "(No plain text in this email)").slice(0, EMAIL_BODY_MAX);
  const ticketUrl = ticketButton(html) ?? plainTicketLink(body);
  if (!ticketUrl) return { name: subject.slice(0, 160), body, ticketUrl };
  return {
    name: redactTicketLinks(subject, ticketUrl).slice(0, 160),
    body: redactTicketLinks(body, ticketUrl),
    ticketUrl,
  };
}

async function keptAttachments(attachments: ReceivedAttachment[], context: string) {
  const kept: { name: string; mime: string; bytes: Buffer }[] = [];
  for (const attachment of attachments.slice(0, ATTACHMENT_MAX)) {
    const office = officeMime(attachment.name, attachment.mime);
    if (office) {
      try {
        await extractOfficeText(attachment.bytes, office);
      } catch {
        continue; // Ignore malformed attachments without losing the other files.
      }
    }
    const mime = office ?? acceptedAttachment(attachment.bytes, attachment.name, context);
    if (!mime) continue;
    kept.push({
      name: attachment.name.trim().slice(0, 160) || (mime === "application/pdf" ? "Document.pdf" : "Photo"),
      mime,
      bytes: attachment.bytes,
    });
  }
  return kept;
}

function acceptedAttachment(bytes: Buffer, name: string, context: string): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  if (sniffPdf(bytes)) {
    return bytes.length > 0 && bytes.length <= PDF_MAX_BYTES ? "application/pdf" : null;
  }
  const image = sniffImage(bytes);
  if (!image) return null;
  if (bytes.length > IMAGE_MAX_BYTES) return null;
  // Inline black-and-white QR PNGs can be smaller than our logo cutoff.
  // Keep a plausible code only with ticket context, never a tracking pixel.
  if (bytes.length < TINY_IMAGE_BYTES) {
    if (image !== "image/png" || bytes.length < 32 || bytes.toString("ascii", 12, 16) !== "IHDR") return null;
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    if (width < 64 || width > 2048 || width !== height || /logo|pixel|icon|banner|footer/i.test(name) ||
        !/ticket|qr|barcode|boarding pass|入場券|乗車券|チケット/i.test(name + " " + context)) return null;
  }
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

// Keep only a delivery marker. A later verification must not resurrect
// historical messages, even when the provider omits a delivery timestamp.
async function ignoreDelivery(emailId: string): Promise<"ignored" | "duplicate"> {
  const saved = await sql(
    `insert into inbound_mail (id, resend_email_id, status) values ($1, $2, 'discarded')
     on conflict (resend_email_id) do nothing returning id`,
    [newId(), emailId],
  );
  return saved.length ? "ignored" : "duplicate";
}

async function rememberInbound(input: {
  receivedAt: string;
  resendEmailId: string;
  fromEmail: string;
  returnPath: string;
  headerFrom: string;
  subject: string;
  body: string;
  ticketUrl: string | null;
  ownerUserId: string;
  files: { name: string; mime: string; bytes: Buffer }[];
}): Promise<"pending" | "duplicate" | "ignored"> {
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock(87231405)");
    const existing = await q("select id from inbound_mail where resend_email_id = $1", [input.resendEmailId]);
    if (existing.length) return "duplicate";
    const current = await findVerifiedEmailOwner(input.fromEmail, input.receivedAt, true);
    if (current?.id !== input.ownerUserId) return ignoreDelivery(input.resendEmailId);
    const count = await q<{ n: string }>(
      "select count(*)::text as n from inbound_mail where status = 'pending' and owner_user_id = $1",
      [input.ownerUserId],
    );
    if (Number(count[0]?.n ?? 0) >= PENDING_PER_PERSON) {
      // Keep polling for other recipients when one inbox is full. Only a
      // provider rate limit should stop the shared mailbox scan.
      throw Object.assign(new Error("Waiting mail is full"), { status: 503 });
    }
    const id = newId();
    const inserted = await q(
      `insert into inbound_mail (id, resend_email_id, from_email, return_path, header_from, subject, body, trip_id, owner_user_id, status, ticket_url)
       values ($1, $2, $3, $4, $5, $6, $7, null, $8, 'pending', $9) on conflict (resend_email_id) do nothing returning id`,
      [
        id,
        input.resendEmailId,
        input.fromEmail,
        input.returnPath,
        input.headerFrom,
        input.subject,
        input.body,
        input.ownerUserId,
        input.ticketUrl,
      ],
    );
    if (!inserted.length) return "duplicate";
    for (const file of input.files) {
      await q("insert into inbound_files (id, inbound_id, name, mime, bytes) values ($1, $2, $3, $4, $5)", [
        newId(),
        id,
        file.name,
        file.mime,
        file.bytes,
      ]);
    }
    return "pending";
  });
}
