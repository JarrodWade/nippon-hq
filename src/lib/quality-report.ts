import { gatewayHealth } from "./quality-batch";
import type { Session } from "./auth";
import { sql } from "./db";
import { readAiEvents } from "./ai-health";
import type { AiEvent } from "./ai-health-types";
import { metrics } from "./ai-rollup";
import { assess } from "./ai-review";
import { judgeConfigured, judgeModel, type JudgeResult } from "./quality-judge";
import { regressionCases } from "./quality-regressions";
import type { QualityWeek, QualityReport, QualityScores } from "./quality-types";

const week = 7 * 86400000;
const features = {
  chat: "Chat",
  selection: "Selection",
  memory: "Memory",
  places: "Places",
  expense: "Expenses",
  import: "Imports",
  document: "Documents",
};
type EventRow = {
  user_id: string;
  at: Date;
  metric: Omit<AiEvent, "evidence" | "traceId" | "at"> & { retry: boolean };
};
type Visit = { user_id: string; at: Date; feature: string; interactions: number };
type Usage = { user_id: string; at: Date; maps: boolean };
type Review = { status: string; at: Date; result: JudgeResult | null };
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const average = (values: (number | null)[]) => {
  const known = values.filter((v) => v != null);
  return known.length ? Math.round(sum(known) / known.length) : null;
};

// Token-only list prices in USD per million, https://docs.x.ai/developers/models/grok-4.7
// No charge is inferred for searches, subscriptions or unreported usage.
export function tokenEstimate(e: AiEvent) {
  if (
    e.kind !== "call" ||
    !/^grok-4\.7(-latest)?$/.test(e.model ?? "") ||
    e.inputTokens == null ||
    e.outputTokens == null
  )
    return null;
  const cached = Math.min(e.cachedTokens ?? 0, e.inputTokens);
  return (2 * (e.inputTokens - cached) + 0.5 * cached + 6 * e.outputTokens) / 1e6;
}

function signalsFor(e: AiEvent): string[] {
  const flags = assess(e);
  if (e.evidence.categoryChanged) flags.push("category-changed");
  if (e.feature === "chat") {
    if (e.status === "timeout" || e.status === "fallback") flags.push("chat-" + e.status);
    return flags.filter((f) => !(e.status === "timeout" && f === "provider-call-failed"));
  }
  const specific = flags.filter(
    (f) => !["provider-call-failed", "operation-failed", "verification-failed"].includes(f),
  );
  if (!specific.length && (flags.length || e.status === "partial")) return [e.feature + "-issue"];
  return specific;
}

