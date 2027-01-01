import { isAiPilot } from "@/lib/ai-health";
import { error, withSession } from "@/lib/http";
import { qualityReport } from "@/lib/quality-report";
import type { QualityWeek } from "@/lib/quality-types";

function week(w: QualityWeek) {
  return [
    w.activeUsers +
      " active users. " +
      w.failures +
      " failed Grok calls out of " +
      w.calls +
      ". " +
      w.retries +
      " retries.",
    "Call median " + (w.medianMs ?? "unknown") + " ms, p95 " + (w.p95Ms ?? "unknown") + " ms.",
    w.tokens +
      " tokens on " +
      w.metered +
      " metered calls. Estimated Grok token cost " +
      (w.costUsd == null ? "unknown" : "$" + w.costUsd.toFixed(3)) +
      " on " +
      w.pricedCalls +
      " priced calls, excluding search.",
    w.judged + " reviewed chats. Mean score " + (w.score ?? "unavailable") + " out of 100.",
  ];
}

// Short, individually readable lines for the local Monday review. No names,
// private examples, account-level timestamps or provider messages.
export function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    if (!isAiPilot(session)) return error("Not found", 404);
    const r = await qualityReport(session);
    const j = r.judge;
    const lines = [
      "Nippon HQ weekly report v1",
      r.asOf,
      "Last 7 days",
      ...week(r.current),
      "Previous 7 days",
      ...week(r.previous),
      "Features over the last 7 days",
      ...r.features.map(
        (f) =>
          f.name +
          " · " +
          f.users +
          " users · " +
          f.outcomes +
          " interactions · " +
          f.failures +
          "/" +
          f.calls +
          " failed calls · " +
          f.retries +
          " retries",
      ),
      "Earlier AI detail may cover only the owner. Feature counts can include automatic loads.",
      "Review coverage",
      ...r.highlights,
      j.model +
        " · " +
        (j.enabled ? (j.health ?? "unverified") : "off") +
        " · last batch " +
        (j.lastRun ?? "none") +
        " · " +
        j.failed +
        " failed · " +
        j.skipped +
        " skipped · " +
        j.pending +
        " pending",
      Object.entries(j.scores)
        .map(([key, n]) => key + " " + (n ?? "unknown"))
        .join(" · "),
      j.tokens +
        " judge tokens. Estimated judge cost " +
        (j.costUsd == null ? "unknown" : "$" + j.costUsd.toFixed(4)) +
        ".",
      "Most frequent regression signals",
      ...r.regressions
        .slice(0, 3)
        .flatMap((c) => [c.id + " · " + c.count + " flags · " + c.title, c.scenario, c.expected]),
      "End of report",
    ];
    const markup = lines
      .map((s) => "<p>" + s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") + "</p>")
      .join("");
    return new Response(
      '<!doctype html><html lang="en"><meta charset="utf-8"><title>Nippon HQ weekly report</title><main>' +
        markup +
        "</main></html>",
      {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store",
          "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
          "referrer-policy": "no-referrer",
        },
      },
    );
  });
}
