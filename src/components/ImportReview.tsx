import { IDEA_CATEGORY_VALUES, type ImportItem, type TripFolderDocument } from "@/lib/contract";
import { parseFlightWhen } from "@/lib/flight-display";
import type { ConnectionReview } from "@/lib/import-review";
import { categoryLabel, formatDateWithWeekday } from "./city-theme";
import { TrainIcon } from "./TripIcons";

const field = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-base font-normal";

function changeKind(item: ImportItem, kind: ImportItem["kind"]): ImportItem {
  // An apparent departure on a misread ticket may be doors opening or a pickup deadline.
  // Keep the source and notes, but never turn a guessed clock into a new booking.
  return {
    ...item, kind, category: kind === "idea" ? "events" : null,
    checkIn: null, checkOut: null, checkInTime: null, checkOutTime: null, startTime: null,
    departAt: null, arriveAt: null, airline: null, flightNumber: null, trainName: null,
    trainNumber: null, fromPlace: null, toPlace: null, seat: null, car: null,
  };
}

export function ImportEditFields({ item, onChange, disabled }: {
  item: ImportItem;
  onChange: (item: ImportItem) => void;
  disabled: boolean;
}) {
  const input = (key: keyof ImportItem, label: string, type = "text", maxLength = 80) => (
    <label className="block min-w-0">{label}
      <input className={field} type={type} maxLength={maxLength} value={item[key] ?? ""}
        onChange={e => onChange({ ...item, [key]: e.target.value || (key === "title" ? "" : null) })} />
    </label>
  );
  const leg = (key: "departAt" | "arriveAt", label: string) => {
    const { date, time } = parseFlightWhen(item[key]);
    const update = (day: string, clock: string) => onChange({
      ...item, [key]: day && clock ? day + "T" + clock + ":00" : day || clock || null,
      ...(key === "departAt" && { checkIn: null }),
    });
    const day = date || (key === "departAt" && item.kind === "train" && item.checkIn) || "";
    return <div className="grid grid-cols-2 gap-2">
      <label className="min-w-0">{label} date<input className={field} type="date" value={day} onChange={e => update(e.target.value, time)} /></label>
      <label className="min-w-0">{label} time<input className={field} type="time" value={time} onChange={e => update(day, e.target.value)} /></label>
    </div>;
  };
  return (
    <details className="mt-1 text-xs font-semibold">
      <summary className="cursor-pointer py-3 text-[var(--osaka)]">Edit type &amp; details</summary>
      <fieldset disabled={disabled} className="min-w-0 space-y-2">
        <label className="block">Type
          <select className={field} value={item.kind} onChange={e => onChange(changeKind(item, e.target.value as ImportItem["kind"]))}>
            <option value="idea">Activity</option><option value="hotel">Hotel</option>
            <option value="flight">Flight</option><option value="train">Train</option>
          </select>
        </label>
        <p className="font-normal text-[var(--ink-secondary)]">Changing type clears dates, times and transport fields. Use local times from the original.</p>
        {item.kind === "idea" || item.kind === "hotel" ? <>
          {input("title", "Name", "text", item.kind === "hotel" ? 160 : 200)}
          <label className="block">City (optional)
            <input className={field} list="import-cities" maxLength={80} value={item.city ?? ""}
              onChange={e => onChange({ ...item, city: e.target.value || null })} />
          </label>
          {item.kind === "idea" ? <>
            <label className="block">Category
              <select className={field} value={item.category ?? "events"} onChange={e => onChange({ ...item, category: e.target.value as ImportItem["category"] })}>
                {IDEA_CATEGORY_VALUES.map(value => <option key={value} value={value}>{categoryLabel(value)}</option>)}
              </select>
            </label>
            {input("area", "Venue or area", "text", 120)}
            <div className="grid grid-cols-2 gap-2">{input("checkIn", "Date", "date")}{input("startTime", "Start", "time")}</div>
            <p className="font-normal text-[var(--ink-secondary)]">Leave the date empty for Backlog.</p>
          </> : <>
            <div className="grid grid-cols-2 gap-2">{input("checkIn", "Check-in", "date")}{input("checkInTime", "Check-in time", "time")}</div>
            <div className="grid grid-cols-2 gap-2">{input("checkOut", "Checkout", "date")}{input("checkOutTime", "Checkout time", "time")}</div>
          </>}
        </> : <>
          <div className="grid grid-cols-2 gap-2">{input("fromPlace", "From")}{input("toPlace", "To")}</div>
          {leg("departAt", "Departure")}{leg("arriveAt", "Arrival")}
          {item.kind === "flight" ?
            <div className="grid grid-cols-2 gap-2">{input("airline", "Airline")}{input("flightNumber", "Flight number", "text", 20)}</div>
            : <div className="grid grid-cols-2 gap-2">{input("trainName", "Service")}{input("trainNumber", "Train number", "text", 20)}{input("car", "Car", "text", 20)}{input("seat", "Seat")}</div>}
          {input("confirmation", "Confirmation")}
        </>}
        {input("url", "Link", "url", 2000)}
        <label className="block">Notes<textarea className={field} maxLength={4000} value={item.notes}
          onChange={e => onChange({ ...item, notes: e.target.value })} /></label>
      </fieldset>
    </details>
  );
}

export function ImportConnections({ groups, docs }: { groups: ConnectionReview[]; docs: TripFolderDocument[] }) {
  return groups.map(({ date, destination, steps, option, warning }) => (
    <section key={date} className="rounded-2xl border border-[var(--rail-teal)]/40 bg-[var(--rail-teal)]/5 p-3 text-xs">
      <div className="flex items-center gap-2 font-bold text-[var(--rail-teal)]">
        <TrainIcon className="size-4" />{formatDateWithWeekday(date)}
      </div>
      <h3 className="mt-1 text-base font-bold">Getting to {destination}</h3>
      <ol className="my-2 ml-1 space-y-2 border-l border-[var(--rail-teal)]/50 pl-3">
        {steps.map(({ label, entry }, i) => <li key={i} className="break-words">
          <strong className="block">{label}</strong>
          <span className="text-[var(--ink-secondary)]">{entry ? docs.find(doc => doc.id === entry.docId)?.name || "Check source" : "Saved on Journey"}</span>
        </li>)}
      </ol>
      {warning && <p className="text-[var(--amber-ink)]">{warning}</p>}
      {option && <a href={option.href} target="_blank" rel="noopener noreferrer" className="journey-action">
        {option.label} ↗ · Optional route
      </a>}
      <p className="text-[var(--ink-secondary)]">Based on matching dates. Edit or uncheck the items below to adjust.</p>
    </section>
  ));
}
