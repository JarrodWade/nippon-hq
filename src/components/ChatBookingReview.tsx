"use client";

import { lazy, Suspense, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { Bootstrap, PhotoBooking } from "@/lib/contract";
import { formatDayClock } from "@/lib/day-items";
import { buildJourney } from "@/lib/journey";
import { compareBooking } from "@/lib/photo-comparison";

const FlightEditor = lazy(() => import("./FlightEditor").then(m => ({ default: m.FlightEditor })));
const TrainEditor = lazy(() => import("./TrainEditor").then(m => ({ default: m.TrainEditor })));
const StayEditor = lazy(() => import("./StayEditor").then(m => ({ default: m.StayEditor })));
const IdeaEditor = lazy(() => import("./IdeaEditor").then(m => ({ default: m.IdeaEditor })));

const primary = "min-h-11 rounded-full bg-[var(--tokyo)] px-4 text-sm font-bold text-black";
const action = "journey-action min-h-11 px-1 text-sm font-bold";
function label(b: PhotoBooking) {
  return [b.name, b.number, [b.origin, b.destination].filter(Boolean).join(" → ")].filter(Boolean).join(" · ");
}
function schedule(b: PhotoBooking) {
  const day = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const start = [b.date ? day(b.date) : "Date missing", formatDayClock(b.time)].filter(Boolean).join(" · ");
  if (!["flight", "train", "stay"].includes(b.kind)) return start;
  const end = [b.endDate && day(b.endDate), formatDayClock(b.endTime)].filter(Boolean).join(" · ");
  return start + (end ? " → " + end : b.kind === "stay" ? " · Checkout missing" : "");
}

function difference(b: PhotoBooking, other: PhotoBooking) {
  if (!other.date) return "This stop is unscheduled.";
  if (b.date && b.date !== other.date) return b.kind === "stay" ? "Check-in dates differ." : "Dates differ.";
  if (b.time && b.time !== other.time) return other.time ? "Times differ." : "Journey has no set time.";
  if (b.endDate && b.endDate !== other.endDate) return b.kind === "stay" ? "Check the checkout date." : "Check the arrival date.";
  if (b.endTime && b.endTime !== other.endTime) return b.kind === "stay" ? "Check the checkout time." : "Check the arrival time.";
  return "Possible match in Journey.";
}

function ReviewEditor({ data, booking, id, onClose }: {
  data: Bootstrap; booking: PhotoBooking; id: string | null; onClose: () => void;
}) {
  const props = { photo: booking, onClose };
  const missing = <button className={action} onClick={onClose}>Plan changed. Check again</button>;
  if (booking.kind === "flight") {
    const flight = data.flights.find(f => f.id === id);
    return id && !flight ? missing : <FlightEditor {...props} state={{ open: true, flight }} />;
  }
  if (booking.kind === "train") {
    const train = data.trains.find(t => t.id === id);
    return id && !train ? missing : <TrainEditor {...props} state={{ open: true, train }} />;
  }
  if (booking.kind === "stay") {
    const stay = data.stays.find(s => s.id === id);
    return id && !stay ? missing : <StayEditor {...props} state={stay
      ? { open: true, mode: "edit", city: data.cities.find(c => c.id === stay.cityId) ?? null, stay }
      : { open: true, mode: "create" }} />;
  }
  const idea = data.ideas.find(i => i.id === id);
  return id && !idea ? missing : <IdeaEditor {...props} cities={data.cities} days={buildJourney(data, data).days}
    state={idea ? { open: true, idea } : { open: true, create: true, cityId: null, date: booking.date ?? "" }} />;
}

export function ChatBookingReview({ booking: b, data }: { booking: PhotoBooking; data: Bootstrap }) {
  const candidates = useMemo(() => compareBooking(b, data), [b, data]);
  const matches = candidates.filter(c => c.exact);
  const match = matches.length === 1 ? matches[0] : undefined;
  const [editing, setEditing] = useState<{ id: string | null }>();
  const [confirmed, setConfirmed] = useState<string>();
  const [ignored, setIgnored] = useState(false);
  const outside = b.date && ((data.trip.startDate && b.date < data.trip.startDate) ||
    (data.trip.endDate && b.date > data.trip.endDate));
  const incomplete = !b.date || (b.kind === "stay" ? !b.endDate || b.endDate <= b.date : !b.time);
  const checked = match && confirmed === match.id;
  return <section className="space-y-1 text-sm leading-snug [overflow-wrap:anywhere] [&+section]:mt-3 [&+section]:border-t [&+section]:border-[var(--border)] [&+section]:pt-3">
    <p className="font-bold text-base">{label(b)}</p>
    <p>{schedule(b)}</p>
    {outside && <p className="font-semibold text-[var(--danger)]">Outside your trip dates. Check the year.</p>}
    {ignored ? <button className={action} onClick={() => setIgnored(false)}>Review again</button> : match ? <>
      <p className="font-semibold">{checked ? "✓ Confirmed" : "✓ Schedule matches Journey"}</p>
      {label(match.details) !== label(b) && <p>In Journey · {label(match.details)}</p>}
      {checked && <p className="text-[var(--ink-muted)]">No changes needed.</p>}
      <div className="flex flex-wrap items-center gap-3">
        {!checked && <button className={primary} onClick={() => setConfirmed(match.id)}>Confirm</button>}
        <button className={action} onClick={() => setEditing({ id: match.id })}>Review details</button>
      </div>
    </> : <>
      <p className="text-[var(--ink-muted)]">{incomplete ? "Check the missing or unclear details." :
        candidates.length > 1 ? "Several possible matches. Choose one to review." :
        candidates.length ? difference(b, candidates[0].details) : "No matching item found in your Journey."}</p>
      {candidates.map(c => <div key={c.id} className="mt-2 rounded-xl bg-[var(--bg)] p-2.5">
        <p className="font-semibold">Journey · {label(c.details)}</p>
        <p>{c.details.date ? schedule(c.details) : "Unscheduled"}</p>
        <button className={action} onClick={() => setEditing({ id: c.id })}>Adjust in Journey</button>
      </div>)}
      <div className="flex flex-wrap items-center gap-3">
        <button className={candidates.length ? action : primary} onClick={() => setEditing({ id: null })}>
          {candidates.length ? "Add separately" : "Add to Journey"}</button>
        <button className={action} onClick={() => setIgnored(true)}>Skip</button>
      </div>
    </>}
    {editing && createPortal(<Suspense fallback={<p role="status">Opening details…</p>}>
      <ReviewEditor booking={b} data={data} id={editing.id} onClose={() => setEditing(undefined)} />
    </Suspense>, document.body)}
  </section>;
}
