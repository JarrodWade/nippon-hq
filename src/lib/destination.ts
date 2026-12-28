import type { City, Flight, Trip } from "./contract";
import { lookupAirport } from "./airports";
import { parseFlightPlace } from "./flight-display";

export type Mode = "transit" | "driving" | "walking";
export type Destination = { destinationCountry: string; transportMode: Mode; currency: "JPY" | "USD" | null };
export function destination(input: Partial<Destination> = {}): Destination {
  const country = input.destinationCountry ?? "JP";
  return {
    destinationCountry: country,
    transportMode: input.transportMode ?? (country === "US" ? "driving" : "transit"),
    currency: input.currency !== undefined ? input.currency : country === "JP" ? "JPY" : country === "US" ? "USD" : null,
  };
}

export function cityCountry(city?: Pick<City, "countryCode" | "timeZone">) {
  return city?.countryCode || (city?.timeZone === "Asia/Tokyo" ? "JP" : city?.timeZone === "Asia/Taipei" ? "TW" : undefined);
}
export function includesJapan(trip: Trip, cities: City[], flights: Flight[] = []) {
  return (trip.destinationCountry ?? "JP") === "JP" || cities.some(c => cityCountry(c) === "JP") ||
    flights.some(f => lookupAirport(parseFlightPlace(f.toPlace).code)?.country === "JP");
}
