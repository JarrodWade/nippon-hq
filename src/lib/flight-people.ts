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

type Named = Pick<Member, "name"> & Partial<Pick<Member, "id">>;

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
export function traveling(travelers: string | undefined, viewer?: Viewer, participantIds?: string[] | null) {
  if (!viewer || participantIds === null) return true;
  if (participantIds !== undefined) {
    const id = viewer.me?.id;
    return !!id && participantIds.includes(id) && viewer.members.some(member => member.id === id);
  }
  const who = travelers?.trim();
  if (!who || /^everyone$/i.test(who)) return true;
  const { me, members } = viewer;
  if (!me) return false;
  const names = assignedNames(who, members);
  return names.includes(me.name) && members.filter(m => m.name.toLowerCase() === me.name.toLowerCase()).length === 1;
}

export type Participation = {
  id?: string;
  participantIds?: string[] | null;
  travelers?: string | null;
  category?: string;
};

// Personal schedule only. Neither this predicate nor a rider's seat is an access grant.
export function participates(row: Participation, viewer?: Viewer): boolean {
  if (!viewer || (row.category !== undefined && row.category !== "travel")) return true;
  return traveling(row.travelers ?? "", viewer, row.participantIds);
}

export function formatTravelers(names: string[]): string {
  return names.join(", ");
}

export type FlightGroup = {
  key: string;
  name: string;
  member?: Member;
  flights: Flight[];
};

export function wholeGroup(travelers: string) {
  return !travelers.trim() || /^everyone$/i.test(travelers.trim());
}

// Keep the same booking reference under each named traveler. A blank booking
// applies to everyone, but a non-empty unmatched ticket needs human review.
export function groupFlightsByPerson(flights: Flight[], members: Member[], meId?: string): FlightGroup[] {
  const everyone: FlightGroup = { key: "everyone", name: EVERYONE, flights: [] };
  const unmatched: FlightGroup = { key: "review", name: "Check travelers", flights: [] };
  const people = members.map(member => ({
    key: "member:" + member.id, name: member.name, member, flights: [] as Flight[],
  }));
  const groups: FlightGroup[] = people.sort((a, b) => Number(b.member.id === meId) - Number(a.member.id === meId));
  for (const flight of flights) {
    const { participantIds } = flight;
    if (participantIds === null || (participantIds === undefined && wholeGroup(flight.travelers))) {
      everyone.flights.push(flight);
      continue;
    }
    if (participantIds !== undefined) {
      const selected = people.filter(person => participantIds.includes(person.member.id));
      for (const person of selected) person.flights.push(flight);
      if (!selected.length || selected.length < participantIds.length) unmatched.flights.push(flight);
      continue;
    }
    const names = assignedNames(flight.travelers, members);
    const matches = groups.filter(group => names.includes(group.name));
    if (!matches.length || matches.some(group =>
      members.filter(m => m.name.toLowerCase() === group.name.toLowerCase()).length !== 1)) {
      unmatched.flights.push(flight);
      continue;
    }
    for (const group of matches) group.flights.push(flight);
  }
  if (everyone.flights.length) groups.splice(groups[0]?.member?.id === meId ? 1 : 0, 0, everyone);
  if (unmatched.flights.length) groups.push(unmatched);
  return groups;
}
