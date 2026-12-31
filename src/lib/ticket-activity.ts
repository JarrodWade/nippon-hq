import type { City, Idea } from "./contract";
import { dayDate } from "./trip-day";

type Activity = Pick<Idea, "title" | "id" | "scheduledDate">;
type Hint = { name: string; date: string | null };

export function activityDate(idea: Pick<Idea, "scheduledDate" | "cityId" | "day">, cities: City[]) {
  if (idea.scheduledDate) return idea.scheduledDate;
  if (!idea.day || !idea.cityId) return null;
  return dayDate(cities.find(c => c.id === idea.cityId)?.startDate ?? null, idea.day);
}

function titleKey(text: string) {
  return text.normalize("NFKC").toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/(?:電子チケット|チケット|入場券|入館券|確認メール|予約確認|引換券)/g, " ")
    .replace(/20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\b(?:your|the|e|tickets?|etickets?|passes|pass|admission|entry|confirmation|booking|reservation|voucher|qr|code|pdf|order|adult|child)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

// Never guess from a day, a city, or a generic ticket label alone.
const generic = /^(?:tokyo|osaka|kyoto|sapporo|japan|museum|park|gallery|concert|show|event|tour|train|airport|art|temple|shrine|castle|東京|大阪|京都|札幌|美術館|博物館|公園|ライブ|コンサート|\d+)$/u;
function distinct(key: string) {
  return key.split(" ").some(word => !generic.test(word) &&
    (word.length >= 4 || (word.length >= 2 && /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(word))));
}

function matchOne<T extends Activity>(hint: Hint, activities: T[]): T | null {
  const key = titleKey(hint.name);
  if (!key) return null;
  const compact = key.replaceAll(" ", "");
  let best: T | null = null;
  let high = 0;
  for (const activity of activities) {
    const date = activity.scheduledDate;
    if (hint.date && date && hint.date !== date) continue;
    const title = titleKey(activity.title);
    if (!title) continue;
    const sameDay = !!hint.date && date === hint.date;
    const exact = compact === title.replaceAll(" ", "");
    // Permit complete multiword names such as Osaka Castle even when neither
    // word would be enough for a partial match.
    if (!distinct(title) && !(exact && /\p{L}{3,} \p{L}{3,}/u.test(title))) continue;
    const mentionsTitle = (" " + key + " ").includes(" " + title + " ");
    const partial = sameDay && distinct(key) && (" " + title + " ").includes(" " + key + " ");
    const score = exact ? 3 : mentionsTitle ? 2 : partial ? 1 : 0;
    if (!score) continue;
    const rank = score + (sameDay ? 4 : 0);
    if (rank > high) { high = rank; best = activity; }
    else if (rank === high) best = null;
  }
  return best;
}

/** A batch has one activity picker. Only offer a match shared by every ticket. */
export function suggestTicketActivity<T extends Activity>(hints: Hint[], activities: T[]): T | null {
  if (!hints.length) return null;
  const first = matchOne(hints[0], activities);
  if (!first || !hints.slice(1).every(h => matchOne(h, activities)?.id === first.id)) return null;
  return first;
}
