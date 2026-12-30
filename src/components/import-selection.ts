import { repeatedStayPlan } from "@/lib/import-booking";
import type { ReviewEntry } from "@/lib/import-review";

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
  const rank = ({ key, item }: ReviewEntry) =>
    (picked[key] ? 8 : 0) +
    (!item.proposedStay ? 4 : 0) +
    Number(!!item.checkInTime) +
    Number(!!item.checkOutTime);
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
