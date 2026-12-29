import { failureCodes } from "./import-diagnostics";
import type { AiEvent, AiFeature } from "./ai-health-types";

const day = 86_400_000;
const features: AiFeature[] = ["chat", "selection", "memory", "places", "expense", "import", "document"];
const failed = new Set(["failed", "timeout", "invalid", "limited", "blocked"]);

function percentile(values: number[], p = 0.5) {
  return values.sort((a, b) => a - b)[Math.ceil(values.length * p) - 1] ?? null;
}

export function retained(events: AiEvent[], now: number) {
  return events
    .filter((row) => {
      const age = now - Date.parse(row.at);
      return age >= 0 && age < 14 * day && features.includes(row.feature);
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 2000);
}

export function metrics(events: AiEvent[]) {
  const calls = events.filter((e) => e.kind === "call");
  const outcomes = events.filter((e) => e.kind === "outcome");
  const chat = outcomes.filter((e) => e.feature === "chat");
  const durations = calls.flatMap((e) => (e.latencyMs == null ? [] : [e.latencyMs]));
  const observed = calls.filter((e) => e.inputTokens != null && e.outputTokens != null);
  const first = chat.flatMap((e) => (typeof e.evidence.firstTextMs === "number" ? [e.evidence.firstTextMs] : []));
  const words = chat.flatMap((e) =>
    e.evidence.committed !== false && typeof e.evidence.words === "number" ? [e.evidence.words] : [],
  );
  return {
    calls: calls.length,
    failures: calls.filter((e) => failed.has(e.status)).length,
    checks: outcomes.length,
    passed: outcomes.filter((e) => e.status === "ok").length,
    retries: new Set(events.filter((e) => e.evidence.retried).map((e) => e.traceId)).size,
    medianMs: percentile(durations),
    p95Ms: percentile(durations, 0.95),
    deltaMs: percentile(
      chat.flatMap((e) => (typeof e.evidence.firstDeltaMs === "number" ? [e.evidence.firstDeltaMs] : [])),
    ),
    completionMs: percentile(
      chat.flatMap((e) => (typeof e.evidence.elapsedMs === "number" ? [e.evidence.elapsedMs] : [])),
    ),
    firstMs: percentile(first),
    words: percentile(words),
    long: words.filter((n) => n > 150).length,
    replies: words.length,
    timed: first.length,
    tokens: observed.reduce((sum, e) => sum + e.inputTokens! + e.outputTokens!, 0),
    metered: observed.length,
  };
}

export function rollup(events: AiEvent[], now = Date.now()) {
  const all = retained(events, now);
  const current = all.filter((e) => now - Date.parse(e.at) < 7 * day);
  const previous = all.slice(current.length);
  return {
    capped: all.length === 2000,
    current: metrics(current),
    previous: metrics(previous),
    rows: features.flatMap((feature) => {
      const rows = current.filter((e) => e.feature === feature);
      if (!rows.length) return [];
      return [
        {
          feature,
          sectionIssues: failureCodes.flatMap(code => {
            const count = rows.reduce((sum, e) => sum + Number(e.evidence[`section_${code}`] ?? 0), 0);
            return count ? [code + " " + count] : [];
          }),
          ...metrics(rows),
          models: [...new Set(rows.flatMap((e) => (e.model ? [e.model] : [])))],
          flags: [...new Set(rows.filter((e) => e.status !== "ok").map((e) => e.status))],
        },
      ];
    }),
  };
}

export type Health = ReturnType<typeof rollup>;
