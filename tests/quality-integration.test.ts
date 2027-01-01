import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { GET, POST } from "../src/app/api/quality/route";
import { GET as weekly } from "../src/app/api/quality/weekly/route";
import { GET as daily } from "../src/app/api/quality/daily/route";
import { POST as chat } from "../src/app/api/messages/route";
import { POST as confirm } from "../src/app/api/messages/confirm/route";
import { sql } from "../src/lib/db";
import { noteActivity } from "../src/lib/quality-activity";
import { tokenEstimate } from "../src/lib/quality-report";
import { setConsent } from "../src/lib/quality-queue";
import { ALLOWED_EMAILS } from "../src/lib/allowlist";
import { clearPrivateChat } from "../src/lib/store";
import { openTestSession, mutateHeaders, readHeaders } from "./helpers";
import { completed, messageOutput, functionCall, webSearchCall } from "./stub";

const url = "http://local/api/quality";
const secret = "only-for-testing".repeat(3);
let owner: string, friend: string;
const read = (cookie: string) =>
  GET(new Request(url, { headers: readHeaders(cookie) })).then((r) => r.json());
const toggle = (cookie: string, body: unknown) =>
  POST(new Request(url, { headers: mutateHeaders(cookie), method: "POST", body: JSON.stringify(body) }));
const report = (cookie: string) => weekly(new Request(url + "/weekly", { headers: readHeaders(cookie) }));
const batch = (value = secret) =>
  daily(new Request(url + "/daily", { headers: { authorization: "Bearer " + value } }));
const ready = () =>
  sql(
    "insert into quality_runs(day,probe,finished_at,gateway_status) values (current_date-1,true,now(),'ready')",
  );
const queue = () => sql("select * from quality_reviews");
const score = {
  scores: { intent: 90, accuracy: null, action: 60, clarity: 70, brevity: 80 },
  flags: ["incorrect_action"],
};
const grade = () =>
  Response.json({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(score) } }],
    usage: { total_tokens: 77, cost: 0.0001 },
  });
