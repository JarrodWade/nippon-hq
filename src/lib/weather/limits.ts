// Keep client presentation and server cache expiry in sync.
export const FRESH_MS = 30 * 60 * 1000;
export const STALE_MS = 24 * 60 * 60 * 1000;

// Cap the number of provider lookups for unusually long trips.
export const MAX_STOPS = 16;
export const MAX_MONTHS = 2;
