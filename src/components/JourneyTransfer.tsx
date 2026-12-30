"use client";

import { createContext, useContext, useState } from "react";
import type { City, ManualEstimate } from "@/lib/contract";
import type { JourneyCheck } from "@/lib/journey-checks";
import { stationFor } from "@/lib/japan-transit";
import { formatDurationMinutes } from "@/lib/duration";
import { formatDayClock } from "@/lib/day-items";
import { connectionLabel, type JourneyItem } from "@/lib/journey";
import { arrivalBound, journeyInstant, leaveBy, transferMinutes, transferSignature, transferWindow, japanTransfer } from "@/lib/journey-transit";
import { formatDateWithWeekday } from "./city-theme";
import { TrainIcon } from "./TripIcons";
import { apiJson, ApiClientError } from "./api";
import { JapanTimetable } from "./JapanTimetable";

export const TransitContext = createContext<{
  scope: string;
  now?: number;
  checks?: Map<string, JourneyCheck[]>;
  enabled: boolean;
  estimates: Record<string, ManualEstimate>;
  saved: (key: string, value: ManualEstimate | null) => void;
} | null>(null);

type Props = {
  mode?: import("@/lib/destination").Mode;
  country?: string;
  from: JourneyItem;
  to: JourneyItem;
  date: string;
  tomorrow: boolean;
  cities: City[];
  link: string;
};

export function JourneyTransfer(props: Props) {
  const { from, to, date, tomorrow, cities, link } = props;
  const plan = transferWindow(from, to, date, tomorrow, cities, props.mode);
  const context = useContext(TransitContext);
  const identity = transferSignature(from, to, date, tomorrow, link, plan);
  const saved = context?.estimates[identity];
  return <TransferControls key={JSON.stringify([context?.scope, identity, saved])}
    {...props} plan={plan} identity={identity} saved={saved} />;
}

