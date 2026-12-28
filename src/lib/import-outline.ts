import { IMPORT_ITEM_MAX } from "./import-itinerary";
import type { ImportItem } from "./contract";
import { parseNoteDate } from "./dates";
import { blankImportItem } from "./import-evidence";
import { prepareProposal } from "./import-intent";

export function hasPlanOutline(text: string) {
  return /^(?:#\s*)?(?:day\s*\d+\b|第\d+天|\d+日目|(?:optional|maybe|wishlist|ideas)\b|sheet:|(?:breakfast|lunch|dinner|drive|visit|coffee)\b)/im.test(text);
}

// Offline fallback for explicit outline rows only. Never manufacture a date from
// a relative day or turn an itinerary row into a reservation.
export function outlineIdeas(text: string): ImportItem[] {
  if (!hasPlanOutline(text)) return [];
  let heading: string | null = null;
  let day = "";
  const ideas: ImportItem[] = [];
  for (const raw of text.split("\n")) {
    if (ideas.length === IMPORT_ITEM_MAX) break;
    const line = raw.replace(/^[#*•\s-]+/, "").replace(/(?:^|\|\s*)[A-Z]{1,3}: /g, " ").trim();
    if (/^(sheet:|--- Attachment)/i.test(line)) {
      heading = null;
      day = "";
      continue;
    }
    const label = line.match(/^(?:day\s*\d+\b|第\d+天|\d+日目)/i)?.[0];
    const date = parseNoteDate(line);
    if (label || (date && line === date)) {
      day = label ?? "";
      heading = date;
    }
    const time = line.match(/\b(?:[01]\d|2[0-3]):[0-5]\d\b(?!\s*[ap]m)/i)?.[0];
    const title = line.slice(label?.length ?? 0).replace(date ?? "", "").replace(time ?? "", "")
      .replace(/\s*\|\s*/g, " ").replace(/^[\s:–—-]+/, "").trim();
    if (!title || !/^(?:drive|walk|bus|visit|explore|breakfast|lunch|dinner|coffee|maybe|optional|tentative|wishlist)\b/i.test(title)) continue;
    const category = /^(drive|walk|bus)\b/i.test(title) ? "travel" :
      /^(breakfast|lunch|dinner)\b/i.test(title) ? "food" : /^coffee\b/i.test(title) ? "coffee" : "sites";
    ideas.push(prepareProposal(blankImportItem({
      kind: "idea", category, title: title.slice(0, 200), checkIn: date ?? heading,
      startTime: time ?? null, notes: day,
    }), "planned"));
  }
  return ideas;
}
