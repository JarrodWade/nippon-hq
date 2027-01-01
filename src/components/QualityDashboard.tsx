import type { QualityReport, QualityScores, QualityWeek } from "@/lib/quality-types";
import { duration } from "./AiHealth";

const summary = "min-h-11 cursor-pointer py-3 text-sm font-semibold text-[var(--ink)]";
const divider = "border-t border-[var(--border)]";

function timestamp(value: string) {
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
    </time>
  );
}

function usd(value: number | null) {
  if (value == null) return "—";
  return value > 0 && value < 0.01 ? "<$0.01" : "$" + value.toFixed(2);
}

function quantity(n: number, label: string, plural = label + "s") {
  return n + " " + (n === 1 ? label : plural);
}

function coverage(count: number, calls: number) {
  return calls ? `${count}/${calls}` : "—";
}

const measures: [string, (week: QualityWeek) => string | number][] = [
  ["Active users", w => w.activeUsers],
  ["Grok calls", w => w.calls],
  ["Failed calls", w => w.failures],
  ["Retries", w => w.retries],
  ["Median latency", w => duration(w.medianMs)],
  ["95th percentile", w => duration(w.p95Ms)],
  ["Tokens", w => w.metered ? w.tokens.toLocaleString("en-US") : "—"],
  ["Metered calls", w => coverage(w.metered, w.calls)],
  ["Est. cost (USD)", w => usd(w.costUsd)],
  ["Priced calls", w => coverage(w.pricedCalls, w.calls)],
  ["Chats reviewed", w => w.judged],
  ["Score / 100", w => w.score ?? "—"],
];