const provider = vi.fn();
async function ask(cookie: string, id: string, text = "Can you suggest a morning walk?") {
  const body = new FormData();
  body.set("text", text);
  body.set("requestId", id);
  const headers = new Headers(readHeaders(cookie));
  headers.set("sec-fetch-site", "same-origin");
  const response = await chat(new Request("http://local/api/messages", { method: "POST", headers, body }));
  expect(response.status).toBe(200);
  return (await response.json()).messages.at(-1);
}
beforeEach(async () => {
  owner = await openTestSession();
  friend = await openTestSession("Joel");
  await sql("update users set auth_email=$1 where id='m-jarrod'", [ALLOWED_EMAILS[0]]);
  await sql("update users set auth_email=$1 where id='m-joel'", [ALLOWED_EMAILS[1]]);
  await clearPrivateChat();
  for (const table of [
    "quality_runs",
    "quality_reviews",
    "quality_consent",
    "quality_metrics",
    "quality_activity",
    "llm_usage",
    "ai_health_events",
  ])
    await sql("delete from " + table);
  await setConsent("m-jarrod", true);
  vi.stubEnv("CRON_SECRET", secret);
  vi.stubEnv("XAI_API_KEY", "fixture");
  vi.stubEnv("XAI_MODEL", "grok-4.7");
  vi.stubEnv("AI_GATEWAY_API_KEY", "test");
  provider.mockReset().mockImplementation(async (url: string) =>
    url.startsWith("https://ai-gateway.")
      ? grade()
      : Response.json({
          ...completed([messageOutput("A private-canary walk.")]),
          usage: { input_tokens: 10, output_tokens: 5 },
        }),
  );
  vi.stubGlobal("fetch", provider);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("keeps dashboard and weekly summaries owner-only, and consent self-only", async () => {
  expect((await GET(new Request(url))).status).toBe(401);
  expect((await report(friend)).status).toBe(404);
  expect(await read(friend)).toEqual({ consent: false });
  expect((await toggle(friend, { consent: true, userId: "m-jarrod" })).status).toBe(400);
  expect(
    (
      await POST(
        new Request(url, {
          method: "POST",
          headers: { cookie: friend, "sec-fetch-site": "cross-site" },
          body: '{"consent":true}',
        }),
      )
    ).status,
  ).toBe(403);
  expect((await batch("wrong")).status).toBe(401);
  expect((await sql("select * from quality_runs")).length).toBe(0);
  expect((await read(owner)).consent).toBe(true);
});
it("records usage for both accounts, gates future turns and reports actual graded samples without text", async () => {
  await ready();
  await ask(friend, "early-member");
  expect(await queue()).toHaveLength(0);
  expect((await toggle(friend, { consent: true })).status).toBe(200);
  await ask(friend, "later-member");
  await ask(owner, "owner");
  expect(await queue()).toHaveLength(2);
  expect(JSON.stringify(await queue())).not.toContain("private-canary");
  expect(JSON.stringify(await sql("select * from quality_metrics"))).not.toMatch(
    /canary|traceId|operationId/,
  );
  const before = (await read(owner)).report;
  expect(before.current).toMatchObject({ calls: 3, tokens: 45, pricedCalls: 3, activeUsers: 2 });
  expect(before.members.find((p: { name: string }) => p.name === "Joel")).toMatchObject({
    grok: 2,
    features: ["Chat"],
  });
  await sql("update quality_reviews set queued_at=now()-interval '1 hour' where user_id='m-joel'");
  expect(await (await batch()).json()).toMatchObject({ scored: 1, failed: 0 });
  expect(await (await batch()).json()).toEqual({ alreadyRan: true });
  const judgeRequests = provider.mock.calls.filter(([url]) => url.includes("ai-gateway"));
  expect(judgeRequests).toHaveLength(1);
  expect(JSON.stringify(judgeRequests)).not.toMatch(/early-member|Joel|Jarrod|m-joel/);
  const summary = (await read(owner)).report;
  expect(summary.current.judged).toBe(1);
  expect(summary.judge).toMatchObject({ pending: 1, tokens: 77, scores: score.scores });
  expect(summary.regressions[0].id).toBe("chat-action");
  const page = await report(owner);
  expect(page.headers.get("cache-control")).toContain("no-store");
  const html = await page.text();
  expect(html).toContain("End of report");
  expect(html).not.toMatch(/canary|Jarrod|Joel|m-joel|morning walk/);
  expect(JSON.stringify(summary)).not.toMatch(/canary|morning walk|m-joel/);
  await toggle(friend, { consent: false });
  expect(await queue()).toHaveLength(1);
  expect((await read(owner)).report.current.judged).toBe(0);
  await clearPrivateChat();
  expect(await queue()).toHaveLength(0);
});
it("limits an entire UTC day, skips sensitive and stale inputs, and cannot resurrect withdrawn data", async () => {
  await ready();
  await ask(owner, "sensitive", "I have a passport question");
  await sql("update quality_reviews set queued_at=now()-interval '1 hour'");
  expect(await (await batch()).json()).toMatchObject({ skipped: 1, scored: 0 });
  expect(provider).toHaveBeenCalledTimes(1);
  await sql("delete from quality_runs");
  await clearPrivateChat();
  await ready();
  await ask(owner, "revoke");
  await sql("update quality_reviews set queued_at=now()-interval '1 hour'");
  provider.mockImplementationOnce(async () => {
    await setConsent("m-jarrod", false);
    return grade();
  });
  expect(await (await batch()).json()).toMatchObject({ scored: 0 });
  expect(await queue()).toHaveLength(0);
});
it("passes confirmed plan writes as evidence without disclosing the rest of the trip", async () => {
  const places = [
    {
      title: "Canary Temple",
      area: "Kyoto",
      category: "sites",
      reason: "Quiet grounds",
      url: "https://example.test/temple",
    },
  ];
  provider.mockImplementationOnce(async () =>
    Response.json(completed([webSearchCall(), functionCall("rec", "recommend_places", { places })])),
  );
  const reply = await ask(owner, "places", "Recommend a temple in Kyoto");
  expect(reply.placeReview?.items).toHaveLength(1);
  const response = await confirm(
    new Request("http://local/api/messages/confirm", {
      method: "POST",
      headers: mutateHeaders(owner),
      body: JSON.stringify({ messageId: reply.id, selected: [1], date: null }),
    }),
  );
  expect(response.status).toBe(200);
  await sql("update quality_reviews set queued_at=now()-interval '1 hour'");
  expect(await (await batch()).json()).toMatchObject({ scored: 1 });
  const outbound = JSON.parse(provider.mock.calls.at(-1)![1].body).messages[1].content;
  expect(JSON.parse(outbound).context).toMatchObject({ confirmed: true, saved: 1, offered: 1 });
  expect(outbound).not.toMatch(/example.test|privateNames|privatePhrases/);
});
it("only estimates covered model usage and charges cached input at its own rate", () => {
  const call = {
    at: "",
    traceId: "",
    kind: "call",
    feature: "chat",
    status: "ok",
    inputTokens: 100,
    outputTokens: 20,
    cachedTokens: 40,
    evidence: {},
  } as const;
  expect(tokenEstimate({ ...call, model: "grok-4.7" })).toBeCloseTo(260 / 1e6, 8);
  expect(tokenEstimate({ ...call, model: "unknown" })).toBeNull();
});

it("excludes chat polling, expense summary and background loads", async () => {
  const record = (path: string, headers: Record<string, string> = {}) =>
    noteActivity("m-jarrod", new Request("http://local/api/" + path, { headers }));
  await record("bootstrap", { "x-nippon-sync": "1" });
  await record("messages", { "x-nippon-poll": "1" });
  await record("expenses/summary");
  await record("trips", { purpose: "prefetch" });
  await record("bootstrap", { "x-nippon-initial": "1", "x-nippon-sync": "1" });
  expect(await sql("select feature,interactions from quality_activity")).toEqual([
    { feature: "Journey", interactions: 1 },
  ]);
});
it("keeps a once-only synthetic probe separate from real reviews and daily cleanup", async () => {
  await ask(owner, "stale");
  await sql("update quality_reviews set queued_at=now()-interval '8 days'");
  const probe = () =>
    daily(new Request(url + "/daily?probe=1", { headers: { authorization: "Bearer " + secret } }));
  expect(await (await probe()).json()).toEqual({ verified: true });
  expect(await (await probe()).json()).toEqual({ alreadyRan: true });
  expect(provider.mock.calls.at(-1)![1].body).not.toContain("private-canary");
  expect(await queue()).toHaveLength(1);
  expect((await read(owner)).report.judge.lastRun).toBeNull();
  expect(await (await batch()).json()).toMatchObject({ scored: 0 });
  expect(await queue()).toHaveLength(0);
  expect(provider).toHaveBeenCalledTimes(2);
});
it("never forwards a previous answer from an unscreened request", async () => {
  provider.mockImplementationOnce(async () => Response.json(completed([messageOutput("ABCDEF")])));
  await ready();
  await ask(owner, "private", "What is my booking reference?");
  await ask(owner, "next");
  await sql("update quality_reviews set queued_at=now()-interval '1 hour'");
  expect(await (await batch()).json()).toMatchObject({ skipped: 1, scored: 1 });
  expect(provider.mock.calls.at(-1)![1].body).not.toContain("ABCDEF");
});

it("pauses reviews on access errors and verifies recovery before sending any traveler text", async () => {
  await ask(owner, "first");
  await ask(owner, "second");
  await sql("update quality_reviews set queued_at=now()-interval '1 hour'");
  provider.mockResolvedValueOnce(new Response("sensitive internal error", { status: 403 }));
  const result = await batch();
  expect(result.status).toBe(502);
  expect(await result.json()).toEqual({ failed: 1, health: "access" });
  expect(provider.mock.calls.filter(([url]) => url.includes("ai-gateway"))).toHaveLength(1);
  expect(provider.mock.calls.at(-1)![1].body).not.toContain("private-canary");
  expect((await queue()).map((row) => row.status)).toEqual(["pending", "pending"]);
  const status = (await read(owner)).report;
  expect(status.judge.health).toBe("access");
  expect(JSON.stringify(status)).not.toContain("sensitive internal error");
  expect(await (await report(owner)).text()).toContain("Chat grading paused");
  await sql("update quality_runs set day=day-1");
  expect(await (await batch()).json()).toMatchObject({ scored: 2 });
  expect(provider.mock.calls.at(-3)![1].body).not.toContain("private-canary");
  expect((await read(owner)).report.judge.health).toBe("ready");
});
it("permits one manual recheck after a failed fictional test, without changing real data", async () => {
  provider.mockResolvedValueOnce(new Response("invalid key", { status: 401 }));
  const probe = () =>
    daily(new Request(url + "/daily?probe=1", { headers: { authorization: "Bearer " + secret } }));
  expect(await (await probe()).json()).toMatchObject({ verified: false, health: "access" });
  expect(await (await probe()).json()).toEqual({ verified: true });
  expect(await (await probe()).json()).toEqual({ alreadyRan: true });
  expect(provider).toHaveBeenCalledTimes(2);
  expect((await read(owner)).report.current.judged).toBe(0);
});
