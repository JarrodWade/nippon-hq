import { lookupAirport } from "./airports";
import type { ImportItem } from "./contract";
import { isCalendarDate } from "./dates";
import { blankImportItem } from "./import-evidence";
import { stayYearFromFilename } from "./import-hotels";
import { trainTimeFromWhen } from "./train-import";
import { IMPORT_ITEM_MAX } from "./import-itinerary";

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const stamp = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})\b(?:,?\s+(20\d\d))?/gi;
const clock = /\b\d{1,2}:\d\d(?:\s*[AP]M)?\b/i;
function dates(line: string, year?: number) {
  return Array.from(line.matchAll(stamp), (m) => {
    const month = months.indexOf(m[1]!.toLowerCase()) + 1;
    const date = [m[3] || year, String(month).padStart(2, "0"), m[2]!.padStart(2, "0")].join("-");
    return isCalendarDate(date) ? date : null;
  });
}
function time(line: string) {
  return trainTimeFromWhen(line.match(clock)?.[0]);
}
function when(date?: string | null, at?: string | null) {
  return date && at ? date + "T" + at + ":00" : date || at || null;
}
function publicLabel(label: string) {
  return (
    !!label &&
    label.length <= 150 &&
    /\p{L}/u.test(label) &&
    !/@|https?:|www\.|\d{6}|\b(?:email|pnr|phone|passenger|contact|ticket|code|reference|confirmation|reservation|password|inbox|itinerary|passport)\b|[<>$¥]/i.test(
      label,
    )
  );
}
function key(value: string) {
  return value.toLowerCase().replace(/[^\p{L}\d]/gu, "");
}

type Flight = { item: ImportItem; day: string; start: string; end: string; explicit?: string | null };

// A directional block can span a dateline. Anchor a short inbound connection
// to its explicitly dated final arrival, never to the first departure + 1.
function dateLegs(legs: Flight[], warnings: Set<string>, routes: Map<string, string>) {
  const first = legs[0],
    final = legs.at(-1);
  if (!first || !final) return;
  const route = [first.item.fromPlace, ...legs.map((l) => l.item.toPlace)].join("-");
  const end = routes.get(first.day + "|" + route);
  if (!final.explicit && end) final.explicit = end;
  for (const [i, leg] of legs.entries()) {
    const next = legs[i + 1];
    let depart = !i ? leg.day : undefined;
    let arrival = leg.explicit;
    if (
      next &&
      legs.length === 2 &&
      next.explicit &&
      next.explicit >= leg.day &&
      next.explicit === end &&
      next.item.fromPlace === leg.item.toPlace &&
      next.start >= leg.end &&
      next.end >= next.start &&
      !arrival
    ) {
      arrival = next.explicit;
      warnings.add("Check connection dates against the final dated flight. Times are local.");
    }
    if (i && legs[i - 1]!.item.toPlace === leg.item.fromPlace && leg.start >= legs[i - 1]!.end) {
      depart = legs[i - 1]!.item.arriveAt?.slice(0, 10);
      if (depart && !isCalendarDate(depart)) depart = undefined;
    }
    // The archive's return date covers the itinerary, including westward
    // clock changes. Leave ambiguous overnight blocks for review.
    if (!arrival && end === leg.day && leg.end >= leg.start) arrival = depart;
    leg.item.departAt = when(depart, leg.start);
    leg.item.arriveAt = when(arrival, leg.end);
    if (!depart || !arrival) warnings.add("Check missing flight dates against the original.");
  }
}

