import { AsyncLocalStorage } from "node:async_hooks";
import type { Member } from "./contract";

export const MAY_TRIP_ID = "trip-nippon-v3";
export const TRIP_HEADER = "x-nippon-trip";

export type TripScope = {
  tripId: string;
  user: Member;
  role: "owner" | "member";
};

const tripAls = new AsyncLocalStorage<TripScope>();

export function runWithTrip<T>(scope: TripScope, run: () => T): T {
  return tripAls.run(scope, run);
}

export function enterTrip(scope: TripScope): void {
  tripAls.enterWith(scope);
}

export function currentTrip(): TripScope {
  const scope = tripAls.getStore();
  if (!scope) {
    throw Object.assign(new Error("Need a trip"), { status: 400 });
  }
  return scope;
}

export function currentTripId(): string {
  return currentTrip().tripId;
}

export function currentUser(): Member {
  return currentTrip().user;
}

export function readTripId(request: Request): string | null {
  const header = request.headers.get(TRIP_HEADER)?.trim() ?? "";
  if (header) return header;
  const query = new URL(request.url).searchParams.get("trip")?.trim() ?? "";
  return query || null;
}
