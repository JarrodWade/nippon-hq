import { word, excel } from "./office-fixtures";
import sharp from "sharp";
import { DELETE as deleteDocument } from "../src/app/api/documents/[id]/route";
import { selectDocumentsForAssistant } from "../src/lib/assistant";
import { ticketSuggestions } from "../src/lib/ticket-suggestions";
import type { Bootstrap } from "../src/lib/contract";
import { WORD, EXCEL } from "../src/lib/office";
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { GET as readImage } from "../src/app/api/images/[id]/route";
import { GET as inboundList, POST as inboundAction } from "../src/app/api/inbound/route";
import { POST as resendWebhook } from "../src/app/api/inbound/resend/route";
import { POST as createTrip } from "../src/app/api/trips/route";
import { POST as saveProfileEmail } from "../src/app/api/profile/emails/route";
import { POST as verifyEmail } from "../src/app/api/verify-email/route";
import * as db from "../src/lib/db";
import { parseProfileEmails } from "../src/lib/allowlist";
import { addProfileEmail, claimAssignedProfile, confirmProfileEmail, createProfileForSub } from "../src/lib/profile";
import { getForwardingAddress } from "../src/lib/forward-address";
import { listPendingMailFor, pullReceivedMail } from "../src/lib/inbound-mail";
import * as trips from "../src/lib/trips";
import { pdfWithText } from "../src/lib/pdf-text";
import { signResendPayload } from "../src/lib/resend-webhook";
import { mutateHeaders, openTestSession, readHeaders, registerTestUser } from "./helpers";

const WEBHOOK_SECRET = `whsec_${Buffer.from("nippon-hq-test-webhook-secret").toString("base64")}`;
const JPEG = readFileSync(new URL("./fixtures/ticket.jpg", import.meta.url));
const BROKEN_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00]), Buffer.alloc(1200, 1)]);

function signedRequest(payload: string, secret = WEBHOOK_SECRET, signature?: string): Request {
  const id = "msg_test_inbound";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signed = signature ?? `v1,${signResendPayload(secret, id, timestamp, payload)}`;
  return new Request("http://local/api/inbound/resend", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": signed,
    },
    body: payload,
  });
}

async function saveAndConfirmEmail(cookie: string, email: string): Promise<void> {
  process.env.BOOKING_FORWARD_ADDRESS = "bookings@abcd.resend.app";
  // The generic session fixture has no persisted primary email. Mirror the
  // production claim before testing a verified forwarding alias.
  const primary = cookie.match(/nhq_test_email=([^;]+)/)?.[1];
  const sub = cookie.match(/nhq_test_sub=([^;]+)/)?.[1];
  if (primary && sub) await db.sql("update users set auth_email=$1 where auth_sub=$2", [primary, sub]);
  let confirmUrl = "";
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/emails") && init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}")) as { text?: string };
      confirmUrl = body.text?.match(/https?:\/\/\S+/)?.[0] ?? "";
      return Response.json({ id: "email-confirm" });
    }
    return new Response("missing", { status: 404 });
  });
  const savedEmail = await saveProfileEmail(
    new Request("http://local/api/profile/emails", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ email }),
    }),
  );
  expect(savedEmail.status).toBe(200);
  const token = confirmUrl.split("/verify-email/")[1] ?? "";
  expect(token).toBeTruthy();
  const confirmed = await verifyEmail(
    new Request("http://local/api/verify-email", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ token }),
    }),
  );
  expect(confirmed.status).toBe(200);
}

function receivedEmail(id: string, from: string, subject: string, text: string, html = "", returnPath = from) {
  return Response.json({
    id,
    from,
    to: [process.env.BOOKING_FORWARD_ADDRESS],
    subject,
    text,
    html,
    headers: { from, "return-path": returnPath },
  });
}

function receivedEvent(emailId: string, from: string, subject: string): string {
  return JSON.stringify({
    type: "email.received",
    created_at: new Date().toISOString(),
    data: { email_id: emailId, from, subject, to: [process.env.BOOKING_FORWARD_ADDRESS] },
  });
}

