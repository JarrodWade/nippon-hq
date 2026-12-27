import { daysBetween } from "@/lib/dates";
import type { TripCardSummary } from "@/lib/trips";
import { formatDateRange, formatShortDate } from "./city-theme";

export function isPastTrip(trip: TripCardSummary, today: string): boolean {
  return Boolean(trip.endDate && trip.endDate < today);
}

export function isTripOngoing(trip: TripCardSummary, today: string): boolean {
  if (!trip.startDate || !trip.endDate) return false;
  return trip.startDate <= today && today <= trip.endDate;
}

export function compactDateRange(trip: TripCardSummary, includeYear = false): string | null {
  if (!trip.startDate) return null;
  const year = trip.startDate.slice(0, 4);
  if (trip.endDate && trip.endDate.slice(0, 4) !== year) {
    return formatShortDate(trip.startDate) + ", " + year + " – " + formatShortDate(trip.endDate) + ", " + trip.endDate.slice(0, 4);
  }
  const formatted = formatDateRange(trip.startDate, trip.endDate ?? trip.startDate);
  return formatted ? formatted.replace("–", " – ") + (includeYear ? ", " + year : "") : null;
}

export function countdownLabel(trip: TripCardSummary, today: string): string | null {
  if (!trip.startDate) return null;
  if (isTripOngoing(trip, today) && trip.endDate) {
    const dayIndex = daysBetween(trip.startDate, today) + 1;
    const total = daysBetween(trip.startDate, trip.endDate) + 1;
    return `Day ${dayIndex} of ${total}`;
  }
  if (trip.startDate > today) {
    const until = daysBetween(today, trip.startDate);
    if (until === 1) return "Tomorrow";
    return `In ${until} days`;
  }
  return null;
}