// Recognize a consolidated travel archive by its related tables, not its name.
// Ignore free-form correspondence and private reference columns. Never feed
// the mail log, payment details or passenger identifiers to the model.
export function parseTripArchive(text: string, name: string) {
  const lines = text
    .normalize("NFKC")
    .split(/[\r\n]+/)
    .map((s) => s.replace(/^[\s#•*]+/, "").trim())
    .filter(Boolean);
  const overview = lines.findIndex((line) =>
    /^Dates?\s*\|\s*Location\s*\|\s*Stay\s*\/\s*Flight\b/i.test(line),
  );
  if (
    overview < 0 ||
    !lines.some((s) => /^Trip overview\b/i.test(s)) ||
    !lines.some((s) => /^(?:Flights|Trains|Dining)$/i.test(s))
  )
    return travelerArchive(lines, name);
  const titleYear = stayYearFromFilename(lines[0] || "");
  const fileYear = stayYearFromFilename(name);
  const year = titleYear ?? fileYear;
  const warnings = new Set<string>([
    "Compare the schedule with the original. References, addresses and correspondence were left out.",
  ]);
  if (titleYear && fileYear && titleYear !== fileYear)
    warnings.add("Archive title and filename disagree. Check the year against each booking.");
  const items: ImportItem[] = [];
  const flights: Flight[][] = [];
  const routes = new Map<string, string>();
  let mode = "overview",
    group: Flight[] | undefined,
    day: string | undefined;
  let detail: ImportItem | undefined;
  let confirmed = false,
    missed = 0;
  const add = (item: ImportItem) => {
    item.sectionKey = "archive-" + mode;
    items.push(item);
    return item;
  };
  for (const line of lines.slice(overview + 1)) {
    if (/^(?:e-?mail|message|correspondence)\s+(?:log|history|archive)\b/i.test(line)) break;
    const heading = line.match(/^(Flights|Hotels|Trains|Dining)(?:\s*\(.*\))?:?$/i);
    if (heading) {
      mode = heading[1]!.toLowerCase();
      confirmed = /\(confirmed\b/i.test(line);
      group = undefined;
      day = undefined;
      detail = undefined;
      continue;
    }
    const [a = "", b = "", c = "", d = ""] = line.split("|").map((s) => s.trim());
    if (mode === "overview") {
      if (!line.includes("|")) continue;
      if (/→|->/.test(b)) {
        const route = b.match(/\b[A-Z]{3}\b/g);
        const span = dates(a, year);
        if (route && span[0] && span.at(-1)) routes.set(span[0] + "|" + route.join("-"), span.at(-1)!);
        continue;
      }
      const [checkIn, checkOut] = dates(a, year);
      const title = c.replace(/\s*\((?:per\b.*|[^()]+\.com)\)\s*$/i, "").trim();
      const city = b.split(/[,(]/)[0]!.trim();
      if (!checkIn || !checkOut || checkIn >= checkOut || !publicLabel(title) || !publicLabel(city)) {
        missed++;
        continue;
      }
      add(blankImportItem({ kind: "hotel", title, city, checkIn, checkOut, proposedStay: true }));
    } else if (mode === "flights") {
      if (/^(?:outbound|return|inbound)\b/i.test(line)) {
        day = dates(line, year)[0] || undefined;
        group = [];
        flights.push(group);
        continue;
      }
      if (!/→|->/.test(line)) continue;
      const m = line.match(
        /^([A-Z0-9]{2})\s*(\d{1,4})\s*:\s*([A-Z]{3})\s+(.+?)\s*(?:→|->)\s*([A-Z]{3})\s+(.+)$/,
      );
      const start = m && time(m[4]!),
        end = m && time(m[6]!);
      if (!m || !day || !group || !start || !end) {
        missed++;
        continue;
      }
      const item = add(
        blankImportItem({
          kind: "flight",
          title: m[1] + " " + m[2],
          airline: m[1]!,
          flightNumber: m[2]!,
          fromPlace: m[3]!,
          toPlace: m[5]!,
          seat: line.match(/\bseat\s+(\d{1,3}[A-Z])\b/i)?.[1] ?? null,
        }),
      );
      group.push({ item, day, start, end, explicit: dates(m[6]!, Number(day.slice(0, 4)))[0] });
    } else if (mode === "hotels") {
      const label = line.match(/^\d+[.)]\s+(.+?)\s+[—–-]\s+(.+?)(?:\s+\(\d+\s+nights?\))?$/i);
      if (label) {
        const matches = items.filter(
          (i) =>
            i.kind === "hotel" && key(i.title) === key(label[2]!) && key(i.city || "") === key(label[1]!),
        );
        detail = matches.length === 1 ? matches[0] : undefined;
        if (!detail) missed++;
      } else if (detail && /^Dates?:/i.test(a)) {
        const [start, end] = dates(a, year);
        if (detail.checkIn !== start || detail.checkOut !== end) {
          missed++;
          detail = undefined;
          continue;
        }
        if (confirmed) detail.proposedStay = false;
        if (/^check.in/i.test(b)) detail.checkInTime = time(b);
        if (/^check.out/i.test(c)) detail.checkOutTime = time(c);
      } else if (detail && /^Room:/i.test(line)) {
        const rooms = line.match(/\b(\d{1,2}) rooms?\b/i)?.[1];
        if (rooms) detail.notes = "Rooms: " + rooms;
      } else if (detail && /\b(?:cancelled|canceled|unconfirmed)\b/i.test(line)) detail.proposedStay = true;
    } else if (mode === "trains") {
      if (!line.includes("|") || /^date$/i.test(a)) continue;
      const date = dates(a, year)[0];
      const [from = "", to = ""] = c.split(/\s*(?:→|->)\s*/);
      const fromPlace = from.split(clock)[0]!.trim(),
        toPlace = to.split(clock)[0]!.trim();
      const start = time(from),
        end = time(to);
      if (!date || !publicLabel(b) || !publicLabel(fromPlace) || !publicLabel(toPlace) || !start || !end) {
        missed++;
        continue;
      }
      const passengers = d.match(/\b(\d{1,2})\s+(?:adults?|passengers?)\b/i)?.[1];
      const car = d.match(/\bcar\s+(\d{1,2})\b/i)?.[1];
      const seats = d.match(/\bseats?\s+([\dA-F, –-]+)(?:;|$)/i)?.[1];
      add(
        blankImportItem({
          kind: "train",
          title: b,
          trainName: b,
          fromPlace,
          toPlace,
          departAt: when(date, start),
          arriveAt: end >= start ? when(date, end) : end,
          notes: [
            passengers && passengers + " passengers · Check travelers",
            car && "Car " + car,
            seats && "Seats " + seats,
          ]
            .filter(Boolean)
            .join("\n"),
        }),
      );
    } else if (mode === "dining") {
      if (!line.includes("|") || /^date$/i.test(a)) continue;
      const [title = "", city = ""] = b.split(/,\s*/);
      const date = dates(a, year)[0];
      if (!date || !publicLabel(title) || (city && !publicLabel(city))) {
        missed++;
        continue;
      }
      add(
        blankImportItem({
          kind: "idea",
          category: "food",
          title,
          city: city || null,
          checkIn: date,
          startTime: time(a),
        }),
      );
    }
  }
  for (const legs of flights) dateLegs(legs, warnings, routes);
  if (missed || items.length > IMPORT_ITEM_MAX)
    warnings.add("Some archive rows need manual review. Compare each section before saving.");
  if (items.some((i) => i.kind === "flight" || i.kind === "train"))
    warnings.add(
      "Choose flight travelers and check train passenger counts. A seat list doesn’t identify who is traveling.",
    );
  return {
    items: items.slice(0, IMPORT_ITEM_MAX),
    warnings: [...warnings],
    issues: missed ? ["Check unrecognized archive rows."] : [],
    parser: true,
  };
}

// Some trip archives are organized by traveler rather than a shared overview.
// Restrict the reader to dated directions under numbered traveler headings.
// Never scan planning links, booking history or email bodies for extra legs.
function travelerArchive(lines: string[], name: string) {
  const start = lines.findIndex((line) => /^Flights:?$/i.test(line));
  const traveler = /^\d+[.)]\s+([\p{L}][\p{L}'’. -]{0,60}?)\s+[—–-]\s+/u;
  if (
    start < 1 ||
    !lines.slice(0, start).some((line) => /\btrip archive\b/i.test(line)) ||
    !lines.slice(start + 1).some((line) => traveler.test(line)) ||
    !lines.some((line) => /^[-–• ]*outbound\b/i.test(line))
  )
    return null;

  const year = stayYearFromFilename(lines[0]) ?? stayYearFromFilename(name);
  const warnings = new Set([
    "Review travelers and local connection dates. Planning links, earlier bookings and correspondence were excluded.",
  ]);
  const items: ImportItem[] = [];
  const seen = new Set<string>();
  function add(item: ImportItem) {
    const identity = JSON.stringify([
      item.kind,
      item.travelers,
      item.title,
      item.fromPlace,
      item.toPlace,
      item.departAt,
      item.arriveAt,
    ]);
    if (seen.has(identity)) return;
    seen.add(identity);
    items.push(item);
  }
  let passenger: string | null = null;
  let day: string | null = null;
  let previous: ImportItem | undefined;
  let rail = false;
  let route: { date: string; from: string; to: string } | undefined;
  let missed = false;
  const service =
    /^([A-Z0-9]{2})\s*(\d{1,4})\s*(?:\([A-Za-z .-]+\))?\s*:?\s*([A-Z]{3})\b(.*?)\s*(?:→|->)\s*([A-Z]{3})\b(.*)$/;
  // PDF text runs can wrap a date or clock onto the next line.
  const body = lines
    .slice(start + 1)
    .map((s) => s.replace(/^[-–•]\s*/, ""))
    .join("\n")
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s*\n(?=\d{1,2}\b)/gi, "$1 ")
    .replace(/(→|->|;)\s*\n/g, "$1 ")
    .split("\n");
  for (let line of body) {
    if (
      /^(?:e-?mail|message|correspondence)\s+(?:log|history|archive)\b/i.test(line) ||
      /^original itinerary\b/i.test(line)
    )
      break;
    if (/^trains?:?$/i.test(line)) {
      rail = true;
      continue;
    }
    if (/^(?:other|hotels?|dining):?$/i.test(line)) break;
    if (rail) {
      if (/^Date:/i.test(line)) {
        const date = dates(line, year)[0];
        const pair = line.match(/\bRoute:\s*([\p{L} .'-]{1,70}?)\s*(?:→|->)\s*([\p{L} .'-]{1,70})$/iu);
        route = date && pair ? { date, from: pair[1].trim(), to: pair[2].trim() } : undefined;
      }
      if (!/^Final booking:/i.test(line)) continue;
      const train = line.match(
        /^Final booking:\s*([\p{L} .'-]{1,60}?)\s+(\d{1,4})\s*,\s*([^→,]+?)\s*(?:→|->)\s*([^,]+)/iu,
      );
      const depart = train && time(train[3]),
        arrive = train && time(train[4]);
      if (!route || !train || !depart || !arrive || !publicLabel(train[1])) {
        missed = true;
        continue;
      }
      add(
        blankImportItem({
          kind: "train",
          sectionKey: "archive-trains",
          title: train[1] + " " + train[2],
          trainName: train[1],
          trainNumber: train[2],
          fromPlace: route.from,
          toPlace: route.to,
          departAt: when(route.date, depart),
          arriveAt: when(arrive >= depart ? route.date : null, arrive),
          participantIds: [],
          notes: "Check original: choose train travelers.",
        }),
      );
      continue;
    }
    const owner = line.match(traveler);
    // An unrecognized traveler header must never inherit the prior person.
    if (/^\d+[.)]\s+/.test(line)) {
      passenger = owner && publicLabel(owner[1]) ? owner[1].trim() : null;
      if (!passenger) missed = true;
      day = null;
      previous = undefined;
      continue;
    }
    if (/^(?:change history|original|earlier|previous|superseded|cancelled|canceled)\b/i.test(line)) {
      passenger = null;
      day = null;
      continue;
    }
    if (!passenger) continue;
    if (/^(?:outbound|return|inbound)\b/i.test(line)) {
      day = dates(line, year)[0] ?? null;
      previous = undefined;
      const inline = line.search(/\b[A-Z0-9]{2}\s*\d{1,4}\s*:?\s+[A-Z]{3}\b/);
      if (inline < 0) continue;
      line = line.slice(inline);
    }
    if (!/→|->/.test(line)) continue;
    if (!day) {
      missed = true;
      continue;
    }
    for (const part of line.split(/;\s*/)) {
      const m = part.match(service);
      if (!m || !lookupAirport(m[3]) || !lookupAirport(m[5])) {
        missed = true;
        previous = undefined;
        continue;
      }
      const depart = time(m[4]),
        arrive = time(m[6]);
      const arrivalDate = dates(m[6], Number(day.slice(0, 4)))[0];
      if (
        previous?.title === m[1] + " " + m[2] &&
        previous.fromPlace === m[3] &&
        previous.toPlace === m[5] &&
        (previous.departAt?.slice(11, 16) || null) === depart &&
        (previous.arriveAt?.slice(11, 16) || null) === arrive
      )
        continue;
      const connected = previous && previous.toPlace === m[3];
      const departureDate: string | null = !previous
        ? day
        : connected
          ? (previous.arriveAt?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null)
          : null;
      // A dated direction supplies local dates for its connections. An
      // explicit day takes priority, especially across the date line.
      const localDay = arrivalDate ?? (depart && arrive && arrive < depart && !/same day/i.test(m[6])
        ? null : departureDate);
      const partial = !depart || !arrive || !departureDate || !localDay;
      if (partial)
        warnings.add(
          "Some connection times are missing. Verify the date and fill in missing times before saving.",
        );
      const flight = blankImportItem({
        kind: "flight",
        sectionKey: "archive-flights",
        title: m[1] + " " + m[2],
        airline: m[1],
        flightNumber: m[2],
        travelers: passenger,
        fromPlace: m[3],
        toPlace: m[5],
        departAt: when(departureDate, depart),
        arriveAt: when(localDay, arrive),
        notes: partial ? "Check original: verify connection date and missing flight times." : "",
      });
      add(flight);
      previous = flight;
    }
  }
  if (!items.length || items.length > IMPORT_ITEM_MAX) missed = true;
  return {
    items: items.slice(0, IMPORT_ITEM_MAX),
    warnings: [...warnings],
    issues: missed ? ["Check incomplete archive routes."] : [],
    parser: true,
  };
}
