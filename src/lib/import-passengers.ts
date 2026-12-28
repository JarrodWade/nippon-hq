import { z } from "zod";
import type { ImportItem, Member, Rider } from "./contract";
import { bookingItem, passengerIds } from "./import-booking";

export const assignmentsSchema = z.array(z.object({
  name: z.string(), seat: z.string().nullable(), car: z.string().nullable(), room: z.string().nullable(),
})).max(100).nullish();
export type Assignments = z.infer<typeof assignmentsSchema>;
export const assignmentsProperty = {
  type: "array",
  items: {
    type: "object", additionalProperties: false, required: ["name", "seat", "car", "room"],
    properties: {
      name: { type: "string" }, seat: { type: ["string", "null"] },
      car: { type: ["string", "null"] }, room: { type: ["string", "null"] },
    },
  },
};
export const passengerInstructions = [
  "For each leg or stay keep separate reservations separate even on the same service. Never combine separate tickets or repeat a group ticket per passenger.",
  "In travelers list only passenger given names for that reservation separated by commas. A sender, booker or contact is not necessarily traveling. Do not copy names across reservations.",
  "In assignments give one entry per explicitly named passenger with their printed seat, car and room only when directly associated. Otherwise use null for missing details or [] for no assignments. Never include access codes, keys, links, ticket IDs or confirmation numbers in these public fields or a title.",
].join(" ");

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
