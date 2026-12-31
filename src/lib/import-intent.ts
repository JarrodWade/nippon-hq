import { z } from "zod";
import type { ImportItem } from "./contract";

const statuses = ["booking", "planned", "tentative", "unclear"] as const;
export const intentSchema = z.enum(statuses);

// A travel idea may instead be a train or a walk. Only build directions
// for an explicit drive with two reviewable, bounded place names.
export function importedDrive(item: ImportItem) {
  if (item.kind !== "idea" || item.category !== "travel" || !/^(drive|driving|road trip)\b/i.test(item.title.trim())) return null;
  const from = item.fromPlace?.trim();
  const to = item.toPlace?.trim();
  if (!from || !to || [from, to].some(place => place.length > 120 || /@|https?:|[\r\n]/i.test(place))) return null;
  return { from, to };
}

export function prepareProposal(item: ImportItem, intent: z.infer<typeof intentSchema> | null | undefined): ImportItem {
  const uncertain = intent === "unclear";
  const tentative = intent === "tentative" || (intent !== "booking" && item.kind === "idea" &&
    /^(maybe|optional|tentative|possibly|wishlist)\b/i.test(item.title.trim()));
  if (item.kind === "hotel" && intent !== "booking" && intent != null) {
    return {
      ...item, proposedStay: true,
      ...((tentative || uncertain) && { optionalPlan: true }),
      ...(uncertain && { notes: ("Check original: " + (item.notes || "Verify lodging details")).slice(0, 4000) }),
    };
  }
  if (intent === "planned" || tentative) {
    const travel = item.kind === "flight" || item.kind === "train";
    const route = travel ? [item.fromPlace, item.toPlace].filter(Boolean).join(" → ") : "";
    const notes = [uncertain && "Check original:", tentative && !/^tentative\b/i.test(item.notes) && "Tentative", route, item.notes].filter(Boolean).join("\n").slice(0, 4000);
    return {
      ...item, kind: "idea", category: travel ? "travel" : item.category ?? "sites", notes,
      checkIn: tentative ? null : item.checkIn, startTime: tentative || !item.checkIn ? null : item.startTime,
      checkOut: null, checkInTime: null, checkOutTime: null, departAt: null, arriveAt: null,
      fromPlace: travel ? null : item.fromPlace, toPlace: travel ? null : item.toPlace, flightNumber: null, airline: null, confirmation: null,
      trainName: null, trainNumber: null, car: null, seat: null, travelers: null,
    };
  }
  if (uncertain) return {
    ...item,
    ...(item.kind === "idea" && { checkIn: null, startTime: null, departAt: null }),
    notes: ("Check original: " + (item.notes || "Unclear details")).slice(0, 4000),
  };
  return item;
}
