import { groupPlanChanges, lockPlanChanges } from "./changes";
import { clean } from "./chat-language";
import { placeKey, visiblePlaces } from "./chat-recommendations";
import type { City, IdeaCreate, PlaceChoice } from "./contract";
import { transaction } from "./db";
import type { JourneyDay } from "./journey";
import { createIdea, listIdeas, updateIdea } from "./plan";
import { currentTripId, currentUser } from "./trip-context";

export type Schedule = { cities: City[]; days: JourneyDay[] };

// Rank flexible days, never manufacture a booking time. A city band is
// weaker evidence than a night at a hotel on this traveler's own schedule.
export function suggestDay(plan: Schedule, places: IdeaCreate[], requested: string, dates: string[]) {
  const has = (text: string, name: string) =>
    (" " + clean(text).replace(/[^\p{L}\p{N}]+/gu, " ") + " ").includes(" " + clean(name) + " ");
  const cities = new Set(plan.cities.map(c => c.name));
  for (const day of plan.days) for (const item of day.items)
    if (item.kind === "hotel" && item.city) cities.add(item.city);
  const matches = [...cities].filter(c => places.some(p => has(p.title + " " + (p.area ?? ""), c)));
  if (matches.length > 1 || (requested && matches.length && !has(requested, matches[0]))) return;
  const city = requested || matches[0];
  if (!city) return;
  const candidates = [];
  for (const { date, items } of plan.days) {
    if (!dates.includes(date)) continue;
    const nights = items.filter(i => i.kind === "hotel" && !i.stay.proposedStay && i.phase !== "out");
    const local = nights.find(i => i.kind === "hotel" && (i.city ? has(i.city, city) : has(i.label, city)));
    const band = plan.cities.some(c => has(c.name, city) && c.startDate && c.endDate && c.startDate <= date && date <= c.endDate);
    if (!local && (nights.length || !band)) continue;
    if (items.some(i => i.kind === "flight" || i.kind === "train")) continue;
    const stops = items.filter(i => i.kind === "idea" || (i.kind === "hotel" && (i.phase === "in" || i.phase === "out")));
    // Compare daylight gaps with a buffer for each fixed commitment.
    const times = stops.flatMap(i => {
      if (!i.time) return [];
      const [h, m] = i.time.split(":").map(Number);
      const t = h * 60 + m;
      return t >= 600 && t <= 1140 ? [t] : [];
    }).sort((a,b) => a-b);
    const gap = Math.max(...[...times, 1140].map((end, i) => end - (i ? times[i-1] + 75 : 600)));
    if (gap < 60 * places.length || stops.length + places.length > 7) continue;
    const score = (local ? 600 : 0) + gap - stops.length * 60 - (stops.some(i => i.kind === "hotel") ? 300 : 0);
    candidates.push({ date, score, hotel: local?.label });
  }
  return candidates.sort((a,b) => b.score - a.score)[0];
}

function conflict(reason: string): never {
  throw Object.assign(new Error(reason), { status: 409 });
}

// Client chooses positions and destination only. The private, locked message
// supplies every shared field. Consume it atomically with the grouped Undo.
export function confirmPlaces(messageId: string, choice: PlaceChoice, dates: () => Promise<string[]>) {
  return transaction(async q => {
    await lockPlanChanges();
    const actor = { name: currentUser().name, via: "assistant" as const };
    const [row] = await q<{ offer: unknown }>(
      "select tool_results->0->'offer' as offer from chat_messages where trip_id = $1 and thread_user_id = $2 and id = $3 and role = 'assistant' and not is_demo and actions = '[]'::jsonb for update",
      [currentTripId(), currentUser().id, messageId],
    );
    const review = visiblePlaces(row?.offer);
    if (!review || choice.selected.some(id => !review.items.some(i => i.id === id))) conflict("That selection is no longer available.");
    const date = choice.date;
    if (date && !(await dates()).includes(date)) conflict("That day is no longer in Journey.");
    const selected = review.items.filter(item => choice.selected.includes(item.id));
    const existing = await listIdeas(null);
    const changes = selected.flatMap(({ title, area, category, url }) => {
      const matches = existing.filter(i => placeKey(i.title) === placeKey(title));
      const idea = matches[0];
      if (idea && (!date || matches.length !== 1 || idea.day || idea.scheduledDate || idea.startTime)) return [];
      return [{ title, area, category, url, existingId: idea?.id }];
    });
    if (!changes.length) conflict("Already in the trip. Nothing was added.");
    const destination = date ? "on " + date : "to the backlog";
    const summary = "Added " + changes.length + " " + destination + " — " + changes.map(p => p.title).join(", ") + ".";
    const { changeId } = await groupPlanChanges(actor, summary, async () => {
      for (const { existingId, ...place } of changes) {
        if (!existingId) await createIdea({ ...place, scheduledDate: date }, actor);
        else if (!await updateIdea(existingId, { scheduledDate: date }, actor)) conflict("An activity changed. Review the trip again.");
      }
    });
    if (!changeId) conflict("No activities changed.");
    const skipped = selected.length - changes.length;
    const receipt = summary + (skipped ? " Already in the trip: " + skipped + "." : "");
    const confirmed = { kind: "places", consumed: true, date,
      items: selected.filter(item => changes.some(c => c.title === item.title)).map((item, i) => ({ ...item, id: i + 1 })) };
    await q("update chat_messages set actions = $2::jsonb, text = text || $3, tool_results = jsonb_set(tool_results, '{0,offer}', $4::jsonb) where id = $1",
      [messageId, JSON.stringify([{ kind: "undo-change", label: "Undo", itemId: String(changeId) }]), "\n\n" + receipt, JSON.stringify(confirmed)]);
    return { receipt, saved: changes.length, skipped };
  });
}
