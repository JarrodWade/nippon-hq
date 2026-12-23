import type { Flight, Member } from "./contract";

export const EVERYONE = "Everyone";

/** Names stored on a flight. Empty means the flight is for everyone, the same default Tripsy uses. */
export function assignedNames(travelers: string, members: Member[]): string[] {
  const parts = travelers
    .split(/[,/]| and /i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return [];
  const names: string[] = [];
  for (const part of parts) {
    const member = members.find((row) => row.name.toLowerCase() === part.toLowerCase());
    const name = member?.name ?? part;
    if (!names.some((existing) => existing.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return names;
}

export function formatTravelers(names: string[]): string {
  return names.join(", ");
}

export type FlightGroup = {
  name: string;
  flights: Flight[];
};

/** Unassigned flights sit under Everyone. A flight for two people appears under each of them. */
export function groupFlightsByPerson(flights: Flight[], members: Member[]): FlightGroup[] {
  const everyone: Flight[] = [];
  const byName = new Map<string, Flight[]>();
  for (const member of members) byName.set(member.name, []);

  for (const flight of flights) {
    const names = assignedNames(flight.travelers, members);
    if (names.length === 0) {
      everyone.push(flight);
      continue;
    }
    for (const name of names) {
      const list = byName.get(name) ?? [];
      list.push(flight);
      byName.set(name, list);
    }
  }

  const groups: FlightGroup[] = [];
  if (everyone.length > 0) groups.push({ name: EVERYONE, flights: everyone });
  for (const [name, list] of byName) {
    if (list.length > 0) groups.push({ name, flights: list });
  }
  return groups;
}
