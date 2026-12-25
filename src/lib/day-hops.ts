import type { City, Flight, Idea, Stay, Train } from "./contract";
import { parseFlightPlace } from "./flight-display";
import { cityMatchesStation } from "./train-display";

export function stayMapsQuery(stay: Pick<Stay, "name">, cityName: string): string {
  return [stay.name, cityName].filter(Boolean).join(" ");
}

export function ideaMapsQuery(idea: Pick<Idea, "title" | "area">, cityName: string): string {
  return [idea.title, idea.area, cityName].filter(Boolean).join(" ");
}

export function stationMapsQuery(station: string): string {
  const trimmed = station.trim();
  if (!trimmed) return "";
  return /station|駅/i.test(trimmed) ? trimmed : `${trimmed} Station`;
}

export function flightMapsQuery(place: string): string {
  const parsed = parseFlightPlace(place);
  if (parsed.code && parsed.city) return `${parsed.city} ${parsed.code}`;
  return parsed.city || parsed.code || place.trim();
}

function flightHitsCity(city: City, place: string): boolean {
  const parsed = parseFlightPlace(place);
  return cityMatchesStation(city, parsed.city || parsed.code || place);
}

/** Station or airport to use when walking this city day's list in its current order. */
export function trainHopQueries(
  train: Pick<Train, "origin" | "destination">,
  city: City,
): { arrive: string; leave: string } {
  const originHit = cityMatchesStation(city, train.origin);
  const destHit = cityMatchesStation(city, train.destination);
  if (destHit && !originHit) {
    const station = stationMapsQuery(train.destination);
    return { arrive: station, leave: station };
  }
  if (originHit && !destHit) {
    const station = stationMapsQuery(train.origin);
    return { arrive: station, leave: station };
  }
  return { arrive: stationMapsQuery(train.origin), leave: stationMapsQuery(train.destination) };
}

export function flightHopQueries(
  flight: Pick<Flight, "fromPlace" | "toPlace">,
  city: City,
): { arrive: string; leave: string } {
  const originHit = flightHitsCity(city, flight.fromPlace);
  const destHit = flightHitsCity(city, flight.toPlace);
  if (destHit && !originHit) {
    const place = flightMapsQuery(flight.toPlace);
    return { arrive: place, leave: place };
  }
  if (originHit && !destHit) {
    const place = flightMapsQuery(flight.fromPlace);
    return { arrive: place, leave: place };
  }
  return { arrive: flightMapsQuery(flight.fromPlace), leave: flightMapsQuery(flight.toPlace) };
}
