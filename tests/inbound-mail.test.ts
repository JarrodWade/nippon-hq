import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { GET as readImage } from "../src/app/api/images/[id]/route";
import { GET as inboundList, POST as inboundAction } from "../src/app/api/inbound/route";
import { POST as resendWebhook } from "../src/app/api/inbound/resend/route";
import { POST as createTrip } from "../src/app/api/trips/route";
import { POST as saveProfileEmail } from "../src/app/api/profile/emails/route";
import { POST as verifyEmail } from "../src/app/api/verify-email/route";
import { sql } from "../src/lib/db";
import * as db from "../src/lib/db";
import { listPendingMailFor } from "../src/lib/inbound-mail";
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
    data: { email_id: emailId, from, subject, to: ["bookings@example.resend.app"] },
  });
}

describe("inbound booking mail", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = "throwaway-gate-password";
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it("saves a signed received email as waiting unmatched mail", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const pdf = pdfWithText("Hotel: Park Hyatt Tokyo");
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/emails/receiving/email-wait/attachments")) {
          return Response.json({
            data: [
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
            "stranger@example.com",
            "Fwd: fwd: Park Hyatt Tokyo",
            "Check-in 2027-05-12\nSee https://tracker.example/pixel.png",
            '<p>Check-in</p><img src="https://tracker.example/pixel.gif">',
          );
        }
        if (url.includes("folio.pdf")) return new Response(new Uint8Array(pdf));
        if (url.includes("ticket.jpg")) return new Response(new Uint8Array(JPEG));
        if (url.includes("broken.jpg")) return new Response(new Uint8Array(BROKEN_JPEG));
        if (url.includes("notes.zip")) return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
        return new Response("missing", { status: 404 });
      },
    );

    const posted = await resendWebhook(signedRequest(receivedEvent("email-wait", "stranger@example.com", "Park Hyatt Tokyo")));
    expect(posted.status).toBe(200);
    expect(await posted.json()).toMatchObject({ ok: true, status: "unmatched" });

    const cookie = await openTestSession("Jarrod");
    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as {
      documents: { kind: string; status: string }[];
      unmatchedMail: { subject: string; fromEmail: string }[];
      forwardingAddress: string | null;
      stays: unknown[];
    };
    expect(body.forwardingAddress).toBeNull();
    expect(body.unmatchedMail.some((mail) => mail.subject === "Park Hyatt Tokyo" && mail.fromEmail === "stranger@example.com")).toBe(
      true,
    );
    expect(body.documents.some((doc) => doc.kind === "email" && doc.status === "waiting")).toBe(false);

    const assigned = await inboundAction(
      new Request("http://local/api/inbound", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({
          assignId: (
            (await (
              await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }))
            ).json()) as { unmatchedMail: { id: string; subject: string }[] }
          ).unmatchedMail.find((mail) => mail.subject === "Park Hyatt Tokyo")?.id,
          tripId: "trip-nippon-v3",
        }),
      }),
    );
    expect(assigned.status).toBe(200);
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

  it("holds matched mail for approval even when the sender has more than one trip", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    const cookie = await openTestSession("Jarrod");
    await saveAndConfirmEmail(cookie, "jarrod-multi@example.com");
    const created = await createTrip(
      new Request("http://local/api/trips", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ name: "Jarrod solo inbound", month: 9 }),
      }),
    );
    expect(created.status).toBe(200);

    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/attachments")) return Response.json({ data: [] });
      if (url.includes("/emails/receiving/email-multi")) {
        return receivedEmail("email-multi", "jarrod-multi@example.com", "Second trip hotel", "Hotel stay");
      }
      return new Response("missing", { status: 404 });
    });

    const posted = await resendWebhook(
      signedRequest(receivedEvent("email-multi", "jarrod-multi@example.com", "Second trip hotel")),
    );
    expect(posted.status).toBe(200);
    expect(await posted.json()).toMatchObject({ status: "pending" });
  });

  it("leaves mail unmatched when return-path is missing or disagrees with From", async () => {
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
    expect(await mismatch.json()).toMatchObject({ status: "unmatched" });
    const missing = await resendWebhook(
      signedRequest(receivedEvent("email-nopath", "jarrod-envelope@example.com", "No return path")),
    );
    expect(await missing.json()).toMatchObject({ status: "unmatched" });
  });

  it("puts the live app URL in confirmation mail when the request host is a Vercel deployment", async () => {
    process.env.RESEND_API_KEY = "re_test_local";
    process.env.BOOKING_FORWARD_ADDRESS = "bookings@nipponhq.app";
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
    const cookie = await openTestSession("Jarrod");
    const savedEmail = await saveProfileEmail(
      new Request(
        "https://nippon-hq-apps-grok-ergj28cq7-cursor-user57790633-yluuvdi7.vercel.app/api/profile/emails",
        {
          method: "POST",
          headers: mutateHeaders(cookie),
          body: JSON.stringify({ email: "jarrod-live-link@example.com" }),
        },
      ),
    );
    expect(savedEmail.status).toBe(200);
    expect(confirmUrl.startsWith("https://nipponhq.app/verify-email/")).toBe(true);

    const saved = (await savedEmail.json()) as { emails: { email: string; id: string }[] };
    const resendId = saved.emails.find((row) => row.email === "jarrod-live-link@example.com")?.id;
    expect(resendId).toBeDefined();
    confirmUrl = "";
    const resentEmail = await saveProfileEmail(
      new Request("https://nipponhq.app/api/profile/emails", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ resendId }),
      }),
    );
    expect(resentEmail.status).toBe(200);
    expect(confirmUrl.startsWith("https://nipponhq.app/verify-email/")).toBe(true);
  });

  it("shows a configured forwarding address and keeps manual email save", async () => {
    process.env.BOOKING_FORWARD_ADDRESS = "bookings@abcd.resend.app";
    const cookie = await openTestSession("Jarrod");
    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as { forwardingAddress: string | null };
    expect(body.forwardingAddress).toBe("bookings@abcd.resend.app");
  });

  it("reads the Resend receiving domain instead of asking a member to type an address", async () => {
    process.env.RESEND_API_KEY = "re_test_local";
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/domains")) {
        return Response.json({
          data: [{ name: "abcd.resend.app", status: "verified", capabilities: { receiving: "enabled" } }],
        });
      }
      return new Response("missing", { status: 404 });
    });
    const cookie = await openTestSession("Jarrod");
    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as { forwardingAddress: string | null };
    expect(body.forwardingAddress).toBe("bookings@abcd.resend.app");

    const typed = await inboundAction(
      new Request("http://local/api/inbound", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ forwardingAddress: "made-up@example.com" }),
      }),
    );
    expect(typed.status).toBe(400);
  });

  it("does not auto-file mail from an unconfirmed saved address", async () => {
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    process.env.BOOKING_FORWARD_ADDRESS = "bookings@abcd.resend.app";
    const cookie = await openTestSession("Jarrod");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/emails") && init?.method === "POST") return Response.json({ id: "email-confirm" });
      if (url.includes("/attachments")) return Response.json({ data: [] });
      if (url.includes("/emails/receiving/email-unconfirmed")) {
        return receivedEmail("email-unconfirmed", "jarrod-unconfirmed@example.com", "Unconfirmed hotel", "Hotel stay");
      }
      return new Response("missing", { status: 404 });
    });
    const savedEmail = await saveProfileEmail(
      new Request("http://local/api/profile/emails", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ email: "jarrod-unconfirmed@example.com" }),
      }),
    );
    expect(savedEmail.status).toBe(200);
    const posted = await resendWebhook(
      signedRequest(receivedEvent("email-unconfirmed", "jarrod-unconfirmed@example.com", "Unconfirmed hotel")),
    );
    expect(posted.status).toBe(200);
    expect(await posted.json()).toMatchObject({ status: "unmatched" });
  });

  it("hides waiting forwarded mail from a new account on its own trip", async () => {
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
    const mail = ((await waiting.json()) as { unmatched: { id: string; subject: string }[] }).unmatched.find(
      (row) => row.subject === "Private folio",
    );
    expect(mail?.id).toBeTruthy();

    const stolen = await inboundAction(
      new Request("http://local/api/inbound", {
        method: "POST",
        headers: mutateHeaders(cookie, solo.trip.id),
        body: JSON.stringify({ assignId: mail!.id, tripId: solo.trip.id }),
      }),
    );
    expect(stolen.status).toBe(404);

    const discarded = await inboundAction(
      new Request("http://local/api/inbound", {
        method: "POST",
        headers: mutateHeaders(cookie, solo.trip.id),
        body: JSON.stringify({ discardId: mail!.id }),
      }),
    );
    expect(discarded.status).toBe(404);
  });

  it("retries a failed download and rolls back placement when the last attachment would exceed capacity", async () => {
    const cookie = await openTestSession("Jarrod");
    const emailId = "email-atomic";
    const payload = receivedEvent(emailId, "new@example.org", "Atomic mail");
    process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.RESEND_API_KEY = "re_test_local";
    let fail = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/attachments")) return Response.json({
        data: [{ filename: "atomic.pdf", download_url: "https://cdn.resend.app/atomic.pdf" }],
      });
      if (String(input).endsWith("atomic.pdf")) return fail
        ? new Response(null, { status: 503 }) : new Response(new Uint8Array(pdfWithText("Atomic")));
      return receivedEmail(emailId, "new@example.org", "Atomic mail", "A booking");
    });
    expect((await resendWebhook(signedRequest(payload))).status).toBe(502);
    expect(await sql("select id from inbound_mail where resend_email_id = $1", [emailId])).toEqual([]);
    fail = false;
    const deliveries = await Promise.all([resendWebhook(signedRequest(payload)), resendWebhook(signedRequest(payload))]);
    expect((await Promise.all(deliveries.map(async r => (await r.json()).status))).sort()).toEqual(["duplicate", "unmatched"]);
    const [mail] = await sql<{ id: string }>("select id from inbound_mail where resend_email_id = $1", [emailId]);
    const id = mail!.id;
    const tripId = "trip-nippon-v3";
    await sql(`insert into trip_documents(id, trip_id, name, mime, kind, status)
               select 'capacity-' || i, $1, 'Existing', 'text/plain', 'email', 'kept'
               from generate_series(1, 99 - (select count(*)::int from trip_documents where trip_id = $1 and deleted_at is null)) i`, [tripId]);
    const assign = () => inboundAction(new Request("http://local/api/inbound", {
      method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify({ assignId: id, tripId }),
    }));
    expect((await assign()).status).toBe(429);
    expect(await sql("select status from inbound_mail where id = $1", [id])).toEqual([{ status: "unmatched" }]);
    expect(await sql("select id from inbound_files where inbound_id = $1", [id])).toHaveLength(1);
    expect(await sql("select id from trip_documents where name = 'Atomic mail'")).toHaveLength(0);
    await sql("delete from trip_documents where id like 'capacity-%'");
    expect((await Promise.all([assign(), assign()])).map(r => r.status).sort()).toEqual([200, 404]);
    expect(await sql("select id from trip_documents where name in ('Atomic mail', 'atomic.pdf')")).toHaveLength(2);
    expect(await sql("select id from inbound_files where inbound_id = $1", [id])).toHaveLength(0);
  });
});