function TransferControls({ plan, from, to, link, tomorrow, identity, saved, date, cities, mode = "transit", country }: Props & {
  plan: ReturnType<typeof transferWindow>; identity: string; saved?: ManualEstimate;
}) {
  const context = useContext(TransitContext);
  const destination = connectionLabel(to, "enter");
  const [open, setOpen] = useState(false);
  const [travel, setTravel] = useState(saved ? String(saved.travel) : "");
  const [buffer, setBuffer] = useState(saved ? String(saved.buffer) : "");
  const [confirmed, setConfirmed] = useState(saved?.confirmed ?? false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const japan = context?.enabled && japanTransfer(from, to, cities, mode, country);
  async function save(estimate: ManualEstimate | null) {
    if (!context || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await apiJson("/api/transit/estimate", { method: "PUT", body: JSON.stringify({ key: identity, estimate }) });
      context.saved(identity, estimate);
    } catch (err) {
      setMessage(err instanceof ApiClientError ? err.message : "Could not save. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  const result = plan && leaveBy(plan, travel, buffer, confirmed);
  const gap = open && plan ? transferMinutes(plan, confirmed) : null;
  const at = result && typeof result === "object" ? journeyInstant(result.date, result.time, plan?.originZone ?? plan?.zone ?? undefined) : null;
  const passed = !!at && !!context?.now && at < context.now;
  const leave = result && typeof result === "object" ? (passed ? "Planned " : "Leave by ") + formatDayClock(result.time) + (plan?.originZone ? " · " + plan.originZone : "") +
    (result.date !== plan?.date ? " · " + formatDateWithWeekday(result.date) : "") : null;
  const valid = plan ? !!leave : /^\d{1,4}$/.test(travel) && Number(travel) > 0 && Number(travel) <= 1440;
  const value = { travel: Number(travel), buffer: plan ? Number(buffer) : 0, confirmed };
  const changed = !saved || saved.travel !== value.travel || saved.buffer !== value.buffer || saved.confirmed !== confirmed;
  const summary = plan ? leave || "Leave by" : valid ? formatDurationMinutes(value.travel) : "Your estimate";
  const toggle = open ? "Close" : valid ? summary + (context && changed ? " · Unsaved" : " · Your estimate") : summary;
  const short = gap == null ? null : Number(travel) + Number(buffer) - gap;
  const origin = from.kind === "flight" && stationFor(from.flight.toPlace) ? from.flight.toPlace : from.exit;
  const target = to.kind === "flight" && stationFor(to.flight.fromPlace) ? to.flight.fromPlace : to.enter;
  const inputStyle = "mt-1 block min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 text-base tabular-nums";
  return (
    <div className="journey-suggestion">
      <div className="flex items-center gap-2">
        <a target="_blank" rel="noopener noreferrer" href={link}
          aria-label={mode + " directions in Google Maps from " + connectionLabel(from, "exit") + " to " + destination}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 py-1 text-xs font-medium text-[var(--ink-secondary)]">
          {mode === "transit" && <TrainIcon className="size-3.5 shrink-0" />}
          <span className="min-w-0 break-words">{mode === "driving" ? "Drive" : mode === "walking" ? "Walk" : "Suggested transit"}{tomorrow && " to next day"} · {connectionLabel(from, "exit")} → {destination} ↗</span>
        </a>
        {/* Keep existing estimates editable, but leave untimed routes with no estimate as a single Maps link. */}
        {(plan || saved) && <button type="button" className="journey-action max-w-[42%] text-right" aria-expanded={open}
          aria-label={toggle + " · Plan departure for " + destination}
          onClick={() => setOpen(!open)}>
          {open || !valid ? toggle : <span>
            <span className="block text-[10px] font-semibold text-[var(--ink-secondary)]">
              {context && changed ? "Unsaved" : "Your estimate"}
            </span>
            {summary.replace(/(\d) (AM|PM)/, "$1\u00a0$2")}
          </span>} <span aria-hidden>{open ? "▴" : "▾"}</span>
        </button>}
      </div>
      {open && (
        <div className="mb-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-3 text-xs">
          {plan && <p className="font-bold">{to.kind === "idea" ? "Starts" : "Departs"} at {formatDayClock(plan.target)} · {formatDateWithWeekday(plan.targetDate)}{plan.originZone && " · " + plan.zone}</p>}
          {gap != null && gap >= 0 && (from.kind === "train" || from.kind === "flight") &&
            <p className="mt-1">{gap === 0 ? "No time" : formatDurationMinutes(gap)} from scheduled arrival at {formatDayClock(plan?.earliest)}.</p>}
          <p className="mt-1 text-[var(--ink-secondary)]">
            {from.kind === "idea" && from.time && "Only the activity start is known. "}
            {from.kind === "flight" && "Allow time for airport formalities. "}
            {to.kind === "flight" ? "Include security and boarding in your buffer." : mode === "driving" ? "Include stops, traffic and parking." : mode === "walking" ? "Allow extra time for walking." : "Include walking and transfers."}
          </p>
          <fieldset disabled={busy} className="mt-3 grid grid-cols-2 gap-2">
            <label>Travel (min)<input inputMode="numeric" className={inputStyle}
              value={travel} onChange={e => setTravel(e.target.value)} /></label>
            {plan && <label>Arrive early (min)<input inputMode="numeric" className={inputStyle}
              value={buffer} onChange={e => setBuffer(e.target.value)} /></label>}
          </fieldset>
          {plan?.confirmClock && <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" disabled={busy} checked={confirmed} className="size-5 shrink-0 accent-[var(--rail-teal)]"
              onChange={e => setConfirmed(e.target.checked)} />Same local time zone, no clock change
          </label>}
          <p role="status" className="mt-2 font-semibold">
            {!plan ? valid ? "Your estimate · Travel time only" : "Enter 1 to 1,440 travel minutes." :
              leave ? leave + " · Your estimate" :
              result === "conflict" ? (short && short > 0 ? formatDurationMinutes(short) + " short. Check the previous stop." :
                "Too little time after the previous stop. Check your plans.") :
              result === "clock" ? "Check local clock changes in Maps before leaving." :
              travel && buffer && plan.confirmClock && !confirmed ? "Confirm the local clock to see your estimate." :
              travel && buffer ? "Use whole minutes, at least 1 for travel and up to 24 hours total." :
              "Enter both times. Use 0 for no extra time."}
          </p>
          {context && <div className="flex flex-wrap gap-x-4">
            <button type="button" className="journey-action disabled:opacity-60" disabled={!valid || !changed || busy}
              onClick={() => save(value)}>{busy ? "Saving…" : valid && !changed ? "Saved for you" : "Save estimate"}</button>
            {saved && <button type="button" className="journey-action" disabled={busy} onClick={() => save(null)}>Reset</button>}
          </div>}
          {message && <p role="alert">{message}</p>}
          {japan && <JapanTimetable identity={identity} from={origin} to={target} date={date} now={context?.now}
            tomorrow={tomorrow} plan={plan} buffer={buffer} earliest={arrivalBound(from)} />}
        </div>
      )}
    </div>
  );
}
