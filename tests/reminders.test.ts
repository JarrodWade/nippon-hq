import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createECDH } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { sql } from "@/lib/db";
import { reminderTime, endpoint } from "@/lib/reminders";
import { POST, DELETE } from "@/app/api/reminders/route";
import { GET } from "@/app/api/reminders/dispatch/route";

const { send, session } = vi.hoisted(() => ({ send: vi.fn(), session: vi.fn() }));
vi.mock("web-push", () => ({ sendNotification: send }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: () => ({ sessionId: "test-session" }),
  clerkClient: () => ({ sessions: { getSession: session } }),
}));

const url = "https://web.push.apple.com/synthetic_token";
const trip = "trip-nippon-v3";
const post = (body: unknown, selected = trip, cookie = "nhq_test_sub=test-push") =>
  POST(new Request("https://example.test/api/reminders", { method: "POST", body: JSON.stringify(body),
    headers: { origin: "https://example.test", "x-nippon-trip": selected, cookie } }));
const tick = (secret = "x".repeat(32)) => GET(new Request("https://example.test/api/reminders/dispatch",
  { headers: { authorization: "Bearer " + secret } }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("only accepts an exact Apple push URL", () => {
  expect(endpoint.safeParse(url).success).toBe(true);
  for (const value of ["https://127.0.0.1/a", url+"?q=1", url+"/..", url.replace("com/", "com.evil/"),
    url.replace("com/", "com@localhost/"), url.replace("com/", "com:444/"), url.replace("https", "http")])
    expect(endpoint.safeParse(value).success).toBe(false);
});

it("resolves origin clocks across midnight and skips ambiguous, missing and invalid clocks", () => {
  const rail = (origin: string) => reminderTime({ kind: "train", id: "t", origin, local: "2027-01-01T09:00" });
  expect(rail("京都駅")).toBe(Date.parse("2026-12-31T23:15Z"));
  expect(rail("Taipei")).toBeNull();
  expect(rail("TBD")).toBeNull();
  const flight = (local: string, origin = "LAX") => reminderTime({ kind:"flight", id:"1", origin, local });
  expect(flight("2027-07-01T02:00")).toBe(Date.parse("2027-07-01T06:00Z"));
  expect(flight("2027-01-01T02:00")).toBe(Date.parse("2027-01-01T07:00Z"));
  expect(flight("2027-01-01T02:00","HND")).toBe(Date.parse("2026-12-31T14:00Z"));
  expect(flight("2027-01-01T02:00","Unknown")).toBeNull();
  for (const t of ["2027-11-07T01:30","2027-03-14T02:30","2027-02-29T15:00","2027-01-01","2027-01-01T12:30Z"])
    expect(flight(t)).toBeNull();
});

it("gates enrollment, leases retries, deduplicates, removes expired devices and revokes access", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2031-01-01T15:00Z") });
  const pair = createECDH("prime256v1");
  const publicKey = pair.generateKeys().toString("base64url");
  const sub = { endpoint: url, keys: { p256dh: publicKey, auth: "A".repeat(22) } };
  const on = { action: "on", subscription: sub, publicKey };
  const status = async () => (await post({ action: "status", endpoint: url })).json();
  vi.stubEnv("REMINDERS_ENABLED","0");
  expect((await tick()).status).toBe(404);
  vi.stubEnv("REMINDERS_ENABLED","1");
  vi.stubEnv("CRON_SECRET","x".repeat(32));
  vi.stubEnv("VAPID_SUBJECT","mailto:test@example.test");
  vi.stubEnv("VAPID_PUBLIC_KEY",publicKey);
  vi.stubEnv("VAPID_PRIVATE_KEY",Buffer.from(pair.getPrivateKey().toString("hex").padStart(64,"0"),"hex").toString("base64url"));
  await sql("update users set auth_sub='test-push', auth_email='jarrod@example.test', profile_ready_at=now() where id='m-jarrod'");
  expect((await tick("wrong")).status).toBe(401);
  expect((await post(on)).status).toBe(409);
  expect((await tick()).status).toBe(200);
  expect((await post(on,trip,"")).status).toBe(401);
  expect((await post(on,"unknown")).status).toBe(404);
  expect((await post({ ...on, subscription: { ...sub, endpoint: "http://localhost/" } })).status).toBe(400);
  expect((await post(on)).status).toBe(200);
  expect((await status()).enabled).toBe(true);
  await sql(`insert into trains(id,trip_id,origin,destination,ride_date,depart_time)
    values('private',$1,'Tokyo','Kyoto','2031-01-02','00:45')`, [trip]);
  session.mockResolvedValue({ status: "active", userId: "test-push" });
  // A stale label must never opt the wrong person into the departure.
  await sql(`update trains set travelers='Everyone', booking_data='{"participantIds":["m-joel"]}' where id='private'`);
  expect(await (await tick()).json()).toEqual({ accepted: 0, failed: 0 });
  expect(send).not.toHaveBeenCalled();
  await sql(`update trains set travelers='Joel', booking_data='{"participantIds":["m-jarrod"]}' where id='private'`);
  session.mockImplementationOnce(async () => {
    await sql(`update trains set booking_data='{"participantIds":[]}' where id='private'`);
    return { status: "active", userId: "test-push" };
  });
  await tick();
  expect(send).not.toHaveBeenCalled();
  await sql(`update trains set booking_data='{"participantIds":["m-jarrod"]}' where id='private'`);
  await sql("update reminder_attempts set retry_at=now()-interval '1 second'");

  send.mockRejectedValueOnce({ statusCode: 503 }).mockResolvedValue({});
  expect(await (await tick()).json()).toEqual({ accepted:0, failed:1 });
  await tick();
  expect(send).toHaveBeenCalledTimes(1);
  await sql("update reminder_attempts set retry_at=now()-interval '1 second'");
  await Promise.all([tick(),tick()]);
  await tick();
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(send.mock.calls[0][1])).toEqual({ tag: expect.stringMatching(/^[a-f0-9]{32}$/) });
  const real = await vi.importActual<typeof import("web-push")>("web-push");
  expect(typeof real.sendNotification).toBe("function");
  const [target, payload, options] = send.mock.calls[0];
  expect(real.generateRequestDetails(target, payload, options).endpoint).toBe(url);
  await sql("insert into trips(id,name,owner_id) values('second','Second','m-jarrod')");
  expect((await post(on, "second")).status).toBe(404);
  await sql("insert into trip_members(trip_id,user_id,role) values('second','m-jarrod','owner')");
  expect((await post(on, "second")).status).toBe(200);
  expect((await (await post({ action: "off", endpoint: url })).json()).unsubscribe).toBe(false);
  expect((await (await post({ action: "status", endpoint: url }, "second")).json()).enabled).toBe(true);
  await sql("delete from trip_members where trip_id='second'");
  expect(await sql("select 1 from departure_reminders")).toHaveLength(0);
  await post(on);
  expect((await (await post({ action: "off", endpoint: url })).json()).unsubscribe).toBe(true);
  expect((await status()).enabled).toBe(false);
  await post(on);
  send.mockRejectedValueOnce({ statusCode:410 });
  await tick();
  expect((await status()).enabled).toBe(false);
  await post(on);
  session.mockResolvedValueOnce({ status:"revoked" });
  await tick();
  expect((await status()).enabled).toBe(false);
  await post(on);
  await DELETE(new Request("https://example.test/api/reminders", { method:"DELETE",
    headers:{ origin:"https://example.test", cookie:"nhq_test_sub=test-push" } }));
  expect((await status()).enabled).toBe(false);
  await post(on);
  await sql("update departure_reminders set expires_at=now()-interval '1 day'");
  await tick();
  expect((await status()).enabled).toBe(false);
  expect(send).toHaveBeenCalledTimes(3);
});

it("keeps the offline handlers and ignores push content and destinations", async () => {
  const listeners = new Map();
  const showNotification = vi.fn(), openWindow = vi.fn(), close = vi.fn();
  runInNewContext(readFileSync("public/offline-sw.js", "utf8"), { self: {
    addEventListener: listeners.set.bind(listeners), registration: { showNotification }, clients: { openWindow },
  } });
  for (const name of ["install","activate","fetch"]) expect(listeners.has(name)).toBe(true);
  const event = { data: { json: () => ({ body: "private", url: "https://evil.test", tag: "private" }) },
    notification: { close }, waitUntil: vi.fn() };
  listeners.get("push")(event);
  expect(showNotification).toHaveBeenCalledOnce();
  expect(JSON.stringify(showNotification.mock.calls)).not.toContain("private");
  listeners.get("notificationclick")(event);
  expect(close).toHaveBeenCalledOnce();
  expect(openWindow).toHaveBeenCalledWith("/");
});
