import type { ImportItem, Member, Rider } from "./contract";
import { bookingItem, passengerIds } from "./import-booking";

type Assignments = { name: string; seat: string | null; car: string | null; room: string | null }[];

// Names are evidence. IDs and access decisions never come from the model.
export function withPassengers(item: ImportItem, members: Member[], assignments?: Assignments): ImportItem {
  if (!bookingItem(item)) return item;
  const travelers = item.travelers?.trim() || assignments?.map(a => a.name).join(", ") || null;
  const ids = passengerIds(travelers, members);
  const riders: Rider[] = [];
  const unknown: string[] = [];
  let ambiguous = false;
  for (const entry of assignments ?? []) {
    const [memberId, extra] = passengerIds(entry.name, members);
    const details = [entry.seat && "Seat " + entry.seat, entry.car && "Car " + entry.car, entry.room && "Room " + entry.room].filter(Boolean);
    if (!memberId || extra || riders.some(r => r.memberId === memberId) || (item.kind === "flight" && !ids.includes(memberId))) {
      ambiguous = true;
      unknown.push([entry.name, ...details].join(" · "));
      continue;
    }
    const rider: Rider = { memberId };
    if (entry.seat && item.kind !== "hotel") rider.seat = entry.seat;
    if (entry.car && item.kind === "train") rider.car = entry.car;
    if (entry.room && item.kind === "hotel") rider.room = entry.room;
    riders.push(rider);
  }
  if (item.kind === "flight" && ambiguous) return {
    ...item, participantIds: undefined, reservation: undefined, travelers: null,
    notes: ["Check original: confirm passengers", travelers,
      ...assignments!.map(a => [a.name, a.seat && "Seat " + a.seat].filter(Boolean).join(" · ")), item.notes].filter(Boolean).join("\n"),
  };
  return {
    ...item, travelers,
    ...(item.kind === "flight" && ids.length ? { participantIds: ids } : {}),
    ...(riders.length ? { reservation: { riders: item.kind === "flight"
      ? ids.map(memberId => riders.find(r => r.memberId === memberId) ?? { memberId })
      : riders } } : {}),
    ...(unknown.length ? { notes: ["Check original: confirm assignments", ...unknown, item.notes].filter(Boolean).join("\n") } : {}),
  };
}