describe("inbound booking mail", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = "throwaway-gate-password";
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  beforeEach(() => { process.env.BOOKING_FORWARD_ADDRESS = "bookings@abcd.resend.app"; });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_WEBHOOK_SECRET;
    delete process.env.BOOKING_FORWARD_ADDRESS;
  });

  it("loads pending mail and matches its dates when a city start date arrives as a Date", async () => {
    const trip = { role: "owner", windowNote: "", month: null, startDate: null, endDate: null } as const;
    vi.spyOn(trips, "listTripCardsForUser").mockResolvedValue([
      { ...trip, id: "spring", name: "Spring" },
      { ...trip, id: "winter", name: "Winter" },
    ]);
    const query = vi.spyOn(db, "sql")
      .mockResolvedValueOnce([{ id: "mail", subject: "Booking", body: "Check-in 2027-05-15" }])
      .mockResolvedValueOnce([
        { tripId: "spring", name: "Tokyo", startDate: new Date("2027-05-12"), dayCount: 4 },
      ]);

    expect(await listPendingMailFor("owner")).toMatchObject([{ id: "mail", suggestedTripId: "spring" }]);
    expect(query.mock.calls[1]?.[0]).toContain('start_date::text as "startDate"');
  });

  it("rejects unsigned webhook requests and missing secrets", async () => {
    const payload = receivedEvent("email-unsigned", "jarrod@example.com", "Hotel");
    const unsigned = await resendWebhook(
      new Request("http://local/api/inbound/resend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
      }),
    );
    expect(unsigned.status).toBe(503);

    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const missingSig = await resendWebhook(
      new Request("http://local/api/inbound/resend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
      }),
    );
    expect(missingSig.status).toBe(401);

    const badSig = await resendWebhook(signedRequest(payload, WEBHOOK_SECRET, "v1,not-a-real-signature"));
    expect(badSig.status).toBe(401);
  });

  it("uses a single known receiving domain, failing closed on malformed overrides and ambiguous domains", async () => {
    process.env.RESEND_API_KEY = "re_test_local";
    const domains = ["other.example"];
    const fetch = vi.fn(async () => Response.json({
      data: domains.map(name => ({ name, capabilities: { receiving: "enabled" } })),
    }));
    vi.stubGlobal("fetch", fetch);
    process.env.BOOKING_FORWARD_ADDRESS = "invalid";
    expect(await getForwardingAddress()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    delete process.env.BOOKING_FORWARD_ADDRESS;
    expect(await getForwardingAddress()).toBe("bookings@other.example");
    domains.push("other.example");
    expect(await getForwardingAddress()).toBe("bookings@other.example");
    domains.push("another.example");
    expect(await getForwardingAddress()).toBeNull();
    domains.push("solo.resend.app");
    expect(await getForwardingAddress()).toBe("bookings@solo.resend.app");
    domains.push("more.resend.app");
    expect(await getForwardingAddress()).toBeNull();
    domains.push("nipponhq.app");
    expect(await getForwardingAddress()).toBe("bookings@nipponhq.app");
  });

  it("requires the intended mailbox in both the webhook and received envelope before fetching files", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const fetch = vi.fn(async () => Response.json({ id: "mail-wrong", to: ["other@example.org"] }));
    vi.stubGlobal("fetch", fetch);
    const event = receivedEvent("mail-wrong", "sender@example.org", "Unknown address");
    const wrong = event.replace("bookings@abcd.resend.app", "other@example.org");
    expect(await (await resendWebhook(signedRequest(wrong))).json()).toMatchObject({ status: "ignored" });
    expect(fetch).not.toHaveBeenCalled();
    expect(await (await resendWebhook(signedRequest(event))).json()).toMatchObject({ status: "ignored" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await db.sql("select id from inbound_mail where resend_email_id='mail-wrong'")).toHaveLength(0);
  });

  it("keeps a verified traveler’s files private until that traveler approves sharing", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const cookie = await openTestSession("Jarrod");
    await saveAndConfirmEmail(cookie, "forwarder@example.com");
    const pdf = pdfWithText("Hotel: Park Hyatt Tokyo");
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/emails/receiving/email-wait/attachments")) {
          return Response.json({
            data: [
              ...["plan.docx", "meal.xlsx", "fake.docx"].map(filename => ({
                filename, content_type: "application/octet-stream", download_url: "https://cdn.resend.app/" + filename,
              })),
              {
                filename: "宿泊確認.pdf",
                content_type: "application/pdf",
                download_url: "https://cdn.resend.app/folio.pdf",
              },
              {
                filename: "ticket.jpg",
                content_type: "image/jpeg",
                download_url: "https://cdn.resend.app/ticket.jpg",
              },
              {
                filename: "broken.jpg",
                content_type: "image/jpeg",
                download_url: "https://cdn.resend.app/broken.jpg",
              },
              {
                filename: "notes.zip",
                content_type: "application/zip",
                download_url: "https://cdn.resend.app/notes.zip",
              },
            ],
          });
        }
        if (url.includes("/emails/receiving/email-wait")) {
          return receivedEmail(
            "email-wait",
            "forwarder@example.com",
            "Fwd: fwd: Park Hyatt Tokyo",
            "Check-in 2027-05-12\nSee https://tracker.example/pixel.png",
            '<p>Check-in</p><img src="https://tracker.example/pixel.gif">',
          );
        }
        if (url.includes("plan.docx")) return new Response(new Uint8Array(word));
        if (url.includes("meal.xlsx")) return new Response(new Uint8Array(excel));
        if (url.includes("fake.docx")) return new Response("broken");
        if (url.includes("folio.pdf")) return new Response(new Uint8Array(pdf));
        if (url.includes("ticket.jpg")) return new Response(new Uint8Array(JPEG));
        if (url.includes("broken.jpg")) return new Response(new Uint8Array(BROKEN_JPEG));
        if (url.includes("notes.zip")) return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
        return new Response("missing", { status: 404 });
      },
    );

    const posted = await resendWebhook(signedRequest(receivedEvent("email-wait", "forwarder@example.com", "Park Hyatt Tokyo")));
    expect(posted.status).toBe(200);
    expect(await posted.json()).toMatchObject({ ok: true, status: "pending" });
    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as {
      documents: { kind: string; status: string }[];
      unmatchedMail: { subject: string; fromEmail: string }[];
      forwardingAddress: string | null;
      stays: unknown[];
    };
    expect(body.forwardingAddress).toBe(process.env.BOOKING_FORWARD_ADDRESS);
    expect(body.unmatchedMail).toEqual([]);
    expect(body.documents.some((doc) => doc.kind === "email" && doc.status === "waiting")).toBe(false);

    const friend = await openTestSession("Joel");
    const friendView = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(friend) }));
    const friendData = await friendView.json();
    expect(friendData.unmatchedMail).toEqual([]);
    expect(friendData.pendingMail).toEqual([]);
    const waiting = await inboundList(new Request("http://local/api/inbound", { headers: readHeaders(cookie) }));
    const pending = (await waiting.json()).pending[0];
    expect(pending).toMatchObject({ subject: "Park Hyatt Tokyo", fromEmail: "forwarder@example.com" });
    const id = pending.id;
    const action = (as: string, data: object) => inboundAction(new Request("http://local/api/inbound", {
      method: "POST", headers: mutateHeaders(as), body: JSON.stringify(data),
    }));
    expect((await action(friend, { discardId: id })).status).toBe(404);
    expect((await action(friend, { approveId: id, tripId: "trip-nippon-v3" })).status).toBe(404);
    expect((await action(friend, { assignId: id, tripId: "trip-nippon-v3" })).status).toBe(404);
    const other = await createTrip(new Request("http://local/api/trips", {
      method: "POST", headers: mutateHeaders(friend), body: JSON.stringify({ name: "Other trip" }),
    }));
    const tripId = (await other.json()).trip.id;
    expect((await action(cookie, { approveId: id, tripId })).status).toBe(404);
    const assigned = await action(cookie, { approveId: id, tripId: "trip-nippon-v3" });
    expect(assigned.status).toBe(200);
    const uploads = await db.sql(
      "select document_id from document_audit where event='uploaded' and trace_id in (select trace_id from document_audit where event='inbound_approved')",
    );
    expect(uploads).toHaveLength(5);
    const after = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const folder = (await after.json()) as {
      documents: { name: string; kind: string; status: string; body: string; mime: string; imageId: string | null }[];
      stays: { name: string }[];
      unmatchedMail: unknown[];
    };
    const email = folder.documents.find((doc) => doc.kind === "email" && doc.name === "Park Hyatt Tokyo");
    expect(email?.status).toBe("waiting");
    expect(email?.body).toContain("Check-in 2027-05-12");
    expect(email?.body).not.toContain("tracker.example");
    const folio = folder.documents.find((doc) => doc.mime === "application/pdf" && doc.status === "waiting");
    expect(folio?.name).toBe("宿泊確認.pdf");
    expect(folio?.imageId).toBeTruthy();
    const pdfPreview = await readImage(new Request(`http://local/api/images/${folio!.imageId}`, { headers: readHeaders(cookie) }), {
      params: Promise.resolve({ id: folio!.imageId! }),
    });
    expect(pdfPreview.status).toBe(200);
    expect(pdfPreview.headers.get("content-type")).toBe("application/pdf");
    expect(pdfPreview.headers.get("content-disposition")).toContain(`filename*=UTF-8''${encodeURIComponent("宿泊確認.pdf")}`);
    expect(Buffer.from(await pdfPreview.arrayBuffer()).equals(pdf)).toBe(true);
    const photo = folder.documents.find((doc) => doc.mime === "image/jpeg" && doc.status === "waiting");
    expect(photo?.name).toBe("ticket.jpg");
    expect(photo?.imageId).toBeTruthy();
    const image = await readImage(new Request(`http://local/api/images/${photo!.imageId}`, { headers: readHeaders(cookie) }), {
      params: Promise.resolve({ id: photo!.imageId! }),
    });
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await image.arrayBuffer()).equals(JPEG)).toBe(true);
    expect(folder.documents.some((doc) => doc.name === "broken.jpg")).toBe(false);
    expect(folder.documents.some((doc) => doc.name === "notes.zip")).toBe(false);
    expect(folder.documents.some(doc => doc.name === "fake.docx")).toBe(false);
    expect(folder.documents.find(doc => doc.name === "plan.docx")?.mime).toBe(WORD);
    expect(folder.documents.find(doc => doc.name === "meal.xlsx")?.mime).toBe(EXCEL);
    expect(folder.stays.some((stay) => stay.name === "Park Hyatt Tokyo")).toBe(false);
    expect(folder.unmatchedMail).toEqual([]);
  });

  it("holds matched mail for the owner until they approve", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const cookie = await openTestSession("Jarrod");
    await saveAndConfirmEmail(cookie, "jarrod-match@example.com");

    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/attachments")) return Response.json({ data: [] });
      if (url.includes("/emails/receiving/email-match")) {
        return receivedEmail("email-match", "Jarrod <jarrod-match@example.com>", "NH 61 HND CTS", "Flight NH 61 from HND to CTS");
      }
      return new Response("missing", { status: 404 });
    });

    const posted = await resendWebhook(
      signedRequest(receivedEvent("email-match", "jarrod-match@example.com", "NH 61 HND CTS")),
    );
    expect(posted.status).toBe(200);
    expect(await posted.json()).toMatchObject({ ok: true, status: "pending" });

    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as {
      documents: { name: string; kind: string; status: string }[];
      unmatchedMail: unknown[];
      pendingMail: { id: string; subject: string }[];
      flights: { flightNumber: string }[];
    };
    expect(body.unmatchedMail).toEqual([]);
    expect(body.documents.some((doc) => doc.kind === "email" && doc.name === "NH 61 HND CTS")).toBe(false);
    const pending = body.pendingMail.find((mail) => mail.subject === "NH 61 HND CTS");
    expect(pending?.id).toBeTruthy();
    expect(body.flights.some((flight) => flight.flightNumber === "NH 61")).toBe(false);

    const approved = await inboundAction(
      new Request("http://local/api/inbound", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ approveId: pending!.id, tripId: "trip-nippon-v3" }),
      }),
    );
    expect(approved.status).toBe(200);
    expect(await db.sql("select event from document_audit where trace_id=$1 order by seq", [pending!.id]))
      .toEqual([{ event: "inbound_approved" }, { event: "uploaded" }]);
    const after = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const folder = (await after.json()) as {
      documents: { name: string; kind: string; status: string }[];
      flights: { flightNumber: string }[];
    };
    expect(folder.documents.some((doc) => doc.kind === "email" && doc.name === "NH 61 HND CTS" && doc.status === "waiting")).toBe(
      true,
    );
    expect(folder.flights.some((flight) => flight.flightNumber === "NH 61")).toBe(false);
  });

  it("ignores mail when return-path is missing or disagrees with From", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const cookie = await openTestSession("Jarrod");
    await saveAndConfirmEmail(cookie, "jarrod-envelope@example.com");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/attachments")) return Response.json({ data: [] });
      if (url.includes("/emails/receiving/email-mismatch")) {
        return receivedEmail("email-mismatch", "jarrod-envelope@example.com", "Mismatch hotel", "Hotel stay", "", "other@example.com");
      }
      if (url.includes("/emails/receiving/email-nopath")) {
        return Response.json({
          id: "email-nopath",
          to: [process.env.BOOKING_FORWARD_ADDRESS],
          from: "jarrod-envelope@example.com",
          subject: "No return path",
          text: "Hotel stay",
          html: "",
          headers: { from: "jarrod-envelope@example.com" },
        });
      }
      return new Response("missing", { status: 404 });
    });
    const mismatch = await resendWebhook(
      signedRequest(receivedEvent("email-mismatch", "jarrod-envelope@example.com", "Mismatch hotel")),
    );
    expect(await mismatch.json()).toMatchObject({ status: "ignored" });
    const missing = await resendWebhook(
      signedRequest(receivedEvent("email-nopath", "jarrod-envelope@example.com", "No return path")),
    );
    expect(await missing.json()).toMatchObject({ status: "ignored" });
  });

  it("keeps unknown senders and historical unmatched mail out of all accounts, including the original owner", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/attachments")) return Response.json({ data: [] });
      if (url.includes("/emails/receiving/email-private")) {
        return receivedEmail("email-private", "hotel@example.com", "Private folio", "Confirmation 123");
      }
      return new Response("missing", { status: 404 });
    });
    const posted = await resendWebhook(signedRequest(receivedEvent("email-private", "hotel@example.com", "Private folio")));
    expect(posted.status).toBe(200);

    expect((await posted.json()).status).toBe("ignored");
    expect(await db.sql("select status, from_email, subject, body, owner_user_id from inbound_mail where resend_email_id='email-private'"))
      .toEqual([{ status: "discarded", from_email: "", subject: "", body: "", owner_user_id: null }]);
    await db.sql("insert into inbound_mail (id,resend_email_id,subject,status) values ('old','old','Old private folio','unmatched')");
    const outsider = await registerTestUser("Nori");
    const cookie = outsider.cookie;
    const created = await createTrip(
      new Request("http://local/api/trips", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ name: "Nori solo", month: 9 }),
      }),
    );
    expect(created.status).toBe(200);
    const solo = (await created.json()) as { trip: { id: string } };

    const listed = await inboundList(
      new Request("http://local/api/inbound", { headers: readHeaders(cookie, solo.trip.id) }),
    );
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as { unmatched: unknown[] }).unmatched).toEqual([]);

    const opened = await bootstrap(
      new Request("http://local/api/bootstrap", { headers: readHeaders(cookie, solo.trip.id) }),
    );
    expect(opened.status).toBe(200);
    expect(((await opened.json()) as { unmatchedMail: unknown[] }).unmatchedMail).toEqual([]);

    const jarrod = await openTestSession("Jarrod");
    const waiting = await inboundList(new Request("http://local/api/inbound", { headers: readHeaders(jarrod) }));
    expect(await waiting.json()).toMatchObject({ unmatched: [], pending: [] });
    const original = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(jarrod) }));
    expect(await original.json()).toMatchObject({ unmatchedMail: [], pendingMail: [] });
    for (const [who, tripId] of [[cookie, solo.trip.id], [jarrod, "trip-nippon-v3"]]) {
      for (const body of [{ assignId: "old", tripId }, { discardId: "old" }, { approveId: "old", tripId }, { approveIds: ["old"], tripId }]) {
        const denied = await inboundAction(new Request("http://local/api/inbound", {
          method: "POST", headers: mutateHeaders(who, tripId), body: JSON.stringify(body),
        }));
        expect(denied.status).toBe(404);
      }
    }
    expect(await db.sql("select status from inbound_mail where id='old'")).toEqual([{ status: "unmatched" }]);
  });

  it("routes only verified sixth-traveler mail and blocks cross-account approvals, replay and disabled senders", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const original = parseProfileEmails(process.env.ALLOWED_EMAILS)!;
    const id = "m-guest-west";
    const user = { sub: "user_private_six", email: "six@example.test", name: "Test Six" };
    const configured = { ...original, "m-fifth": "fifth@example.test", [id]: user.email };
    vi.stubEnv("ALLOWED_EMAILS", JSON.stringify(configured));
    expect(await claimAssignedProfile(user)).toBeNull();
    const member = await createProfileForSub(user);
    const cookie = "nhq_test_sub=" + user.sub + "; nhq_test_email=" + user.email;
    const owner = await openTestSession("Jarrod");
    const trip = await trips.createTrip(member, { name: "Montgomery" });
    const address = "road@example.test";
    const saved = await addProfileEmail(id, address);
    expect(saved.token).toBeTruthy();
    await expect(confirmProfileEmail(saved.token!, "m-jarrod")).rejects.toMatchObject({ status: 404 });
    await expect(addProfileEmail("m-jarrod", user.email)).rejects.toMatchObject({ status: 409 });

    let downloads = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/attachments")) {
        downloads++;
        return Response.json({ data: [] });
      }
      const emailId = url.split("/").at(-1)!;
      if (!emailId.startsWith("road-")) return new Response("missing", { status: 404 });
      const headerFrom = emailId === "road-malformed" ? "not a mailbox" :
        emailId === "road-list" ? "<road@example.test>, <other@example.test>" : address;
      return Response.json({
        id: emailId, from: address, to: [process.env.BOOKING_FORWARD_ADDRESS],
        subject: "Private road booking", text: "Private confirmation",
        created_at: emailId === "road-stale" ? "2020-01-01T00:00:00Z" : new Date(Date.now() + 1000).toISOString(),
        headers: { from: headerFrom, "return-path": "<road@example.test>" },
      });
    });
    const deliver = async (key: string, sender = address) =>
      (await (await resendWebhook(signedRequest(receivedEvent("road-" + key, sender, "Booking")))).json()).status;
    expect(await deliver("before")).toBe("ignored");
    await confirmProfileEmail(saved.token!, id);
    expect(await deliver("before")).toBe("duplicate");
    expect(await deliver("stale")).toBe("ignored");
    expect(await deliver("malformed")).toBe("ignored");
    expect(await deliver("list")).toBe("ignored");
    expect(await deliver("event", "other@example.test")).toBe("ignored");
    vi.stubEnv("ALLOWED_EMAILS", JSON.stringify(original));
    expect(await deliver("disabled")).toBe("ignored");
    vi.stubEnv("ALLOWED_EMAILS", JSON.stringify({ ...configured, "m-guest-new": address }));
    expect(await deliver("reassigned")).toBe("ignored");
    vi.stubEnv("ALLOWED_EMAILS", JSON.stringify(configured));
    expect(downloads).toBe(0);
    expect(await deliver("ok")).toBe("pending");
    expect(downloads).toBe(1);
    const mine = await listPendingMailFor(id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ subject: "Private road booking", fromEmail: address });
    const approveId = mine[0]!.id;
    const ownerInbox = await inboundList(new Request("http://local/api/inbound", { headers: readHeaders(owner) }));
    expect(JSON.stringify(await ownerInbox.json())).not.toContain("Private road booking");
    const action = (as: string, body: object) => inboundAction(new Request("http://local/api/inbound", {
      method: "POST", headers: mutateHeaders(as), body: JSON.stringify(body),
    }));
    for (const body of [{ approveId }, { approveIds: [approveId] }, { discardId: approveId }]) {
      expect((await action(owner, { ...body, tripId: "trip-nippon-v3" })).status).toBe(404);
    }
    expect((await action(cookie, { approveId, tripId: "trip-nippon-v3" })).status).toBe(404);
    expect((await action(cookie, { approveId, tripId: trip.id })).status).toBe(200);
    expect(await db.sql("select trip_id,owner_user_id,status from inbound_mail where id=$1", [approveId]))
      .toEqual([{ trip_id: trip.id, owner_user_id: id, status: "placed" }]);
  });

  it("hides unusable inboxes, including incomplete discovery and disabled managed domains", async () => {
    expect(await getForwardingAddress()).toBeNull();
    process.env.RESEND_API_KEY = "re_test_local";
    delete process.env.BOOKING_FORWARD_ADDRESS;
    const domain = { name: "travel.example", capabilities: { receiving: "enabled" } };
    const disabled = { name: "disabled.resend.app", capabilities: { receiving: "disabled" } };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [domain], has_more: true }))
      .mockResolvedValueOnce(Response.json({ data: [disabled] }))
      .mockResolvedValueOnce(Response.json({ data: [domain, disabled] }));
    vi.stubGlobal("fetch", fetch);
    expect(await getForwardingAddress()).toBeNull();
    expect(await getForwardingAddress()).toBeNull();
    expect(await getForwardingAddress()).toBe("bookings@travel.example");
  });

  it("recovers missed deliveries after resolving an ambiguous domain without duplicate storage", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const cookie = await openTestSession("Jarrod");
    await saveAndConfirmEmail(cookie, "hotel@example.test");
    delete process.env.BOOKING_FORWARD_ADDRESS;
    const msg = { id: "mail-recovery", from: "hotel@example.test", subject: "Test stay", to: ["bookings@travel.example"] };
    const payload = JSON.stringify({ type: "email.received", data: { ...msg, email_id: msg.id } });
    const domains = ["travel.example", "second.example"];
    let downloads = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/domains") {
        return Response.json({ data: domains.map(name => ({ name, capabilities: { receiving: "enabled" } })) });
      }
      if (url.pathname === "/emails/receiving" && url.searchParams.get("to") === msg.to[0]) {
        return Response.json({ data: [msg] });
      }
      if (url.pathname.endsWith("/attachments")) {
        downloads++;
        return Response.json({ data: [] });
      }
      if (url.pathname === "/emails/receiving/mail-recovery") return Response.json({ ...msg, to: msg.to[0], headers: { from: msg.from, "return-path": msg.from } });
      throw new Error("Unexpected mail request");
    });
    vi.stubGlobal("fetch", fetch);
    const failed = await resendWebhook(signedRequest(payload));
    expect(failed.status).toBe(503);
    expect((await failed.json()).error).toContain("BOOKING_FORWARD_ADDRESS");
    expect(fetch).toHaveBeenCalledTimes(1);
    domains.pop();
    expect(await pullReceivedMail()).toEqual({ pulled: 1 });
    expect(await (await resendWebhook(signedRequest(payload))).json()).toMatchObject({ status: "duplicate" });
    expect(downloads).toBe(1);
    expect(await db.sql("select id from inbound_mail where resend_email_id='mail-recovery'")).toHaveLength(1);
  });

  it("retries when the signed event or fetched envelope has no usable recipient", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const id = "missing-recipient";
    const fetch = vi.fn(async () => Response.json({ id, to: [] }));
    vi.stubGlobal("fetch", fetch);
    const missing = JSON.stringify({ type: "email.received", data: { email_id: id } });
    expect((await resendWebhook(signedRequest(missing))).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    expect((await resendWebhook(signedRequest(receivedEvent(id, "hotel@example.test", "Test")))).status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await db.sql("select id from inbound_mail where resend_email_id=$1", [id])).toHaveLength(0);
  });

  it("keeps ticket buttons private, preserves small QR attachments and never loads remote markup", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const cookie = await openTestSession("Jarrod");
    const friend = await openTestSession("Joel");
    const sender = "qr@example.com";
    await saveAndConfirmEmail(cookie, sender);
    const image = (size: number) => sharp({ create: { width: size, height: size, channels: 3, background: "black" } }).png().toBuffer();
    const qr = await image(128), pixel = await image(1);
    expect(qr.length).toBeLessThan(1024);
    const links = "https://museum.example/display?id=1&code=PRIVATE";
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/mail-pass/attachments")) return Response.json({ data: [
        { filename: "image001.png", content_type: "image/png", download_url: "https://cdn.resend.app/pass" },
        { filename: "image002.png", content_type: "image/png", download_url: "https://cdn.resend.app/pixel" },
        { filename: "logo.png", content_type: "image/png", download_url: "https://cdn.resend.app/logo" },
      ] });
      if (url.endsWith("/mail-pass")) return receivedEmail("mail-pass", sender, "Museum tickets",
        "Entry 2027-02-12\nOpen tickets: https://museum.example/ticket/PRIVATE\nHotel: https://hotel.example/info",
        '<img src="https://remote.example/pixel.png"><img src="cid:image001">' +
        '<a href="https://track.example/open">Open ticket</a>' +
        '<a href="https://museum.example/display?id=1&amp;code=PRIVATE"><span>View my tickets</span></a>');
      if (url.startsWith("https://cdn.resend.app/")) return new Response(new Uint8Array(url.endsWith("pixel") ? pixel : qr));
      return new Response("missing", { status: 404 });
    });
    vi.stubGlobal("fetch", fetcher);
    const posted = await resendWebhook(signedRequest(receivedEvent("mail-pass", sender, "Museum tickets")));
    expect(posted.status).toBe(200);
    const waiting = await inboundList(new Request("http://local/api/inbound", { headers: readHeaders(cookie) }));
    const pending = (await waiting.json()).pending.find((m: { fromEmail: string }) => m.fromEmail === sender);
    expect(JSON.stringify(pending)).not.toContain("PRIVATE");
    const assigned = await inboundAction(new Request("http://local/api/inbound", {
      method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify({ approveId: pending.id, tripId: "trip-nippon-v3" }),
    }));
    expect(assigned.status).toBe(200);
    const getFolder = async (as: string) => (await (await bootstrap(new Request("http://local/api/bootstrap", {
      headers: readHeaders(as),
    }))).json()) as Bootstrap;
    const docs = (await getFolder(cookie)).documents.filter(d => d.sourceInboundId === pending.id);
    expect(docs.map(d => d.name).sort()).toEqual(["Museum tickets", "image001.png"]);
    expect(docs.find(d => d.kind === "email")?.body).not.toContain("PRIVATE");
    expect(docs.find(d => d.kind === "email")?.body).toContain("Hotel: https://hotel.example/info");
    expect(ticketSuggestions(docs)).toEqual(expect.arrayContaining([
      expect.objectContaining({ url: links, date: "2027-02-12" }),
      expect.objectContaining({ url: null, date: "2027-02-12", suggested: true }),
    ]));
    expect(JSON.stringify(await getFolder(friend))).not.toContain("PRIVATE");
    expect(JSON.stringify(selectDocumentsForAssistant(docs))).not.toContain("PRIVATE");
    const id = docs.find(d => d.kind === "email")!.id;
    const removed = await deleteDocument(new Request("http://local/api/documents/" + id, {
      method: "DELETE", headers: mutateHeaders(cookie),
    }), { params: Promise.resolve({ id }) });
    expect(removed.status).toBe(200);
    expect(await db.sql("select ticket_url from inbound_mail where id=$1", [pending.id])).toEqual([{ ticket_url: null }]);
    expect(fetcher.mock.calls.some(([url]) => /museum\.example|remote\.example|track\.example/.test(String(url)))).toBe(false);
  });
});
