// Day-by-day planning lists have a useful property: most titles are already
// written as short, individual rows. Keep the dates, titles and times local.
export const calendarHeading = /^(?:\d{1,2}\/\d{1,2}(?:\/20\d{2})?|20\d\d-\d\d-\d\d)(?:\s*\([^)]{1,40}\))?$/;
// PDF text extraction splits wrapped paragraphs at visual line breaks.
// Only join within strongly bulleted lists, leaving headings independent.
export function joinOutlineBullets(text: string) {
  const lines = text.split(/\r?\n/);
  const marker = /^\s*[●○■▪◆◦•]\s+/;
  if (lines.filter((line) => marker.test(line)).length < lines.length * 0.7) return text;
  const result: string[] = [];
  for (const line of lines) {
    if (
      line &&
      !marker.test(line) &&
      marker.test(result.at(-1) ?? "") &&
      !calendarHeading.test(line) &&
      !appendix.test(line) &&
      !extras.test(line) &&
      !/^(?:itinerary|overview|email log|original|day \d)/i.test(line) &&
      !calendarHeading.test(result.at(-1)!.replace(marker, ""))
    ) {
      result[result.length - 1] += " " + line;
    } else result.push(line);
  }
  return result.join("\n");
}
const departure = /^(?:take[- ]?off from|depart(?:ure)? from|land in|arrive (?:in|at))\s+/i;
const appendix = /^(?:things to (?:bring|consider)|packing list|what to pack)\b/i;
const extras = /^(?:other places|other ideas|wishlist|food ideas|food|optional visits):?$/i;
const incidental =
  /^(?:(?:lose|gain)\s+\d+ hours?|[~$¥€£&\d.,/\s]+(?:yen.*|jpy|days?|min(?:ute)?s?|hours?|h\s*\d+\s*min(?:ute)?s?)?|one[- ]way|transfer|back to hotel|one-day pass|(?:short|\d+ minute) walk (?:from|to) .+)$/i;

export function outlineRows(lines: string[]) {
  const start = lines.findIndex((line) => /^itinerary:?$/i.test(line));
  const intro = start >= 0 && !lines.slice(0, start).some((line) => calendarHeading.test(line));
  const result: string[] = [];
  let started = false;
  let ignore = false;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!;
    // Skip introductory cost breakdowns, never earlier schedule rows.
    if (intro && i <= start) continue;
    if (appendix.test(text)) ignore = true;
    if (calendarHeading.test(text)) ignore = false;
    if (ignore && extras.test(text)) {
      result.push("Optional:");
      ignore = false;
      continue;
    }
    if (/\b(?:my|our|cousin|aunt|uncle|passport|payment|password|personal|TBD|TBA)\b/i.test(text)) continue;
    if (
      ignore ||
      (!calendarHeading.test(text) && incidental.test(text)) ||
      /^(?:costs key|transportation|admission|lodging|overview|itinerary):?$/i.test(text)
    )
      continue;
    // "Take-off from …" and "Land in …" can introduce the date beneath
    // them. Do not move a departure at the end of an ordinary day's plan.
    const next = lines[i + 1];
    if (
      next &&
      calendarHeading.test(next) &&
      departure.test(text) &&
      (!started || /^(land in|arrive )/i.test(text))
    ) {
      started = true;
      result.push(next, text);
      i++;
    } else {
      if (calendarHeading.test(text)) started = true;
      result.push(text);
    }
  }
  return result;
}

export const namedGuide = /^([\p{L}][\p{L}\p{M} .’'()-]{1,59})\s+premade guide$/iu;
export const nightsLabel = /\s*\((\d{1,2})\s+nights?\)$/i;
export function fixedKind(text: string) {
  if (namedGuide.test(text)) return "sites";
  if (departure.test(text) && text.length <= 100) return "travel";
  if (
    text.length <= 100 &&
    !/^(?:back |return |walk |transfer |hotel to |from |to |near )|\b(?:to|from|at|near)\b|[?]/i.test(text) &&
    (/^[\p{L}][\p{L}\p{M} .&'’()-]*\s*\(\d{1,2}\s+nights?\)$/iu.test(text) ||
      /^(?:hotel|ryokan|hostel|inn)\s+\p{Lu}|^\p{Lu}[\p{L} .&'’()-]+ (?:inn|hotel|ryokan|hostel)\b/iu.test(
        text,
      ))
  )
    return "hotel";
  return null;
}
