import type { TripCardSummary } from "@/lib/trips";

function monthDistanceFromToday(month: number, today: string): number {
  const currentMonth = Number(today.slice(5, 7));
  if (!Number.isFinite(currentMonth) || currentMonth < 1 || currentMonth > 12) return 12;
  return (month - currentMonth + 12) % 12;
}

function activeTier(trip: TripCardSummary, today: string): 0 | 1 | 2 | 3 {
  if (trip.startDate && trip.endDate && trip.startDate <= today && today <= trip.endDate) {
    return 0; // Ongoing right now
  }
  if (trip.startDate) {
    return 1; // Upcoming dated
  }
  if (trip.month && trip.month >= 1 && trip.month <= 12) {
    return 2; // Undated with calendar month
  }
  return 3; // Completely undated
}

/**
 * Order active (non-past) trips so the ongoing or soonest upcoming trip is featured first:
 * 0. Ongoing trips (soonest end date first, then start date)
 * 1. Upcoming dated trips (soonest start date first, e.g., February before May)
 * 2. Undated trips with a target month (soonest upcoming calendar month relative to today)
 * 3. Completely undated trips (preserving original order)
 */
export function sortActiveTrips(trips: TripCardSummary[], today: string): TripCardSummary[] {
  return trips
    .map((trip, index) => ({ trip, index, tier: activeTier(trip, today) }))
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;

      if (a.tier === 0) {
        const endCmp = (a.trip.endDate ?? "").localeCompare(b.trip.endDate ?? "");
        if (endCmp !== 0) return endCmp;
        const startCmp = (a.trip.startDate ?? "").localeCompare(b.trip.startDate ?? "");
        if (startCmp !== 0) return startCmp;
      } else if (a.tier === 1) {
        const startCmp = (a.trip.startDate ?? "").localeCompare(b.trip.startDate ?? "");
        if (startCmp !== 0) return startCmp;
        const endCmp = (a.trip.endDate ?? "").localeCompare(b.trip.endDate ?? "");
        if (endCmp !== 0) return endCmp;
      } else if (a.tier === 2) {
        const distA = monthDistanceFromToday(a.trip.month ?? 1, today);
        const distB = monthDistanceFromToday(b.trip.month ?? 1, today);
        if (distA !== distB) return distA - distB;
      }

      return a.index - b.index;
    })
    .map((entry) => entry.trip);
}

/**
 * Order past trips with the most recently ended trip first.
 */
export function sortPastTrips(trips: TripCardSummary[]): TripCardSummary[] {
  return trips
    .map((trip, index) => ({ trip, index }))
    .sort((a, b) => {
      const endCmp = (b.trip.endDate ?? "").localeCompare(a.trip.endDate ?? "");
      if (endCmp !== 0) return endCmp;
      const startCmp = (b.trip.startDate ?? "").localeCompare(a.trip.startDate ?? "");
      if (startCmp !== 0) return startCmp;
      return a.index - b.index;
    })
    .map((entry) => entry.trip);
}
