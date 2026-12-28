"use client";

import { useEffect, useRef, useState } from "react";
import { addDays } from "@/lib/dates";
import { formatDayClock } from "@/lib/day-items";
import { japanInstant, stationDeadline, stationFor, stationNames, stations, timetableSchema, type Station, type TimetableResult } from "@/lib/japan-transit";
import type { TransferWindow } from "@/lib/journey-transit";
import { formatDateWithWeekday } from "./city-theme";
import { apiJson, ApiClientError } from "./api";

const input = "mt-1 block h-11 min-h-11 w-full min-w-0 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 text-base";
const select = input + " appearance-none pr-7";
const arrow = <span aria-hidden className="pointer-events-none absolute bottom-3 right-2 text-sm">▾</span>;
const clock = (iso: string) => formatDayClock(iso.slice(11, 16));

type Props = {
  now?: number; identity: string; from: string; to: string; date: string; tomorrow: boolean;
  plan: TransferWindow | null; buffer: string; earliest: string | null;
};

export function JapanTimetable({ now, identity, from, to, date, tomorrow, plan, buffer, earliest }: Props) {
  const deadline = plan && stationDeadline(plan.targetDate, plan.target, buffer || "0");
  const [origin, setOrigin] = useState<Station | "">(stationFor(from));
  const [destination, setDestination] = useState<Station | "">(stationFor(to));
  const [mode, setMode] = useState(plan ? "arrival" : "departure");
  const [override, setOverride] = useState<{ day: string; time: string }>();
  const day = override?.day ?? (mode === "arrival" ? deadline?.date ?? date : date);
  const time = override?.time ?? (mode === "arrival" ? deadline?.time ?? "" : earliest ?? "");
  const min = addDays(date, -1), max = addDays(date, Number(tomorrow));
  const [result, setResult] = useState<TimetableResult | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const visible = useRef(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setResult(null);
    setMessage("");
    return () => { request.current?.abort(); };
  }, [buffer]);
  const query = timetableSchema.safeParse({ from: origin, to: destination, mode, date: day, time });
  const first = result?.legs[0], last = result?.legs.at(-1);
  const start = earliest ? japanInstant(date, earliest) : null;
  const end = deadline && japanInstant(deadline.date, deadline.time);
  const when = query.success ? japanInstant(day, time) : null;
  const issue = origin && origin === destination ? "Choose two different stations." :
    plan && !deadline ? "Check the arrive-early minutes above." :
    day && (day < min || day > max) ? "Choose a date near this stop." :
    when !== null && now && when < now ? "Choose an upcoming time in Japan." :
    when !== null && start && when < start ? "That’s before the previous stop. Check the time." :
    when !== null && end && when > end ? "That’s after your arrival deadline. Check the time." : null;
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
    if (!query.success || busy || issue || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    setResult(null);
    try {
      const response = await apiJson<TimetableResult>("/api/transit", {
        method: "POST", signal: controller.signal, body: JSON.stringify({ key: identity, query: query.data }),
      });
      if (visible.current && !controller.signal.aborted) setResult(response);
    } catch (err) {
      if (visible.current && !controller.signal.aborted) setMessage(err instanceof ApiClientError ? err.message : "Lookup unavailable. Check Maps or the operator.");
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <details className="mt-1 border-t border-[var(--border)]" onToggle={e => {
      visible.current = e.currentTarget.open;
      if (!visible.current) {
        request.current?.abort();
        setResult(null);
        setMessage("");
      }
    }}>
      <summary className="cursor-pointer py-3.5 font-bold">Japan rail timetable · JST</summary>
      <p>Scheduled trains only. Allow time to reach the platform and your onward stop.</p>
      <fieldset disabled={busy} className="mt-2 grid min-w-0 gap-2"
        onChange={() => { setResult(null); setMessage(""); }}>
        {[origin, destination].map((selected, index) =>
          <label className="relative min-w-0" key={index}>
            <span className="flex flex-wrap justify-between gap-x-1">
              {index ? "To station" : "From station"}
              {selected && <span aria-hidden lang="ja" className="text-[var(--ink-secondary)]">{stations[selected]}</span>}
            </span>
            <select value={selected} className={select}
              onChange={e => (index ? setDestination : setOrigin)(e.target.value as Station | "")}>
              <option value="">Choose station</option>
              {stationNames.map(s => <option key={s} value={s}>{s}</option>)}
            </select>{arrow}
          </label>)}
        <label className="relative min-w-0">Search time in Japan
          <select className={select} value={mode} onChange={e => {
            setMode(e.target.value);
            setOverride(undefined);
          }}>
            <option value="departure">Depart at or after</option><option value="arrival">Arrive by</option>
          </select>{arrow}
        </label>
        <input className={input} type="date" aria-label="Station date in Japan" min={min} max={max}
          value={day} onChange={e => setOverride({ day: e.target.value, time })} />
        <input className={input} type="time" aria-label="Station time in Japan" value={time} onChange={e => setOverride({ day, time: e.target.value })} />
        {issue && <p role="status" className="font-semibold">{issue}</p>}
        <p className="text-[var(--ink-secondary)]">Sends the selected stations, date and time to Ekispert. Uses one lookup.</p>
        <button type="button" className="journey-action justify-center rounded-lg border border-[var(--border-strong)] disabled:opacity-50"
          disabled={!query.success || busy || !!issue} onClick={lookup}>{busy ? "Checking…" : "Check timetable"}</button>
      </fieldset>
      <div aria-live="polite">
        {message && <p className="mt-2 font-medium">{message}</p>}
        {result && first && last && <div className="mt-3">
          <p className="font-bold">Ekispert · Scheduled · JST</p>
          <p>Checked {formatDayClock(new Date(result.checkedAt + 9 * 3600000).toISOString().slice(11, 16))} JST. No live delays or seat availability.</p>
          {conflict && <p className="mt-2 font-bold text-[var(--danger)]">This train conflicts with your timing.</p>}
          <ol>{result.legs.map((leg, i) => <li key={i} className="mt-2 border-l-2 border-[var(--rail-teal)] pl-2">
            {formatDateWithWeekday(leg.depart.slice(0,10))} · {clock(leg.depart)} → {leg.arrive.slice(0,10) !== leg.depart.slice(0,10) && formatDateWithWeekday(leg.arrive.slice(0,10)) + " · "}{clock(leg.arrive)}
            <strong className="block">{leg.from} → {leg.to}</strong>
            {leg.walk ? "Walk · estimated" : leg.line}
            {leg.platform && <span className="block">Scheduled platform {leg.platform} · Check signs</span>}
          </li>)}</ol>
          <p className="mt-2 text-[var(--ink-secondary)]">Suggestion only · Your estimate stays separate.</p>
        </div>}
      </div>
    </details>
  );
}
