import type { TripCardSummary } from "@/lib/trips";
import { sortActiveTrips, sortPastTrips } from "./trip-order";

/** Whether a trip has already ended and its chat belongs in the collapsed Archived section. */
export function isTripChatArchived(trip: { endDate?: string | null }, today: string): boolean {
  return Boolean(trip.endDate && trip.endDate < today);
}

/** Split trips into active (sorted chronologically) and past/archived (most recently ended first). */
export function partitionTripsForChatSwitcher(
  trips: TripCardSummary[],
  today: string,
): { activeTrips: TripCardSummary[]; pastTrips: TripCardSummary[] } {
  const active: TripCardSummary[] = [];
  const past: TripCardSummary[] = [];
  for (const item of trips) {
    if (isTripChatArchived(item, today)) {
      past.push(item);
    } else {
      active.push(item);
    }
  }
  return {
    activeTrips: sortActiveTrips(active, today),
    pastTrips: sortPastTrips(past),
  };
}

/** Preserve the current top-level tab (Chat or Expenses) when switching trips from the global header dropdown. */
export function switchTripHref(targetTripId: string, pathname: string): string {
  const encoded = encodeURIComponent(targetTripId);
  if (/^\/trips\/[^/]+\/chat(\/|$)/.test(pathname)) return `/trips/${encoded}/chat`;
  if (/^\/trips\/[^/]+\/expenses(\/|$)/.test(pathname)) return `/trips/${encoded}/expenses`;
  return `/trips/${encoded}`;
}
