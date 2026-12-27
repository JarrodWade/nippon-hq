"use client";

import { useEffect, useState } from "react";
import { addDays } from "@/lib/dates";
import { formatDayClock } from "@/lib/day-items";
import { japanInstant, stationDeadline, stationFor, stationNames, timetableSchema, type TimetableResult } from "@/lib/japan-transit";
import type { TransferWindow } from "@/lib/journey-transit";
import { formatDateWithWeekday } from "./city-theme";
import { apiJson, ApiClientError } from "./api";

const input = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 text-base";
const clock = (iso: string) => formatDayClock(iso.slice(11, 16));

type Props = {
  identity: string; from: string; to: string; date: string; tomorrow: boolean;
  plan: TransferWindow | null; buffer: string; earliest: string | null;
};

export function JapanTimetable({ identity, from, to, date, tomorrow, plan, buffer, earliest }: Props) {
  const deadline = plan && stationDeadline(plan.targetDate, plan.target, buffer || "0");
  const [origin, setOrigin] = useState<string>(stationFor(from));
  const [destination, setDestination] = useState<string>(stationFor(to));
  const [mode, setMode] = useState(plan ? "arrival" : "departure");
  const [day, setDay] = useState(deadline?.date ?? date);
  const [time, setTime] = useState(deadline?.time ?? earliest ?? "");
  const [result, setResult] = useState<TimetableResult | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const query = timetableSchema.safeParse({ from: origin, to: destination, mode, date: day, time });
  const first = result?.legs[0], last = result?.legs.at(-1);
  const start = earliest && japanInstant(date, earliest);
  const end = deadline && japanInstant(deadline.date, deadline.time);
  const conflict = first && last && ((start && Date.parse(first.depart) < start) || (end && Date.parse(last.arrive) > end));

  useEffect(() => {
    if (!result) return;
    const expiry = Math.min(result.checkedAt + 300000, Date.parse(result.legs[0].depart));
    function expire() {
      if (Date.now() < expiry) return;
      setResult(null);
      setMessage("Check again for an upcoming train.");
    }
    const timer = window.setTimeout(expire, Math.max(0, expiry - Date.now()));
    document.addEventListener("visibilitychange", expire);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", expire); };
  }, [result]);

  async function lookup() {
    if (!query.success || busy) return;
    setBusy(true);
    setMessage("");
    setResult(null);
    try {
      setResult(await apiJson<TimetableResult>("/api/transit", {
        method: "POST", body: JSON.stringify({ key: identity, query: query.data }),
      }));
    } catch (err) {
      setMessage(err instanceof ApiClientError ? err.message : "Lookup unavailable. Check Maps or the operator.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-1 border-t border-[var(--border)]">
      <summary className="cursor-pointer py-3.5 font-bold">Japan rail timetable · JST</summary>
      <p>Station to station only. Allow time to reach the platform and your onward stop.</p>
      <fieldset disabled={busy} className="mt-2 grid min-w-0 gap-2"
        onChange={() => { setResult(null); setMessage(""); }}>
        {["From", "To"].map((label, index) => <label key={label}>{label} station
          <select value={index ? destination : origin} className={input}
            onChange={e => (index ? setDestination : setOrigin)(e.target.value)}>
            <option value="">Choose station</option>
            {stationNames.map(s => <option key={s}>{s}</option>)}
          </select>
        </label>)}
        <label>Search time in Japan
          <select className={input} value={mode} onChange={e => setMode(e.target.value)}>
            <option value="departure">Depart at or after</option><option value="arrival">Arrive by</option>
          </select>
        </label>
        <input className={input} type="date" aria-label="Station date in Japan" min={addDays(date,-1)} max={addDays(date,Number(tomorrow))}
          value={day} onChange={e => setDay(e.target.value)} />
        <input className={input} type="time" aria-label="Station time in Japan" value={time} onChange={e => setTime(e.target.value)} />
        <p className="text-[var(--ink-secondary)]">Sends these stations and time to Ekispert. Uses one lookup.</p>
        <button type="button" className="journey-action justify-center rounded-lg border border-[var(--border-strong)] disabled:opacity-50"
          disabled={!query.success || busy} onClick={lookup}>{busy ? "Checking…" : "Check timetable"}</button>
      </fieldset>
      <div aria-live="polite">
        {message && <p className="mt-2 font-medium">{message}</p>}
        {result && first && last && <div className="mt-3">
          <p className="font-bold">Ekispert · Scheduled · JST</p>
          <p>Delays aren’t included. Check the operator before leaving.</p>
          {conflict && <p className="mt-2 font-bold text-[var(--danger)]">This train conflicts with your timing.</p>}
          <ol>{result.legs.map((leg, i) => <li key={i} className="mt-2 border-l-2 border-[var(--rail-teal)] pl-2">
            {formatDateWithWeekday(leg.depart.slice(0,10))} · {clock(leg.depart)} → {leg.arrive.slice(0,10) !== leg.depart.slice(0,10) && formatDateWithWeekday(leg.arrive.slice(0,10)) + " · "}{clock(leg.arrive)}
            <strong className="block">{leg.from} → {leg.to}</strong>
            {leg.walk ? "Walk · estimated" : leg.line}
          </li>)}</ol>
          <p className="mt-2 text-[var(--ink-secondary)]">Suggestion only · Your estimate stays separate.</p>
        </div>}
      </div>
    </details>
  );
}
