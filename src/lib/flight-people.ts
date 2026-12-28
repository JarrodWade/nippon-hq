import type { Flight, Member } from "./contract";

export const EVERYONE = "Everyone";

const TITLE = /^(mr|mrs|ms|miss|mstr|dr)\.?$/i;
const TITLE_SUFFIX = /(mr|mrs|ms|miss|mstr|dr)$/i;

function words(value: string): string[] {
  return value
    .replace(/[^A-Za-z\s'-]/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(TITLE_SUFFIX, ""))
    .filter((word) => word && !TITLE.test(word));
}

type Named = Pick<Member, "name">;

function memberForPassenger(raw: string, members: Named[]): Named | null {
  const parts = words(raw);
  if (!raw.trim()) return null;
  const exact = members.find((member) => member.name.toLowerCase() === raw.trim().toLowerCase()) ??
    members.find((member) => member.name.toLowerCase() === parts.join(" ").toLowerCase());
  if (exact) return exact;
  const hits = members.filter((member) => parts.some((part) => part.toLowerCase() === member.name.toLowerCase()));
  return hits.length === 1 ? hits[0]! : null;
}

/** United and most airlines write one passenger as LAST/FIRST, sometimes with MR stuck on the first name. */
function passengers(travelers: string): string[] {
  const found: string[] = [];
  const airline = /\b([A-Za-z][A-Za-z'-]*)\/([A-Za-z][A-Za-z'-]*)(?:\s*(?:MR|MRS|MS|MISS|MSTR|DR))?/gi;
  let rest = travelers;
  for (const match of travelers.matchAll(airline)) {
    const last = match[1]!;
    const first = match[2]!.replace(TITLE_SUFFIX, "");
    found.push(`${first} ${last}`);
    rest = rest.replace(match[0], " ");
  }
  for (const part of rest.split(/[,/]| and /i)) {
    const trimmed = part.trim();
    if (trimmed) found.push(trimmed);
  }
  return found;
}

/**
 * Names stored on a flight. Empty means the flight is for everyone.
 * Airline last names such as Wade are not treated as a separate person when a trip member matches.
 */
export function assignedNames(travelers: string, members: Named[]): string[] {
  const names: string[] = [];
  for (const passenger of passengers(travelers)) {
    const member = memberForPassenger(passenger, members);
    if (member && !names.includes(member.name)) names.push(member.name);
  }
  return names;
}

export type Viewer = { me: Named | null; members: Named[] };

/** Assignment affects personal prompts, never read access to the shared plan. */
export function traveling(travelers: string | undefined, viewer?: Viewer) {
  const who = travelers?.trim();
  if (!viewer || !who || /^everyone$/i.test(who)) return true;
  const { me, members } = viewer;
  if (!me) return false;
  const names = assignedNames(who, members);
  return names.includes(me.name) && members.filter(m => m.name.toLowerCase() === me.name.toLowerCase()).length === 1;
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