export async function qualityReport(session: Session): Promise<QualityReport> {
  // readAiEvents verifies the owner before any cross-member queries.
  const owner = await readAiEvents(session);
  const [users, visits, calls, rows, reviews, [latest], health] = await Promise.all([
    sql<{ id: string; name: string }>(
      "select id,name from users where profile_ready_at is not null order by name",
    ),
    sql<Visit>(
      "select user_id,seen_at as at,feature,interactions from quality_activity where seen_at>=now()-interval '14 days'",
    ),
    sql<Usage>(`select user_id,used_at as at,session_hash in ('google-places','google-suggest') as maps
      from llm_usage where user_id is not null and used_at>=now()-interval '14 days'`),
    sql<EventRow>(
      "select user_id,recorded_at as at,metric from quality_metrics where recorded_at>=now()-interval '14 days' order by recorded_at desc limit 10000",
    ),
    sql<Review>(
      "select status,coalesce(reviewed_at,queued_at) as at,result from quality_reviews where queued_at>=now()-interval '14 days'",
    ),
    sql<{ at: Date | null }>("select max(finished_at) as at from quality_runs where not probe"),
    gatewayHealth(),
  ]);
  const observed = [
    ...owner.map((event) => ({ user_id: "m-jarrod", at: new Date(event.at), event })),
    ...rows.map(({ user_id, at, metric }, index) => ({
      user_id,
      at,
      event: {
        ...metric,
        at: at.toISOString(),
        traceId: "metric-" + index,
        evidence: { retried: metric.retry },
      } as AiEvent,
    })),
  ];
  const now = Date.now();
  const period = (offset: number) => {
    const end = now - week * offset;
    const inWeek = (x: { at: Date }) => x.at.getTime() >= end - week && x.at.getTime() <= end;
    const events = observed.filter(inWeek);
    const entries = visits.filter(inWeek);
    const usage = calls.filter(inWeek);
    const samples = reviews.filter(inWeek);
    const scores = samples.flatMap((s) => (s.result ? [s.result] : []));
    const data = metrics(events.map((e) => e.event));
    const costs = events.map((e) => tokenEstimate(e.event)).filter((c) => c != null);
    const summary: QualityWeek = {
      activeUsers: new Set([...entries, ...usage, ...events].map((e) => e.user_id)).size,
      calls: data.calls,
      failures: data.failures,
      retries: data.retries,
      medianMs: data.medianMs,
      p95Ms: data.p95Ms,
      tokens: data.tokens,
      metered: data.metered,
      costUsd: costs.length ? sum(costs) : null,
      pricedCalls: costs.length,
      judged: scores.length,
      score: average(scores.map((s) => s.score)),
    };
    return { summary, events, entries, usage, samples, scores };
  };
  const { summary: current, events, entries, usage, samples, scores } = period(0);
  const previous = period(1).summary;
  const seen = [...entries, ...events.map((e) => ({ ...e, feature: features[e.event.feature] }))];
  const members = users.map(({ id, name }) => {
    const reservations = usage.filter((c) => c.user_id === id);
    const last = Math.max(
      0,
      ...[...visits, ...calls, ...observed].filter((e) => e.user_id === id).map((e) => e.at.getTime()),
    );
    return {
      name,
      lastActive: last ? new Date(last).toISOString() : null,
      grok: reservations.filter((c) => !c.maps).length,
      maps: reservations.filter((c) => c.maps).length,
      features: [...new Set(seen.filter((s) => s.user_id === id).map((s) => s.feature))].sort(),
    };
  });
  const breakdown = [...new Set(seen.map((s) => s.feature))].sort().map((name) => {
    const actions = entries.filter((e) => e.feature === name);
    const detail = metrics(events.filter((e) => features[e.event.feature] === name).map((e) => e.event));
    return {
      name,
      users: new Set(seen.filter((s) => s.feature === name).map((s) => s.user_id)).size,
      calls: detail.calls,
      failures: detail.failures,
      retries: detail.retries,
      p95Ms: detail.p95Ms,
      outcomes: actions.length ? sum(actions.map((a) => a.interactions)) : detail.checks,
    };
  });
  const highlights: string[] = [];
  const chat = metrics(
    events.map((e) => e.event).filter((e) => e.feature === "chat" && e.evidence.elapsedMs != null),
  );
  if (chat.completionMs != null) {
    const secs = (ms: number) => (ms / 1000).toFixed(1) + " s";
    highlights.push(
      "Chat median completion " +
        secs(chat.completionMs) +
        "." +
        (chat.firstMs == null
          ? ""
          : " First preview " + secs(chat.firstMs) + " across " + chat.timed + " timed replies.") +
        (chat.deltaMs == null ? "" : " First model text " + secs(chat.deltaMs) + "."),
    );
  }
  if (rows.length === 10000 || owner.length === 2000)
    highlights.push("The event limit was reached. Older measurements may be incomplete.");
  const worst = [...breakdown].sort((a, b) => b.failures - a.failures)[0];
  if (worst?.failures)
    highlights.push(
      worst.name +
        " had " +
        worst.failures +
        " failed calls out of " +
        worst.calls +
        ". Check recovery before counting failed tasks.",
    );
  if (!current.calls) highlights.push("No Grok calls recorded this week.");
  if (!previous.calls) highlights.push("No earlier call data for comparison.");
  const count = (status: string) => samples.filter((s) => s.status === status).length;
  if (latest.at && now - latest.at.getTime() > 48 * 3600000)
    highlights.push("No completed judge batch in over 48 hours. Check the scheduler.");
  if (health === "access")
    highlights.push(
      "Chat grading paused. Check Vercel AI Gateway access and billing. Eligible turns wait up to seven days.",
    );
  if (health === "unavailable")
    highlights.push(
      "Chat grading unavailable. The next batch will test the gateway with a fictional exchange before reviewing eligible chats.",
    );
  if (count("failed")) highlights.push("Some judge runs failed. Check model access and availability.");
  if (!scores.length) highlights.push("No chat scores yet. Only eligible, opted-in text turns are sampled.");
  const dimensions: QualityScores = {
    intent: null,
    accuracy: null,
    action: null,
    clarity: null,
    brevity: null,
  };
  for (const key of Object.keys(dimensions) as (keyof QualityScores)[]) {
    dimensions[key] = average(scores.map((s) => s.scores[key]));
  }
  return {
    asOf: new Date(now).toISOString(),
    current,
    previous,
    members,
    features: breakdown,
    highlights,
    regressions: regressionCases([
      ...events.flatMap((e) => signalsFor(e.event)),
      ...scores.flatMap((s) => s.flags),
    ]),
    judge: {
      health,
      enabled: judgeConfigured() && (process.env.CRON_SECRET?.trim().length ?? 0) >= 32,
      model: judgeModel,
      pending: count("pending") + count("running"),
      failed: count("failed"),
      skipped: count("skipped"),
      tokens: sum(scores.map((s) => s.tokens)),
      costUsd:
        scores.length && scores.every((s) => s.costUsd != null) ? sum(scores.map((s) => s.costUsd!)) : null,
      scores: dimensions,
      lastRun: latest.at?.toISOString() ?? null,
    },
  };
}
