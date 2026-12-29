import { createHash } from "node:crypto";
import { aiMetrics, type AiEvent } from "./ai-health-types";
import { metrics, retained } from "./ai-rollup";

const idle = 30 * 60_000;
const lifetime = 14 * 86_400_000;
const key = (value: string) =>
  createHash("sha256")
    .update("review-v1/" + value)
    .digest("hex")
    .slice(0, 24);

// Never expose the internal trace, operation, timestamps or arbitrary event fields.
// Only core's validated numeric/boolean metrics are eligible.
function project(e: AiEvent) {
  return {
    check: judge(e),
    feature: e.feature,
    kind: e.kind,
    status: e.status,
    model: e.model,
    latencyMs: e.latencyMs,
    inputTokens: e.inputTokens,
    outputTokens: e.outputTokens,
    evidence: Object.fromEntries(
      aiMetrics.flatMap((k) => {
        const value = e.evidence[k];
        return typeof value === "boolean" || Number.isFinite(value) ? [[k, value]] : [];
      }),
    ),
  };
}

export function reviewPacket(events: AiEvent[], page = 0, now = Date.now()) {
  const rows = retained(events, now);
  const traces = new Map<string, AiEvent[]>();
  const sessions: AiEvent[][] = [];
  for (const row of rows) {
    const trace = traces.get(row.traceId) ?? [];
    trace.push(row);
    traces.set(row.traceId, trace);
    const last = sessions.at(-1);
    if (!last || Date.parse(last.at(-1)!.at) - Date.parse(row.at) >= idle) sessions.push([row]);
    else last.push(row);
  }
  // Sessions approximate activity windows across features, not conversation identity.
  const groups = [
    ...Array.from(traces.values(), (part) => ({ kind: "turn" as const, part })),
    ...sessions.map((part) => ({ kind: "session" as const, part })),
  ]
    .filter(({ part }) => now - Date.parse(part[0].at) >= idle)
    .sort((a, b) => Date.parse(b.part[0].at) - Date.parse(a.part[0].at));
  const limit = 12;
  const items = groups.slice(page * limit, (page + 1) * limit).map(({ kind, part }) => {
    const oldest = Date.parse(part.at(-1)!.at);
    const turns = [...new Set(part.map((e) => e.traceId))];
    const byTime = [...part].reverse();
    const linked = new Map<string, AiEvent[]>();
    for (const event of byTime) {
      if (!event.operationId || event.kind !== "outcome") continue;
      const chain = linked.get(event.operationId) ?? [];
      chain.push(event);
      linked.set(event.operationId, chain);
    }
    const chains = [...linked.values()].filter((chain) => new Set(chain.map((e) => e.traceId)).size > 1);
    return {
      id: key(kind + "/" + turns[0]),
      kind,
      ageHours: Math.floor((now - Date.parse(part[0].at)) / 3_600_000),
      ttlHours: Math.floor((oldest + lifetime - now) / 3_600_000),
      turns: turns.length,
      metrics: metrics(part),
      features: [...new Set(part.map((e) => e.feature))],
      ...(kind === "turn"
        ? { events: part.slice(0, 8).reverse().map(project), omitted: Math.max(0, part.length - 8) }
        : {
            recentTurns: turns
              .slice(0, 8)
              .reverse()
              .map((trace) => key("turn/" + trace)),
            signals: [...new Set(part.flatMap(assess))],
            chains: chains.slice(-3).map((chain) => ({
              events: chain.slice(-4).map(project),
              omitted: Math.max(0, chain.length - 4),
            })),
            omittedChains: Math.max(0, chains.length - 3),
          }),
    };
  });
  return {
    version: 1,
    timings:
      "Server ms. firstTextMs includes app previews, firstDeltaMs measures first model text, elapsedMs includes commit.",
    capped: rows.length === 2000,
    idleMinutes: 30,
    nextPage: groups.length > (page + 1) * limit ? page + 1 : null,
    items,
  };
}

// These checks grade observable behavior only. A Chat commit is a message,
// whereas the selection receipt is evidence of the underlying plan write.
export function assess(e: AiEvent) {
  const d = e.evidence;
  const flags: string[] = [];
  if (e.kind === "call") return e.status === "ok" ? [] : ["provider-call-failed"];
  if (e.status === "failed" || e.status === "invalid" || e.status === "timeout") flags.push("operation-failed");
  if (e.feature === "chat") {
    if (typeof d.firstTextMs === "number" && d.firstTextMs > 3000) flags.push("slow-preview");
    if (typeof d.words === "number" && d.words > 150) flags.push("long-reply");
    if (d.claim) flags.push("claim-blocked");
    if (d.toolErrors) flags.push("tool-error");
    if (d.committed === false) flags.push("message-not-committed");
  }
  if (e.feature === "selection" && d.saveIntent && !d.clarification && !d.duplicate) {
    if (typeof d.saved === "number" && d.saved > 0 && d.hasReceipt === true) {
      flags.push("save-receipt");
      if (typeof d.requested === "number" && typeof d.existing === "number" &&
          d.saved + d.existing < d.requested) flags.push("check-partial-save");
    }
    if (typeof d.saved === "number" && d.saved > 0 && d.hasReceipt === false) flags.push("check-missing-receipt");
  }
  if (e.feature === "expense") {
    if (d.balanced === false || d.matched === false) flags.push("amount-check-failed");
    if (d.requested === true && d.failed === true && d.posted === false) flags.push("delivery-failed");
    if (d.amountChanged) flags.push("amount-edited");
  }
  if (d.verified === false) flags.push("verification-failed");
  return flags;
}

export function judge(event: AiEvent) {
  const signals = assess(event);
  const failures = [
    "provider-call-failed",
    "operation-failed",
    "message-not-committed",
    "amount-check-failed",
    "delivery-failed",
    "verification-failed",
  ];
  const observable = signals.some((flag) => failures.includes(flag))
    ? "fail"
    : signals.some((flag) => flag !== "save-receipt")
      ? "concern"
      : signals.includes("save-receipt")
        ? "pass"
        : "abstain";
  return { observable, signals, semantic: "abstain" };
}