function WeeklyReport({ report }: { report: QualityReport }) {
  return (
    <section aria-label="Weekly report" className="pb-4">
      <h3 className="text-base font-bold text-[var(--ink)]">Weekly report</h3>
      <p className="mb-2">As of {timestamp(report.asOf)}</p>
      {report.highlights.length > 0 && (
        <ul className="mb-3 list-disc space-y-1 rounded-xl bg-[var(--surface-input)] py-3 pr-3 pl-7 marker:text-[var(--tokyo)]">
          {report.highlights.map((item, i) => <li key={i}>{item}</li>)}
        </ul>
      )}
      <table aria-label="Weekly comparison" className="w-full table-fixed text-right">
        <thead>
          <tr>
            <th scope="col" className="w-[42%] text-left">Measure</th>
            <th scope="col">Last 7 days</th>
            <th scope="col">Prior 7 days</th>
          </tr>
        </thead>
        <tbody>
          {measures.map(([title, read]) => (
            <tr key={title} className={divider}>
              <th scope="row" className="py-1 text-left font-normal">{title}</th>
              <td className="font-semibold text-[var(--ink)]">{read(report.current)}</td>
              <td>{read(report.previous)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs leading-relaxed">
        Earlier AI detail may cover only the owner. Feature counts can include automatic loads. A dash means no data. Token totals cover metered calls. Estimated Grok cost covers priced calls only and excludes search fees.
      </p>
    </section>
  );
}

const dimensions: [keyof QualityScores, string][] = [
  ["intent", "Intent"],
  ["accuracy", "Accuracy"],
  ["action", "Action"],
  ["clarity", "Clarity"],
  ["brevity", "Brevity"],
];

function JudgeReport({ judge, judged }: { judge: QualityReport["judge"]; judged: number }) {
  return (
    <details className={divider}>
      <summary className={summary}>AI judge · {!judge.enabled ? "Off" : judge.health === "ready" ? "Ready" : judge.health ? "Paused" : "Unverified"}</summary>
      <p>{judge.model} · {judge.lastRun ? <>Last run {timestamp(judge.lastRun)}</> : "No runs recorded"}</p>
      <p>{judged} reviewed · {judge.pending} pending · {judge.failed} failed · {judge.skipped} skipped</p>
      {judged > 0 && (
        <>
          <dl className="my-2 space-y-1 rounded-xl bg-[var(--surface-input)] px-3 py-2">
            {dimensions.map(([key, label]) => {
              const score = judge.scores[key];
              return (
                <div key={key} className="flex items-center gap-3">
                  <dt className="w-16">{label}</dt>
                  <dd className="flex flex-1 items-center gap-2 text-right font-semibold">
                    <span aria-hidden="true" className="h-1.5 flex-1 rounded-full bg-[var(--border-strong)]">
                      <span className="block h-full rounded-full bg-[var(--rail-teal)]" style={{ width: (score ?? 0) + "%" }} />
                    </span>
                    <span className="min-w-8">{score ?? "—"}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
          <p>Scores out of 100 reflect sampled chats only. A dash means the judge couldn’t rate that dimension.</p>
        </>
      )}
      <p className="my-3">Judge usage · {judge.tokens.toLocaleString("en-US")} tokens · {judge.costUsd == null ? "Cost unavailable" : usd(judge.costUsd) + " estimated"}</p>
    </details>
  );
}

export function QualityDashboard({ report }: { report: QualityReport }) {
  return (
    <details className={divider + " tabular-nums [overflow-wrap:anywhere]"}>
      <summary className={summary}>Owner dashboard</summary>
      <WeeklyReport report={report} />
      <h3 className="mb-1 text-[11.5px] font-semibold tracking-wider uppercase">Last 7 days</h3>
      <details className={divider}>
        <summary className={summary}>Calls by member</summary>
        <p>Grok and Maps calls reserved across trips. Last activity covers 14 days.</p>
        <ul className="my-2 divide-y divide-[var(--border)]">
          {report.members.map((person, i) => (
            <li key={i} className="py-2">
              <div className="flex flex-wrap justify-between gap-x-2">
                <strong className="text-[var(--ink)]">{person.name}</strong>
                <span>{person.grok} Grok · {person.maps} Maps</span>
              </div>
              <p>{person.lastActive ? <>Last active {timestamp(person.lastActive)}</> : "No recent activity"}</p>
              {person.features.length > 0 && <p>{person.features.join(" · ")}</p>}
            </li>
          ))}
        </ul>
        {!report.members.length && <p className="pb-3">No members recorded.</p>}
      </details>
      <details className={divider}>
        <summary className={summary}>Feature use</summary>
        <ul className="mb-2 divide-y divide-[var(--border)]">
          {report.features.map(feature => (
            <li key={feature.name} className="py-2">
              <div className="flex flex-wrap justify-between gap-x-2">
                <strong className="text-[var(--ink)]">{feature.name}</strong>
                <span>{quantity(feature.users, "user")} · {quantity(feature.outcomes, "interaction")}</span>
              </div>
              {feature.calls + feature.failures + feature.retries > 0 && (
                <p>
                  {quantity(feature.calls, "Grok call")} · {feature.failures} failed · {quantity(feature.retries, "retry", "retries")}
                  {feature.p95Ms != null && " · p95 " + duration(feature.p95Ms)}
                </p>
              )}
            </li>
          ))}
        </ul>
        {!report.features.length && <p className="pb-3">No feature activity recorded.</p>}
      </details>
      <JudgeReport judge={report.judge} judged={report.current.judged} />
      <details className={divider}>
        <summary className={summary}>Regression checks · {report.regressions.length}</summary>
        {!report.regressions.length ? <p className="pb-3">No matching flags this week.</p> : (
          <>
            <p>Flags suggest tests to run. One request can trigger several flags. The examples below are fictional.</p>
            <ul className="mt-2 divide-y divide-[var(--border)]">
              {report.regressions.map(item => (
                <li key={item.id} className="py-3">
                  <strong className="text-[var(--ink)]">{item.title} · {quantity(item.count, "flag")}</strong>
                  <p>{item.scenario}</p>
                  <p><b>Expected</b> · {item.expected}</p>
                  <code className="text-xs">{item.id}</code>
                </li>
              ))}
            </ul>
          </>
        )}
      </details>
    </details>
  );
}
