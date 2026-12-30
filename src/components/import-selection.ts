import { repeatedStayPlan } from "@/lib/import-booking";
import type { ReviewEntry } from "@/lib/import-review";

// Rank before duplicate detection, regardless of upload order. Matching a
// flight by name is more useful than a timetable with no passenger.
export function evidence({ item }: ReviewEntry) {
  return (
    (item.participantIds?.length === 0 ? -64 : 0) +
    (item.optionalPlan || item.notes.startsWith("Check original:") ? -32 : 0) +
    (item.confirmation ? 16 : 0) +
    (item.proposedStay === false ? 8 : !item.proposedStay ? 4 : 0) +
    Number(!!item.checkInTime || !!item.departAt) +
    Number(!!item.checkOutTime || !!item.arriveAt)
  );
}

// Use the same narrow overlap rule as the save transaction. In particular,
// two real reservations on the same service can be distinct tickets.
export function reviewSelection(
  entries: ReviewEntry[],
  picked: Record<string, boolean>,
  flags: { disabled: boolean; check: boolean; auto: boolean }[],
) {
  const copies = entries.map(({ item }) =>
    item.kind === "hotel" ? entries.filter((e) => repeatedStayPlan(item, e.item)).map((e) => e.key) : [],
  );
  const rank = (entry: ReviewEntry) => (picked[entry.key] ? 256 : 0) + evidence(entry);
  const order = entries.map((_, i) => i).sort((a, b) => rank(entries[b]!) - rank(entries[a]!));
  const selected = new Set<string>();
  const ready: string[] = [],
    optional: string[] = [],
    check: number[] = [];
  const taken = new Set<string>();
  for (const i of order) {
    const { key, item } = entries[i]!;
    const { disabled, check: flagged, auto } = flags[i]!;
    if (disabled || copies[i]!.some((id) => taken.has(id))) continue;
    if (picked[key] ?? (auto && !flagged && !copies[i]!.length && !item.optionalPlan)) {
      selected.add(key);
    } else if (flagged) continue;
    else (item.optionalPlan ? optional : ready).push(key);
    taken.add(key);
  }
  entries.forEach(({ key }, i) => {
    if (!taken.has(key) && !copies[i]!.some((id) => taken.has(id))) check.push(i);
  });
  return { copies, ready, optional, check, pickedArray: entries.map((e) => selected.has(e.key)) };
}

// A recommendation is a snapshot. Never use a previous render's checked rows
// when saving, or re-add an item the traveler explicitly unchecked.
export function recommendedPicks(
  entries: ReviewEntry[],
  selection: ReturnType<typeof reviewSelection>,
  flags: { disabled: boolean; check: boolean }[],
  omitted: Record<string, boolean>,
) {
  const ready = new Set(selection.ready);
  return entries.map(({ key }, i) => !flags[i]!.disabled && !flags[i]!.check && !omitted[key] &&
    (selection.pickedArray[i] || ready.has(key)));
}
