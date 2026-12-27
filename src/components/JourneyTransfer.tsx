"use client";

import { useState } from "react";
import type { City } from "@/lib/contract";
import { formatDayClock } from "@/lib/day-items";
import { connectionLabel, type JourneyItem } from "@/lib/journey";
import { leaveBy, transferWindow } from "@/lib/journey-transit";
import { formatDateWithWeekday } from "./city-theme";
import { TrainIcon } from "./TripIcons";

type Props = {
  from: JourneyItem;
  to: JourneyItem;
  date: string;
  tomorrow: boolean;
  cities: City[];
  link: string;
};

export function JourneyTransfer(props: Props) {
  const { from, to, date, tomorrow, cities, link } = props;
  const plan = transferWindow(from, to, date, tomorrow, cities);
  // Drop estimates and clock confirmation when a connection changes.
  return <TransferControls key={JSON.stringify([link, to.key, plan])} {...props} plan={plan} />;
}

function TransferControls({ plan, from, to, link, tomorrow }: Props & { plan: ReturnType<typeof transferWindow> }) {
  const destination = connectionLabel(to, "enter");
  const [open, setOpen] = useState(false);
  const [travel, setTravel] = useState("");
  const [buffer, setBuffer] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const result = plan && leaveBy(plan, travel, buffer, confirmed);
  const leave = result && typeof result === "object" ? "Leave by " + formatDayClock(result.time) +
    (result.date !== plan?.date ? " · " + formatDateWithWeekday(result.date) : "") : null;
  const toggle = open ? "Close" : leave || "Leave by";
  const inputStyle = "mt-1 block min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 text-base tabular-nums";
  return (
    <div className="journey-suggestion">
      <div className="flex items-center gap-2">
        <a target="_blank" rel="noopener noreferrer" href={link}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 py-1 text-xs font-medium text-[var(--ink-secondary)]">
          <TrainIcon className="size-3.5 shrink-0" />
          <span>Suggested transit{tomorrow && " to next day"} · {connectionLabel(from, "exit")} → {destination} ↗</span>
        </a>
        {plan && <button type="button" className="journey-action max-w-[42%] text-right" aria-expanded={open}
          aria-label={toggle + " · Plan departure for " + destination}
          onClick={() => setOpen(!open)}>
          {toggle} <span aria-hidden>{open ? "▴" : "▾"}</span>
        </button>}
      </div>
      {plan && open && (
        <div className="mb-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-3 text-xs">
          <p className="font-bold">{to.kind === "idea" ? "Starts" : "Departs"} at {formatDayClock(plan.target)} · {formatDateWithWeekday(plan.targetDate)}</p>
          <p className="mt-1 text-[var(--ink-secondary)]">Check schedules in Maps. Include time for transfers{to.kind === "flight" && ", security and boarding"}.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label>Travel (min)<input inputMode="numeric" className={inputStyle}
              value={travel} onChange={e => setTravel(e.target.value)} /></label>
            <label>Arrive early (min)<input inputMode="numeric" className={inputStyle}
              value={buffer} onChange={e => setBuffer(e.target.value)} /></label>
          </div>
          {plan.confirmClock && <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={confirmed} className="size-5 shrink-0 accent-[var(--rail-teal)]"
              onChange={e => setConfirmed(e.target.checked)} />Same local time zone, no clock change
          </label>}
          <p role="status" className="mt-2 font-semibold">
            {leave ? leave + " · Your estimate" :
              result === "conflict" ? "Too little time after the previous stop. Check your plans." :
              result === "clock" ? "Check local clock changes in Maps before leaving." :
              travel && buffer && plan.confirmClock && !confirmed ? "Confirm the local clock to see your estimate." :
              travel && buffer ? "Use whole minutes, at least 1 for travel and up to 24 hours total." :
              "Enter both times. Use 0 for no extra time."}
          </p>
        </div>
      )}
    </div>
  );
}
