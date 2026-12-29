import { IMPORT_SINGLE_RESPONSE_MAX } from "./import-itinerary";
import { z } from "zod";
import type { ImportItem } from "./contract";

const statuses = ["booking", "planned", "tentative", "unclear"] as const;
export const intentSchema = z.enum(statuses).nullish();
export const intentProperty = { type: "string", enum: statuses };
export const planInstructions = [
  "Classify each item separately. Use intent booking for actual confirmations and tickets. Preserve exact booking fields. Promotional suggestions, directions and payment or issue dates are not plans.",
  "Also read pasted, printed or AI-generated itineraries, photos of handwriting, headings, table rows and visible worksheets. Use intent planned for explicit plans. Keep every distinct named stop, visit, meal, coffee break and drive in source order as a separate idea (sites, events, food, coffee or travel). Unbooked transport is an idea, never a ticket. Named lodging with a stay date range is a hotel even without a confirmation. Use planned for proposed stays and booking only for bookings. Never turn Hotel TBD into a stay.",
  "For explicit drives use a travel idea titled Drive followed by the route. Set fromPlace and toPlace only for drives with both endpoints stated, never for other ideas. Keep stated endpoints and companions for each drive in its title or notes. Do not add intermediate stops, infer a return route or copy travelers across legs. Keep day labels in notes. Apply a date heading only to its section. Use YYYY-MM-DD in checkIn and HH:MM in startTime only when explicit. Do not turn morning or lunch into clock times or anchor Day 1 to a guessed date.",
  "Use intent tentative for options, maybe, alternatives and wishlist items even under a date heading. Leave these and unscheduled ideas undated for Backlog. For unclear handwriting, conflicting or ambiguous details use intent unclear, null for unreadable fields and explain exactly what needs checking in notes. Skip illegible items rather than guessing.",
  // Keep the original single-response budget. Sectioned Word imports have their own schema.
  `Keep notes concise and free of contact or ID details. Return at most ${IMPORT_SINGLE_RESPONSE_MAX} items total.`,
].join(" ");

// A travel idea may instead be a train or a walk. Only build directions
// for an explicit drive with two reviewable, bounded place names.
export function importedDrive(item: ImportItem) {
  if (item.kind !== "idea" || item.category !== "travel" || !/^(drive|driving|road trip)\b/i.test(item.title.trim())) return null;
  const from = item.fromPlace?.trim();
  const to = item.toPlace?.trim();
  if (!from || !to || [from, to].some(place => place.length > 120 || /@|https?:|[\r\n]/i.test(place))) return null;
  return { from, to };
}

export function prepareProposal(item: ImportItem, intent: z.infer<typeof intentSchema>): ImportItem {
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
