import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { QualityPanel } from "../src/components/QualitySettings";
import { regressionCases } from "../src/lib/quality-regressions";
import type { QualityReport, QualityWeek } from "../src/lib/quality-types";

const empty: QualityWeek = {
  activeUsers: 0, calls: 0, failures: 0, retries: 0, medianMs: null, p95Ms: null,
  tokens: 0, metered: 0, costUsd: null, pricedCalls: 0, judged: 0, score: null,
};
const report: QualityReport = {
  asOf: "2027-01-01T00:00:00Z",
  current: {
    activeUsers: 2, calls: 17, failures: 2, retries: 1, medianMs: 650, p95Ms: 7300,
    tokens: 8700, metered: 12, costUsd: 0.12, pricedCalls: 9, judged: 2, score: 86,
  },
  previous: { ...empty, calls: 33 },
  members: [
    { name: "Traveler", grok: 12, maps: 3, lastActive: "2026-12-31T23:59:59Z", features: ["Chat", "Journey"] },
  ],
  features: [{ name: "Chat", users: 2, calls: 17, failures: 2, retries: 1, p95Ms: 7300, outcomes: 10 }],
  judge: {
    enabled: true, model: "test-judge", pending: 1, failed: 0, skipped: 3, tokens: 500, costUsd: 0.001,
    scores: { intent: 96, action: null, clarity: 75, brevity: 85, accuracy: 88 }, lastRun: null,
  },
  regressions: regressionCases(["slow-preview", "slow-preview"]),
  highlights: ["Review slow chat previews."],
};

function render(consent: boolean, ownerReport?: QualityReport) {
  return renderToStaticMarkup(<QualityPanel owner={!!ownerReport} data={{ consent, report: ownerReport }} status="ready" update={() => {}} />);
}

test("members get a reversible, explicit opt-in without an owner dashboard", () => {
  const html = render(false);
  expect(html).toContain('role="switch" aria-checked="false"');
  expect(html).toContain("The app owner sees your name");
  expect(html).toContain("Off by default.");
  expect(html).toContain("future text-only chats");
  expect(html).toContain("never uploads");
  expect(html).toContain("OpenAI");
  expect(html).toContain("Vercel AI Gateway");
  expect(html).toContain("without chat text");
  expect(html).toContain("14 days");
  expect(html).toContain("Turn this off anytime");
  const enabled = render(true);
  expect(enabled).toContain('aria-checked="true"');
  expect(enabled).toContain("Review is on.");
  expect(html + enabled).not.toMatch(/Owner dashboard|Weekly report|Calls by member|Regression checks/);
});

test("unconfirmed settings hide the switch, and a pending write locks it", () => {
  for (const status of ["loading", "error"] as const) {
    const html = renderToStaticMarkup(<QualityPanel owner={false} status={status} update={() => {}} />);
    expect(html).not.toContain('role="switch"');
    expect(html).toContain(status === "loading" ? "Checking chat review" : "Check again");
  }
  const saving = renderToStaticMarkup(<QualityPanel owner={false} status="saving" data={{ consent: true }} update={() => {}} />);
  expect(saving).toMatch(/aria-checked="true"[^>]*disabled/);
});

test("both server permissions and report data are required before rendering owner metrics", () => {
  const stale = renderToStaticMarkup(
    <QualityPanel owner={false} data={{ consent: false, report }} status="ready" update={() => {}} />,
  );
  expect(stale).not.toMatch(/Owner dashboard|Traveler/);
  const unavailable = renderToStaticMarkup(
    <QualityPanel owner data={{ consent: true }} status="ready" update={() => {}} />,
  );
  expect(unavailable).toContain("Owner dashboard unavailable.");
  expect(unavailable).toContain('role="switch" aria-checked="true"');
  expect(unavailable).not.toContain("Weekly report");
});

test("owner sees weekly comparisons and synthetic checks independently of personal consent", () => {
  const data = { ...report, prompt: "secret-prompt", reply: "secret-reply" };
  const html = render(false, data);
  expect(html).not.toContain("secret-");
  expect(render(true, data)).toContain("Enabled for your account at your request.");
  expect(html).not.toContain("Off by default.");
  expect(html).toContain('aria-checked="false"');
  for (const metric of [
    "Owner dashboard", "Weekly report", "Review slow chat previews.", "Last 7 days", "Prior 7 days",
    ">17</td>", ">33</td>", "650 ms", "7.3 s", "8,700", "12/17", "9/17", "$0.12", "excludes search fees",
    "Traveler", "12 Grok · 3 Maps", "Chat · Journey", "2 users · 10 interactions", "2 failed", "1 pending",
    "test-judge", "Intent", ">96<", "Action", "&lt;$0.01", "chat-delivery", "2 flags", "fictional",
  ]) expect(html).toContain(metric);
});

test("missing coverage and zero scores stay distinct", () => {
  const html = render(true, {
    ...report, current: empty, previous: { ...empty, judged: 1, score: 0 },
    members: [], features: [], highlights: [], regressions: [],
    judge: { ...report.judge, enabled: false, costUsd: null },
  });
  expect(html).toContain("No feature activity recorded");
  expect(html).toContain("No matching flags");
  expect(html).toContain("Cost unavailable");
  expect(html).toMatch(/Score \/ 100<\/th><td[^>]*>—<\/td><td>0<\/td>/);
  expect(html).not.toMatch(/\$0\.00|NaN|Infinity|undefined/);
});
